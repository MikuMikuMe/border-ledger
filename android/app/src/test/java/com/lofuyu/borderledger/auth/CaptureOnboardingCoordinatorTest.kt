package com.lofuyu.borderledger.auth

import com.lofuyu.borderledger.api.CaptureCredentialGrant
import com.lofuyu.borderledger.api.CaptureApi
import com.lofuyu.borderledger.api.CaptureApiHealth
import com.lofuyu.borderledger.api.CaptureInstrumentHint
import com.lofuyu.borderledger.api.CapturePairingRequest
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.flow.MutableStateFlow
import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.Instant

class CaptureOnboardingCoordinatorTest {
    @Test
    fun changingSelectedScopeRequiresNewMatchingListenerEvidenceBeforeAuthorization() = runTest {
        val client=FakeCaptureApi()
        val owner=TestOwnerStateProvider(OwnerSessionState.SignedIn("2099-01-01T00:00:00Z",emptyList(),null, binding = com.lofuyu.borderledger.auth.SessionBinding(com.lofuyu.borderledger.auth.LedgerIdentity("owner", "personal"), "test-session")))
        val coordinator=CaptureOnboardingCoordinator(owner,client)
        coordinator.setProfiles(listOf(profile))
        coordinator.select(profile,"CAD")
        coordinator.setNotificationAccess(NotificationAccessState.Granted)
        coordinator.observeSourceTest(evidence())
        assertEquals(SourceTestResult.Passed,coordinator.state.value.sourceTest)
        coordinator.select(profile,"CNY")
        coordinator.authorizeCapture(consent=true)
        assertEquals(SourceTestResult.NotRun,coordinator.state.value.sourceTest)
        assertEquals(0,client.issueCalls)
        coordinator.observeSourceTest(evidence().copy(currency="CNY"))
        coordinator.authorizeCapture(consent=true)
        assertEquals(1,client.issueCalls)
        assertEquals("CNY",client.lastRequest?.sourceScopes?.single()?.currency)
    }
    private val profile = CaptureSourceProfile(
        sourceProfileId = "synthetic-source",
        displayName = "Approved source profile",
        accountId = "synthetic-account",
        instrumentLabel = "Selected instrument",
        currencies = listOf("CAD", "CNY"),
    )

    private val hintedProfile = profile.copy(
        instrumentLabel = "card_suffix: 1234",
        instrumentHint = CaptureInstrumentHint("card_suffix", "1234"),
    )

    @Test
    fun loginDoesNotSilentlyAuthorizeCaptureAndSyntheticTestCannotMarkReady() = runTest {
        val client = FakeCaptureApi()
        val owner = TestOwnerStateProvider(OwnerSessionState.SignedIn("2099-01-01T00:00:00Z", emptyList(), null, binding = com.lofuyu.borderledger.auth.SessionBinding(com.lofuyu.borderledger.auth.LedgerIdentity("owner", "personal"), "test-session")))
        val coordinator = CaptureOnboardingCoordinator(owner, client)
        coordinator.setProfiles(listOf(profile))
        coordinator.select(profile, "CAD")
        coordinator.setNotificationAccess(NotificationAccessState.Granted)
        coordinator.setAppNotificationPermission(AppNotificationPermissionState.Blocked)
        coordinator.recordSyntheticSelfTest()

        assertEquals(CaptureHealth.SourceTestRequired, coordinator.state.value.health)
        assertEquals(SourceTestResult.SyntheticOnly, coordinator.state.value.sourceTest)
        assertEquals(0, client.issueCalls)
    }

    @Test
    fun signedOutOwnerStateBlocksCaptureAuthorization() = runTest {
        val client = FakeCaptureApi()
        val owner = TestOwnerStateProvider(OwnerSessionState.SignedOut())
        val coordinator = CaptureOnboardingCoordinator(owner, client)
        coordinator.setProfiles(listOf(profile))
        coordinator.select(profile, "CAD")
        coordinator.setNotificationAccess(NotificationAccessState.Granted)
        coordinator.setAppNotificationPermission(AppNotificationPermissionState.Blocked)
        coordinator.observeSourceTest(evidence())

        coordinator.authorizeCapture(consent = true)

        assertEquals(CaptureHealth.OwnerSessionRequired, coordinator.state.value.health)
        assertEquals(0, client.issueCalls)
    }

    @Test
    fun sourceTestStaysAwaitingUntilObservedEvidence() = runTest {
        val client = FakeCaptureApi()
        val owner = TestOwnerStateProvider(OwnerSessionState.SignedIn("2099-01-01T00:00:00Z", emptyList(), null, binding = com.lofuyu.borderledger.auth.SessionBinding(com.lofuyu.borderledger.auth.LedgerIdentity("owner", "personal"), "test-session")))
        val coordinator = CaptureOnboardingCoordinator(owner, client)
        coordinator.setProfiles(listOf(profile))
        coordinator.select(profile, "CAD")
        coordinator.setNotificationAccess(NotificationAccessState.Granted)

        coordinator.requestSourceTest()
        assertEquals(SourceTestResult.Awaiting, coordinator.state.value.sourceTest)
        assertEquals(CaptureHealth.SourceTestRequired, coordinator.state.value.health)
        coordinator.authorizeCapture(consent = true)
        assertEquals(0, client.issueCalls)

        coordinator.observeSourceTest(evidence())
        assertEquals(SourceTestResult.Passed, coordinator.state.value.sourceTest)
    }

    @Test
    fun emptyProfileSetIsImportOnlyAndCannotIssueCaptureCredential() = runTest {
        val client = FakeCaptureApi()
        val owner = TestOwnerStateProvider(OwnerSessionState.SignedIn("2099-01-01T00:00:00Z", emptyList(), null, binding = com.lofuyu.borderledger.auth.SessionBinding(com.lofuyu.borderledger.auth.LedgerIdentity("owner", "personal"), "test-session")))
        val coordinator = CaptureOnboardingCoordinator(owner, client)

        coordinator.setProfiles(emptyList())
        coordinator.setNotificationAccess(NotificationAccessState.Granted)
        coordinator.authorizeCapture(consent = true)

        assertEquals(CaptureHealth.ImportOnly, coordinator.state.value.health)
        assertEquals(CAPTURE_SOURCE_SETUP_UNAVAILABLE_MESSAGE, coordinator.state.value.sourceSetupMessage)
        assertEquals(0, client.issueCalls)
    }

    @Test
    fun ownerMappingRevisionIsForwardedToTheRealCaptureCoordinator() = runTest {
        val client = FakeCaptureApi()
        val coordinator = authorizeProfile(client, profile, revision = 7)

        assertEquals(7, coordinator.state.value.sourceConfigRevision)
        assertEquals(7, client.lastRequest?.expectedRevision)
    }

    @Test
    fun selectedInstrumentHintIsForwardedWithOwnerMappingRevision() = runTest {
        val client = FakeCaptureApi()
        authorizeProfile(client, hintedProfile, revision = 11)

        assertEquals(CaptureInstrumentHint("card_suffix", "1234"), client.lastRequest?.sourceScopes?.single()?.instrumentHint)
        assertEquals(11, client.lastRequest?.expectedRevision)
    }

    @Test
    fun emptyAvailableProfileResultStillRemainsImportOnly() = runTest {
        val owner = TestOwnerStateProvider(OwnerSessionState.SignedIn("2099-01-01T00:00:00Z", emptyList(), null, binding = com.lofuyu.borderledger.auth.SessionBinding(com.lofuyu.borderledger.auth.LedgerIdentity("owner", "personal"), "test-session")))
        val coordinator = CaptureOnboardingCoordinator(
            ownerSession = owner,
            captureApi = FakeCaptureApi(),
            profileRepository = object : CaptureProfileRepository {
                override suspend fun load() = CaptureProfileLoadResult.Available(emptyList(), revision = 9)
            },
        )

        coordinator.refreshSourceProfiles()

        assertEquals(CaptureHealth.ImportOnly, coordinator.state.value.health)
        assertEquals(CaptureSourceSetupStatus.Unavailable, coordinator.state.value.sourceSetupStatus)
        assertEquals(null, coordinator.state.value.sourceConfigRevision)
    }

    @Test
    fun explicitConsentAndRealSourceTestAreRequiredBeforeCredentialIssuance() = runTest {
        val client = FakeCaptureApi()
        val owner = TestOwnerStateProvider(OwnerSessionState.SignedIn("2099-01-01T00:00:00Z", emptyList(), null, binding = com.lofuyu.borderledger.auth.SessionBinding(com.lofuyu.borderledger.auth.LedgerIdentity("owner", "personal"), "test-session")))
        val coordinator = CaptureOnboardingCoordinator(owner, client)
        coordinator.setProfiles(listOf(profile))
        coordinator.select(profile, "CAD")
        coordinator.setNotificationAccess(NotificationAccessState.Granted)
        coordinator.observeSourceTest(evidence())

        coordinator.authorizeCapture(consent = false)
        assertEquals(CaptureHealth.ConsentRequired, coordinator.state.value.health)
        assertEquals(0, client.issueCalls)

        coordinator.authorizeCapture(consent = true)
        assertEquals(CaptureHealth.Ready, coordinator.state.value.health)
        assertEquals(1, client.issueCalls)
        assertEquals(CaptureApiHealth.Ready, coordinator.state.value.apiHealth)
        assertEquals(AppNotificationPermissionState.Unknown, coordinator.state.value.appNotificationPermission)
        assertEquals(true, client.lastRequest?.explicitConsent)
        assertEquals(listOf(com.lofuyu.borderledger.api.CaptureScopeConsent("synthetic-source", "synthetic-account", "CAD")), client.lastRequest?.sourceScopes)
    }

    @Test
    fun rejectedPermissionIsRenewedOnlyAfterANewTestAndConsent() = runTest {
        val client = FakeCaptureApi().apply { health = CaptureApiHealth.Revoked }
        val coordinator = renewing(client)
        coordinator.authorizeCapture(consent = true)
        assertEquals(0, client.issueCalls)
        coordinator.requestSourceTest()
        assertEquals(SourceTestResult.Awaiting, coordinator.state.value.sourceTest)
        coordinator.observeSourceTest(evidence())
        assertEquals(CaptureHealth.NeedsRenewal, coordinator.state.value.health)
        client.health = CaptureApiHealth.Ready
        coordinator.authorizeCapture(consent = true)
        assertEquals(1, client.issueCalls)
        assertEquals(CaptureHealth.Ready, coordinator.state.value.health)
    }

    @Test
    fun removedPhoneMustSignInAgainAndReceivesNoPermission() = runTest {
        val client = FakeCaptureApi().apply {
            health = CaptureApiHealth.Revoked
            duringIssue = { throw com.lofuyu.borderledger.api.TransportFailure.Unauthorized }
        }
        val owner = com.lofuyu.borderledger.IdentityFixture().apply { credential = null }
        val coordinator = renewing(client, owner.credentials)
        coordinator.observeSourceTest(evidence())
        coordinator.authorizeCapture(consent = true)
        assertEquals(CaptureHealth.SignInAgain, coordinator.state.value.health)
        assertEquals(false, coordinator.state.value.consentRecorded)
        assertEquals(null, owner.credential)
    }

    private suspend fun renewing(client: FakeCaptureApi, credentials: CaptureCredentialProvider = com.lofuyu.borderledger.IdentityFixture().apply { credential = null }.credentials): CaptureOnboardingCoordinator {
        val binding = SessionBinding(LedgerIdentity("owner", "personal"), "test-session")
        val owner = TestOwnerStateProvider(OwnerSessionState.SignedIn("2099-01-01T00:00:00Z", emptyList(), null, binding = binding))
        return CaptureOnboardingCoordinator(owner, client, credentials).apply {
            setProfiles(listOf(profile))
            select(profile, "CAD")
            setNotificationAccess(NotificationAccessState.Granted)
            refreshApiHealth()
        }
    }

    @Test
    fun refreshRetainsAnUnchangedBoundSourceWithoutReauthorizingIt() = runTest {
        val client = FakeCaptureApi()
        val coordinator = authorizeProfile(client, hintedProfile, 7)
        coordinator.setAppNotificationPermission(AppNotificationPermissionState.Blocked)
        coordinator.refreshApiHealth()
        assertEquals("synthetic-account", coordinator.state.value.selected?.accountId)
        assertEquals("CAD", coordinator.state.value.selected?.currency)
        assertEquals(CaptureHealth.Ready, coordinator.state.value.health)
        assertEquals(1, client.issueCalls)
    }

    @Test
    fun revokedListenerInvalidatesEvidenceUntilAnotherSourceTest() = runTest {
        val client = FakeCaptureApi()
        val coordinator = authorizeProfile(client, profile, 7)
        coordinator.setNotificationAccess(NotificationAccessState.Missing)
        coordinator.setNotificationAccess(NotificationAccessState.Granted)
        coordinator.authorizeCapture(true)
        assertEquals(1, client.issueCalls)
        assertEquals(SourceTestResult.NotRun, coordinator.state.value.sourceTest)
        assertEquals(CaptureHealth.SourceTestRequired, coordinator.state.value.health)
    }

    @Test
    fun revokingAccessDuringPairingDiscardsTheResponse() = runTest {
        val binding = SessionBinding(LedgerIdentity("owner", "personal"), "test-session")
        val owner = TestOwnerStateProvider(OwnerSessionState.SignedIn("2099-01-01T00:00:00Z", emptyList(), null, binding = binding))
        val client = FakeCaptureApi()
        val retired = mutableListOf<Any>()
        val coordinator = CaptureOnboardingCoordinator(owner, client, retainRevocation = { retired.add(it) })
        coordinator.setProfiles(listOf(profile))
        coordinator.select(profile, "CAD")
        coordinator.setNotificationAccess(NotificationAccessState.Granted)
        coordinator.observeSourceTest(evidence())
        client.duringIssue = { coordinator.setNotificationAccess(NotificationAccessState.Missing) }
        coordinator.authorizeCapture(true)
        assertEquals(CaptureHealth.NotificationAccessRequired, coordinator.state.value.health)
        assertEquals(1, retired.size)
        assertEquals(null, coordinator.state.value.credentialExpiresAt)
    }

    @Test
    fun onlyNewMatchingVerifiedWeChatEvidenceCanEnablePairing() = runTest {
        val binding = SessionBinding(LedgerIdentity("owner", "personal"), "test-session")
        val owner = TestOwnerStateProvider(OwnerSessionState.SignedIn("2099-01-01T00:00:00Z", emptyList(), null, binding = binding))
        val client = FakeCaptureApi()
        val coordinator = CaptureOnboardingCoordinator(owner, client)
        val source = com.lofuyu.borderledger.capture.SyntheticNotificationFixtures.bocProfile()
        val offered = hintedProfile.copy(sourceProfileId = source.sourceProfileId)
        coordinator.setProfiles(listOf(offered))
        coordinator.select(offered, "CAD")
        coordinator.setNotificationAccess(NotificationAccessState.Granted)
        coordinator.requestSourceTest()
        val now = System.currentTimeMillis()
        val snapshot = com.lofuyu.borderledger.capture.SyntheticNotificationFixtures.snapshot(postTime = now, capturedAt = now)
        coordinator.observeNotification(snapshot.copy(isPrivateConversation = null), source)
        coordinator.observeNotification(snapshot.copy(origin = com.lofuyu.borderledger.capture.ObservationOrigin.ACTIVE_RECOVERY), source)
        coordinator.observeNotification(snapshot.copy(notificationPostedAtMillis = now - 60_000), source)
        coordinator.observeNotification(snapshot, source.copy(approved = false))
        assertEquals(SourceTestResult.Awaiting, coordinator.state.value.sourceTest)
        coordinator.observeNotification(snapshot, source)
        assertEquals(SourceTestResult.Passed, coordinator.state.value.sourceTest)
        assertEquals(0, client.issueCalls)
        coordinator.authorizeCapture(true)
        assertEquals("synthetic-account", client.lastRequest?.sourceScopes?.single()?.accountId)
        assertEquals("CAD", client.lastRequest?.sourceScopes?.single()?.currency)
    }

    private suspend fun authorizeProfile(client: FakeCaptureApi, profile: CaptureSourceProfile, revision: Int): CaptureOnboardingCoordinator {
        val owner = TestOwnerStateProvider(OwnerSessionState.SignedIn("2099-01-01T00:00:00Z", emptyList(), null, binding = com.lofuyu.borderledger.auth.SessionBinding(com.lofuyu.borderledger.auth.LedgerIdentity("owner", "personal"), "test-session")))
        val repository = object : CaptureProfileRepository {
            override suspend fun load() = CaptureProfileLoadResult.Available(listOf(profile), revision = revision)
        }
        val coordinator = CaptureOnboardingCoordinator(owner, client, profileRepository = repository)

        coordinator.refreshSourceProfiles()
        coordinator.select(profile, "CAD")
        coordinator.setNotificationAccess(NotificationAccessState.Granted)
        coordinator.observeSourceTest(evidence())
        coordinator.authorizeCapture(consent = true)

        return coordinator
    }

    private fun evidence() = SourceTestEvidence(
        sourceProfileId = profile.sourceProfileId,
        accountId = profile.accountId,
        currency = "CAD",
        notificationId = "synthetic-observation",
        observedAt = Instant.parse("2026-10-13T12:00:00Z"),
    )
}

private class TestOwnerStateProvider(initial: OwnerSessionState) : OwnerSessionStateProvider {
    override val state = MutableStateFlow(initial)
}

private class FakeCaptureApi : CaptureApi {
    var duringIssue: () -> Unit = {}
    var issueCalls = 0
    var lastRequest: CapturePairingRequest? = null

    var health = CaptureApiHealth.Ready
    override suspend fun health() = health

    override suspend fun issueCaptureCredential(input: CapturePairingRequest): CaptureCredentialGrant {
        issueCalls++
        duringIssue()
        lastRequest = input
        return CaptureCredentialGrant(
            credential = "synthetic-capture",
            deviceId = "synthetic-device",
            generation = 1,
            expiresAt = "2099-01-01T00:00:00Z",
            revocationCapability = "synthetic-revocation",
        identity = com.lofuyu.borderledger.auth.LedgerIdentity("owner", "personal"))
    }
}
