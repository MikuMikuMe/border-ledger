package com.lofuyu.borderledger.capture

import android.Manifest
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.os.UserManager
import android.provider.Settings
import android.content.pm.PackageManager
import com.lofuyu.borderledger.auth.SessionBinding
import kotlinx.coroutines.asContextElement
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Device permissions survive account changes. Financial activity and capture
 * diagnostics belong to one authenticated local session and reject stale work.
 */
data class CaptureHealthState(
    val listenerPermission: ListenerPermission = ListenerPermission.UNKNOWN,
    val listenerConnected: Boolean = false,
    val appPostingNotificationPermission: AppPostingNotificationPermission = AppPostingNotificationPermission.UNKNOWN,
    val firstUnlock: FirstUnlock = FirstUnlock.UNKNOWN,
    val storage: Storage = Storage.UNKNOWN,
    val source: Source = Source.UNKNOWN,
    val intake: Intake = Intake.WAITING_FOR_LISTENER,
    val upload: Upload = Upload.UNKNOWN,
    val pendingCount: Int = 0,
    /** Pending queued identities plus unresolved review/evidence identities. */
    val storedIntakeCount: Int = 0,
    /** Kept as a compatibility name; this is the pending-intake identity limit. */
    val pendingLimit: Int = CaptureIntakeLimits.MAX_STORED_INTAKE_ITEMS,
    val lastFailureCode: String? = null,
    val uploadRetryAttempt: Int = 0,
    val uploadRetryMaxAttempts: Int = 0,
    val uploadRetryAtMillis: Long? = null,
    val uploadFailureCode: String? = null,
    val lastSuccessfulUploadAtMillis: Long? = null,
    val pairingRenewalRequired: Boolean = false,
    val lastCacheSnapshotAtMillis: Long? = null,
) {
    enum class ListenerPermission { UNKNOWN, GRANTED, REVOKED }
    enum class AppPostingNotificationPermission { UNKNOWN, GRANTED, REVOKED }
    enum class FirstUnlock { UNKNOWN, LOCKED, UNLOCKED }
    enum class Storage { UNKNOWN, READY, FAILED }
    enum class Source { UNKNOWN, ELIGIBLE, REVIEW, IGNORED, GENERIC_OR_MUTED }
    enum class Intake { WAITING_FOR_LISTENER, ACTIVE, PAUSED_PENDING_CAP, STORAGE_UNAVAILABLE }
    enum class Upload {
        UNKNOWN,
        READY,
        PAUSED_CAPTURE_CREDENTIAL,
        SCHEDULED,
        RETRY_PENDING,
        RETRY_EXHAUSTED,
    }
}

data class CaptureUploadRetry(
    val attempt: Int,
    val maxAttempts: Int,
    val nextRetryAtMillis: Long,
    val code: String = "retryable_upload_failure",
)

class CaptureHealthStore(
    private val pendingLimit: Int = CaptureIntakeLimits.MAX_STORED_INTAKE_ITEMS,
    private val owner: (() -> SessionBinding?)? = null,
) {
    private val _state = MutableStateFlow(CaptureHealthState(pendingLimit = pendingLimit))
    @Volatile private var monitoringPaused = false
    val state: StateFlow<CaptureHealthState> = _state.asStateFlow()

    private val workBinding = ThreadLocal<SessionBinding?>()
    private var stateOwner: SessionBinding? = null

    fun context(expected: SessionBinding? = workBinding.get()) = workBinding.asContextElement(expected)

    @Synchronized
    fun snapshot(expected: SessionBinding?): CaptureHealthState {
        synchronizeOwner()
        return if (expected != null && expected == owner?.invoke()) _state.value else deviceState()
    }

    @Synchronized
    private fun updateOwned(expected: SessionBinding? = workBinding.get(), change: (CaptureHealthState) -> CaptureHealthState) {
        synchronizeOwner()
        if (!acceptsWork(expected)) return
        _state.value = change(_state.value)
    }

    private fun acceptsWork(expected: SessionBinding?): Boolean {
        if (owner == null) return true
        return expected != null && expected == stateOwner
    }

    @Synchronized
    private fun updateDevice(change: (CaptureHealthState) -> CaptureHealthState) {
        synchronizeOwner()
        _state.value = change(_state.value)
    }

    private fun synchronizeOwner() {
        if (stateOwner != owner?.invoke()) resetOwnerState()
    }
    private fun resetOwnerState() {
        stateOwner = owner?.invoke()
        _state.value = deviceState()
    }
    private fun deviceState(): CaptureHealthState = CaptureHealthState(
        pendingLimit = pendingLimit,
        listenerPermission = _state.value.listenerPermission,
        listenerConnected = _state.value.listenerConnected,
        appPostingNotificationPermission = _state.value.appPostingNotificationPermission,
        firstUnlock = _state.value.firstUnlock,
    )

    fun pauseMonitoring() {
        monitoringPaused = true
        synchronized(this) { resetOwnerState() }
    }

    fun resumeAfterConsent() { monitoringPaused = false }

    fun monitoringIsPaused(): Boolean = monitoringPaused

    fun refresh(context: Context, serviceClass: Class<*>) {
        val listenerGranted = isListenerEnabled(context, serviceClass)
        val appPermission = postingPermission(context)
        val unlocked = context.getSystemService(UserManager::class.java)?.isUserUnlocked == true
        updateDevice { it.copy(
            listenerPermission = if (listenerGranted) CaptureHealthState.ListenerPermission.GRANTED else CaptureHealthState.ListenerPermission.REVOKED,
            appPostingNotificationPermission = appPermission,
            firstUnlock = if (unlocked) CaptureHealthState.FirstUnlock.UNLOCKED else CaptureHealthState.FirstUnlock.LOCKED,
        ) }
    }

    private fun postingPermission(context: Context): CaptureHealthState.AppPostingNotificationPermission =
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        ) {
            CaptureHealthState.AppPostingNotificationPermission.GRANTED
        } else {
            CaptureHealthState.AppPostingNotificationPermission.REVOKED
        }

    fun listenerConnected() {
        updateDevice { it.copy(
            listenerPermission = CaptureHealthState.ListenerPermission.GRANTED,
            listenerConnected = true,
        ).withIntakeState() }
    }

    fun listenerDisconnected() {
        updateDevice { it.copy(
            listenerConnected = false,
            intake = CaptureHealthState.Intake.WAITING_FOR_LISTENER,
        ) }
    }

    fun storageReady() {
        updateOwned { it.copy(
            storage = CaptureHealthState.Storage.READY,
            lastFailureCode = null,
        ).withIntakeState() }
    }

    fun storageFailed(code: String = "encrypted_storage_unavailable") {
        updateOwned { it.copy(
            storage = CaptureHealthState.Storage.FAILED,
            intake = CaptureHealthState.Intake.STORAGE_UNAVAILABLE,
            lastFailureCode = code,
        ) }
    }

    fun pendingCount(value: Int) {
        val bounded = value.coerceAtLeast(0)
        updateOwned { it.copy(pendingCount = bounded).withIntakeState() }
    }

    fun storedIntakeCount(value: Int) {
        updateOwned { it.copy(storedIntakeCount = value.coerceAtLeast(0)).withIntakeState() }
    }

    private fun setSource(source: CaptureHealthState.Source) {
        updateOwned { it.copy(source = source) }
    }

    fun eligibleSource() = setSource(CaptureHealthState.Source.ELIGIBLE)
    fun reviewSource() = setSource(CaptureHealthState.Source.REVIEW)
    fun ignoredSource() = setSource(CaptureHealthState.Source.IGNORED)
    fun genericOrMutedSource() = setSource(CaptureHealthState.Source.GENERIC_OR_MUTED)

    private fun setUploadState(upload: CaptureHealthState.Upload, successAt: Long? = null) {
        updateOwned { it.copy(
            upload = upload,
            uploadRetryAttempt = 0,
            uploadRetryMaxAttempts = 0,
            uploadRetryAtMillis = null,
            uploadFailureCode = null,
            lastSuccessfulUploadAtMillis = successAt ?: it.lastSuccessfulUploadAtMillis,
            pairingRenewalRequired = upload == CaptureHealthState.Upload.PAUSED_CAPTURE_CREDENTIAL,
        ) }
    }

    fun uploadReady() = setUploadState(CaptureHealthState.Upload.READY)

    fun uploadSucceeded(atMillis: Long) = setUploadState(CaptureHealthState.Upload.READY, atMillis)

    fun uploadPausedForCredential() = setUploadState(CaptureHealthState.Upload.PAUSED_CAPTURE_CREDENTIAL)

    fun uploadScheduled() = setUploadState(CaptureHealthState.Upload.SCHEDULED)

    fun uploadRetryPending(retry: CaptureUploadRetry) {
        updateOwned { it.copy(
            upload = CaptureHealthState.Upload.RETRY_PENDING,
            uploadRetryAttempt = retry.attempt.coerceAtLeast(1),
            uploadRetryMaxAttempts = retry.maxAttempts.coerceAtLeast(retry.attempt),
            uploadRetryAtMillis = retry.nextRetryAtMillis,
            uploadFailureCode = retry.code,
        ) }
    }

    fun uploadRetryExhausted(attempt: Int, maxAttempts: Int) {
        updateOwned { it.copy(
            upload = CaptureHealthState.Upload.RETRY_EXHAUSTED,
            uploadRetryAttempt = attempt.coerceAtLeast(1),
            uploadRetryMaxAttempts = maxAttempts.coerceAtLeast(attempt),
            uploadRetryAtMillis = null,
            uploadFailureCode = "work_manager_unavailable",
        ) }
    }

    fun uploadSchedulingFailed(code: String = "upload_scheduler_unavailable") {
        updateOwned { it.copy(uploadFailureCode = code) }
    }

    fun cacheSnapshotRecorded(snapshotAtMillis: Long, expected: SessionBinding? = workBinding.get()) {
        updateOwned(expected) { it.copy(lastCacheSnapshotAtMillis = snapshotAtMillis) }
    }

    internal fun isListenerEnabled(context: Context, serviceClass: Class<*>): Boolean {
        val configured = Settings.Secure.getString(
            context.contentResolver,
            "enabled_notification_listeners",
        ).orEmpty()
        val expected = ComponentName(context, serviceClass)
        return configured.split(':')
            .mapNotNull { ComponentName.unflattenFromString(it) }
            .any { it == expected }
    }

    private fun CaptureHealthState.withIntakeState(): CaptureHealthState = copy(
        intake = when {
            storage == CaptureHealthState.Storage.FAILED -> CaptureHealthState.Intake.STORAGE_UNAVAILABLE
            !listenerConnected -> CaptureHealthState.Intake.WAITING_FOR_LISTENER
            storedIntakeCount >= pendingLimit -> CaptureHealthState.Intake.PAUSED_PENDING_CAP
            else -> CaptureHealthState.Intake.ACTIVE
        },
    )
}

object CaptureIntakeLimits {
    /** The cap applies to unacknowledged queued identities and unresolved review/evidence identities. */
    const val MAX_STORED_INTAKE_ITEMS = 5_000
    const val MAX_PENDING_EVENTS = MAX_STORED_INTAKE_ITEMS
    const val MAX_BATCH_EVENTS = 50
    const val MAX_BATCH_BYTES = 128 * 1024
    const val ACKNOWLEDGED_EVIDENCE_RETENTION_MILLIS = 24L * 60L * 60L * 1_000L
    const val UNRESOLVED_DIAGNOSTIC_RETENTION_MILLIS = 7L * 24L * 60L * 60L * 1_000L
    const val REPLAY_METADATA_RETENTION_MILLIS = 90L * 24L * 60L * 60L * 1_000L
}
