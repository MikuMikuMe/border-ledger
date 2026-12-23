package com.lofuyu.borderledger.reminder

import android.app.Notification
import android.app.NotificationManager
import android.os.Build
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.work.WorkInfo
import androidx.work.WorkManager
import com.lofuyu.borderledger.BorderLedgerApplication
import com.lofuyu.borderledger.R
import com.lofuyu.borderledger.auth.*
import com.lofuyu.borderledger.core.SecureRecordPort
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.runBlocking
import org.junit.*
import org.junit.Assert.*
import org.junit.runner.RunWith

/** Android's own scheduler, notifications and encrypted storage. Only the clock is moved and the owner is made up. */
@RunWith(AndroidJUnit4::class)
class PrivateReminderDeviceTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context = instrumentation.targetContext
    private val container = (context.applicationContext as BorderLedgerApplication).container
    private val notifications = context.getSystemService(NotificationManager::class.java)
    private val jobs = WorkManager.getInstance(context)
    private val owner = SessionBinding(LedgerIdentity("synthetic", "personal"), "synthetic-session")
    private val session = object : OwnerSessionStateProvider {
        override val state = MutableStateFlow<OwnerSessionState>(
            OwnerSessionState.SignedIn("2100-01-01", emptyList(), null, binding = owner))
    }
    // The app keeps its own grant in the same store, so this one has another name.
    private val records = object : SecureRecordPort {
        override suspend fun read(record: String) = container.bridgeRecords.read("device_test_$record")
        override suspend fun write(record: String, value: ByteArray) = container.bridgeRecords.write("device_test_$record", value)
        override suspend fun delete(record: String) = container.bridgeRecords.delete("device_test_$record")
    }
    private val android = AndroidReminderDevice(context, container)
    private var away = 0L
    private val scheduled = mutableListOf<Pair<String, Long>>()
    private val phone = object : ReminderDevice by android {
        override fun time() = android.time().let { it.copy(ticks = it.ticks + away) }
        override suspend fun schedule(generation: String, delay: Long) {
            scheduled += generation to delay
            android.schedule(generation, delay)
        }
    }
    private val reminder = PrivateReminder(session, records, phone) { RemoteReminder(true) }
    private fun shown() = notifications.activeNotifications.filter { it.id == 3701 }
    private fun pending() = jobs.getWorkInfosByTag("private_reminder").get().filter { !it.state.isFinished }
    private fun waitUntil(what: String, done: () -> Boolean) {
        val end = System.currentTimeMillis() + 30_000
        while (!done()) {
            assertTrue(what, System.currentTimeMillis() < end)
            Thread.sleep(100)
        }
    }

    @Before fun leaveTheApp() = runBlocking {
        if (Build.VERSION.SDK_INT >= 33) {
            instrumentation.uiAutomation.grantRuntimePermission(context.packageName, "android.permission.POST_NOTIFICATIONS")
        }
        android.cancel()
        reminder.enter()
        assertTrue(reminder.activate(reminder.begin(owner.identity)))
        reminder.leave()
        assertEquals(0L, scheduled.single().second)
    }

    @After fun clear() = runBlocking {
        reminder.stop(owner.identity)
        waitUntil("The reminder stayed on screen") { shown().isEmpty() }
    }

    @Test fun threeDaysAwayPostsOneQuietReminder() = runBlocking {
        val generation = scheduled.last().first
        away = TimeUnit.HOURS.toMillis(72) - 60_000
        reminder.check(generation)
        assertTrue(shown().isEmpty())
        assertTrue(scheduled.last().second in 1..60_000)
        away += 60_000
        reminder.check(generation)
        waitUntil("No reminder after three days") { shown().size == 1 }
        val notice = shown().single().notification
        assertEquals(ReminderNotice(android.language()).title, notice.extras.getCharSequence(Notification.EXTRA_TITLE).toString())
        assertNull(notice.extras.getCharSequence(Notification.EXTRA_TEXT))
        assertEquals(R.drawable.pulse_mark, notice.smallIcon.resId)
        assertEquals(Notification.VISIBILITY_PRIVATE, notice.visibility)
        assertEquals(NotificationManager.IMPORTANCE_LOW, notifications.getNotificationChannel(notice.channelId).importance)
        notifications.cancel(3701)
        waitUntil("The reminder stayed on screen") { shown().isEmpty() }
        reminder.check(generation)
        Thread.sleep(1_000)
        assertTrue("The same absence reminded twice", shown().isEmpty())
    }

    @Test fun openingTheAppCancelsTheWaitAndTheReminder() = runBlocking {
        val generation = scheduled.last().first
        reminder.check(generation)
        assertTrue(scheduled.last().second > TimeUnit.HOURS.toMillis(71))
        assertEquals(1, pending().size)
        reminder.enter()
        waitUntil("The wait survived a visit") { pending().isEmpty() }
        away = TimeUnit.HOURS.toMillis(100)
        reminder.check(generation)
        assertTrue(shown().isEmpty())
    }

    @Test fun androidRunsTheWorkerWhenTheDelayEnds() = runBlocking {
        jobs.pruneWork().result.get()
        android.schedule("not-a-current-absence", 3_000)
        waitUntil("The worker never ran") {
            jobs.getWorkInfosByTag("private_reminder").get().any { it.state == WorkInfo.State.SUCCEEDED }
        }
        assertTrue("An old absence must stay silent", shown().isEmpty())
    }
}
