package com.lofuyu.borderledger.update

import android.content.Context
import com.lofuyu.borderledger.BuildConfig

internal class UpdateChannel(context: Context) {
    private val discovery = AndroidReleaseDiscovery()
    fun enabled(installed: ApkIdentity) = BuildConfig.MOBILE_ENVIRONMENT == "production" &&
        installed.packageName == "com.lofuyu.borderledger" && installed.signer == PRODUCTION_SIGNING_CERTIFICATE_SHA256
    fun check(installed: Long) = discovery.check(installed)
    fun open(candidate: AndroidReleaseCandidate) = openReleaseApk(candidate)
}
