package com.lofuyu.borderledger.local

import com.lofuyu.borderledger.capture.CaptureIntakeLimits
import com.lofuyu.borderledger.capture.ObservationOrigin
import com.lofuyu.borderledger.capture.ObservedBankMessage
import com.lofuyu.borderledger.parser.BankAlertEventInput
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

enum class CaptureCandidateDisposition { QUEUED, REVIEW }

enum class CaptureCandidateStatus { REVIEW, QUEUED, ACKNOWLEDGED, CONFIRMED }

enum class CaptureAcknowledgementDisposition { ACKNOWLEDGED, REVIEW }

data class CaptureObservationRecord(
    val observationId: String,
    val logicalMessageKey: String?,
    val contentFingerprint: String,
    val eventId: String?,
    val notificationPostedAtMillis: Long?,
    val firstSeenAtMillis: Long,
    val origin: ObservationOrigin,
    val acknowledgedAtMillis: Long? = null,
)

data class CaptureCandidateRecord(
    val eventId: String,
    val observationId: String,
    val payload: ByteArray,
    val status: CaptureCandidateStatus,
    val createdAtMillis: Long,
    val acknowledgedAtMillis: Long? = null,
    val acknowledgementCode: String? = null,
    val acknowledgementReceiptId: String? = null,
    val acknowledgementRevision: Int? = null,
    val acknowledgementErrorCode: String? = null,
    val rawDiagnostic: String? = null,
    val rawDiagnosticExpiresAtMillis: Long? = null,
)

data class CaptureCommitRequest(
    val message: ObservedBankMessage,
    val event: BankAlertEventInput?,
    val disposition: CaptureCandidateDisposition,
    val nowMillis: Long? = null,
    val rawDiagnostic: String? = null,
    val ownerLedgerId: String? = null,
)

sealed interface CaptureCommitResult {
    data class Queued(val eventId: String) : CaptureCommitResult
    data class ReviewStored(val eventId: String?) : CaptureCommitResult
    data class AlreadyProcessed(val eventId: String?) : CaptureCommitResult
    data class Conflict(val eventId: String?) : CaptureCommitResult
    data object IntakePaused : CaptureCommitResult
    data class PersistenceFailed(val code: String) : CaptureCommitResult
}

data class CaptureIntakeSnapshot(
    val activatedAtMillis: Long?,
    val observations: List<CaptureObservationRecord>,
    val candidates: List<CaptureCandidateRecord>,
    val outbox: List<QueuedAlert>,
)

data class CaptureRetentionResult(
    val removedAcknowledgedOutbox: Int,
    val removedAcknowledgedCandidates: Int,
    val removedReplayMetadata: Int,
    val clearedDiagnostics: Int,
)

/** Narrow durable boundary owned by the upload coordinator. */
interface CaptureUploadStore {
    suspend fun nextBatch(limit: Int): List<QueuedAlert>
    suspend fun applyAcknowledgements(acknowledgements: List<AlertAcknowledgement>)
    suspend fun purgeAcknowledged()
    suspend fun pendingCount(): Int
    suspend fun storedIntakeCount(): Int = pendingCount()
}

/**
 * One encrypted record is the transaction boundary for observation metadata,
 * normalized review/queue candidates, and immutable outbox bytes. A failed
 * write leaves the previous record untouched, so Queued is only returned
 * after the encrypted commit succeeds.
 */
class EncryptedCaptureIntakeStore(
    private val records: EncryptedRecordStore,
    private val pendingLimit: Int = CaptureIntakeLimits.MAX_STORED_INTAKE_ITEMS,
    private val clock: () -> Long = { System.currentTimeMillis() },
) : CaptureUploadStore {
    init {
        require(pendingLimit in 1..CaptureIntakeLimits.MAX_STORED_INTAKE_ITEMS)
    }

    private val mutex = Mutex()

    suspend fun ensureActivation(nowMillis: Long = clock()): Long = mutex.withLock {
        val current = readState()
        if (current.activatedAtMillis != null) return@withLock current.activatedAtMillis
        val activated = current.copy(activatedAtMillis = nowMillis)
        writeState(activated)
        requireNotNull(activated.activatedAtMillis)
    }

    suspend fun commit(request: CaptureCommitRequest): CaptureCommitResult = commitBatch(listOf(request)).single()

    /**
     * Commits a group of observations against one decoded state and one
     * encrypted write. Notification groups and bounded-import tests can
     * therefore exercise the same cap/idempotency rules without rewriting the
     * entire retained record once per item.
     */
    suspend fun commitBatch(requests: List<CaptureCommitRequest>): List<CaptureCommitResult> {
        require(requests.isNotEmpty())
        require(requests.all { !it.ownerLedgerId.isNullOrBlank() }) { "Capture identity is required." }
        return mutex.withLock {
            val initial = try {
                readState()
            } catch (error: Exception) {
                return@withLock requests.map {
                    CaptureCommitResult.PersistenceFailed("encrypted_storage_unavailable")
                }
            }
            val batch = CaptureCommitBatch(initial, pendingLimit, clock, singleRequest = requests.size == 1)
            val results = requests.map(batch::evaluate)
            if (results.none { it is CaptureCommitResult.Queued || it is CaptureCommitResult.ReviewStored }) return@withLock results
            try {
                writeState(batch.toPersistedState())
            } catch (error: Exception) {
                return@withLock requests.map {
                    CaptureCommitResult.PersistenceFailed("encrypted_commit_failed")
                }
            }
            results
        }
    }

    override suspend fun nextBatch(limit: Int): List<QueuedAlert> = mutex.withLock {
        require(limit in 1..CaptureIntakeLimits.MAX_BATCH_EVENTS)
        readState().outbox.asSequence()
            .filterNot(QueuedAlert::acknowledged)
            .sortedWith(compareBy(QueuedAlert::createdAtMillis, QueuedAlert::eventId))
            .take(limit)
            .map { it.copy(payload = it.payload.copyOf()) }
            .toList()
    }

    override suspend fun pendingCount(): Int = mutex.withLock { readState().outbox.count { !it.acknowledged } }

    override suspend fun storedIntakeCount(): Int = mutex.withLock {
        readState().storedIntakeIdentities().size
    }

    override suspend fun applyAcknowledgements(acknowledgements: List<AlertAcknowledgement>) = mutex.withLock {
        if (acknowledgements.isEmpty()) return@withLock
        val now = clock()
        val byEvent = acknowledgements.associateBy { it.eventId }
        val existing = readState()
        val updatedOutbox = existing.outbox.map { item ->
            val ack = byEvent[item.eventId] ?: return@map item
            item.copy(
                acknowledged = true,
                acknowledgementCode = ack.code,
                receiptId = ack.receiptId,
                acknowledgementRevision = ack.revision,
                acknowledgementErrorCode = ack.errorCode,
            )
        }
        val updatedCandidates = existing.candidates.map { candidate ->
            val ack = byEvent[candidate.eventId]
            if (ack == null || candidate.status == CaptureCandidateStatus.CONFIRMED) candidate
            else if (ack.disposition == CaptureAcknowledgementDisposition.REVIEW) {
                candidate.copy(
                    status = CaptureCandidateStatus.REVIEW,
                    acknowledgedAtMillis = null,
                    acknowledgementCode = ack.code,
                    acknowledgementReceiptId = ack.receiptId,
                    acknowledgementRevision = ack.revision,
                    acknowledgementErrorCode = ack.errorCode,
                )
            } else {
                candidate.copy(
                    status = CaptureCandidateStatus.ACKNOWLEDGED,
                    acknowledgedAtMillis = now,
                    acknowledgementCode = ack.code,
                    acknowledgementReceiptId = ack.receiptId,
                    acknowledgementRevision = ack.revision,
                    acknowledgementErrorCode = ack.errorCode,
                )
            }
        }
        val updatedObservations = existing.observations.map { observation ->
            if (observation.eventId in byEvent && observation.acknowledgedAtMillis == null) {
                observation.copy(acknowledgedAtMillis = now)
            } else {
                observation
            }
        }
        writeState(existing.copy(
            observations = updatedObservations,
            candidates = updatedCandidates,
            outbox = updatedOutbox,
        ))
    }

    /** Purges only rows already durably acknowledged; review candidates remain. */
    override suspend fun purgeAcknowledged() = mutex.withLock {
        val existing = readState()
        writeState(existing.copy(outbox = existing.outbox.filterNot(QueuedAlert::acknowledged)))
    }

    suspend fun markConfirmed(eventId: String) = mutex.withLock {
        val existing = readState()
        if (existing.candidates.none { it.eventId == eventId }) return@withLock
        writeState(existing.copy(candidates = existing.candidates.map {
            if (it.eventId == eventId) it.copy(status = CaptureCandidateStatus.CONFIRMED) else it
        }))
    }

    suspend fun retain(nowMillis: Long = clock()): CaptureRetentionResult = mutex.withLock {
        val existing = readState()
        val unsentIds = existing.outbox.asSequence().filterNot(QueuedAlert::acknowledged).map(QueuedAlert::eventId).toSet()
        val confirmedIds = existing.candidates.asSequence()
            .filter { it.status == CaptureCandidateStatus.CONFIRMED }
            .map(CaptureCandidateRecord::eventId)
            .toSet()
        val expiredAcknowledgedIds = expiredAcknowledgedIds(existing, nowMillis)
        val keptOutbox = existing.outbox.filterNot { it.eventId in expiredAcknowledgedIds }
        val removableIds = expiredAcknowledgedIds - confirmedIds
        val keptCandidates = existing.candidates
            .filterNot { it.eventId in removableIds && it.status == CaptureCandidateStatus.ACKNOWLEDGED }
            .map { candidate ->
                val expiry = candidate.rawDiagnosticExpiresAtMillis
                if (expiry != null && expiry <= nowMillis) candidate.copy(rawDiagnostic = null, rawDiagnosticExpiresAtMillis = null)
                else candidate
            }
        val keptObservations = existing.observations.filter { observation ->
            val replayMetadataLive = observation.firstSeenAtMillis + CaptureIntakeLimits.REPLAY_METADATA_RETENTION_MILLIS > nowMillis
            observation.eventId in unsentIds || observation.eventId in confirmedIds || replayMetadataLive
        }
        val result = CaptureRetentionResult(
            removedAcknowledgedOutbox = existing.outbox.size - keptOutbox.size,
            removedAcknowledgedCandidates = existing.candidates.count { old -> keptCandidates.none { it.eventId == old.eventId } },
            removedReplayMetadata = existing.observations.size - keptObservations.size,
            clearedDiagnostics = existing.candidates.count { old ->
                old.rawDiagnostic != null && keptCandidates.any { it.eventId == old.eventId && it.rawDiagnostic == null }
            },
        )
        writeState(existing.copy(
            observations = keptObservations,
            candidates = keptCandidates,
            outbox = keptOutbox,
        ))
        result
    }

    private fun expiredAcknowledgedIds(existing: PersistedCaptureState, nowMillis: Long): Set<String> =
        existing.outbox.asSequence()
            .filter { it.acknowledged }
            .filter { item ->
                val acknowledgedAt = existing.candidates.firstOrNull { it.eventId == item.eventId }?.acknowledgedAtMillis
                acknowledgedAt != null && acknowledgedAt + CaptureIntakeLimits.ACKNOWLEDGED_EVIDENCE_RETENTION_MILLIS <= nowMillis
            }
            .map(QueuedAlert::eventId)
            .toSet()

    suspend fun snapshot(): CaptureIntakeSnapshot = mutex.withLock {
        val current = readState()
        current.toSnapshot()
    }

    private suspend fun readState(): PersistedCaptureState {
        val bytes = records.read(LedgerRecord.CAPTURE_INTAKE) ?: return PersistedCaptureState()
        return CaptureIntakeStateCodec.decode(bytes).also { state ->
            if (state.storedIntakeIdentities().size > pendingLimit) {
                throw SecureStorageException("Encrypted capture intake exceeds its retained-item cap.")
            }
        }
    }

    private suspend fun writeState(state: PersistedCaptureState) {
        records.write(LedgerRecord.CAPTURE_INTAKE, CaptureIntakeStateCodec.encode(state))
    }

}
