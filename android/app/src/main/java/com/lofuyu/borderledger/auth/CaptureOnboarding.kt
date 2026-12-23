package com.lofuyu.borderledger.auth

import com.lofuyu.borderledger.api.CaptureApi
import com.lofuyu.borderledger.capture.AndroidNotificationSnapshot
import com.lofuyu.borderledger.capture.verifies
import com.lofuyu.borderledger.capture.SourceProfile
import com.lofuyu.borderledger.api.CaptureApiHealth
import com.lofuyu.borderledger.api.CaptureInstrumentHint
import com.lofuyu.borderledger.api.CapturePairingRequest
import com.lofuyu.borderledger.api.CaptureScopeConsent
import com.lofuyu.borderledger.api.TransportFailure
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.time.Instant
import kotlinx.coroutines.withContext
import com.lofuyu.borderledger.api.RevocationIntent
import com.lofuyu.borderledger.api.RevocationGrantType

enum class NotificationAccessState {
    Unknown,
    Missing,
    Granted,
}

enum class AppNotificationPermissionState {
    Unknown,
    Blocked,
    Granted,
}

enum class SourceTestResult {
    NotRun,
    Awaiting,
    SyntheticOnly,
    Passed,
    Failed,
    Unsupported,
    Unavailable,
}

enum class CaptureHealth {
    OwnerSessionRequired,
    SourceSelectionRequired,
    NotificationAccessRequired,
    SourceTestRequired,
    ConsentRequired,
    Issuing,
    Ready,
    ImportOnly,
    Paused,
    NeedsRenewal,
    SignInAgain,
    ApiUnavailable,
    Error,
}

data class CaptureSourceProfile(
    val sourceProfileId: String,
    val displayName: String,
    val accountId: String,
    val instrumentLabel: String,
    val currencies: List<String>,
    val instrumentHint: CaptureInstrumentHint? = null,
)

/** Evidence supplied by an actual listener/source-test event, not a UI assertion. */
data class SourceTestEvidence(
    val sourceProfileId: String,
    val accountId: String,
    val currency: String,
    val notificationId: String,
    val observedAt: Instant,
)

data class CaptureOnboardingState(
    val profiles: List<CaptureSourceProfile> = emptyList(),
    val selected: CaptureScopeConsent? = null,
    val selectedInstrumentLabel: String? = null,
    val notificationAccess: NotificationAccessState = NotificationAccessState.Unknown,
    val appNotificationPermission: AppNotificationPermissionState = AppNotificationPermissionState.Unknown,
    val sourceTest: SourceTestResult = SourceTestResult.NotRun,
    val consentRecorded: Boolean = false,
    val health: CaptureHealth = CaptureHealth.OwnerSessionRequired,
    val apiHealth: CaptureApiHealth = CaptureApiHealth.OwnerSessionRequired,
    val credentialExpiresAt: String? = null,
    val sourceConfigRevision: Int? = null,
    val sourceSetupStatus: CaptureSourceSetupStatus = CaptureSourceSetupStatus.Unavailable,
    val sourceSetupMessage: String = CAPTURE_SOURCE_SETUP_UNAVAILABLE_MESSAGE,
)

/**
 * First-run capture policy. The owner state is read from the real session
 * manager, while capture issue/health calls cross the injected capture API
 * boundary. Login alone cannot issue a capture credential.
 */
class CaptureOnboardingCoordinator(
    private val ownerSession: OwnerSessionStateProvider,
    private val captureApi: CaptureApi,
    private val credentials: CaptureCredentialProvider = VolatileCaptureCredentialProvider(),
    private val profileRepository: CaptureProfileRepository? = null,
    private val deviceName: String = "Border Ledger Android",
    private val retainRevocation: suspend (RevocationIntent) -> Unit = { throw IllegalStateException("Revocation storage is required") },
) {
    private val _state = MutableStateFlow(CaptureOnboardingState())
    val state: StateFlow<CaptureOnboardingState> = _state.asStateFlow()

    private var currentBinding: SessionBinding? = ownerSession.binding()
    fun syncOwnerSessionState() {
        val binding = ownerSession.binding()
        if (binding != currentBinding) { _state.value = CaptureOnboardingState(); currentBinding = binding }
        val signedIn = binding != null
        _state.value = if (signedIn) {
            _state.value.recalculate()
        } else {
            _state.value.copy(
                profiles = emptyList(),
                selected = null,
                selectedInstrumentLabel = null,
                apiHealth = CaptureApiHealth.OwnerSessionRequired,
                consentRecorded = false,
                credentialExpiresAt = null,
                sourceConfigRevision = null,
                sourceSetupStatus = CaptureSourceSetupStatus.Unavailable,
                sourceSetupMessage = CAPTURE_SOURCE_SETUP_UNAVAILABLE_MESSAGE,
            ).recalculate()
        }
    }

    suspend fun refreshApiHealth() {
        syncOwnerSessionState()
        if (ownerSession.state.value !is OwnerSessionState.SignedIn) return
        val binding = ownerSession.binding() ?: return
        refreshSourceProfiles()
        if (ownerSession.binding() != binding) return
        _state.value = _state.value.copy(apiHealth = CaptureApiHealth.Checking).recalculate()
        val health = try {
            captureApi.health()
        } catch (_: TransportFailure.Offline) {
            CaptureApiHealth.Offline
        } catch (_: TransportFailure) {
            CaptureApiHealth.Unavailable
        } catch (_: Exception) {
            CaptureApiHealth.Unavailable
        }
        if (ownerSession.binding() == binding) _state.value = _state.value.copy(apiHealth = health).recalculate()
    }

    suspend fun refreshSourceProfiles() {
        syncOwnerSessionState()
        val repository = profileRepository ?: return
        if (ownerSession.state.value !is OwnerSessionState.SignedIn) return
        val binding = ownerSession.binding() ?: return
        val result = loadProfiles(repository, binding)
        if (ownerSession.binding() != binding) return
        val available = (result as? CaptureProfileLoadResult.Available)?.takeIf { it.profiles.isNotEmpty() }
        val profiles = available?.profiles.orEmpty()
        if (available != null && sameProfiles(available)) return
        setProfiles(profiles)
        _state.value = _state.value.copy(
            sourceConfigRevision = available?.revision,
            sourceSetupMessage = (result as? CaptureProfileLoadResult.Unavailable)?.message ?: _state.value.sourceSetupMessage,
        )
    }

    private fun sameProfiles(available: CaptureProfileLoadResult.Available): Boolean {
        val previous = _state.value
        return previous.profiles == available.profiles && previous.sourceConfigRevision == available.revision
    }

    private suspend fun loadProfiles(repository: CaptureProfileRepository, binding: SessionBinding): CaptureProfileLoadResult = try {
        withContext(OwnerWork(binding)) { repository.load() }
    } catch (_: Exception) {
        CaptureProfileLoadResult.Unavailable(CaptureProfileUnavailableReason.DeviceMappingUnavailable)
    }

    fun setProfiles(profiles: List<CaptureSourceProfile>) {
        _state.value = _state.value.copy(
            profiles = profiles,
            sourceTest = SourceTestResult.NotRun,
            selected = null,
            selectedInstrumentLabel = null,
            consentRecorded = false,
            credentialExpiresAt = null,
            sourceConfigRevision = null,
            sourceSetupStatus = if (profiles.isEmpty()) CaptureSourceSetupStatus.Unavailable else CaptureSourceSetupStatus.Available,
            sourceSetupMessage = if (profiles.isEmpty()) CAPTURE_SOURCE_SETUP_UNAVAILABLE_MESSAGE else "",
        ).recalculate()
    }

    fun select(profile: CaptureSourceProfile, currency: String) {
        require(profile in _state.value.profiles) { "The source profile was not offered by the server." }
        require(currency in profile.currencies) { "The currency was not offered by the source profile." }
        _state.value = _state.value.copy(
            selected = CaptureScopeConsent(profile.sourceProfileId, profile.accountId, currency, profile.instrumentHint),
            selectedInstrumentLabel = profile.instrumentLabel,
            credentialExpiresAt = null,
            sourceTest = SourceTestResult.NotRun,
            consentRecorded = false,
        ).recalculate()
    }

    fun setNotificationAccess(value: NotificationAccessState) {
        val next = _state.value.copy(notificationAccess = value)
        _state.value = if (value == NotificationAccessState.Granted) next.recalculate()
        else next.copy(sourceTest = SourceTestResult.NotRun, consentRecorded = false).recalculate()
    }

    fun setAppNotificationPermission(value: AppNotificationPermissionState) {
        _state.value = _state.value.copy(appNotificationPermission = value)
    }

    fun recordSyntheticSelfTest() {
        _state.value = _state.value.copy(
            sourceTest = SourceTestResult.SyntheticOnly,
            consentRecorded = false,
        ).recalculate()
    }

    private fun CaptureOnboardingState.canTest() = selected != null && notificationAccess == NotificationAccessState.Granted

    @Volatile private var testStartedAt = Long.MAX_VALUE

    /** Requests a real observation; only a listener-supplied evidence event can produce Passed. */
    fun requestSourceTest() {
        val current = _state.value.recalculate()
        if (owner() == null || !current.canTest()) {
            _state.value = current
            return
        }
        val result = when (current.apiHealth) {
            CaptureApiHealth.Offline, CaptureApiHealth.Unavailable -> SourceTestResult.Unavailable
            else -> SourceTestResult.Awaiting
        }
        testStartedAt = System.currentTimeMillis()
        _state.value = current.copy(sourceTest = result, consentRecorded = false).recalculate()
    }

    internal fun owner() = ownerSession.binding()

    internal fun observeNotification(snapshot: AndroidNotificationSnapshot, profile: SourceProfile) {
        val current = _state.value
        val selected = current.selected ?: return
        if (current.sourceTest != SourceTestResult.Awaiting || currentBinding != owner()) return
        if (!snapshot.verifies(profile, selected, testStartedAt)) return
        if (currentBinding == owner()) {
            _state.compareAndSet(current, current.copy(sourceTest = SourceTestResult.Passed, consentRecorded = false).recalculate())
        }
    }

    /** Accepts only evidence tied to the currently selected source/account/currency scope. */
    fun observeSourceTest(evidence: SourceTestEvidence) {
        val selected = _state.value.selected
        val matches = selected != null &&
            selected.sourceProfileId == evidence.sourceProfileId &&
            selected.accountId == evidence.accountId &&
            selected.currency == evidence.currency &&
            evidence.notificationId.isNotBlank()
        _state.value = _state.value.copy(
            sourceTest = if (matches) SourceTestResult.Passed else SourceTestResult.Failed,
            consentRecorded = false,
        ).recalculate()
    }

    suspend fun authorizeCapture(consent: Boolean) {
        syncOwnerSessionState()
        val binding = ownerSession.binding() ?: return
        var current = _state.value.recalculate()
        if (current.profiles.isEmpty()) {
            _state.value = current.copy(health = CaptureHealth.ImportOnly, consentRecorded = false)
            return
        }
        if (current.selected == null) {
            _state.value = current.copy(health = CaptureHealth.SourceSelectionRequired)
            return
        }
        if (current.notificationAccess != NotificationAccessState.Granted) {
            _state.value = current.copy(health = CaptureHealth.NotificationAccessRequired)
            return
        }
        if (current.sourceTest != SourceTestResult.Passed) {
            _state.value = current.copy(health = CaptureHealth.SourceTestRequired)
            return
        }
        if (!consent) {
            _state.value = current.copy(health = CaptureHealth.ConsentRequired, consentRecorded = false)
            return
        }
        current = current.copy(health = CaptureHealth.Issuing, consentRecorded = true)
        _state.value = current
        completeAuthorization(binding, current)
    }

    private suspend fun completeAuthorization(binding: SessionBinding, current: CaptureOnboardingState) {
        val next = try {
            val expiresAt = issueBoundCredential(binding, current) ?: return
            val apiHealth = runCatching { captureApi.health() }.getOrDefault(CaptureApiHealth.Unavailable)
            current.copy(
                health = CaptureHealth.Ready,
                apiHealth = apiHealth,
                credentialExpiresAt = expiresAt,
            ).recalculate()
        } catch (_: TransportFailure.Offline) {
            current.copy(health = CaptureHealth.ApiUnavailable, apiHealth = CaptureApiHealth.Offline, consentRecorded = false)
        } catch (_: TransportFailure.Unauthorized) {
            // The server refuses a removed phone until the owner signs in again.
            current.copy(health = CaptureHealth.SignInAgain, apiHealth = CaptureApiHealth.OwnerSessionRequired, consentRecorded = false)
        } catch (_: TransportFailure) {
            current.copy(health = CaptureHealth.ApiUnavailable, apiHealth = CaptureApiHealth.Unavailable, consentRecorded = false)
        } catch (_: Exception) {
            current.copy(health = CaptureHealth.Error, consentRecorded = false)
        }
        if (canFinish(binding, current)) _state.value = next.copy(appNotificationPermission = _state.value.appNotificationPermission)
    }

    private fun canFinish(binding: SessionBinding, issued: CaptureOnboardingState): Boolean {
        val active = _state.value
        return ownerSession.binding() == binding && active.selected == issued.selected &&
            active.sourceConfigRevision == issued.sourceConfigRevision && active.consentRecorded &&
            active.notificationAccess == NotificationAccessState.Granted && active.sourceTest == SourceTestResult.Passed
    }

    private suspend fun issueBoundCredential(binding: SessionBinding, current: CaptureOnboardingState): String? {
        val retired = ownerSession.commitIfCurrent(binding) {
            credentials.current()?.let { previous ->
                retainRevocation(RevocationIntent(RevocationGrantType.CaptureCredential, previous.generation, previous.revocationCapability, Instant.now().toString()))
                credentials.clear()
            }
        }
        if (!retired || !canFinish(binding, current)) return null
        val grant = withContext(OwnerWork(binding)) { captureApi.issueCaptureCredential(
            CapturePairingRequest(
                deviceName = deviceName,
                sourceScopes = listOf(requireNotNull(current.selected)),
                explicitConsent = true,
                expectedRevision = current.sourceConfigRevision ?: 0,
            ),
        ) }
        if (!canFinish(binding, current) || grant.identity != binding.identity) {
            retainRevocation(RevocationIntent(RevocationGrantType.CaptureCredential, grant.generation, grant.revocationCapability, Instant.now().toString()))
            return null
        }
        val committed = ownerSession.commitIfCurrent(binding) { credentials.save(
            CaptureCredentialRecord(
                credential = grant.credential,
                deviceId = grant.deviceId,
                generation = grant.generation,
                expiresAt = grant.expiresAt,
                revocationCapability = grant.revocationCapability,
                identity = grant.identity,
                sessionEpoch = binding.epoch,
            ),
        )
        }
        if (!committed) {
            retainRevocation(RevocationIntent(RevocationGrantType.CaptureCredential, grant.generation, grant.revocationCapability, Instant.now().toString()))
            return null
        }
        return grant.expiresAt
    }

    fun pause() {
        _state.value = _state.value.copy(health = CaptureHealth.Paused)
    }

    fun resume() {
        _state.value = _state.value.recalculate()
    }

    private fun CaptureOnboardingState.recalculate(): CaptureOnboardingState {
        val ownerSignedIn = ownerSession.state.value is OwnerSessionState.SignedIn
        val health = when {
            !ownerSignedIn -> CaptureHealth.OwnerSessionRequired
            profiles.isEmpty() -> CaptureHealth.ImportOnly
            selected == null -> CaptureHealth.SourceSelectionRequired
            notificationAccess != NotificationAccessState.Granted -> CaptureHealth.NotificationAccessRequired
            sourceTest != SourceTestResult.Passed -> if (sourceTest == SourceTestResult.Unsupported) CaptureHealth.ImportOnly else CaptureHealth.SourceTestRequired
            apiHealth == CaptureApiHealth.Revoked -> CaptureHealth.NeedsRenewal
            !consentRecorded -> CaptureHealth.ConsentRequired
            apiHealth == CaptureApiHealth.Offline || apiHealth == CaptureApiHealth.Unavailable -> CaptureHealth.ApiUnavailable
            else -> CaptureHealth.Ready
        }
        return copy(health = health)
    }
}

private class VolatileCaptureCredentialProvider : CaptureCredentialProvider {
    private var value: CaptureCredentialRecord? = null
    override suspend fun current() = value
    override suspend fun save(value: CaptureCredentialRecord) { this.value = value }
    override suspend fun clear() { value = null }
}
