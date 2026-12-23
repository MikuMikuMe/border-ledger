package com.lofuyu.borderledger.api

import com.lofuyu.borderledger.auth.ApiEnvironment
import com.lofuyu.borderledger.auth.MobileRequest
import com.lofuyu.borderledger.auth.OwnerAuthInterceptor
import com.lofuyu.borderledger.auth.OwnerCredentialProvider
import com.lofuyu.borderledger.budget.BudgetHttpTransport
import com.lofuyu.borderledger.recurring.RecurringHttpTransport
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONObject

/** Retryable database outage: keep the page and say the data is safe. Never sign out. */
class LedgerUnavailable : Exception("The ledger database is busy right now. Your data is safe. Try again shortly.")

internal fun ledgerUnavailableFailureOrNull(error: Throwable): Boolean = error is LedgerUnavailable

internal fun bridgeFailureMessageFor(error: Exception): String? = when (error) {
    is LedgerUnavailable -> "ledger_unavailable|The ledger database is busy right now. Your data is safe. Try again shortly."
    is TransportFailure.Retryable -> "ledger_unavailable|The ledger database is busy right now. Your data is safe. Try again shortly."
    is TransportFailure.Unavailable -> "ledger_unavailable|The ledger database is busy right now. Your data is safe. Try again shortly."
    else -> null
}

class ManualTransactionApi(origin: String, environment: String, credentials: OwnerCredentialProvider, private val transport: RecurringHttpTransport = BudgetHttpTransport()) {
    private val root = "${origin.trimEnd('/')}/api/mobile/v1/transactions"
    private val categoriesRoot = "${origin.trimEnd('/')}/api/mobile/v1/categories"
    private val auth = OwnerAuthInterceptor(credentials, ApiEnvironment(origin, environment))

    suspend fun categories(): String = request("GET", categoriesRoot, null)
    suspend fun createCategory(name: String): String {
        require(name.isNotBlank() && name.length <= 80)
        return request("POST", categoriesRoot, JSONObject().put("name", name).toString())
    }
    suspend fun categoryAction(action: String, body: String): String {
        require(action in setOf(
            "create", "move", "remove", "restore", "archive", "preview", "cleanup", "icon",
            "reversal-preview", "reverse", "purge-preview", "purge",
        ))
        require(body.toByteArray(Charsets.UTF_8).size <= 4096)
        JSONObject(body)
        return request("POST", "$categoriesRoot/$action", body)
    }
    suspend fun original(id: String): Map<String, String> {
        require(id.isNotBlank() && id.length <= 160)
        val input = JSONObject().put("transactionId", id)
        val source = JSONObject(request("POST", "$root/original", input.toString()))
        return listOf("accountId", "date", "merchant", "amountMinor", "currency", "kind")
            .associateWith { key -> (source.get(key) as String).also { require(it.length <= 512) } }
    }
    suspend fun deleted(): String = request("GET", "$root/deleted", null)

    // The matches list joins two full effective views, so identical in-flight
    // reads share one request instead of repeating the expensive query.
    private val matchesScope = CoroutineScope(Dispatchers.IO + Job())
    private val matchesGuard = Mutex()
    private var matchesInFlight: Pair<Int, Deferred<String>>? = null

    suspend fun matches(offset: Int): String {
        require(offset in 0..1_000_000)
        val flight = matchesGuard.withLock {
            matchesInFlight?.takeIf { it.first == offset }?.second ?: run {
                val deferred = matchesScope.async {
                    try {
                        request("GET", "$root/manual-matches?offset=$offset", null)
                    } finally {
                        matchesGuard.withLock {
                            if (matchesInFlight?.first == offset) matchesInFlight = null
                        }
                    }
                }
                matchesInFlight = offset to deferred
                deferred
            }
        }
        return try {
            flight.await()
        } catch (error: CancellationException) {
            currentCoroutineContext().ensureActive()
            throw error
        }
    }
    suspend fun write(action: String, body: String): String? {
        require(body.toByteArray(Charsets.UTF_8).size <= 16384)
        val input = JSONObject(body)
        val path = when (action) {
            "create" -> root
            "match" -> "$root/manual-matches"
            "edit", "delete", "restore" -> {
                val id = input.getString("transactionId")
                require(id.isNotBlank() && id.length <= 160)
                "$root/by-id/$action"
            }
            else -> throw IllegalArgumentException()
        }
        val response = request("POST", path, body)
        if (action != "create") return null
        // Older servers may confirm a write without returning an undo target.
        val id = runCatching { JSONObject(response).opt("id") as? String }.getOrNull()
        return id?.takeIf { it.isNotBlank() && it.length <= 160 }
    }
    private suspend fun request(method: String, url: String, body: String?): String {
        val request = MobileRequest(method, url, headers = mapOf("Accept" to "application/json", "Content-Type" to "application/json; charset=utf-8"), body = body?.toByteArray(Charsets.UTF_8))
        val response = transport.execute(auth.intercept(request))
        if (response.status in 200..299) return response.body.toString(Charsets.UTF_8)
        throw failureFor(response.status, response.body.toString(Charsets.UTF_8))
    }

    internal fun failureFor(status: Int, body: String): Exception {
        val failure = ErrorBody(runCatching { JSONObject(body) }.getOrNull())
        return when {
            failure.isBusy(status) -> LedgerUnavailable()
            status == 401 -> TransportFailure.Unauthorized
            status == 403 -> failure.forbiddenFailure()
            status == 400 || status == 404 -> com.lofuyu.borderledger.budget.BudgetRequestRejected()
            status == 409 -> com.lofuyu.borderledger.budget.BudgetRevisionConflict()
            status >= 500 -> LedgerUnavailable()
            else -> TransportFailure.Retryable
        }
    }

    private class ErrorBody(body: JSONObject?) {
        private val code = body?.optString("code")?.takeIf { it.isNotBlank() }
        private val message = body?.optString("error")?.takeIf { it.isNotBlank() }
            ?: body?.optString("message")?.takeIf { it.isNotBlank() }
        private val retryable = body?.opt("retryable") as? Boolean

        fun isBusy(status: Int): Boolean = status == 503 || code == "ledger_unavailable" || retryable == true

        fun forbiddenFailure(): Exception =
            if (code == "access_not_enabled" || message == "Access is not enabled") TransportFailure.Unauthorized
            else com.lofuyu.borderledger.budget.BudgetRequestRejected()
    }
}
