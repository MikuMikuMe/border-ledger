package com.lofuyu.borderledger.react

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.common.LifecycleState
import com.lofuyu.borderledger.react.codegen.NativeAppUpdateSpec
import com.lofuyu.borderledger.update.UpdateCoordinator

class AppUpdateModule(private val context: ReactApplicationContext) : NativeAppUpdateSpec(context), LifecycleEventListener {
    private val updates get() = UpdateCoordinator.get(context)
    private val emit = { emitOnChanged(snapshot()) }

    override fun initialize() {
        super.initialize()
        context.addLifecycleEventListener(this)
        UiThreadUtil.runOnUiThread {
            updates.state.changed = emit
            if (context.lifecycleState == LifecycleState.RESUMED) onHostResume()
        }
    }

    override fun invalidate() {
        context.removeLifecycleEventListener(this)
        UiThreadUtil.runOnUiThread {
            if (updates.state.changed === emit) {
                updates.state.changed = null
                updates.foreground(null)
            }
        }
        super.invalidate()
    }

    override fun onHostResume() = updates.foreground(context.currentActivity)
    override fun onHostPause() = updates.foreground(null)
    override fun onHostDestroy() = updates.foreground(null)

    private fun snapshot() = Arguments.createMap().apply {
        val state = updates.state
        putString("phase", state.phase)
        putString("versionName", state.candidate?.versionName.orEmpty())
        putString("versionCode", state.candidate?.versionCode?.toString().orEmpty())
        putDouble("downloadedBytes", state.bytes.toDouble())
        putDouble("totalBytes", state.candidate?.apkSize?.toDouble() ?: 0.0)
        putString("message", state.message)
    }

    private fun respond(promise: Promise, action: () -> Unit) {
        UiThreadUtil.runOnUiThread {
            try {
                action()
                promise.resolve(snapshot())
            } catch (failure: Exception) {
                promise.reject("update_unavailable", "Could not complete the update request.", failure)
            }
        }
    }

    override fun getSnapshot(promise: Promise) = respond(promise) { updates.reconcile() }
    override fun check(manual: Boolean, promise: Promise) = respond(promise) { updates.check(manual) }
    override fun later(promise: Promise) = respond(promise) { updates.later() }
    override fun download(promise: Promise) = respond(promise) { updates.download() }
    override fun cancel(promise: Promise) = respond(promise) { updates.cancel() }
    override fun install(promise: Promise) = respond(promise) { updates.install() }
    override fun openSettings(promise: Promise) = respond(promise) { updates.openSettings() }
}
