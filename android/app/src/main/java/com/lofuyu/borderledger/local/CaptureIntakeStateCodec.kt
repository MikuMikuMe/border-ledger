package com.lofuyu.borderledger.local

import com.lofuyu.borderledger.capture.CaptureIntakeLimits
import com.lofuyu.borderledger.capture.ObservationOrigin
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream

internal data class PersistedCaptureState(
    val activatedAtMillis: Long? = null,
    val observations: List<CaptureObservationRecord> = emptyList(),
    val candidates: List<CaptureCandidateRecord> = emptyList(),
    val outbox: List<QueuedAlert> = emptyList(),
) {
    fun storedIntakeIdentities(): MutableSet<String> {
        val identities = mutableSetOf<String>()
        // Eventful observations are replay metadata; their pending work is
        // represented by the outbox or unresolved candidate below.
        // Eventless observations remain fail-closed review evidence until
        // replay-metadata retention removes them; they never become queued money.
        observations.asSequence()
            .filter { it.eventId == null }
            .forEach { observation -> identities += "observation:${observation.observationId}" }
        candidates.asSequence()
            .filter { it.status == CaptureCandidateStatus.REVIEW }
            .forEach { candidate -> identities += "event:${candidate.eventId}" }
        outbox.asSequence()
            .filterNot(QueuedAlert::acknowledged)
            .forEach { item -> identities += "event:${item.eventId}" }
        return identities
    }

    fun toSnapshot() = CaptureIntakeSnapshot(activatedAtMillis, observations, candidates, outbox)
}


internal object CaptureIntakeStateCodec {
    private const val FORMAT_VERSION = 3
    // Keep the persisted intake cap below decoder budgets so malformed or
    // stale records cannot request unbounded collection allocation. The
    // total budget allows up to three physical rows per event identity.
    private const val MAX_DECODE_COLLECTION_ITEMS = CaptureIntakeLimits.MAX_STORED_INTAKE_ITEMS + 512
    private const val MAX_DECODE_TOTAL_ITEMS = CaptureIntakeLimits.MAX_STORED_INTAKE_ITEMS * 3 + 1_024

    fun encode(state: PersistedCaptureState): ByteArray {
        val decodedRows = state.observations.size.toLong() +
            state.candidates.size.toLong() +
            state.outbox.size.toLong()
        require(state.storedIntakeIdentities().size <= CaptureIntakeLimits.MAX_STORED_INTAKE_ITEMS)
        require(state.observations.size <= MAX_DECODE_COLLECTION_ITEMS)
        require(state.candidates.size <= MAX_DECODE_COLLECTION_ITEMS)
        require(state.outbox.size <= MAX_DECODE_COLLECTION_ITEMS)
        require(decodedRows <= MAX_DECODE_TOTAL_ITEMS.toLong())
        return ByteArrayOutputStream().use { bytes ->
            DataOutputStream(bytes).use { output ->
                output.writeInt(FORMAT_VERSION)
                writeNullableLong(output, state.activatedAtMillis)
                output.writeInt(state.observations.size)
                state.observations.forEach { observation ->
                    output.writeUTF(observation.observationId)
                    writeNullable(output, observation.logicalMessageKey)
                    output.writeUTF(observation.contentFingerprint)
                    writeNullable(output, observation.eventId)
                    writeNullableLong(output, observation.notificationPostedAtMillis)
                    output.writeLong(observation.firstSeenAtMillis)
                    output.writeUTF(observation.origin.name)
                    writeNullableLong(output, observation.acknowledgedAtMillis)
                }
                output.writeInt(state.candidates.size)
                state.candidates.forEach { candidate ->
                    output.writeUTF(candidate.eventId)
                    output.writeUTF(candidate.observationId)
                    output.writeUTF(candidate.status.name)
                    output.writeLong(candidate.createdAtMillis)
                    writeNullableLong(output, candidate.acknowledgedAtMillis)
                    writeNullable(output, candidate.acknowledgementCode)
                    writeNullable(output, candidate.acknowledgementReceiptId)
                    writeNullableInt(output, candidate.acknowledgementRevision)
                    writeNullable(output, candidate.acknowledgementErrorCode)
                    writeNullable(output, candidate.rawDiagnostic)
                    writeNullableLong(output, candidate.rawDiagnosticExpiresAtMillis)
                    output.writeInt(candidate.payload.size)
                    output.write(candidate.payload)
                }
                output.writeInt(state.outbox.size)
                state.outbox.forEach { item ->
                    output.writeUTF(item.localId)
                    output.writeUTF(item.ownerLedgerId)
                    output.writeUTF(item.eventId)
                    output.writeLong(item.createdAtMillis)
                    output.writeBoolean(item.acknowledged)
                    writeNullable(output, item.acknowledgementCode)
                    writeNullable(output, item.receiptId)
                    writeNullableInt(output, item.acknowledgementRevision)
                    writeNullable(output, item.acknowledgementErrorCode)
                    output.writeInt(item.payload.size)
                    output.write(item.payload)
                }
            }
            bytes.toByteArray()
        }
    }

    fun decode(bytes: ByteArray): PersistedCaptureState = try {
        DataInputStream(ByteArrayInputStream(bytes)).use { input ->
            val version = input.readInt()
            if (version !in 1..FORMAT_VERSION) throw SecureStorageException("Encrypted capture intake format is not supported.")
            val activation = readNullableLong(input)
            val budget = DecodeBudget()
            val observations = List(budget.readCount(input)) {
                CaptureObservationRecord(
                    observationId = input.readUTF(),
                    logicalMessageKey = readNullable(input),
                    contentFingerprint = input.readUTF(),
                    eventId = readNullable(input),
                    notificationPostedAtMillis = readNullableLong(input),
                    firstSeenAtMillis = input.readLong(),
                    origin = enumValue(input.readUTF(), ObservationOrigin.values()),
                    acknowledgedAtMillis = readNullableLong(input),
                )
            }
            val candidates = List(budget.readCount(input)) { readCandidate(input, version) }
            val outbox = List(budget.readCount(input)) { readQueuedAlert(input, version) }
            PersistedCaptureState(activation, observations, candidates, outbox)
        }
    } catch (error: SecureStorageException) {
        throw error
    } catch (error: Exception) {
        throw SecureStorageException("Encrypted capture intake could not be opened.", error)
    }

    private fun readCandidate(input: DataInputStream, version: Int): CaptureCandidateRecord {
        val eventId = input.readUTF()
        val observationId = input.readUTF()
        val status = enumValue(input.readUTF(), CaptureCandidateStatus.values())
        val createdAt = input.readLong()
        val acknowledgedAt = readNullableLong(input)
        val acknowledgementCode = if (version >= 2) readNullable(input) else null
        val acknowledgementReceiptId = if (version >= 3) readNullable(input) else null
        val acknowledgementRevision = if (version >= 3) readNullableInt(input) else null
        val acknowledgementErrorCode = if (version >= 3) readNullable(input) else null
        val diagnostic = readNullable(input)
        val diagnosticExpiry = readNullableLong(input)
        val payload = readPayload(input)
        return CaptureCandidateRecord(
            eventId, observationId, payload, status, createdAt, acknowledgedAt,
            acknowledgementCode, acknowledgementReceiptId, acknowledgementRevision,
            acknowledgementErrorCode, diagnostic, diagnosticExpiry,
        )
    }

    private fun readQueuedAlert(input: DataInputStream, version: Int): QueuedAlert {
        val localId = input.readUTF()
        val ownerLedgerId = input.readUTF()
        val eventId = input.readUTF()
        val createdAt = input.readLong()
        val acknowledged = input.readBoolean()
        val code = readNullable(input)
        val receiptId = if (version >= 3) readNullable(input) else null
        val acknowledgementRevision = if (version >= 3) readNullableInt(input) else null
        val acknowledgementErrorCode = if (version >= 3) readNullable(input) else null
        val payload = readPayload(input)
        return QueuedAlert(localId, ownerLedgerId, eventId, payload, createdAt, acknowledged, code, receiptId, acknowledgementRevision, acknowledgementErrorCode)
    }

    private class DecodeBudget {
        private var decodedItems = 0

        fun readCount(input: DataInputStream): Int = input.readInt().also { count ->
            if (count !in 0..MAX_DECODE_COLLECTION_ITEMS ||
                decodedItems.toLong() + count > MAX_DECODE_TOTAL_ITEMS.toLong()
            ) {
                throw SecureStorageException("Encrypted capture intake item count is not valid.")
            }
            decodedItems += count
        }
    }

    private fun readPayload(input: DataInputStream): ByteArray {
        val size = input.readInt()
        if (size !in 1..CaptureIntakeLimits.MAX_BATCH_BYTES) throw SecureStorageException("Encrypted capture payload is not valid.")
        return ByteArray(size).also(input::readFully)
    }

    private fun writeNullable(output: DataOutputStream, value: String?) {
        output.writeBoolean(value != null)
        if (value != null) output.writeUTF(value)
    }

    private fun readNullable(input: DataInputStream): String? = if (input.readBoolean()) input.readUTF() else null

    private fun writeNullableLong(output: DataOutputStream, value: Long?) {
        output.writeBoolean(value != null)
        if (value != null) output.writeLong(value)
    }

    private fun readNullableLong(input: DataInputStream): Long? = if (input.readBoolean()) input.readLong() else null

    private fun writeNullableInt(output: DataOutputStream, value: Int?) {
        output.writeBoolean(value != null)
        if (value != null) output.writeInt(value)
    }

    private fun readNullableInt(input: DataInputStream): Int? = if (input.readBoolean()) input.readInt() else null

    private inline fun <reified T : Enum<T>> enumValue(value: String, values: Array<T>): T =
        values.firstOrNull { it.name == value } ?: throw SecureStorageException("Encrypted capture intake enum is not valid.")
}
