package com.lofuyu.borderledger.update

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.provider.Settings
import kotlinx.coroutines.*
import java.io.File
import java.lang.ref.WeakReference

@androidx.annotation.MainThread
internal class UpdateCoordinator private constructor(private val context: Context) {
    val state = UpdateState(context.getSharedPreferences("app-update", Context.MODE_PRIVATE))
    private val channel = UpdateChannel(context)
    private val sessions = InstallSession(context)
    private val files = UpdateFiles(File(context.cacheDir, "app-update"))
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var work: Job? = null
    private val busy get() = work?.isCompleted == false
    private var recovered = false
    private var pending: Intent? = null
    private var host = WeakReference<Activity>(null)

    fun foreground(activity: Activity?) {
        host = WeakReference(activity)
        if (activity != null) reconcile()
    }

    fun reconcile() {
        val installed = sessions.installed()
        if (!channel.enabled(installed)) {
            if (state.phase != "disabled") reset("disabled")
            return
        }
        if (state.phase == "disabled") state.publish("idle")
        if ((state.candidate?.versionCode ?: Long.MAX_VALUE) <= installed.versionCode) {
            reset("current")
            return
        }
        if (!recovered) {
            recovered = true
            recover(state.candidate)
        }
        refreshPermission()
    }

    private fun refreshPermission() {
        if (state.phase == "permission" && context.packageManager.canRequestPackageInstalls()) state.publish("ready")
    }

    private fun recover(candidate: AndroidReleaseCandidate?) {
        files.partial.delete()
        sessions.abandonOrphans(state.sessionId)
        if (candidate == null) {
            files.clear()
            if (state.phase !in setOf("idle", "current", "error")) reset("idle")
            return
        }
        when (state.phase) {
            "downloading" -> {
                state.publish("available")
                download()
            }
            "installing" -> recoverInstallation()
            "ready", "permission" -> restoreDownload()
            "checking" -> state.publish("idle")
            "available", "deferred", "error" -> files.clear()
        }
    }

    private fun recoverInstallation() {
        if (pending != null) return
        abandon()
        retryInstall("Open the installer to continue.")
    }

    private fun restoreDownload() {
        if (pending == null) abandon()
        if (files.apk.isFile) state.bytes = files.apk.length()
        else state.publish("error", "Download the update again.")
    }

    private fun abandon() {
        if (state.sessionId >= 0) runCatching { sessions.installer.abandonSession(state.sessionId) }
        state.sessionId = -1
        pending = null
    }

    private fun reset(phase: String) {
        abandon()
        files.clear()
        state.candidate = null
        state.bytes = 0
        state.publish(phase)
    }

    fun check(manual: Boolean) {
        reconcile()
        if (busy || state.phase in setOf("disabled", "ready", "permission", "installing")) return
        val now = System.currentTimeMillis()
        if (checkDeferred(now, manual)) return
        state.prefs.edit().putLong("lastCheck", now).apply()
        state.candidate = null
        state.publish("checking")
        val version = sessions.installed().versionCode
        work = scope.launch {
            try {
                val result = withContext(Dispatchers.IO) { channel.check(version) }
                checked(result, manual)
            } catch (_: Exception) {
                state.publish("error", "Could not check for an update. Check your connection and retry.")
            }
        }
    }

    private fun checkDeferred(now: Long, manual: Boolean): Boolean {
        if (now < state.prefs.getLong("retry", 0)) {
            if (manual) {
                state.candidate = null
                state.publish("error", "The release service is busy. Try again later.")
            }
            return true
        }
        return !manual && now - state.prefs.getLong("lastCheck", 0) in 0 until 6 * 60 * 60 * 1000L
    }

    private fun checked(result: ReleaseCheckResult, manual: Boolean) {
        when (result) {
            is ReleaseCheckResult.Available -> offer(result.candidate, manual)
            ReleaseCheckResult.Current -> reset("current")
            is ReleaseCheckResult.Throttled -> {
                state.prefs.edit().putLong("retry", result.retryAtMillis).apply()
                state.publish("error", "The release service is busy. Try again later.")
            }
            ReleaseCheckResult.Unavailable -> state.publish("error", "Could not check for an update. Check your connection and retry.")
        }
    }

    private fun offer(candidate: AndroidReleaseCandidate, manual: Boolean) {
        if (candidate.versionCode <= sessions.installed().versionCode) return reset("current")
        if (!candidate.signingCertificateSha256.equals(sessions.installed().signer, true)) {
            return state.publish("error", "Release signing certificate does not match this app.")
        }
        state.candidate = candidate
        val deferred = !manual && state.prefs.getLong("later", 0) == candidate.versionCode
        state.publish(if (deferred) "deferred" else "available")
    }

    fun later() {
        if (state.phase != "available") return
        state.prefs.edit().putLong("later", state.candidate!!.versionCode).apply()
        state.publish("deferred")
    }

    fun download() {
        val target = state.candidate ?: return
        val previous = work
        if (previous?.isCancelled == true && !previous.isCompleted) {
            retryWhenCanceled(previous, target)
            return
        }
        if (busy || state.phase !in setOf("available", "error", "deferred")) return
        state.bytes = 0
        if (!state.save("downloading")) return
        work = scope.launch { downloadAccepted(target) }
    }

    private fun retryWhenCanceled(previous: Job, target: AndroidReleaseCandidate) {
        scope.launch {
            previous.join()
            if (state.phase == "available" && state.candidate == target) download()
        }
    }

    private suspend fun downloadAccepted(target: AndroidReleaseCandidate) {
        try {
            withContext(Dispatchers.IO) { transfer(target) }
            state.bytes = target.apkSize
            state.publish("ready")
        } catch (_: CancellationException) {
            files.clear()
            state.cancelDownload()
        } catch (_: Exception) {
            files.clear()
            if (!currentCoroutineContext().isActive) return
            state.bytes = 0
            state.publish("error", "Could not download or verify the update. Check storage and your connection, then retry.")
        }
    }

    private suspend fun transfer(target: AndroidReleaseCandidate) {
        val job = currentCoroutineContext()
        var lastUpdate = 0L
        files.download(target, channel.open(target)) { bytes ->
            job.ensureActive()
            val now = android.os.SystemClock.elapsedRealtime()
            if (now - lastUpdate >= 200) {
                lastUpdate = now
                scope.launch {
                    if (state.phase == "downloading") {
                        state.bytes = bytes
                        state.changed?.invoke()
                    }
                }
            }
        }
        sessions.verify(files.apk, target)
    }

    fun cancel() {
        if (state.phase != "downloading") return
        state.cancelDownload()
        work?.cancel()
    }

    fun openSettings() {
        if (state.phase != "permission") return
        val intent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + context.packageName))
        try {
            host.get()?.startActivity(intent)
        } catch (_: RuntimeException) {
            state.publish("permission", "Open Android settings and allow this app to install updates.")
        }
    }

    fun install() {
        reconcile()
        if (busy || host.get() == null) return
        if (state.phase != "ready") return
        if (!context.packageManager.canRequestPackageInstalls()) {
            return state.publish("permission", "Allow Border Ledger to install updates in Android settings, then return here.")
        }
        if (pending != null) return launchConfirmation()
        val target = state.candidate ?: return
        if (!state.save("installing")) return
        work = scope.launch { stage(target) }
    }

    private suspend fun stage(target: AndroidReleaseCandidate) {
        try {
            withContext(Dispatchers.IO) { sessions.verify(files.apk, target) }
            state.sessionId = sessions.create(target)
            if (!state.save("installing")) {
                abandon()
                return
            }
            withContext(Dispatchers.IO) { sessions.stage(state.sessionId, target, files.apk) }
        } catch (_: Exception) {
            abandon()
            files.clear()
            state.bytes = 0
            state.publish("error", "Could not prepare this update. Download it again.")
        }
    }

    private fun retryInstall(message: String) {
        if (!files.apk.isFile) return state.publish("error", "Download the update again.")
        state.bytes = files.apk.length()
        state.publish("ready", message)
    }

    @Suppress("DEPRECATION")
    fun result(intent: Intent) {
        if (state.sessionId < 0 || intent.getIntExtra("ownedSession", -1) != state.sessionId) return
        when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                pending = intent.getParcelableExtra(Intent.EXTRA_INTENT)
                if (pending != null && host.get() != null) launchConfirmation()
                else retryInstall("Open the installer to continue.")
            }
            PackageInstaller.STATUS_SUCCESS -> reset("current")
            else -> {
                abandon()
                retryInstall("The update was not installed. You can try again.")
            }
        }
    }

    private fun launchConfirmation() {
        val activity = host.get() ?: return
        try {
            activity.startActivity(requireNotNull(pending))
            pending = null
            state.publish("installing")
        } catch (_: RuntimeException) {
            abandon()
            retryInstall("Could not open the installer. Try again.")
        }
    }

    companion object {
        private var instance: UpdateCoordinator? = null
        fun get(context: Context): UpdateCoordinator =
            instance ?: UpdateCoordinator(context.applicationContext).also { instance = it }
    }
}
