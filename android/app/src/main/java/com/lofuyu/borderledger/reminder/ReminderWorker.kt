package com.lofuyu.borderledger.reminder

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import androidx.work.*
import com.lofuyu.borderledger.AppContainer
import com.lofuyu.borderledger.BorderLedgerApplication
import com.lofuyu.borderledger.R
import com.lofuyu.borderledger.BuildConfig
import com.lofuyu.borderledger.analysis.HttpWorkerAnalysisApi
import com.lofuyu.borderledger.budget.BudgetHttpTransport
import com.lofuyu.borderledger.api.TransportFailure
import com.lofuyu.borderledger.auth.OwnerWork
import kotlinx.coroutines.*
import java.util.concurrent.TimeUnit

private const val CHANNEL = "private_reminder"
private const val GENERATION = "generation"
private const val NOTICE = 3701

internal class AndroidReminderDevice(private val context: Context, private val container: AppContainer) : ReminderDevice {
    private val notifications get() = context.getSystemService(NotificationManager::class.java)
    private val jobs get() = WorkManager.getInstance(context)

    override fun language() = container.accountLanguage.localizedContext(context).resources.configuration.locales[0].toLanguageTag()

    override fun time() = AbsenceTime(
        Settings.Global.getInt(context.contentResolver, Settings.Global.BOOT_COUNT), SystemClock.elapsedRealtime(),
    )

    override fun allowed(): Boolean {
        if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED) return false
        return notifications.areNotificationsEnabled() &&
            notifications.getNotificationChannel(CHANNEL)?.importance != NotificationManager.IMPORTANCE_NONE
    }

    override fun cancel() {
        notifications.cancel(NOTICE)
        jobs.cancelAllWorkByTag(CHANNEL)
    }

    override suspend fun schedule(generation: String, delay: Long) {
        val request = OneTimeWorkRequestBuilder<ReminderWorker>()
            .setInputData(workDataOf(GENERATION to generation))
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .setInitialDelay(delay, TimeUnit.MILLISECONDS)
            .addTag(CHANNEL).build()
        jobs.enqueueUniqueWork(CHANNEL, ExistingWorkPolicy.REPLACE, request).await()
    }

    override fun post(notice: ReminderNotice) {
        val channel = NotificationChannel(CHANNEL, notice.channel, NotificationManager.IMPORTANCE_LOW)
        notifications.createNotificationChannel(channel)
        val intent = Intent(context, notice.destination).apply {
            action = Intent.ACTION_MAIN
            addCategory(Intent.CATEGORY_LAUNCHER)
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED
        }
        val tap = PendingIntent.getActivity(context, NOTICE, intent, PendingIntent.FLAG_IMMUTABLE)
        val message = Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.pulse_mark).setContentTitle(notice.title)
            .setVisibility(Notification.VISIBILITY_PRIVATE).setAutoCancel(true).setContentIntent(tap).build()
        if (allowed()) notifications.notify(NOTICE, message)
    }
}

internal class ReminderService(context: Context, container: AppContainer) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val device = AndroidReminderDevice(context, container)
    val reminder = PrivateReminder(container.ownerSessionManager, container.bridgeRecords, device) { binding ->
        withContext(Dispatchers.IO + OwnerWork(binding)) {
            var serverDate = 0L
            val transport = BudgetHttpTransport(40_000) { serverDate = it }
            val api = HttpWorkerAnalysisApi(BuildConfig.MOBILE_API_ORIGIN, BuildConfig.MOBILE_ENVIRONMENT,
                container.ownerSessionManager, transport)
            val response = api.execute("pulse", """{"version":1,"operation":"read"}""")
            RemoteReminder(reminderAllowed(binding, response), serverDate)
        }
    }
    private var activities = 0

    init {
        scope.launch { container.ownerSessionManager.state.collect { safely { reminder.sessionChanged() } } }
    }

    fun started() {
        if (++activities == 1) scope.launch { safely { reminder.enter() } }
    }

    fun stopped() {
        if (--activities == 0) scope.launch { safely { reminder.leave() } }
    }

    private suspend fun safely(action: suspend () -> Unit) {
        try {
            action()
        } catch (error: CancellationException) {
            throw error
        } catch (_: Exception) {
            // Uncertain storage or lifecycle state must never leave a live delivery behind.
            runCatching { device.cancel() }
        }
    }
}

class ReminderWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val container = (applicationContext as BorderLedgerApplication).container
        val generation = inputData.getString(GENERATION) ?: return Result.failure()
        return try {
            withContext(Dispatchers.IO) { container.ownerSessionManager.restore() }
            withContext(Dispatchers.Main.immediate) { container.reminders.reminder.check(generation) }
            Result.success()
        } catch (error: CancellationException) {
            throw error
        } catch (error: TransportFailure) {
            when (error) {
                TransportFailure.Offline, TransportFailure.Retryable, TransportFailure.Unavailable -> Result.retry()
                else -> Result.failure()
            }
        } catch (_: Exception) {
            Result.failure()
        }
    }
}
