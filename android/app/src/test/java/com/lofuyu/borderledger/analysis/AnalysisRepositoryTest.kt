package com.lofuyu.borderledger.analysis
import com.lofuyu.borderledger.auth.MobileRequest
import com.lofuyu.borderledger.ownerCredentials
import com.lofuyu.borderledger.recurring.RecurringHttpResponse
import com.lofuyu.borderledger.recurring.RecurringHttpTransport
import com.lofuyu.borderledger.api.TransportFailure
import com.lofuyu.borderledger.budget.BudgetHttpTransport
import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.withTimeout
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.InetSocketAddress
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import java.util.zip.GZIPOutputStream
import org.junit.Assert.*
import org.junit.Test
class AnalysisRepositoryTest {
    @Test fun analysisActionsUseOnlyFixedPaths() {
        val root = "/api/mobile/v1/analysis"
        assertEquals("PUT" to "$root/preferences",analysisRoute("preferences","{}"))
        assertEquals("POST" to "$root/chat",analysisRoute("chat","{}"))
        assertEquals("GET" to "$root/merchants",analysisRoute("merchants","{}"))
        assertEquals("PUT" to "$root/merchants",analysisRoute("merchant_update","{}"))
        assertEquals("POST" to "$root/merchants/suggest",analysisRoute("merchant_suggest","{}"))
        assertThrows(IllegalArgumentException::class.java) { analysisRoute("chat","x".repeat(16385)) }
        assertThrows(IllegalArgumentException::class.java) { analysisRoute("merchants/other","{}") }
    }
    @Test fun receiptOcrHasSeparateFixedRoutesAndBoundedImagePayloads() {
        assertEquals("GET" to "/api/mobile/v1/analysis/ocr/configuration",analysisRoute("ocr_settings","{}"))
        assertEquals("PUT" to "/api/mobile/v1/analysis/ocr/configuration",analysisRoute("ocr_configuration","{}"))
        assertEquals("DELETE" to "/api/mobile/v1/analysis/ocr/configuration",analysisRoute("ocr_remove","{}"))
        assertEquals("POST" to "/api/mobile/v1/analysis/ocr/scan",analysisRoute("ocr_scan","x".repeat(20000)))
        assertThrows(IllegalArgumentException::class.java) { analysisRoute("preview","x".repeat(20000)) }
        assertThrows(IllegalArgumentException::class.java) { analysisRoute("ocr_scan","x".repeat(6*1024*1024+1)) }
    }
    @Test fun pulseRequiresKnownVersionAndOperationBeforeSendingOwnerRequest() = runTest {
        val calls = mutableListOf<MobileRequest>()
        val result = """{"version":1,"operation":"read","settings":{"defaultScreen":"chart","revision":1,"forgetGeneration":0}}"""
        val api = HttpWorkerAnalysisApi("https://pf.example", "sandbox", ownerCredentials("owner-token"), RecurringHttpTransport {
            calls.add(it)
            RecurringHttpResponse(200, result.encodeToByteArray())
        })
        val body = """{"version":1,"operation":"read"}"""
        assertEquals(result, api.execute("pulse", body))
        assertEquals("POST", calls.single().method)
        assertEquals("https://pf.example/api/mobile/v1/analysis/pulse", calls.single().url)
        assertEquals("Bearer owner-token", calls.single().headers["Authorization"])
        assertEquals("2", calls.single().headers["X-Pulse-Memory"])
        assertEquals(body, calls.single().body?.decodeToString())
        for (invalid in listOf("""{"version":"1","operation":"read"}""", """{"version":2,"operation":"edit"}""",
            """{"version":1,"operation":"tool"}""", """{"version":1,"operation":"undo"}""", """{"version":1,"operation":"../run"}""")) {
            assertThrows(IllegalArgumentException::class.java) { analysisRoute("pulse",invalid) }
        }
        for (operation in listOf("preview","edit","forget","confirm")) {
            assertEquals("POST" to "/api/mobile/v1/analysis/pulse", analysisRoute("pulse", body.replace("read",operation)))
        }
    }
    @Test fun pulseRejectsResponsesForAnotherVersionOrOperation() = runTest {
        val api = HttpWorkerAnalysisApi("https://pf.example", "sandbox", ownerCredentials("owner-token"), RecurringHttpTransport {
            RecurringHttpResponse(200, """{"version":2,"operation":"edit"}""".encodeToByteArray())
        })
        val result = runCatching { api.execute("pulse", """{"version":1,"operation":"read"}""") }
        assertTrue(result.isFailure)
    }
    private fun toolRequest(tool: String = "image_generation", operation: String = "confirm"): String {
        val change = JSONObject().put("kind", "tool").put("provider", "openai").put("tool", tool)
        if (tool == "image_generation") change.put("concept", "Tree")
        else change.put("name", "Shop").put("topic", "history").put("region", "Canada")
        val body = JSONObject().put("version", 1).put("operation", operation).put("change", change)
        if (operation == "confirm") {
            val proof = JSONObject().put("previewHash", "a".repeat(64)).put("nonce", "00000000-0000-4000-8000-000000000000")
                .put("expiresAt", System.currentTimeMillis() / 1000 + 300)
            body.put("proof", proof).put("consent", true)
        }
        return body.toString()
    }

    private fun textAskRequest(operation: String = "confirm", purchase: String? = null): String {
        val change = JSONObject().put("kind", "text").put("provider", "openai")
        if (purchase == null) {
            change.put("from", "2026-12-01").put("to", "2026-12-31")
                .put("ask", JSONObject().put("question", "How did spending change?"))
        } else change.put("purchase", purchase)
        val body = JSONObject().put("version", 1).put("operation", operation).put("change", change)
        if (operation == "confirm") {
            body.put("proof", JSONObject().put("previewHash", "a".repeat(64))
                .put("nonce", "00000000-0000-4000-8000-000000000000")
                .put("expiresAt", System.currentTimeMillis() / 1000 + 300)).put("consent", true)
        }
        return body.toString()
    }

    @Test fun askNotSentIsOnlyPropagatedForConfirmedTextAsk() = runTest {
        val ask = textAskRequest()
        val notSent = """{"code":"ask_not_sent"}"""
        val failure = runCatching { reply(409, notSent).execute("pulse", ask) }.exceptionOrNull()
        assertEquals("ask_not_sent", (failure as? AnalysisFailure)?.code)

        for (invalidAsk in listOf(
            JSONObject(),
            JSONObject().put("question", ""),
            JSONObject().put("question", "   "),
            JSONObject().put("question", 42),
        )) {
            val malformed = JSONObject(ask)
            malformed.getJSONObject("change").put("ask", invalidAsk)
            val ignored = runCatching { reply(409, notSent).execute("pulse", malformed.toString()) }.exceptionOrNull()
            assertSame("malformed ask $invalidAsk", TransportFailure.Unavailable, ignored)
        }

        val legacyStale = runCatching {
            reply(409, """{"code":"preview_changed"}""").execute("pulse", ask)
        }.exceptionOrNull()
        assertSame(TransportFailure.Unavailable, legacyStale)

        for ((action, request) in listOf(
            "pulse" to textAskRequest(operation = "preview"),
            "pulse" to textAskRequest(purchase = "Lunch at Metro"),
            "chat" to "{}",
        )) {
            val ignored = runCatching { reply(409, notSent).execute(action, request) }.exceptionOrNull()
            assertSame("$action $request", TransportFailure.Unavailable, ignored)
        }

        val toolFailure = JSONObject(reply(409, notSent).execute("pulse", toolRequest()))
            .getJSONObject("error")
        assertEquals("unknown_completion", toolFailure.getString("code"))
        assertTrue(toolFailure.getBoolean("mayHaveBeenCharged"))
    }

    private fun reply(status: Int, json: String) = HttpWorkerAnalysisApi(
        "https://pf.example", "sandbox", ownerCredentials("owner-token"),
        RecurringHttpTransport { RecurringHttpResponse(status, json.encodeToByteArray()) }
    )

    @Test fun staleHousekeepingDecisionsReachReviewWithoutChangingOtherFailures() = runTest {
        val request = """{"version":1,"operation":"housekeeping","action":"apply"}"""
        val api = reply(409, """{"code":"preview_changed"}""")
        val conflict = runCatching { api.execute("pulse", request) }.exceptionOrNull()
        assertTrue(conflict is com.lofuyu.borderledger.review.ReviewRevisionConflict)
        val read = """{"version":1,"operation":"read"}"""
        assertSame(TransportFailure.Unavailable, runCatching { api.execute("pulse", read) }.exceptionOrNull())
    }

    @Test fun housekeepingBindsEachActionToItsOwnResponse() = runTest {
        val body = """{"version":1,"operation":"housekeeping","action":"list"}"""
        val content = mapOf(
            "list" to """{"proposals":[{"id":"draft"}]}""", "history" to """{"history":[{"operationId":"first"}]}""",
            "preview" to """{"disclosure":{"decision":"undo"},"proof":{"nonce":"draft"}}""",
            "apply" to """{"operationId":"first","undone":true}"""
        )
        for ((action, payload) in content) {
            val request = body.replace("list", action)
            val response = JSONObject(payload).put("version", 1).put("operation", "housekeeping").put("action", action).toString()
            assertEquals(response, reply(200, response).execute("pulse", request))
        }
        assertThrows(IllegalArgumentException::class.java) { analysisRoute("pulse", body.replace("list", "undo")) }
        assertTrue(runCatching { reply(200, body.replace("list", "apply")).execute("pulse", body) }.isFailure)
    }

    @Test fun preservesToolFailureCodesAndPossibleCharges() = runTest {
        val statuses = mapOf(
            400 to listOf("invalid_request"), 409 to listOf("preview_changed"),
            422 to listOf("unapproved_endpoint", "unsupported_model", "unverified_model", "not_configured",
                "credentials", "access_denied", "unsupported_tool", "refused", "incomplete", "invalid_result", "stopped"),
            429 to listOf("quota", "rate_limit"), 503 to listOf("unavailable", "timeout", "unknown_completion")
        )
        for ((status, codes) in statuses) for (code in codes) {
            val body = JSONObject().put("code", code)
            if (status != 400 && status != 409) body.put("source", "local").put("mayHaveBeenCharged", status != 422)
            val result = JSONObject(reply(status, body.toString()).execute("pulse", toolRequest()))
            assertEquals(1, result.getInt("version"))
            assertEquals("confirm", result.getString("operation"))
            val error = result.getJSONObject("error")
            assertEquals(code, error.getString("code"))
            assertEquals("local", error.getString("source"))
            assertEquals(status in setOf(409, 429, 503), error.getBoolean("mayHaveBeenCharged"))
        }
    }

    @Test fun mapsProviderError422ToCredentialsForToolRequests() = runTest {
        val body = """{"code":"provider_error","message":"Provider authentication failed","error":"Provider authentication failed"}"""
        val confirmError = JSONObject(reply(422, body).execute("pulse", toolRequest())).getJSONObject("error")
        assertEquals("credentials", confirmError.getString("code"))
        assertEquals("provider", confirmError.getString("source"))
        assertTrue(confirmError.getBoolean("mayHaveBeenCharged"))
        val previewError = JSONObject(reply(422, body).execute("pulse", toolRequest(operation = "preview"))).getJSONObject("error")
        assertEquals("credentials", previewError.getString("code"))
        assertEquals("provider", previewError.getString("source"))
        assertFalse(previewError.getBoolean("mayHaveBeenCharged"))
    }

    @Test fun keepsOnlySafeProviderDetailsWithoutReflectingMessages() = runTest {
        val body = """{"source":"provider","code":"quota","mayHaveBeenCharged":true,"message":"sensitive",
            "requestId":"req_1234abcd","providerCode":"insufficient_quota","reason":"Insufficient quota.","retryAfterSeconds":120}"""
        val json = reply(429, body).execute("pulse", toolRequest("web_search"))
        val error = JSONObject(json).getJSONObject("error")
        assertFalse(json.contains("sensitive"))
        assertEquals("provider", error.getString("source"))
        assertEquals("Insufficient quota.", error.getString("reason"))
        assertEquals("insufficient_quota", error.getString("providerCode"))
        assertEquals("req_1234abcd", error.getString("requestId"))
        assertEquals(120, error.getInt("retryAfterSeconds"))
        val unsafe = body.replace("Insufficient quota.", "https://sensitive").replace("insufficient_quota", "sensitive")
            .replace("1234abcd", "sensitive").replace("120", "1000000")
        val sanitized = reply(429, unsafe).execute("pulse", toolRequest())
        assertFalse(sanitized.contains("sensitive"))
        assertFalse(sanitized.contains("retryAfterSeconds"))
        assertTrue(JSONObject(sanitized).getJSONObject("error").isNull("reason"))
    }

    @Test fun ambiguousToolDispatchCannotBecomeRetryableOrExposeResponse() = runTest {
        for (body in listOf("sensitive", """{"code":"quota","source":"provider","mayHaveBeenCharged":false}""")) {
            val safe = reply(503, body).execute("pulse", toolRequest())
            assertFalse(safe.contains("sensitive"))
            val error = JSONObject(safe).getJSONObject("error")
            assertEquals("unknown_completion", error.getString("code"))
            assertTrue(error.getBoolean("mayHaveBeenCharged"))
        }
        var attempts = 0
        val api = HttpWorkerAnalysisApi("https://pf.example", "sandbox", ownerCredentials("owner-token"),
            RecurringHttpTransport { attempts++; throw TransportFailure.Offline })
        assertEquals("unknown_completion", JSONObject(api.execute("pulse", toolRequest())).getJSONObject("error").getString("code"))
        assertEquals(1, attempts)
    }

    @Test fun authAndLegacyMappingsSurviveToolFailureHandling() = runTest {
        for (status in listOf(401, 403)) {
            assertSame(TransportFailure.Unauthorized, runCatching { reply(status, "{}").execute("pulse", toolRequest()) }.exceptionOrNull())
        }
        val legacy = runCatching { reply(422, "{}").execute("chat", "{}") }.exceptionOrNull()
        assertEquals("provider_authentication", (legacy as AnalysisFailure).code)
        val stale = """{"code":"preview_changed"}"""
        val preview = JSONObject(reply(409, stale).execute("pulse", toolRequest(operation = "preview")))
        assertEquals("preview", preview.getString("operation"))
        assertFalse(preview.getJSONObject("error").getBoolean("mayHaveBeenCharged"))
    }

    @Test fun doesNotPublishWrongToolResults() = runTest {
        val result = """{"version":1,"operation":"confirm","result":{"tool":"web_search","text":"Local shop",
            "model":"gpt-6-luna","accountAccess":"verified","configurationRevision":"demo",
            "citations":[{"title":"Source","url":"https://example.org","start":0,"end":5}]}}"""
        for (invalid in listOf(result, "sensitive", """{"version":1,"operation":"preview","disclosure":{"tool":"image_generation"}}""")) {
            val response = reply(200, invalid).execute("pulse", toolRequest())
            val safe = JSONObject(response).getJSONObject("error")
            assertEquals("unknown_completion", safe.getString("code"))
            assertTrue(safe.getBoolean("mayHaveBeenCharged"))
            assertFalse(response.contains("sensitive"))
        }
        assertEquals(result, reply(200, result).execute("pulse", toolRequest("web_search")))
        val incomplete = result.replace("verified", "unverified")
        val rejected = JSONObject(reply(200, incomplete).execute("pulse", toolRequest("web_search")))
        assertEquals("unknown_completion", rejected.getJSONObject("error").getString("code"))
    }

    private suspend fun localServer(
        respond: (HttpExchange) -> Unit,
        check: suspend (MobileRequest) -> Unit
    ) {
        val count = AtomicInteger()
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext("/") { exchange ->
            count.incrementAndGet()
            exchange.use { it.requestBody.readBytes(); respond(it) }
        }
        server.start()
        try {
            check(MobileRequest("POST", "http://127.0.0.1:${server.address.port}/", body = "{}".encodeToByteArray()))
            assertEquals(1, count.get())
        } finally { server.stop(0) }
    }

    @Test fun targetedImagesRequireAValidRevisionAndAnInertMask() = runTest {
        val body = JSONObject(toolRequest())
        val target = JSONObject().put("categoryId", "rent").put("revision", 1)
        body.getJSONObject("change").put("target", target)
        assertEquals(100_000, analysisTransport(body).readTimeoutMillis)
        val result = """{"version":1,"operation":"confirm","result":{"tool":"image_generation","model":"gpt-6-luna",
            "accountAccess":"verified","configurationRevision":"demo","format":"alpha48","draft":"${"A".repeat(3072)}"}}"""
        assertEquals(result, reply(200, result).execute("pulse", body.toString()))
        val bad = reply(200, result.replace("alpha48", "png")).execute("pulse", body.toString())
        assertEquals("unknown_completion", JSONObject(bad).getJSONObject("error").getString("code"))
        target.put("revision", -1)
        assertEquals(40_000, analysisTransport(body).readTimeoutMillis)
    }

    @Test fun imageLimitsAreExclusiveToReviewedImageConfirmation() {
        val body = JSONObject(toolRequest())
        val image = analysisTransport(body)
        assertEquals(100_000, image.readTimeoutMillis)
        assertEquals(5 * 1024 * 1024, image.maxResponseBytes)
        val expired = JSONObject(toolRequest()).also { it.getJSONObject("proof").put("expiresAt", 1) }
        val plain = listOf(null, expired, JSONObject(toolRequest("web_search")), JSONObject(toolRequest(operation = "preview")),
            JSONObject(toolRequest()).put("consent", false), JSONObject(toolRequest()).put("proof", JSONObject()),
            JSONObject(toolRequest()).put("operation", "edit"), JSONObject(toolRequest()).put("version", 2))
        for (request in plain) {
            val transport = analysisTransport(request)
            assertEquals(40_000, transport.readTimeoutMillis)
            assertEquals(1024 * 1024, transport.maxResponseBytes)
        }
    }

    @Test fun onlyAnApprovedQuestionWaitsLongerForItsAnswer() {
        fun question(operation: String, change: JSONObject) = JSONObject().put("version", 1).put("operation", operation).put("change", change)
        val ask = JSONObject().put("kind", "text").put("ask", JSONObject().put("question", "Am I doing all right?"))
        val approved = analysisTransport(question("confirm", ask))
        assertEquals(100_000, approved.readTimeoutMillis)
        assertEquals(1024 * 1024, approved.maxResponseBytes)
        assertEquals(40_000, analysisTransport(question("preview", ask)).readTimeoutMillis)
        assertEquals(40_000, analysisTransport(question("confirm", JSONObject().put("kind", "text"))).readTimeoutMillis)
        assertEquals(40_000, analysisTransport(null).readTimeoutMillis)
    }

    @Test fun imageTransportReadsFourMiBPlusMetadataButCapsErrorsAndOversizeReplies() = runBlocking {
        val image = analysisTransport(JSONObject(toolRequest()))
        val draft = ByteArray(4 * 1024 * 1024 + 512) { 65 }
        localServer({ it.sendResponseHeaders(200, 0); it.responseBody.write(draft) }) { request ->
            assertArrayEquals(draft, image.execute(request).body)
        }
        for ((status, size) in listOf(200 to 5 * 1024 * 1024 + 1, 422 to 1024 * 1024 + 1)) {
            val release = CountDownLatch(1)
            localServer({
                it.sendResponseHeaders(status, size.toLong())
                it.responseBody.write(0)
                it.responseBody.flush()
                release.await(3, TimeUnit.SECONDS)
            }) { request ->
                try {
                    val failure = withTimeout(1500) { runCatching { image.execute(request) }.exceptionOrNull() }
                    assertSame("status=$status", TransportFailure.Unavailable, failure)
                } finally { release.countDown() }
            }
        }
    }

    @Test fun transportCapsDecodedGzipAndChunkedBodies() = runBlocking {
        val over = ByteArray(1024 * 1024 + 1)
        val gzip = ByteArrayOutputStream().also { GZIPOutputStream(it).use { stream -> stream.write(over) } }.toByteArray()
        for (data in listOf(over, gzip)) {
            localServer({ exchange ->
                if (data === gzip) exchange.responseHeaders.add("Content-Encoding", "gzip")
                exchange.sendResponseHeaders(200, 0)
                exchange.responseBody.write(data)
            }) { request ->
                val failure = runCatching { BudgetHttpTransport().execute(request) }.exceptionOrNull()
                assertSame(TransportFailure.Unavailable, failure)
            }
        }
    }

    @Test fun transportDisconnectsCancelledPostWithoutReplay() = runBlocking {
        val started = CompletableDeferred<Unit>()
        val release = CountDownLatch(1)
        localServer({ started.complete(Unit); release.await(5, TimeUnit.SECONDS) }) { request ->
            val job = launch { BudgetHttpTransport().execute(request) }
            try {
                withTimeout(3000) { started.await() }
                withTimeout(1500) { job.cancelAndJoin() }
                assertTrue(job.isCancelled)
            } finally { release.countDown() }
        }
    }

    @Test fun transportNeverRetriesLostConfirmation() = runBlocking {
        localServer({ it.close() }) { request ->
            assertSame(TransportFailure.Offline, runCatching { BudgetHttpTransport().execute(request) }.exceptionOrNull())
        }
    }

    @Test fun requestsOnlyFixedRoutesWithOwnerAuthorization() = runTest {
        var request: MobileRequest? = null
        val api = HttpWorkerAnalysisApi("https://pf.example", "sandbox", ownerCredentials("owner-token"), RecurringHttpTransport {
            request=it; RecurringHttpResponse(200,"{}".encodeToByteArray())
        })
        val body = """{"provider":"openai","configurationRevision":"saved-revision"}"""
        api.execute("consent", body)
        assertEquals(body, request?.body?.decodeToString())
        assertEquals("POST",request?.method)
        assertEquals("https://pf.example/api/mobile/v1/analysis/consent",request?.url)
        assertEquals("Bearer owner-token",request?.headers?.get("Authorization"))
        assertThrows(IllegalArgumentException::class.java) { analysisRoute("../other", "{}") }
    }
}
