package com.lofuyu.borderledger.update

import android.content.SharedPreferences
import org.json.JSONObject

internal class UpdateState(val prefs: SharedPreferences) {
    var candidate = prefs.getString("candidate", null)?.let { raw ->
        runCatching {
            val json = JSONObject(raw)
            AndroidReleaseCandidate(json.getLong("code"), json.getString("name"), json.getString("url"),
                json.getLong("size"), json.getString("sha"), json.getString("signer"))
        }.getOrNull()
    }
    var phase = prefs.getString("phase", "idle") ?: "idle"
    var sessionId = prefs.getInt("session", -1)
    var message = ""
    var bytes = 0L
    var changed: (() -> Unit)? = null

    fun publish(next: String, notice: String = "") {
        save(next, notice)
    }

    fun cancelDownload() {
        if (phase != "downloading") return
        bytes = 0
        publish("available", "Download canceled.")
    }

    fun save(next: String, notice: String = ""): Boolean {
        val json = candidate?.let {
            JSONObject().put("code", it.versionCode).put("name", it.versionName).put("url", it.apkUrl)
                .put("size", it.apkSize).put("sha", it.apkSha256).put("signer", it.signingCertificateSha256).toString()
        }
        val saved = prefs.edit().putString("phase", next).putString("candidate", json).putInt("session", sessionId).commit()
        phase = if (saved) next else "error"
        message = if (saved) notice else "Could not save update progress. Free some storage and try again."
        changed?.invoke()
        return saved
    }
}
