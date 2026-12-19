package com.lofuyu.borderledger.reminder

import com.lofuyu.borderledger.IdentityFixture
import com.lofuyu.borderledger.MainActivity
import com.lofuyu.borderledger.budget.BudgetHttpTransport
import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress
import kotlinx.coroutines.runBlocking
import com.lofuyu.borderledger.auth.*
import com.lofuyu.borderledger.core.SecureRecordPort
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.runTest
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class PrivateReminderTest {
    private val fixture = IdentityFixture()
    private val a = requireNotNull(fixture.binding)
    private val b = SessionBinding(LedgerIdentity("second", "personal"), "other-session")
    private val session = object : OwnerSessionStateProvider {
        override val state = MutableStateFlow<OwnerSessionState>(signedIn(a))
    }
    private fun signedIn(binding: SessionBinding) = OwnerSessionState.SignedIn("2100-01-01", emptyList(), null, binding = binding)
    private var record: ByteArray? = null
    private var beforeSave: suspend () -> Unit = {}
    private val records = object : SecureRecordPort {
        override suspend fun read(record: String) = this@PrivateReminderTest.record
        override suspend fun write(record: String, value: ByteArray) {
            beforeSave()
            this@PrivateReminderTest.record = value
        }
        override suspend fun delete(record: String) { this@PrivateReminderTest.record = null }
    }
    private val work = mutableListOf<Pair<String, Long>>()
    private val notices = mutableListOf<ReminderNotice>()
    private var ticks = 42L
    private var boot = 1
    private var permission = true
    private var disabled = false
    private var reads = 0
    private var serverDate = 0L
    private var cancelWorker = false
    private val threshold = 259_200_000L
    private val phone = object : ReminderDevice {
        override fun time() = AbsenceTime(boot, ticks)
        override fun allowed() = permission
        override fun cancel() {
            work.clear()
            if (cancelWorker) throw kotlinx.coroutines.CancellationException("stopped")
        }
        override suspend fun schedule(generation: String, delay: Long) { work.add(generation to delay) }
        override fun post(notice: ReminderNotice) { notices += notice }
    }
    private fun engine() = PrivateReminder(session, records, phone) { binding ->
        reads++
        assertEquals(a, binding)
        RemoteReminder(!disabled, serverDate)
    }
    private var reminder = engine()

    private suspend fun enable() {
        reminder.enter()
        val ticket = reminder.begin(a.identity)
        assertTrue(reminder.permitted(ticket))
        assertTrue(reminder.activate(ticket))
        assertFalse(reminder.activate(ticket))
    }

    private suspend fun leave(): String {
        reminder.leave()
        val (generation, initial) = work.last()
        assertEquals(0L, initial)
        reminder.check(generation)
        return generation
    }

    @Test fun exactThresholdConsumesOnceAndDismissalCannotRearm() = runTest {
        enable()
        val token = leave()
        assertEquals(threshold, work.last().second)
        ticks += threshold - 1
        reminder.check(token)
        assertTrue(notices.isEmpty())
        assertEquals(1L, work.last().second)
        ticks++
        reminder.check(token)
        assertEquals(1, notices.size)
        ticks += threshold
        engine().check(token)
        assertEquals(1, notices.size)
    }

    @Test fun rebootUsesProvenUptimeAndDelayedWorkDeliversOnce() = runTest {
        enable()
        val token = leave()
        boot++
        ticks = 7L
        reminder = engine()
        reminder.check(token)
        assertEquals(threshold - ticks, work.last().second)
        assertTrue(notices.isEmpty())
        ticks += threshold + 1
        reminder.check(token)
        reminder.check(token)
        assertEquals(1, notices.size)
    }

    @Test fun authenticatedTimePreservesAbsenceAcrossNormalReboots() = runTest {
        enable()
        serverDate = 1_800_000_000_000L
        val token = leave()
        boot++
        ticks = 2_000
        serverDate += threshold - 3_600_000
        engine().check(token)
        assertEquals(3_601_000L, work.last().second)
        assertTrue(notices.isEmpty())
        boot++
        ticks = 1_000
        serverDate += 3_600_000
        engine().check(token)
        assertTrue(notices.isEmpty())
        serverDate += 1_000
        engine().check(token)
        assertEquals(1, notices.size)
    }

    @Test fun revokedGrantClearsBeforeTheWorkerCanCancelItself() = runTest {
        enable()
        val token = leave()
        disabled = true
        cancelWorker = true
        runCatching { reminder.check(token) }
        assertNull(record)
        assertTrue(notices.isEmpty())
    }

    @Test fun noticeIsNeutralAndTapUsesOrdinaryLauncher() = runTest {
        enable()
        val token = leave()
        ticks += threshold
        reminder.check(token)
        assertEquals("Open Border Ledger", notices.single().title)
        assertEquals(MainActivity::class.java, notices.single().destination)
    }

    @Test fun permissionResultCannotFollowSwitchEvenAfterReboot() = runTest {
        reminder.enter()
        val ticket = reminder.begin(a.identity)
        session.state.value = signedIn(b)
        reminder.sessionChanged()
        assertFalse(reminder.permitted(ticket))
        assertFalse(reminder.activate(ticket))
        reminder.leave()
        boot++
        ticks += threshold
        assertFalse(engine().enabled(b.identity, false))
        assertTrue(work.isEmpty())
        assertEquals(0, reads)
        assertTrue(notices.isEmpty())
    }

    @Test fun ledgerOrLoginReplacementRetiresTheOldGrant() = runTest {
        for (replacement in listOf(a.copy(epoch = "next"), a.copy(identity = LedgerIdentity("owner", "other")))) {
            session.state.value = signedIn(a)
            enable()
            val token = leave()
            session.state.value = signedIn(replacement)
            reminder.sessionChanged()
            ticks += threshold
            engine().check(token)
            assertNull(record)
            assertTrue(work.isEmpty())
            assertTrue(notices.isEmpty())
        }
    }

    @Test fun returnDuringReadAndASecondShortVisitInvalidateOldWork() = runTest {
        val entered = CompletableDeferred<Unit>()
        val resume = CompletableDeferred<Unit>()
        reminder = PrivateReminder(session, records, phone) {
            entered.complete(Unit)
            resume.await()
            RemoteReminder(true)
        }
        enable()
        reminder.leave()
        val token = work.single().first
        ticks += threshold
        val old = async { reminder.check(token) }
        entered.await()
        reminder.enter()
        reminder.leave()
        resume.complete(Unit)
        old.await()
        assertNotEquals(token, work.single().first)
        assertTrue(notices.isEmpty())
    }

    @Test fun shortVisitDuringFinalWriteCancelsTheOldDelivery() = runTest {
        enable()
        val token = leave()
        ticks += threshold
        val writing = CompletableDeferred<Unit>()
        val resume = CompletableDeferred<Unit>()
        beforeSave = { writing.complete(Unit); resume.await() }
        val delivery = async { reminder.check(token) }
        writing.await()
        val returned = async { reminder.enter() }
        val left = async { reminder.leave() }
        kotlinx.coroutines.yield()
        resume.complete(Unit)
        delivery.await()
        returned.await()
        left.await()
        assertTrue(notices.isEmpty())
        assertNotEquals(token, work.single().first)
    }

    @Test fun denialRevocationAndLogoutAreIndependentOfCapture() = runTest {
        val capture = fixture.credential
        reminder.enter()
        permission = false
        assertFalse(reminder.activate(reminder.begin(a.identity)))
        assertNull(record)
        permission = true
        enable()
        val token = leave()
        ticks += threshold
        permission = false
        reminder.check(token)
        assertNull(record)
        permission = true
        enable()
        val second = leave()
        session.state.value = OwnerSessionState.SignedOut()
        reminder.sessionChanged()
        ticks += threshold
        engine().check(second)
        assertTrue(notices.isEmpty())
        assertNull(record)
        assertSame(capture, fixture.credential)
    }

    @Test fun remoteDisableWinsOnReconnectAndAtDelivery() = runTest {
        enable()
        disabled = true
        leave()
        assertTrue(work.isEmpty())
        assertNull(record)
        disabled = false
        enable()
        val token = leave()
        disabled = true
        ticks += threshold
        engine().check(token)
        assertNull(record)
        assertTrue(notices.isEmpty())
    }

    @Test fun stoppedProcessRelaunchAndLocalDisableRejectStaleJobs() = runTest {
        enable()
        val stale = leave()
        reminder = engine()
        reminder.enter()
        ticks += threshold
        reminder.check(stale)
        val next = leave()
        reminder.stop(a.identity)
        ticks += threshold
        engine().check(next)
        assertTrue(work.isEmpty())
        assertNull(record)
        assertTrue(notices.isEmpty())
    }

    @Test fun responseDateUsesOneReadAndIgnoresErrorResponses() = runBlocking {
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        val calls = mutableListOf<String>()
        val dates = mutableListOf<Long>()
        val transport = BudgetHttpTransport { dates.add(it) }
        server.createContext("/") { exchange ->
            exchange.use {
                calls += it.requestBody.readBytes().decodeToString()
                it.sendResponseHeaders(if (calls.size == 1) 200 else 403, -1)
            }
        }
        server.start()
        try {
            val body = """{"version":1,"operation":"read"}"""
            val request = MobileRequest("POST", "http://127.0.0.1:${server.address.port}/", body = body.encodeToByteArray())
            assertEquals(200, transport.execute(request).status)
            assertTrue(dates.single() > 0L)
            assertEquals(403, transport.execute(request).status)
            assertEquals(1, dates.size)
            assertEquals(listOf(body, body), calls)
        } finally { server.stop(0) }
    }

    @Test fun clockRegressionCannotShortenTheAbsence() = runTest {
        enable()
        serverDate = 1_800_000_000_000L
        val token = leave()
        serverDate += 999_999_999L
        ticks++
        reminder.check(token)
        assertEquals(threshold - 1, work.last().second)
        boot++
        serverDate = 1_799_999_999_000L
        ticks = 123L
        engine().check(token)
        assertEquals(threshold - 123, work.last().second)
        assertTrue(notices.isEmpty())
    }

    @Test fun malformedOrWrongOwnerPreferenceNeverAuthorizes() {
        val settings = JSONObject().put("ledgerId", "personal").put("userId", "owner")
        val reply = JSONObject().put("version", 1).put("operation", "read").put("settings", settings)
        assertFalse(reminderAllowed(a, reply.toString()))
        settings.put("remindersDisabled", "false")
        assertFalse(reminderAllowed(a, reply.toString()))
        settings.put("remindersDisabled", false)
        assertTrue(reminderAllowed(a, reply.toString()))
        assertFalse(reminderAllowed(b, reply.toString()))
        assertFalse(reminderAllowed(a, "broken"))
    }
}
