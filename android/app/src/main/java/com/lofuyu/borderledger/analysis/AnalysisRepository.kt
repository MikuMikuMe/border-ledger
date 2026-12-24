package com.lofuyu.borderledger.analysis
import com.lofuyu.borderledger.api.TransportFailure
import com.lofuyu.borderledger.auth.ApiEnvironment
import com.lofuyu.borderledger.auth.MobileRequest
import com.lofuyu.borderledger.auth.OwnerAuthInterceptor
import com.lofuyu.borderledger.auth.OwnerCredentialProvider
import com.lofuyu.borderledger.budget.BudgetHttpTransport
import com.lofuyu.borderledger.recurring.RecurringHttpResponse
import com.lofuyu.borderledger.recurring.RecurringHttpTransport
import org.json.JSONObject
class AnalysisFailure(val code:String):Exception()
private const val ROOT = "/api/mobile/v1/analysis"
private fun pulseOperation(payload: JSONObject): String {
    require(payload.opt("version") == 1)
    val operation = payload.getString("operation")
    require(operation in setOf("read", "preview", "edit", "forget", "confirm", "housekeeping"))
    if (operation == "housekeeping") require(payload.opt("action") in setOf("list", "history", "preview", "apply"))
    return operation
}

private fun toolName(pulse: JSONObject?): String? {
    val change = pulse?.optJSONObject("change") ?: return null
    if (change.opt("kind") != "tool" || change.opt("provider") != "openai") return null
    if (pulse.opt("operation") !in setOf("preview", "confirm")) return null
    return change.optString("tool").takeIf { it in setOf("web_search", "image_generation", "icon_suggestion") }
}

private fun jsonLong(value: Any?): Long? {
    return if (value is Int || value is Long) (value as Number).toLong() else null
}

private fun completeProof(proof: JSONObject): Boolean {
    val expiry = jsonLong(proof.opt("expiresAt")) ?: return false
    if (expiry <= System.currentTimeMillis() / 1000) return false
    return proof.length() == 3 && proof.optString("previewHash").matches(Regex("[0-9a-f]{64}")) &&
        proof.optString("nonce").matches(Regex("[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"))
}

private fun validIconRevision(revision: Any?): Boolean {
    val value = jsonLong(revision) ?: return false
    return value in 0L..9007199254740990L
}

private fun validIconTarget(target: JSONObject): Boolean {
    val id = target.opt("categoryId") as? String ?: return false
    return target.length() == 2 && id.length in 1..64 &&
        validIconRevision(target.opt("revision"))
}

private fun validTarget(change: JSONObject): Boolean {
    if (!change.has("target")) return change.length() == 4
    val target = change.optJSONObject("target") ?: return false
    return change.length() == 5 && validIconTarget(target)
}

private fun validConcept(change: JSONObject): Boolean {
    if (!validTarget(change)) return false
    val concept = change.opt("concept") as? String ?: return false
    val label = Regex("""[\p{L}][\p{L}\p{M} &'’-]*""")
    return concept.length <= 80 && concept == concept.trim() && label.matches(concept)
}

private fun confirmedImageRequest(pulse: JSONObject): Boolean {
    if (pulse.length() != 5 || pulse.opt("version") != 1) return false
    if (pulse.opt("operation") != "confirm" || pulse.opt("consent") != true) return false
    return toolName(pulse) == "image_generation"
}

private fun imageConfirmation(pulse: JSONObject): Boolean {
    if (!confirmedImageRequest(pulse)) return false
    if (!validConcept(pulse.getJSONObject("change"))) return false
    return completeProof(pulse.optJSONObject("proof") ?: return false)
}

// An approved question may look things up a few times before it is answered.
private fun confirmedQuestion(pulse: JSONObject?): Boolean {
    return pulse?.opt("operation") == "confirm" && pulse.optJSONObject("change")?.has("ask") == true
}

internal fun analysisTransport(pulse: JSONObject?): BudgetHttpTransport {
    // The Worker verifies the signature and enforces a 90 s image deadline and 4 MiB encoded draft.
    return if (pulse != null && imageConfirmation(pulse)) BudgetHttpTransport(100_000, 5 * 1024 * 1024)
    else BudgetHttpTransport(if (confirmedQuestion(pulse)) 100_000 else 40_000)
}

private val toolCodes = mapOf(
    400 to setOf("invalid_request"), 409 to setOf("preview_changed"),
    422 to setOf("unapproved_endpoint", "unsupported_model", "unverified_model", "not_configured",
        "credentials", "access_denied", "unsupported_tool", "refused", "incomplete", "invalid_result", "stopped"),
    429 to setOf("quota", "rate_limit"), 503 to setOf("unavailable", "timeout", "unknown_completion")
)
private val providerCodes = setOf("invalid_api_key", "insufficient_quota", "billing_hard_limit_reached",
    "rate_limit_exceeded", "permission_denied", "unsupported_tool", "unsupported_model", "model_not_found",
    "server_error", "content_policy_violation")
private val reasonPattern = Regex(
    "(?:(?:web search|image generation|this tool) is (?:disabled|not enabled|not available|not supported)" +
        "(?: for this (?:organization|account|model))?|rate limit (?:reached|exceeded)|insufficient quota|" +
        "permission denied|invalid api key|you exceeded your current quota)[.]?", RegexOption.IGNORE_CASE
)

private fun safeReason(input: JSONObject): String? =
    (input.opt("reason") as? String)?.takeIf { it.length <= 150 && reasonPattern.matches(it) }

private fun JSONObject.copyProviderDetails(input: JSONObject) {
    put("reason", safeReason(input) ?: JSONObject.NULL)
    (input.opt("providerCode") as? String)?.takeIf { it in providerCodes }?.let { put("providerCode", it) }
    (input.opt("requestId") as? String)?.takeIf { it.matches(Regex("req_[0-9a-f]{8,64}", RegexOption.IGNORE_CASE)) }
        ?.let { put("requestId", it) }
    (input.opt("retryAfterSeconds") as? Int)?.takeIf { it in 0..999999 }?.let { put("retryAfterSeconds", it) }
}

private fun providerErrorFailure(status: Int, code: String, pulse: JSONObject): JSONObject? =
    if (status == 422 && code == "provider_error") {
        JSONObject().put("code", "credentials").put("source", "provider")
            .put("mayHaveBeenCharged", pulse.opt("operation") == "confirm")
    } else null

private fun safeFailure(response: RecurringHttpResponse, pulse: JSONObject): JSONObject? {
    val status = response.status
    val body = parseJsonObject(response.body)
    val code = body.opt("code") as? String ?: return null
    providerErrorFailure(status, code, pulse)?.let { return it }
    if (code !in toolCodes[status].orEmpty()) return null
    val error = JSONObject().put("code", code)
    if (status in setOf(400, 409)) {
        val dispatched = pulse.opt("operation") == "confirm"
        return error.put("source", "local").put("mayHaveBeenCharged", dispatched && status == 409)
    }
    return providerFailure(body, error)
}

private fun providerFailure(body: JSONObject, error: JSONObject): JSONObject? {
    val source = body.opt("source")
    if (source !in setOf("local", "provider")) return null
    val charged = body.opt("mayHaveBeenCharged") as? Boolean ?: return null
    if (source == "provider") error.copyProviderDetails(body)
    return error.put("source", source).put("mayHaveBeenCharged", charged)
}

private fun parseJsonObject(bytes: ByteArray): JSONObject =
    try { JSONObject(bytes.toString(Charsets.UTF_8)) } catch (_: org.json.JSONException) { JSONObject() }

private fun unknownToolFailure(pulse: JSONObject): JSONObject {
    val dispatched = pulse.opt("operation") == "confirm"
    return JSONObject()
        .put("code", if (dispatched) "unknown_completion" else "unavailable")
        .put("source", "local").put("mayHaveBeenCharged", dispatched)
}

private fun toolFailure(pulse: JSONObject, response: RecurringHttpResponse?): String {
    val error = response?.let { safeFailure(it, pulse) } ?: unknownToolFailure(pulse)
    return JSONObject().put("version", 1).put("operation", pulse.getString("operation")).put("error", error).toString()
}

private fun validatePulseResponse(request: JSONObject, response: JSONObject) {
    val operation = pulseOperation(response)
    require(operation == request.opt("operation"))
    if (operation == "housekeeping") require(response.opt("action") == request.opt("action"))
    val tool = toolName(request) ?: return
    val field = if (operation == "confirm") "result" else "disclosure"
    val data = response.getJSONObject(field)
    require(data.opt("tool") == tool)
    if (operation == "confirm") requireCompletedTool(data, request)
}

private fun requireImageDraft(result: JSONObject, request: JSONObject) {
    if (request.getJSONObject("change").has("target")) {
        require(result.opt("format") == "alpha48")
        require(result.getString("draft").matches(Regex("[A-Za-z0-9+/]{3072}")))
    } else {
        require(result.opt("format") == "png")
        require(((result.opt("draft") as? String)?.length ?: 0) in 1..4 * 1024 * 1024)
    }
}

private fun requireCompletedTool(result: JSONObject, request: JSONObject) {
    require(result.opt("accountAccess") == "verified")
    require(result.optString("configurationRevision").isNotBlank())
    require(result.optString("model").isNotBlank())
    val tool = result.getString("tool")
    if (tool == "icon_suggestion") {
        require(result.getString("key").length in 1..64)
        require(result.getString("reason").length in 1..120)
    } else if (tool == "image_generation") {
        requireImageDraft(result, request)
    } else {
        require(!(result.opt("text") as? String).isNullOrBlank())
        require(result.getJSONArray("citations").length() > 0)
    }
}

private val simpleRoutes = mapOf(
    "settings" to ("GET" to ROOT),
    "configuration" to ("PUT" to "$ROOT/configuration"),
    "sharing" to ("PUT" to "$ROOT/sharing"),
    "preferences" to ("PUT" to "$ROOT/preferences"),
    "consent" to ("POST" to "$ROOT/consent"),
    "preview" to ("POST" to "$ROOT/preview"),
    "run" to ("POST" to "$ROOT/run"),
    "receipt" to ("POST" to "$ROOT/receipt"),
    "chat" to ("POST" to "$ROOT/chat"),
    "merchants" to ("GET" to "$ROOT/merchants"),
    "merchant_update" to ("PUT" to "$ROOT/merchants"),
    "merchant_suggest" to ("POST" to "$ROOT/merchants/suggest"),
    "ocr_settings" to ("GET" to "$ROOT/ocr/configuration"),
    "ocr_configuration" to ("PUT" to "$ROOT/ocr/configuration"),
    "ocr_remove" to ("DELETE" to "$ROOT/ocr/configuration"),
    "ocr_scan" to ("POST" to "$ROOT/ocr/scan"),
)

internal fun analysisRoute(action:String, body:String):Pair<String,String> {
    val limit=if(action=="ocr_scan") 6*1024*1024 else 16384
    require(body.toByteArray(Charsets.UTF_8).size <= limit)
    simpleRoutes[action]?.let { return it }
    if (action == "pulse") {
        pulseOperation(JSONObject(body))
        return "POST" to "$ROOT/pulse"
    }
    if (action == "remove") {
        val provider=JSONObject(body).getString("provider")
        require(provider in setOf("openai","anthropic","deepseek"))
        return "DELETE" to "$ROOT/configuration/$provider"
    }
    throw IllegalArgumentException("Invalid analysis action")
}
private val uncertainFailures = setOf(TransportFailure.Offline, TransportFailure.Unavailable, TransportFailure.Retryable)
private val statusFailures = mapOf<Int, () -> Exception>(
    422 to { AnalysisFailure("provider_authentication") },
    429 to { AnalysisFailure("provider_rate_limit") },
    400 to { TransportFailure.Unavailable },
    404 to { TransportFailure.Unavailable },
    409 to { TransportFailure.Unavailable },
)

private fun consentedPulseConfirmation(pulse: JSONObject?): Boolean {
    return pulse != null && pulse.length() == 5 && pulse.opt("version") == 1 &&
        pulse.opt("operation") == "confirm" && pulse.opt("consent") == true && pulse.optJSONObject("proof") != null
}

private fun validTextAskChange(change: JSONObject?): Boolean {
    if (change == null) return false
    val question = change.optJSONObject("ask")?.opt("question") as? String ?: return false
    return question.isNotBlank() && change.opt("kind") == "text" &&
        change.opt("provider") in setOf("openai", "anthropic", "deepseek") &&
        change.opt("from") is String && change.opt("to") is String && !change.has("purchase")
}

private fun textAskConfirmation(pulse: JSONObject?): Boolean {
    return consentedPulseConfirmation(pulse) && validTextAskChange(pulse?.optJSONObject("change"))
}

private fun asksNotSent(response: RecurringHttpResponse, pulse: JSONObject?): Boolean {
    return response.status == 409 && textAskConfirmation(pulse) &&
        parseJsonObject(response.body).opt("code") == "ask_not_sent"
}

class HttpWorkerAnalysisApi(
    private val origin: String, environment: String, credentials: OwnerCredentialProvider,
    private val transport: RecurringHttpTransport? = null
) {
    private val auth = OwnerAuthInterceptor(credentials, ApiEnvironment(origin, environment))

    suspend fun execute(action: String, body: String): String {
        val (method, path) = analysisRoute(action, body)
        val payload = if (method in setOf("PUT", "POST")) JSONObject(body) else null
        val pulse = payload.takeIf { action == "pulse" }
        val request = MobileRequest(method, "$origin$path",
            headers = mapOf("Accept" to "application/json", "Content-Type" to "application/json; charset=utf-8", "X-Pulse-Memory" to "2"),
            body = payload?.let { body.toByteArray(Charsets.UTF_8) })
        return executeAuthorized(auth.intercept(request), pulse)
    }

    private suspend fun executeAuthorized(request: MobileRequest, pulse: JSONObject?): String {
        val tool = pulse?.takeIf { toolName(it) != null }
        val response = try {
            (transport ?: analysisTransport(pulse)).execute(request)
        } catch (error: TransportFailure) {
            if (tool == null || error !in uncertainFailures) throw error
            return toolFailure(tool, null)
        }
        return decode(response, pulse, tool)
    }

    private fun decode(response: RecurringHttpResponse, pulse: JSONObject?, tool: JSONObject?): String {
        val status = response.status
        if (status in setOf(401, 403)) throw TransportFailure.Unauthorized
        if (status in 200..299) return checkedResponse(pulse, response)
        if (tool != null) return toolFailure(tool, response)
        throw failureFor(response, pulse)
    }

    private fun checkedResponse(pulse: JSONObject?, response: RecurringHttpResponse): String {
        val text = response.body.toString(Charsets.UTF_8)
        if (pulse == null) return text
        try {
            validatePulseResponse(pulse, JSONObject(text))
            return text
        } catch (error: Exception) {
            if (error !is org.json.JSONException && error !is IllegalArgumentException) throw error
            if (toolName(pulse) == null) throw error
            return toolFailure(pulse, null)
        }
    }

    private fun failureFor(response: RecurringHttpResponse, pulse: JSONObject?): Exception {
        if (asksNotSent(response, pulse)) return AnalysisFailure("ask_not_sent")
        if (response.status == 409 && pulse?.opt("operation") == "housekeeping") {
            return com.lofuyu.borderledger.review.ReviewRevisionConflict(null)
        }
        return statusFailures[response.status]?.invoke() ?: TransportFailure.Retryable
    }
}
