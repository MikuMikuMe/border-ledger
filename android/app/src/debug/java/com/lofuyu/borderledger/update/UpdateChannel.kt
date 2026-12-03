package com.lofuyu.borderledger.update

import android.content.Context
import java.io.File
import java.io.FilterInputStream
import org.json.JSONObject

internal class UpdateChannel(context: Context) {
    private val directory = File(context.filesDir, "update-fixture")
    private val manifest = File(directory, "release.json")

    fun enabled(installed: ApkIdentity) = installed.packageName.endsWith(".probe") && manifest.isFile
    fun check(installed: Long): ReleaseCheckResult {
        val json = JSONObject(manifest.readText())
        val candidate = AndroidReleaseCandidate(json.getLong("versionCode"), json.getString("versionName"),
            "fixture", json.getLong("apkSize"), json.getString("apkSha256"), json.getString("signingCertificateSha256"))
        return if (candidate.versionCode > installed) ReleaseCheckResult.Available(candidate) else ReleaseCheckResult.Current
    }

    fun open(candidate: AndroidReleaseCandidate) = object : FilterInputStream(File(directory, "update.apk").inputStream()) {
        override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
            Thread.sleep(12)
            return super.read(buffer, offset, length)
        }
    }
}
