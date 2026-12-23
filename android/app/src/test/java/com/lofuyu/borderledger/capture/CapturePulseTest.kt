package com.lofuyu.borderledger.capture

import com.lofuyu.borderledger.IdentityFixture
import com.lofuyu.borderledger.api.CaptureHttpResponse
import com.lofuyu.borderledger.api.CaptureHttpTransport
import com.lofuyu.borderledger.api.HttpWorkerCaptureUploadClient
import com.lofuyu.borderledger.auth.*
import com.lofuyu.borderledger.local.EncryptedCaptureIntakeStore
import com.lofuyu.borderledger.local.EncryptedRecordStore
import com.lofuyu.borderledger.parser.SourceParserRegistry
import com.lofuyu.borderledger.sync.CaptureUploadCoordinator
import com.lofuyu.borderledger.sync.UploadSyncResult
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.test.runTest
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class CapturePulseTest {
    private val owner = IdentityFixture()
    private val health = CaptureHealthStore(owner = { owner.binding })
    private var listenerGranted = true
    private val boundary = CaptureWorkBoundary(owner.credentials, { owner.binding },
        listenerGranted = { listenerGranted }, workContext = health::context)
    private val store = EncryptedCaptureIntakeStore(CaptureIdentityRecords(MemoryRecords(), boundary))
    private val profiles = MutableSourceProfileRegistry().apply { register(SyntheticNotificationFixtures.bocProfile()) }
    private val intake = BankNotificationIntake(profiles, store, health, SourceParserRegistry::parserFor,
        clock = { 1_791_800_000_000L }, boundary = boundary)
    private val requestStarted = CompletableDeferred<Unit>()
    private val release = CompletableDeferred<Unit>()
    private val uploads = mutableListOf<String>()
    private val origin = "https://capture.example.test"
    private val transport = object : CaptureHttpTransport {
        override suspend fun execute(request: MobileRequest): CaptureHttpResponse {
            assertEquals("POST", request.method)
            assertEquals("$origin/api/mobile/v1/alerts", request.url)
            assertTrue(request.headers["Authorization"] == "Bearer " + owner.credential?.credential)
            val event = JSONObject(requireNotNull(request.body).decodeToString()).getJSONArray("events").getJSONObject(0)
            assertEquals("synthetic-boc-credit-card", event.getString("sourceProfileId"))
            assertEquals("CAD", event.getJSONObject("eventMoney").getString("currency"))
            val id = event.getString("eventId")
            uploads += id
            requestStarted.complete(Unit)
            release.await()
            return CaptureHttpResponse(200, """{"acks":[{"eventId":"$id","status":"accepted"}]}""".encodeToByteArray())
        }
    }
    private val client = HttpWorkerCaptureUploadClient(origin, "sandbox", owner.credentials, transport)
    private val coordinator = CaptureUploadCoordinator(store, client, health, boundary = boundary)

    private suspend fun queueOffline(): String {
        intake.onListenerConnected()
        val result = intake.process(SyntheticNotificationFixtures.snapshot())
        assertEquals(1, health.snapshot(owner.binding).pendingCount)
        assertTrue(uploads.isEmpty())
        return result.queuedEventIds.single()
    }

    @Test fun offlineWeChatQueueReopensAndUploadsOnce() = runTest {
        val event = queueOffline()
        intake.onListenerConnected()
        release.complete(Unit)
        assertEquals(UploadSyncResult.Completed(1), coordinator.sync())
        assertEquals(UploadSyncResult.NoPendingEvents, coordinator.sync())
        assertEquals(listOf(event), uploads)
        assertEquals(0, health.snapshot(owner.binding).pendingCount)
        assertEquals(0, health.snapshot(owner.binding).storedIntakeCount)
    }

    @Test fun listenerLossPausesQueuedWorkUntilAccessReturns() = runTest {
        val id = queueOffline()
        listenerGranted = false
        repeat(2) { assertTrue(coordinator.sync() is UploadSyncResult.PairingRequired) }
        assertTrue(uploads.isEmpty())
        listenerGranted = true
        release.complete(Unit)
        assertEquals(UploadSyncResult.Completed(1), coordinator.sync())
        assertEquals(listOf(id), uploads)
    }

    @Test fun revokedWhilePendingCannotAcknowledgeOrReplayForAnotherOwner() = runTest {
        queueOffline()
        val original = owner.credential
        val uploading = async { coordinator.sync() }
        requestStarted.await()
        owner.credentials.clear()
        release.complete(Unit)
        assertTrue(uploading.await() is UploadSyncResult.PairingRequired)
        val other = IdentityFixture(user = "second")
        owner.binding = other.binding
        owner.credential = other.credential
        assertEquals(UploadSyncResult.NoPendingEvents, coordinator.sync())
        assertEquals(0, health.snapshot(owner.binding).pendingCount)
        assertEquals(1, uploads.size)
        owner.binding = IdentityFixture().binding
        owner.credential = original
        assertEquals(1, boundary.run(-1) { store.pendingCount() })
    }

    @Test fun firstPairingNeedsNoExistingCaptureCredential() = runTest {
        owner.credentials.clear()
        val api = com.lofuyu.borderledger.api.HttpWorkerCaptureApi(origin, "sandbox",
            com.lofuyu.borderledger.ownerCredentials("synthetic-owner"), owner.credentials)
        assertEquals(com.lofuyu.borderledger.api.CaptureApiHealth.NotPaired, api.health())
    }

    @Test fun expiredPairingCanBeSetUpAgain() = runTest {
        owner.credential = owner.credential?.copy(expiresAt = "2026-01-01T00:00:00Z")
        val api = com.lofuyu.borderledger.api.HttpWorkerCaptureApi(origin, "sandbox",
            com.lofuyu.borderledger.ownerCredentials("synthetic-owner"), owner.credentials)
        assertEquals(com.lofuyu.borderledger.api.CaptureApiHealth.NotPaired, api.health())
        assertEquals(null, boundary.capture())
    }

    @Test fun captureGrantCannotReadFinance() = runTest {
        val interceptor = CaptureAuthInterceptor(owner.credentials, ApiEnvironment(origin, "sandbox"))
        val failure = boundary.run<Throwable?>(null) {
            runCatching { interceptor.intercept(MobileRequest("GET", "$origin/api/mobile/v1/ledger")) }.exceptionOrNull()
        }
        assertTrue(failure is CredentialBoundaryException)
        assertTrue(uploads.isEmpty())
    }
}

private class MemoryRecords : EncryptedRecordStore {
    private val values = mutableMapOf<String, ByteArray>()
    override suspend fun read(record: String) = values[record]?.copyOf()
    override suspend fun write(record: String, value: ByteArray) { values[record] = value.copyOf() }
    override suspend fun delete(record: String) { values.remove(record) }
}
