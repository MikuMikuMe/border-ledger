package com.lofuyu.borderledger.react

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.lofuyu.borderledger.auth.LedgerIdentity

class ReminderModule(context: ReactApplicationContext, private val runtime: NativeServiceRuntime) :
    ReactContextBaseJavaModule(context) {
    private val bridge = BridgeSupport(runtime)
    private val reminder get() = runtime.container.reminders.reminder
    override fun getName() = "NativeReminders"

    @ReactMethod
    fun read(user: String, ledger: String, disabled: Boolean, promise: Promise) = bridge.call(promise) {
        reminder.enabled(LedgerIdentity(user, ledger), disabled)
    }

    @ReactMethod
    fun stop(user: String, ledger: String, promise: Promise) = bridge.call(promise) {
        reminder.stop(LedgerIdentity(user, ledger))
        null
    }

    @ReactMethod
    fun begin(user: String, ledger: String, promise: Promise) = bridge.call(promise) {
        reminder.begin(LedgerIdentity(user, ledger))
    }

    @ReactMethod
    fun permitted(token: String, promise: Promise) = bridge.call(promise) { reminder.permitted(token) }

    @ReactMethod
    fun activate(token: String, promise: Promise) = bridge.call(promise) { reminder.activate(token) }
}
