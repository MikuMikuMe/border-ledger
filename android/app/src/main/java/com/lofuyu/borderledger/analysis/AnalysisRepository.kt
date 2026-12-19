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

private fun completeProof(proof: JSONObject): Boolean {
    val expiry = proof.opt("expiresAt")
    if (expiry !is Int && expiry !is Long) return false
    if ((expiry as Number).toLong() <= System.currentTimeMillis() / 1000) return false
    return proof.length() == 3 && proof.optString("previewHash").matches(Regex("[0-9a-f]{64}")) &&
        proof.optString("nonce").matches(Regex("[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"))
}

private fun validIconRevision(revision: Any?): Boolean {
    if (revision !is Int && revision !is Long) return false
    return (revision as Number).toLong() in 0L..9007199254740990L
}

private fun validTarget(change: JSONObject): Boolean {
    if (!change.has("target")) return change.length() == 4
    val target = change.optJSONObject("target") ?: return false
    val id = target.opt("categoryId") as? String ?: return false
    return change.length() == 5 && target.length() == 2 && id.length in 1..64 &&
        validIconRevision(target.opt("revision"))
}

private fun validConcept(change: JSONObject): Boolean {
    if (!validTarget(change)) return false
    val concept = change.opt("concept") as? String ?: return false
    val label = Regex("""[\p{L}][\p{L}\p{M} &'’-]*""")
    return concept.length <= 80 && concept == concept.trim() && label.matches(concept)
}

private fun imageConfirmation(pulse: JSONObject): Boolean {
    if (pulse.length() != 5 || pulse.opt("version") != 1) return false
    if (pulse.opt("operation") != "confirm" || pulse.opt("consent") != true) return false
    if (toolName(pulse) != "image_generation") return false
    if (!validConcept(pulse.getJSONObject("change"))) return false
    return completeProof(pulse.optJSONObject("proof") ?: return false)
}

internal fun analysisTransport(pulse: JSONObject?): BudgetHttpTransport {
    // The Worker verifies the signature and enforces a 90 s image deadline and 4 MiB encoded draft.
    return if (pulse != null && imageConfirmation(pulse)) BudgetHttpTransport(100_000, 5 * 1024 * 1024)
    else BudgetHttpTransport(40_000)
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

private fun JSONObject.copyProviderDetails(input: JSONObject) {
    val reason = (input.opt("reason") as? String)?.takeIf { it.length <= 150 && reasonPattern.matches(it) }
    put("reason", reason ?: JSONObject.NULL)
    (input.opt("providerCode") as? String)?.takeIf { it in providerCodes }?.let { put("providerCode", it) }
    (input.opt("requestId") as? String)?.takeIf { it.matches(Regex("req_[0-9a-f]{8,64}", RegexOption.IGNORE_CASE)) }
        ?.let { put("requestId", it) }
    (input.opt("retryAfterSeconds") as? Int)?.takeIf { it in 0..999999 }?.let { put("retryAfterSeconds", it) }
}

private fun safeFailure(status: Int, body: JSONObject, dispatched: Boolean): JSONObject? {
    val code = body.opt("code") as? String ?: return null
    if (code !in toolCodes[status].orEmpty()) return null
    val error = JSONObject().put("code", code)
    if (status == 400 || status == 409) {
        return error.put("source", "local").put("mayHaveBeenCharged", dispatched && status == 409)
    }
    return providerFailure(body, error)
}

private fun providerFailure(body: JSONObject, error: JSONObject): JSONObject? {
    val source = body.opt("source")
    if (source != "local" && source != "provider") return null
    val charged = body.opt("mayHaveBeenCharged") as? Boolean ?: return null
    if (source == "provider") error.copyProviderDetails(body)
    return error.put("source", source).put("mayHaveBeenCharged", charged)
}

private fun toolFailure(pulse: JSONObject, status: Int, text: String): String {
    val dispatched = pulse.opt("operation") == "confirm"
    val body = try { JSONObject(text) } catch (_: org.json.JSONException) { JSONObject() }
    val error = safeFailure(status, body, dispatched) ?: JSONObject()
        .put("code", if (dispatched) "unknown_completion" else "unavailable")
        .put("source", "local").put("mayHaveBeenCharged", dispatched)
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
    if (operation == "confirm") requireCompletedTool(data, tool, request.getJSONObject("change").has("target"))
}

private fun requireCompletedTool(result: JSONObject, tool: String, targeted: Boolean) {
    require(result.opt("accountAccess") == "verified")
    require(result.optString("configurationRevision").isNotBlank())
    require(result.optString("model").isNotBlank())
    if (tool == "icon_suggestion") {
        require(result.getString("key").length in 1..64)
        require(result.getString("reason").length in 1..120)
    } else if (tool == "image_generation" && targeted) {
        require(result.opt("format") == "alpha48")
        require(result.getString("draft").matches(Regex("[A-Za-z0-9+/]{3072}")))
    } else if (tool == "image_generation") {
        require(result.opt("format") == "png")
        require(((result.opt("draft") as? String)?.length ?: 0) in 1..4 * 1024 * 1024)
    } else {
        require(!(result.opt("text") as? String).isNullOrBlank())
        require(result.getJSONArray("citations").length() > 0)
    }
}

internal fun analysisRoute(action:String, body:String):Pair<String,String> {
    val limit=if(action=="ocr_scan") 6*1024*1024 else 16384
    require(body.toByteArray(Charsets.UTF_8).size <= limit)
    return when(action) {
        "pulse" -> {
            pulseOperation(JSONObject(body))
            "POST" to "$ROOT/pulse"
        }
        "settings" -> "GET" to ROOT
        "configuration", "sharing", "preferences" -> "PUT" to "$ROOT/$action"
        "consent", "preview", "run", "receipt", "chat" -> "POST" to "$ROOT/$action"
        "merchants" -> "GET" to "$ROOT/merchants"
        "merchant_update" -> "PUT" to "$ROOT/merchants"
        "merchant_suggest" -> "POST" to "$ROOT/merchants/suggest"
        "ocr_settings" -> "GET" to "$ROOT/ocr/configuration"
        "ocr_configuration" -> "PUT" to "$ROOT/ocr/configuration"
        "ocr_remove" -> "DELETE" to "$ROOT/ocr/configuration"
        "ocr_scan" -> "POST" to "$ROOT/ocr/scan"
        "remove" -> {
            val provider=JSONObject(body).getString("provider")
            require(provider in setOf("openai","anthropic","deepseek"))
            "DELETE" to "$ROOT/configuration/$provider"
        }
        else -> throw IllegalArgumentException("Invalid analysis action")
    }
}
private val uncertainFailures = setOf(TransportFailure.Offline, TransportFailure.Unavailable, TransportFailure.Retryable)

class HttpWorkerAnalysisApi(
    private val origin: String, environment: String, credentials: OwnerCredentialProvider,
    private val transport: RecurringHttpTransport? = null
) {
    private val auth = OwnerAuthInterceptor(credentials, ApiEnvironment(origin, environment))

    suspend fun execute(action: String, body: String): String {
        val (method, path) = analysisRoute(action, body)
        val payload = if (method == "PUT" || method == "POST") JSONObject(body) else null
        val pulse = payload.takeIf { action == "pulse" }
        val request = MobileRequest(method, "$origin$path",
            headers = mapOf("Accept" to "application/json", "Content-Type" to "application/json; charset=utf-8"),
            body = payload?.let { body.toByteArray(Charsets.UTF_8) })
        return executeAuthorized(auth.intercept(request), pulse)
    }

    private suspend fun executeAuthorized(request: MobileRequest, pulse: JSONObject?): String {
        val tool = pulse?.takeIf { toolName(it) != null }
        val response = try {
            (transport ?: analysisTransport(pulse)).execute(request)
        } catch (error: TransportFailure) {
            if (tool == null || error !in uncertainFailures) throw error
            return toolFailure(tool, 0, "")
        }
        return decode(response, pulse, tool)
    }

    private fun decode(response: RecurringHttpResponse, pulse: JSONObject?, tool: JSONObject?): String {
        val status = response.status
        if (status == 401 || status == 403) throw TransportFailure.Unauthorized
        val text = response.body.toString(Charsets.UTF_8)
        if (status in 200..299) return checkedResponse(pulse, text)
        if (tool != null) return toolFailure(tool, status, text)
        throw failureFor(status, pulse)
    }

    private fun checkedResponse(pulse: JSONObject?, text: String): String {
        if (pulse == null) return text
        try {
            validatePulseResponse(pulse, JSONObject(text))
            return text
        } catch (error: Exception) {
            if (error !is org.json.JSONException && error !is IllegalArgumentException) throw error
            if (toolName(pulse) == null) throw error
            return toolFailure(pulse, 0, "")
        }
    }

    private fun failureFor(status: Int, pulse: JSONObject?): Exception = when (status) {
        422 -> AnalysisFailure("provider_authentication")
        429 -> AnalysisFailure("provider_rate_limit")
        409 -> if (pulse?.opt("operation") == "housekeeping") {
            com.lofuyu.borderledger.review.ReviewRevisionConflict(null)
        } else TransportFailure.Unavailable
        400, 404 -> TransportFailure.Unavailable
        else -> TransportFailure.Retryable
    }
}
