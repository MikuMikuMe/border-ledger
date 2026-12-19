package com.lofuyu.borderledger.api

import com.lofuyu.borderledger.auth.ApiEnvironment
import com.lofuyu.borderledger.auth.MobileRequest
import com.lofuyu.borderledger.auth.OwnerAuthInterceptor
import com.lofuyu.borderledger.auth.OwnerCredentialProvider
import com.lofuyu.borderledger.budget.BudgetHttpTransport
import com.lofuyu.borderledger.recurring.RecurringHttpTransport
import org.json.JSONObject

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
    suspend fun matches(offset: Int): String {
        require(offset in 0..1_000_000)
        return request("GET", "$root/manual-matches?offset=$offset", null)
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
        throw when (response.status) {
            401, 403 -> TransportFailure.Unauthorized
            400, 404 -> com.lofuyu.borderledger.budget.BudgetRequestRejected()
            409 -> com.lofuyu.borderledger.budget.BudgetRevisionConflict()
            else -> TransportFailure.Retryable
        }
    }
}
