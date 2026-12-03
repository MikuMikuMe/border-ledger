package com.lofuyu.borderledger.api

import com.lofuyu.borderledger.auth.MobileRequest
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runInterruptible
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

/** Minimal owner-auth transport; full ledger/sync transports remain outside Task 5. */
class HttpWorkerOwnerLoginClient(
    private val origin: String,
    private val environment: String,
    private val callbackUrl: String,
    private val networkTimeoutMillis: Int = DEFAULT_NETWORK_TIMEOUT_MILLIS,
) : OwnerLoginClient {
    private val requestExecutor = Executors.newCachedThreadPool { runnable ->
        Thread(runnable, "border-ledger-http").apply { isDaemon = true }
    }

    override suspend fun startLogin(input: OwnerLoginStartRequest): OwnerLoginStartResponse {
        val body = JSONObject()
            .put("codeChallenge", input.codeChallenge)
            .put("state", input.state)
            .put("deviceId", input.deviceId)
            .put("environment", environment)
        val result = request { post("requests", body) }
            ?: throw TransportFailure.Retryable
        return OwnerLoginStartResponse(
            requestId = result.requiredString("requestId"),
            authorizationUrl = result.requiredString("authorizationUrl"),
            expiresAt = result.requiredString("expiresAt"),
        )
    }

    override suspend fun exchangeCode(input: OwnerCodeExchangeRequest): OwnerTokenResponse {
        val body = JSONObject()
            .put("requestId", input.requestId)
            .put("code", input.code)
            .put("verifier", input.verifier)
            .put("state", input.state)
            .put("deviceId", input.deviceId)
            .put("environment", environment)
            .put("callbackUrl", callbackUrl)
            .put("staySignedIn", input.staySignedIn)
        return parseTokenResponse(request { post("exchanges", body, input.idempotencyKey) })
    }

    override suspend fun refresh(input: OwnerRefreshRequest): OwnerTokenResponse = parseTokenResponse(
        request { post("refresh", idempotencyKey = input.idempotencyKey).withBearer(input.refreshToken) },
    )

    override suspend fun logout(accessToken: String) {
        request { post("logout").withBearer(accessToken) }
    }

    override suspend fun revoke(intent: RevocationIntent) {
        request { post("revocations").withBearer(intent.capability) }
    }

    private fun post(route: String, body: JSONObject? = null, idempotencyKey: String? = null): MobileRequest {
        val headers = buildMap {
            put("X-Ledger-Protocol", "2")
            if (idempotencyKey != null) put("Idempotency-Key", idempotencyKey)
            if (body != null) put("Content-Type", "application/json; charset=utf-8")
        }
        return MobileRequest("POST", origin.trimEnd('/') + "/api/mobile/v1/auth/" + route, headers, body?.toString()?.toByteArray(Charsets.UTF_8))
    }

    private suspend fun request(buildRequest: () -> MobileRequest): JSONObject? = runInterruptible(Dispatchers.IO) {
        val request = requestExecutor.submit<JSONObject?> { requestBlocking(buildRequest()) }
        try {
            request.get(networkTimeoutMillis.toLong(), TimeUnit.MILLISECONDS)
        } catch (_: TimeoutException) {
            request.cancel(true)
            throw TransportFailure.Offline
        } catch (error: ExecutionException) {
            throw error.cause ?: error
        } finally {
            request.cancel(true)
        }
    }

    private fun requestBlocking(request: MobileRequest): JSONObject? {
        val connection = request.openJsonConnection(networkTimeoutMillis)
        return try {
            request.body?.let { body -> connection.outputStream.use { it.write(body) } }
            readResponse(connection)
        } catch (error: TransportFailure) {
            throw error
        } catch (_: JSONException) {
            throw TransportFailure.Retryable
        } catch (_: IOException) {
            throw TransportFailure.Offline
        } finally {
            connection.disconnect()
        }
    }

    private fun readResponse(connection: HttpURLConnection): JSONObject? {
        val code = connection.responseCode
        if (code == HttpURLConnection.HTTP_NO_CONTENT) return null
        val stream = if (code in 200..299) connection.inputStream else connection.errorStream
        val responseText = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
        if (code !in 200..299) throw when (code) {
            HttpURLConnection.HTTP_UNAUTHORIZED, HttpURLConnection.HTTP_FORBIDDEN -> TransportFailure.Unauthorized
            409 -> TransportFailure.StaleRevocation
            426 -> TransportFailure.UpdateRequired
            else -> TransportFailure.Retryable
        }
        return if (responseText.isBlank()) null else JSONObject(responseText)
    }

    private fun parseTokenResponse(json: JSONObject?): OwnerTokenResponse {
        val value = requireNotNull(json)
        val scopes = value.optJSONArray("scopes").toStringList()
        return OwnerTokenResponse(
            accessToken = value.requiredString("accessToken"),
            refreshToken = value.requiredString("refreshToken"),
            expiresAt = value.requiredString("expiresAt"),
            scopes = scopes,
            revision = value.optInt("revision", 0).also { require(it > 0) },
            revocationCapability = value.requiredString("revocationCapability"),
            userId = value.requiredString("userId"),
            ledgerId = value.requiredString("ledgerId"),
        )
    }

    private fun JSONObject.requiredString(name: String): String = optString(name, "").takeIf { it.isNotEmpty() }
        ?: throw TransportFailure.Retryable

    private fun JSONArray?.toStringList(): List<String> {
        if (this == null) return emptyList()
        return List(length()) { index -> optString(index, "") }.filter { it.isNotEmpty() }
    }

    private companion object {
        const val DEFAULT_NETWORK_TIMEOUT_MILLIS = 10_000
    }
}
