package com.lofuyu.borderledger.update

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.os.Build
import java.io.File
import java.io.IOException
import java.security.MessageDigest

@Suppress("DEPRECATION")
internal class InstallSession(private val context: Context) {
    private val pm = context.packageManager
    val installer: PackageInstaller get() = pm.packageInstaller
    private val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES

    private fun identity(info: PackageInfo): ApkIdentity {
        val signatures = if (Build.VERSION.SDK_INT >= 28) info.signingInfo?.apkContentsSigners else info.signatures
        val signature = signatures?.singleOrNull() ?: throw IOException("Cannot verify the app signing certificate.")
        val signer = MessageDigest.getInstance("SHA-256").digest(signature.toByteArray()).hexDigest()
        return ApkIdentity(info.packageName, installedVersionCode(info), info.versionName.orEmpty(), signer)
    }

    fun installed() = identity(pm.getPackageInfo(context.packageName, flags))

    fun abandonOrphans(retained: Int) {
        installer.mySessions.filter { it.appPackageName == context.packageName && it.sessionId != retained }
            .forEach { runCatching { installer.abandonSession(it.sessionId) } }
    }

    fun verify(file: File, candidate: AndroidReleaseCandidate) {
        val archived = pm.getPackageArchiveInfo(file.absolutePath, flags) ?: throw IOException("Cannot read the update package.")
        if (!matchesUpdate(candidate, installed(), identity(archived))) throw IOException("Update identity does not match.")
    }

    fun create(candidate: AndroidReleaseCandidate): Int {
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(context.packageName)
        params.setSize(candidate.apkSize)
        if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED)
        return installer.createSession(params)
    }

    fun stage(id: Int, candidate: AndroidReleaseCandidate, file: File) {
        installer.openSession(id).use { session ->
            val digest = MessageDigest.getInstance("SHA-256")
            session.openWrite("base.apk", 0, candidate.apkSize).use { output ->
                val bytes = file.inputStream().use { input ->
                    java.security.DigestInputStream(input, digest).copyTo(output)
                }
                candidate.verifyBytes(bytes, digest)
                session.fsync(output)
            }
            val callback = Intent(context, InstallResultReceiver::class.java).putExtra("ownedSession", id)
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
            session.commit(PendingIntent.getBroadcast(context, id, callback, flags).intentSender)
        }
    }
}

class InstallResultReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        UpdateCoordinator.get(context).result(intent)
    }
}
