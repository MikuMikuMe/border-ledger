package com.lofuyu.borderledger.api

import com.lofuyu.borderledger.auth.ApiEnvironment
import com.lofuyu.borderledger.auth.MobileRequest
import com.lofuyu.borderledger.auth.OwnerAuthInterceptor
import com.lofuyu.borderledger.auth.OwnerCredentialProvider
import com.lofuyu.borderledger.budget.BudgetHttpTransport
import com.lofuyu.borderledger.recurring.RecurringHttpTransport
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.async
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject

/** Retryable database outage: keep the page and say the data is safe. Never sign out. */
class LedgerUnavailable : Exception("The ledger database is busy right now. Your data is safe. Try again shortly.")

internal fun ledgerUnavailableFailureOrNull(error: Throwable): Boolean = error is LedgerUnavailable

internal fun bridgeFailureMessageFor(error: Exception): String? = when (error) {
    is LedgerUnavailable -> "ledger_unavailable|The ledger database is busy right now. Your data is safe. Try again shortly."
    else -> null
}

/** Route roots for this API; paths only, never a second origin. */
private data class ApiOrigin(val requestOrigin: String) {
    val transactionsPath: String = "/api/mobile/v1/transactions"
    val categoriesPath: String = "/api/mobile/v1/categories"
}

/** A validated HTTP verb for this API. */
@JvmInline
private value class HttpVerb(val wire: String)

/** A validated request path under the origin, starting with '/'. */
@JvmInline
private value class RequestPath(val route: String)

/** Encoded JSON payload text; byte limits are checked where the payload is made. */
@JvmInline
private value class JsonText(val text: String)

/** A category display name; blank or overlong names never reach the wire. */
@JvmInline
private value class CategoryName(val text: String) {
    init { require(text.isNotBlank() && text.length <= 80) }
}

/** A category action name; only allowlisted names become routes. */
@JvmInline
private value class CategoryActionName(val wire: String) {
    init { require(wire in ALLOWED) }

    companion object {
        val ALLOWED = setOf(
            "create", "move", "remove", "restore", "archive", "preview", "cleanup", "icon",
            "reversal-preview", "reverse", "purge-preview", "purge",
        )
    }
}

/** An action name for a manual transaction write. */
@JvmInline
private value class ManualWriteActionName(val wire: String)

/** A page offset for the manual matches list. */
@JvmInline
private value class MatchesOffset(val pageIndex: Int) {
    init { require(pageIndex in 0..1_000_000) }
}

/** A transaction id as accepted by this API's routes; never embedded unchecked. */
@JvmInline
private value class TransactionId(val identifier: String) {
    init { require(identifier.isNotBlank() && identifier.length <= 160) }
}

/** Short validated text projected from the original transaction. */
@JvmInline
private value class BoundedFieldText(val text: String) {
    init { require(text.length <= 512) }
}

/** A category action call: a validated name plus its JSON body, size checked once. */
private data class CategoryActionCall(val name: CategoryActionName, val body: JsonText) {
    init {
        require(body.text.toByteArray(Charsets.UTF_8).size <= 4096)
        JSONObject(body.text)
    }
}

/** A manual write call: a validated name plus its JSON body, size checked once. */
private data class ManualWriteCall(val name: ManualWriteActionName, val body: JsonText) {
    init { require(body.text.toByteArray(Charsets.UTF_8).size <= 16384) }

    val parsed: JSONObject = JSONObject(body.text)
    val creates: Boolean get() = name.wire == "create"

    /** Route for this write; by-id actions validate the transaction id. */
    fun path(origin: ApiOrigin): RequestPath = when (name.wire) {
        "create" -> RequestPath(origin.transactionsPath)
        "match" -> RequestPath("${origin.transactionsPath}/manual-matches")
        "edit", "delete", "restore" -> {
            TransactionId(parsed.getString("transactionId"))
            RequestPath("${origin.transactionsPath}/by-id/${name.wire}")
        }
        else -> throw IllegalArgumentException()
    }
}

/** One request to send: a verb, a path under the origin, and an optional body. */
private data class ApiRequest(val verb: HttpVerb, val path: RequestPath, val body: JsonText?)

/** A completed HTTP response as this API reads it. */
private data class ApiResponse(val status: Int, val body: JsonText) {
    val succeeded: Boolean get() = status in 200..299
}

/** The status code of an HTTP response. */
@JvmInline
private value class HttpStatusCode(val code: Int)

/** A shared in-flight matches read, keyed by its page. */
private data class InFlightMatches(val page: MatchesOffset, val result: kotlinx.coroutines.Deferred<String>)

/** Response body fields consulted when mapping a non-success status. */
private class ErrorBody(body: JSONObject?) {
    private val code = body?.optString("code")?.takeIf { it.isNotBlank() }
    private val message = body?.optString("error")?.takeIf { it.isNotBlank() }
        ?: body?.optString("message")?.takeIf { it.isNotBlank() }
    private val retryable = body?.opt("retryable") as? Boolean

    fun isBusy(status: HttpStatusCode): Boolean =
        code == "ledger_unavailable" ||
        message == "The ledger database is busy right now. Your data is safe. Try again shortly." ||
        (status.code == 503 && (code == "ledger_unavailable" || retryable == true))

    fun forbiddenFailure(): Exception =
        if (code == "access_not_enabled" || message == "Access is not enabled") TransportFailure.Unauthorized
        else com.lofuyu.borderledger.budget.BudgetRequestRejected()
}

/** Maps a completed response to the failure callers see; success is handled earlier. */
private fun failureFor(response: ApiResponse): Exception {
    val status = HttpStatusCode(response.status)
    val failure = ErrorBody(runCatching { JSONObject(response.body.text) }.getOrNull())
    return when {
        failure.isBusy(status) -> LedgerUnavailable()
        status.code == 401 -> TransportFailure.Unauthorized
        status.code == 403 -> failure.forbiddenFailure()
        status.code == 400 || status.code == 404 -> com.lofuyu.borderledger.budget.BudgetRequestRejected()
        status.code == 409 -> com.lofuyu.borderledger.budget.BudgetRevisionConflict()
        status.code >= 500 -> TransportFailure.Retryable
        else -> TransportFailure.Retryable
    }
}

class ManualTransactionApi(origin: String, environment: String, credentials: OwnerCredentialProvider, private val transport: RecurringHttpTransport = BudgetHttpTransport()) {
    // Public bridge-facing overloads keep the existing String surface; each
    // funnels into the typed request below so validation lives in one place.
    private val trimmedOrigin = origin.trimEnd('/')
    private val base = ApiOrigin(trimmedOrigin)
    private val auth = OwnerAuthInterceptor(credentials, ApiEnvironment(origin, environment))

    private fun categoryActionRoute(call: CategoryActionCall): RequestPath =
        RequestPath("${base.categoriesPath}/${call.name.wire}")

    private fun originalFields(source: JSONObject): Map<String, String> =
        listOf("accountId", "date", "merchant", "amountMinor", "currency", "kind")
            .associateWith { key -> BoundedFieldText(source.get(key) as String).text }

    suspend fun categories(): String = execute(ApiRequest(HttpVerb("GET"), RequestPath(base.categoriesPath), null))
    suspend fun createCategory(name: String): String = createCategory(CategoryName(name))
    private suspend fun createCategory(name: CategoryName): String {
        val body = JsonText(JSONObject().put("name", name.text).toString())
        return execute(ApiRequest(HttpVerb("POST"), RequestPath(base.categoriesPath), body))
    }
    suspend fun categoryAction(action: String, body: String): String =
        categoryAction(CategoryActionCall(CategoryActionName(action), JsonText(body)))
    private suspend fun categoryAction(call: CategoryActionCall): String =
        execute(ApiRequest(HttpVerb("POST"), categoryActionRoute(call), call.body))
    suspend fun original(id: String): Map<String, String> = original(TransactionId(id))
    private suspend fun original(transactionId: TransactionId): Map<String, String> {
        val input = JSONObject().put("transactionId", transactionId.identifier)
        val source = JSONObject(execute(ApiRequest(HttpVerb("POST"), RequestPath("${base.transactionsPath}/original"), JsonText(input.toString()))))
        return originalFields(source)
    }
    suspend fun deleted(): String = execute(ApiRequest(HttpVerb("GET"), RequestPath("${base.transactionsPath}/deleted"), null))

    // The matches list joins two full effective views, so identical in-flight
    // reads share one request instead of repeating the expensive query.
    private val matchesScope = CoroutineScope(Dispatchers.IO + kotlinx.coroutines.SupervisorJob())
    private val matchesGuard = Mutex()
    private var matchesInFlight: InFlightMatches? = null

    private fun matchesPath(page: MatchesOffset): RequestPath =
        RequestPath("${base.transactionsPath}/manual-matches?offset=${page.pageIndex}")

    suspend fun matches(offset: Int): String = matches(MatchesOffset(offset))

    // Clear only a finished flight, under NonCancellable so cleanup still runs
    // when the caller is cancelled. The identity check keeps a newer flight
    // for the same page intact.
    private suspend fun clearFinishedFlight(page: MatchesOffset, flight: kotlinx.coroutines.Deferred<String>) {
        withContext(NonCancellable) {
            matchesGuard.withLock {
                val current = matchesInFlight
                val isCurrentFlight = current?.page == page && current.result === flight
                if (isCurrentFlight && flight.isCompleted) matchesInFlight = null
            }
        }
    }

    private suspend fun matches(page: MatchesOffset): String {
        // Join the running flight first; a cancelled awaiter must not clear
        // it while the HTTP request is still going (that would duplicate it).
        val flight = matchesGuard.withLock {
            matchesInFlight?.takeIf { it.page == page && !it.result.isCompleted }?.result ?: run {
                lateinit var deferred: kotlinx.coroutines.Deferred<String>
                deferred = matchesScope.async {
                    try {
                        execute(ApiRequest(HttpVerb("GET"), matchesPath(page), null))
                    } finally {
                        // The flight's own completion clears the slot even if
                        // every awaiter cancelled before the request finished.
                        // A failed request must not cancel the shared scope for
                        // later flights, hence SupervisorJob.
                        withContext(NonCancellable) {
                            matchesGuard.withLock {
                                if (matchesInFlight?.result === deferred) matchesInFlight = null
                            }
                        }
                    }
                }
                matchesInFlight = InFlightMatches(page, deferred)
                deferred
            }
        }
        try {
            return flight.await()
        } finally {
            // Only a normally finished flight is cleared here. On cancellation
            // of this awaiter the request is still running, so the slot stays
            // for other callers; the async's own finally clears it at the end.
            if (flight.isCompleted) clearFinishedFlight(page, flight)
        }
    }
    suspend fun write(action: String, body: String): String? =
        write(ManualWriteCall(ManualWriteActionName(action), JsonText(body)))
    private suspend fun write(call: ManualWriteCall): String? {
        val response = execute(ApiRequest(HttpVerb("POST"), call.path(base), call.body))
        if (!call.creates) return null
        // Older servers may confirm a write without returning an undo target.
        val id = runCatching { JSONObject(response).opt("id") as? String }.getOrNull()
        return id?.takeIf { it.isNotBlank() && it.length <= 160 }
    }
    private suspend fun execute(request: ApiRequest): String {
        val wire = MobileRequest(
            request.verb.wire,
            "${trimmedOrigin}${request.path.route}",
            headers = mapOf("Accept" to "application/json", "Content-Type" to "application/json; charset=utf-8"),
            body = request.body?.text?.toByteArray(Charsets.UTF_8),
        )
        val response = transport.execute(auth.intercept(wire))
        val completed = ApiResponse(response.status, JsonText(response.body.toString(Charsets.UTF_8)))
        if (completed.succeeded) return completed.body.text
        throw failureFor(completed)
    }

    private fun failureFor(status: HttpStatusCode, body: JsonText): Exception =
        failureFor(ApiResponse(status.code, body))

    internal fun failureFor(status: Int, body: String): Exception =
        failureFor(HttpStatusCode(status), JsonText(body))
}
