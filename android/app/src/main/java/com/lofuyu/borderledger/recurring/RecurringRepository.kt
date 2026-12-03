package com.lofuyu.borderledger.recurring

import com.lofuyu.borderledger.api.TransportFailure
import com.lofuyu.borderledger.auth.ApiEnvironment
import com.lofuyu.borderledger.auth.MobileRequest
import com.lofuyu.borderledger.auth.OwnerAuthInterceptor
import com.lofuyu.borderledger.auth.OwnerCredentialProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.nio.charset.StandardCharsets

data class RecurringQuery(
    val cursor: String? = null,
    val limit: Int = 50,
    val currency: String? = null,
    val classification: String? = null,
)

data class RecurringDateRange(val startDate: String, val endDate: String)
data class RecurringDetailQuery(val id: String, val cursor: String? = null, val limit: Int = 50)
data class RecurringClassificationChange(val id: String, val expectedRevision: Int, val classification: String)
data class RecurringPlanCreation(val operationId: String, val plan: RecurringPlanInput)
data class RecurringPlanUpdate(val id: String, val expectedRevision: Int, val plan: RecurringPlanInput)

class RecurringRevisionConflict(val currentRevision: Int) : IOException("The recurring stream changed; refresh before saving.")

interface OwnerRecurringApi {
    suspend fun readPage(query: RecurringQuery = RecurringQuery()): RecurringPageDto
    suspend fun readSummary(query: RecurringDateRange): RecurringSummaryDto
    suspend fun readDetail(query: RecurringDetailQuery): RecurringDetailDto
    suspend fun classify(change: RecurringClassificationChange): RecurringClassificationAck
    suspend fun readPlans(): List<RecurringPlanDto> = throw UnsupportedOperationException()
    suspend fun readOccurrences(query: RecurringDateRange): List<PlanOccurrenceDto> = throw UnsupportedOperationException()
    suspend fun createPlan(creation: RecurringPlanCreation): RecurringPlanDto = throw UnsupportedOperationException()
    suspend fun updatePlan(update: RecurringPlanUpdate): RecurringPlanDto = throw UnsupportedOperationException()
}

class RecurringRepository(api: OwnerRecurringApi) : OwnerRecurringApi by api

data class RecurringHttpResponse(val status: Int, val body: ByteArray)

fun interface RecurringHttpTransport {
    suspend fun execute(request: MobileRequest): RecurringHttpResponse
}

class HttpWorkerRecurringApi(
    private val origin: String,
    environment: String,
    ownerCredentials: OwnerCredentialProvider,
    private val transport: RecurringHttpTransport = UrlConnectionRecurringHttpTransport(),
) : OwnerRecurringApi {
    private val ownerInterceptor = OwnerAuthInterceptor(ownerCredentials, ApiEnvironment(origin, environment))

    override suspend fun readPage(query: RecurringQuery): RecurringPageDto = readJson(
        path("/api/mobile/v1/recurring", buildMap {
            query.cursor?.let { put("cursor", it) }
            put("limit", query.limit.toString())
            query.currency?.let { put("currency", it) }
            query.classification?.let { put("classification", it) }
        }),
    ).let(RecurringJson::decodePage)

    override suspend fun readSummary(query: RecurringDateRange): RecurringSummaryDto = readJson(
        path("/api/mobile/v1/recurring/summary", mapOf("startDate" to query.startDate, "endDate" to query.endDate)),
    ).let(RecurringJson::decodeSummary)

    override suspend fun readDetail(query: RecurringDetailQuery): RecurringDetailDto = readJson(
        path("/api/mobile/v1/recurring/${encode(query.id)}", buildMap {
            query.cursor?.let { put("cursor", it) }
            put("limit", query.limit.toString())
        }),
    ).let(RecurringJson::decodeDetail)

    override suspend fun classify(change: RecurringClassificationChange): RecurringClassificationAck {
        val response = execute(
            MobileRequest(
                method = "PATCH",
                url = "$origin/api/mobile/v1/recurring/${encode(change.id)}/classification",
                headers = mapOf("Accept" to "application/json", "Content-Type" to "application/json; charset=utf-8"),
                body = RecurringJson.classificationBody(change.expectedRevision, change.classification).toByteArray(StandardCharsets.UTF_8),
            ),
        )
        return RecurringJson.decodeClassificationAck(response)
    }

    override suspend fun readPlans(): List<RecurringPlanDto> = readJson("/api/mobile/v1/recurring-plans").let(RecurringPlanJson::decodePlans)

    override suspend fun readOccurrences(query: RecurringDateRange): List<PlanOccurrenceDto> =
        readJson(path("/api/mobile/v1/recurring-plans/occurrences", mapOf("from" to query.startDate, "to" to query.endDate)))
            .let(RecurringPlanJson::decodeOccurrences)

    override suspend fun createPlan(creation: RecurringPlanCreation): RecurringPlanDto =
        planWrite(
            "POST",
            "/api/mobile/v1/recurring-plans",
            JSONObject().put("operationId", creation.operationId).put("plan", RecurringPlanJson.body(creation.plan)),
        )

    override suspend fun updatePlan(update: RecurringPlanUpdate): RecurringPlanDto =
        planWrite(
            "PATCH",
            "/api/mobile/v1/recurring-plans/${encode(update.id)}",
            JSONObject().put("expectedRevision", update.expectedRevision).put("plan", RecurringPlanJson.body(update.plan)),
        )

    private suspend fun planWrite(method: String, path: String, body: JSONObject): RecurringPlanDto {
        val request = MobileRequest(method, "$origin$path", headers = mapOf("Accept" to "application/json", "Content-Type" to "application/json; charset=utf-8"), body = body.toString().toByteArray(StandardCharsets.UTF_8))
        val response = transport.execute(ownerInterceptor.intercept(request))
        return planWriteResponse(response.status, response.body)
    }

    private suspend fun readJson(path: String): ByteArray = execute(
        MobileRequest("GET", "$origin$path", headers = mapOf("Accept" to "application/json")),
    )

    private suspend fun execute(request: MobileRequest): ByteArray {
        val response = transport.execute(ownerInterceptor.intercept(request))
        return when (response.status) {
            in 200..299 -> response.body
            409 -> {
                val current = runCatching { JSONObject(String(response.body, StandardCharsets.UTF_8)).optInt("currentRevision", -1) }.getOrDefault(-1)
                throw RecurringRevisionConflict(current.coerceAtLeast(0))
            }
            401, 403 -> throw TransportFailure.Unauthorized
            404 -> throw TransportFailure.Unavailable
            else -> throw TransportFailure.Retryable
        }
    }

    private fun path(base: String, query: Map<String, String>): String = query.entries.joinToString("&", prefix = "$base?") { "${encode(it.key)}=${encode(it.value)}" }
    private fun encode(value: String): String = URLEncoder.encode(value, StandardCharsets.UTF_8.name()).replace("+", "%20")
}

private class UrlConnectionRecurringHttpTransport : RecurringHttpTransport {
    override suspend fun execute(request: MobileRequest): RecurringHttpResponse = withContext(Dispatchers.IO) {
        executeBlocking(request)
    }

    private fun executeBlocking(request: MobileRequest): RecurringHttpResponse {
        val connection = openConnection(request)
        return try {
            request.body?.let { body -> connection.outputStream.use { it.write(body) } }
            readResponse(connection)
        } catch (error: TransportFailure) {
            throw error
        } catch (_: IOException) {
            throw TransportFailure.Offline
        } finally {
            connection.disconnect()
        }
    }

    private fun openConnection(request: MobileRequest): HttpURLConnection = try {
        (URL(request.url).openConnection() as HttpURLConnection).apply {
            requestMethod = request.method
            connectTimeout = 15_000
            readTimeout = 15_000
            setRequestProperty("Cache-Control", "no-store")
            request.headers.forEach { (name, value) -> setRequestProperty(name, value) }
            if (request.body != null) doOutput = true
        }
    } catch (_: IOException) {
        throw TransportFailure.Offline
    }

    private fun readResponse(connection: HttpURLConnection): RecurringHttpResponse {
        val status = connection.responseCode
        val input = if (status in 200..299) connection.inputStream else connection.errorStream
        val body = input?.use { stream ->
            val bytes = stream.readBytes()
            if (bytes.size > 512 * 1024) throw TransportFailure.Unavailable
            bytes
        } ?: ByteArray(0)
        return RecurringHttpResponse(status, body)
    }
}
