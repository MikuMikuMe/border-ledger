package com.lofuyu.borderledger.react

import com.facebook.react.bridge.*
import com.lofuyu.borderledger.api.TransportFailure
import com.lofuyu.borderledger.auth.OwnerSessionState
import com.lofuyu.borderledger.auth.OwnerWork
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.collect

internal fun analysisFailureMessage(error: com.lofuyu.borderledger.analysis.AnalysisFailure): String = when (error.code) {
    "provider_authentication" -> "provider_authentication|The provider rejected the API key. Replace it and try again."
    "ask_not_sent" -> "ask_not_sent|ask_not_sent"
    else -> "provider_rate_limit|The provider rate limit was reached. Wait and try again."
}

internal class BridgeSupport(private val runtime: NativeServiceRuntime) {
    private val observers = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    fun close() = observers.cancel()
    fun observe(group: String, emit: () -> Unit) {
        observers.launch { runtime.changes.collect { if (it == group || it == "all") runCatching(emit) } }
    }
    fun observeSuspending(group: String, emit: suspend () -> Unit) {
        observers.launch { runtime.changes.collect { if(it==group || it=="all") try { emit() } catch(_: Exception) { } } }
    }
    fun <T> observeState(flow: kotlinx.coroutines.flow.Flow<T>, emit: (T) -> Unit) {
        observers.launch { flow.collect { runCatching { emit(it) } } }
    }
    fun <T> observeStateSuspending(flow: kotlinx.coroutines.flow.Flow<T>, emit: suspend (T) -> Unit) {
        observers.launch { flow.collect { try { emit(it) } catch(_: Exception) { } } }
    }
    fun call(promise: Promise, owner: Boolean = true, block: suspend () -> Any?) {
        runtime.scope.launch {
            try {
                val generation = if (owner) runtime.ownerGeneration() else null
                val result = callBound(generation, block)
                if (owner) check(runtime.currentGeneration() == generation && runtime.container.ownerSessionManager.state.value is OwnerSessionState.SignedIn)
                promise.resolve(nativeValue(result))
            } catch (_: CancellationException) {
                promise.reject("interrupted", "The action was interrupted. Check whether your change was saved before you continue.")
            } catch (error: Exception) { rejectFailure(promise, error) }
        }
    }

    private suspend fun callBound(generation: String?, block: suspend () -> Any?): Any? {
        if (generation == null) return block()
        val binding = requireNotNull(runtime.container.ownerSessionManager.currentBinding())
        check(binding.epoch == generation)
        return withContext(OwnerWork(binding)) { block() }
    }

    private fun rejectFailure(promise: Promise, error: Exception) {
        val busy = com.lofuyu.borderledger.api.bridgeFailureMessageFor(error)
        val failure = busy ?: when (error) {
            is com.lofuyu.borderledger.accounts.LunchFlowRequestFailure -> "${error.code}|Lunch Flow changed or is unavailable. Check connection status before choosing the action again."
            is com.lofuyu.borderledger.analysis.AnalysisFailure -> analysisFailureMessage(error)
            is BridgeFailure -> "${error.code}|Refresh native service state before continuing."
            is IllegalArgumentException -> "invalid_request|The request is not valid."
            is TransportFailure.UpdateRequired -> "update_required|Update Border Ledger and sign in again."
            is TransportFailure.Unauthorized -> "unauthorized|Owner authorization is required."
            is TransportFailure.Offline,
            is com.lofuyu.borderledger.ui.settings.ReportingPreferencesRepository.Offline -> "offline|The service is offline."
            is com.lofuyu.borderledger.budget.BudgetRevisionConflict,
            is com.lofuyu.borderledger.recurring.RecurringRevisionConflict,
            is com.lofuyu.borderledger.review.ReviewRevisionConflict,
            is com.lofuyu.borderledger.wealth.WealthRevisionConflict -> "revision_conflict|Refresh before saving."
            is com.lofuyu.borderledger.wealth.WealthAuthorizationRequired -> "wealth_scope_required|Wealth access changed. Sign in again to continue."
            is com.lofuyu.borderledger.accounts.AccountRequestRejected -> "request_rejected|This change was not accepted. Refresh, check the details, then try again."
            is com.lofuyu.borderledger.wealth.WealthRequestRejected -> "request_rejected|This change was not accepted. Refresh, check the details, then try again."
            else -> "native_unavailable|The request could not be completed. Check whether your change was saved before you continue."
        }
        val separator = failure.indexOf('|')
        promise.reject(failure.substring(0, separator), failure.substring(separator + 1))
    }
    companion object {
        fun nativeValue(value: Any?): Any? = when(value) {
            null, is String, is Boolean, is Double, is Int -> value
            is Map<*, *> -> Arguments.createMap().apply { value.forEach { (k,v) -> put(this, k as String, nativeValue(v)) } }
            is List<*> -> Arguments.createArray().apply { value.forEach { v -> when(val n = nativeValue(v)) { null -> pushNull(); is String -> pushString(n); is Boolean -> pushBoolean(n); is Int -> pushInt(n); is Double -> pushDouble(n); is WritableMap -> pushMap(n); is WritableArray -> pushArray(n); else -> error("Invalid native value") } } }
            else -> error("Unprojected native value")
        }
        private fun put(map: WritableMap, key: String, value: Any?) { when(value) { null -> map.putNull(key); is String -> map.putString(key,value); is Boolean -> map.putBoolean(key,value); is Int -> map.putInt(key,value); is Double -> map.putDouble(key,value); is WritableMap -> map.putMap(key,value); is WritableArray -> map.putArray(key,value); else -> error("Invalid native value") } }
        fun map(value: Map<String, Any?>) = nativeValue(value) as WritableMap
    }
}

internal fun ReadableMap.text(key: String): String? = if (hasKey(key) && !isNull(key)) getString(key) else null
internal fun ReadableMap.integer(key: String): Int { val value = getDouble(key); require(value.isFinite() && value == value.toInt().toDouble()); return value.toInt() }
internal fun ReadableArray.strings(): List<String> = (0 until size()).map { requireNotNull(getString(it)) }
