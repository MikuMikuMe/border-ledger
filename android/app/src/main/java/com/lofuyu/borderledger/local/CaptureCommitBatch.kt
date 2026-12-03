package com.lofuyu.borderledger.local

import com.lofuyu.borderledger.capture.CaptureIntakeLimits
import com.lofuyu.borderledger.capture.CaptureObservationKeys
import com.lofuyu.borderledger.parser.BankAlertEventInput

internal class CaptureCommitBatch(
    initial: PersistedCaptureState,
    private val pendingLimit: Int,
    private val clock: () -> Long,
    singleRequest: Boolean,
) {
    private val activatedAtMillis = initial.activatedAtMillis
    private val observations = initial.observations.toMutableList()
    private val candidates = initial.candidates.toMutableList()
    private val outbox = initial.outbox.toMutableList()
    // Legacy duplicate IDs resolve to the first stored row for single commits and the last row for batches.
    private val observationsById = (if (singleRequest) observations.asReversed() else observations)
        .associateByTo(mutableMapOf(), CaptureObservationRecord::observationId)
    private val observationsByLogicalKey = LinkedHashMap<String, CaptureObservationRecord>().apply {
        initial.observations.forEach { observation ->
            observation.logicalMessageKey?.let { putIfAbsent(it, observation) }
        }
    }
    private val unknownFingerprints = initial.observations.asSequence()
        .filter { it.logicalMessageKey == null }
        .mapTo(mutableSetOf(), CaptureObservationRecord::contentFingerprint)
    private val eventIdentities = initial.observations.mapNotNullTo(mutableSetOf(), CaptureObservationRecord::eventId)
    private val eventPayloads = LinkedHashMap<String, ByteArray>().apply {
        initial.candidates.forEach { putIfAbsent(it.eventId, it.payload) }
        initial.outbox.forEach { putIfAbsent(it.eventId, it.payload) }
    }
    private val intakeIdentities = initial.storedIntakeIdentities()

    fun toPersistedState(): PersistedCaptureState = PersistedCaptureState(
        activatedAtMillis = activatedAtMillis,
        observations = observations,
        candidates = candidates,
        outbox = outbox,
    )

    fun evaluate(request: CaptureCommitRequest): CaptureCommitResult {
        val message = request.message
        val logicalKey = CaptureObservationKeys.logicalMessageKey(message)
        val contentFingerprint = CaptureObservationKeys.contentFingerprint(message)
        val effectiveDisposition = disposition(request, logicalKey, contentFingerprint)
        validate(request, effectiveDisposition)?.let { return it }
        val event = request.event
        val now = request.nowMillis ?: clock()
        val payload = try {
            event?.let(BankAlertEventCodec::encode)
        } catch (_: Exception) {
            return CaptureCommitResult.PersistenceFailed("event_encoding_failed")
        }
        val eventId = event?.eventId
        event?.let { existingEventResult(it) }?.let { return it }
        existingObservation(message.observationId, logicalKey)?.let { return it }

        val observation = CaptureObservationRecord(
            observationId = message.observationId,
            logicalMessageKey = logicalKey,
            contentFingerprint = contentFingerprint,
            eventId = eventId,
            notificationPostedAtMillis = message.notificationPostedAtMillis,
            firstSeenAtMillis = now,
            origin = message.origin,
        )
        val identity = observation.intakeIdentity()
        if (identity !in intakeIdentities && intakeIdentities.size >= pendingLimit) return CaptureCommitResult.IntakePaused

        addObservation(observation)
        if (payload != null) addCandidate(request, payload, effectiveDisposition, now)
        intakeIdentities += identity
        return when (effectiveDisposition) {
            CaptureCandidateDisposition.QUEUED -> CaptureCommitResult.Queued(requireNotNull(eventId))
            CaptureCandidateDisposition.REVIEW -> CaptureCommitResult.ReviewStored(eventId)
        }
    }

    private fun CaptureObservationRecord.intakeIdentity(): String =
        if (eventId == null) "observation:$observationId" else "event:$eventId"

    private fun existingObservation(observationId: String, logicalKey: String?): CaptureCommitResult? {
        val existing = observationsById[observationId] ?: observationsByLogicalKey[logicalKey]
        return existing?.let { CaptureCommitResult.AlreadyProcessed(it.eventId) }
    }

    private fun disposition(request: CaptureCommitRequest, logicalKey: String?, fingerprint: String): CaptureCandidateDisposition =
        if (logicalKey == null && fingerprint in unknownFingerprints) CaptureCandidateDisposition.REVIEW else request.disposition

    private fun validate(request: CaptureCommitRequest, disposition: CaptureCandidateDisposition): CaptureCommitResult? {
        val event = request.event
        if (disposition == CaptureCandidateDisposition.QUEUED && event == null) {
            return CaptureCommitResult.PersistenceFailed("missing_normalized_event")
        }
        if (event != null && event.observationId != request.message.observationId) {
            return CaptureCommitResult.Conflict(event.eventId)
        }
        return null
    }

    private fun addObservation(observation: CaptureObservationRecord) {
        observations += observation
        observationsById[observation.observationId] = observation
        val key = observation.logicalMessageKey
        if (key == null) unknownFingerprints += observation.contentFingerprint
        else observationsByLogicalKey.putIfAbsent(key, observation)
    }

    private fun existingEventResult(event: BankAlertEventInput): CaptureCommitResult? {
        val stored = eventPayloads[event.eventId]
            ?: return if (event.eventId in eventIdentities) CaptureCommitResult.Conflict(event.eventId) else null
        val same = try {
            BankAlertEventCodec.canonicalPayload(event).contentEquals(
                BankAlertEventCodec.canonicalPayload(BankAlertEventCodec.decode(stored)),
            )
        } catch (_: Exception) {
            return CaptureCommitResult.PersistenceFailed("event_encoding_failed")
        }
        return if (same) CaptureCommitResult.AlreadyProcessed(event.eventId) else CaptureCommitResult.Conflict(event.eventId)
    }

    private fun addCandidate(
        request: CaptureCommitRequest,
        payload: ByteArray,
        disposition: CaptureCandidateDisposition,
        now: Long,
    ) {
        val event = requireNotNull(request.event)
        val queued = disposition == CaptureCandidateDisposition.QUEUED
        eventIdentities += event.eventId
        eventPayloads[event.eventId] = payload
        candidates += CaptureCandidateRecord(
            eventId = event.eventId,
            observationId = event.observationId,
            payload = payload,
            status = if (queued) CaptureCandidateStatus.QUEUED else CaptureCandidateStatus.REVIEW,
            createdAtMillis = now,
            rawDiagnostic = request.rawDiagnostic?.take(MAX_DIAGNOSTIC_CHARS),
            rawDiagnosticExpiresAtMillis = request.rawDiagnostic?.let {
                now + CaptureIntakeLimits.UNRESOLVED_DIAGNOSTIC_RETENTION_MILLIS
            },
        )
        if (queued) {
            outbox += QueuedAlert(
                localId = event.observationId,
                ownerLedgerId = requireNotNull(request.ownerLedgerId),
                eventId = event.eventId,
                payload = payload.copyOf(),
                createdAtMillis = now,
            )
        }
    }
}

private const val MAX_DIAGNOSTIC_CHARS = 512
