package com.lofuyu.borderledger.budget

import com.lofuyu.borderledger.api.TransportFailure
import com.lofuyu.borderledger.auth.MobileRequest
import com.lofuyu.borderledger.recurring.RecurringHttpResponse
import com.lofuyu.borderledger.recurring.RecurringHttpTransport
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.suspendCancellableCoroutine
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.zip.GZIPInputStream
import kotlin.coroutines.EmptyCoroutineContext

private const val DEFAULT_LIMIT = 1024 * 1024

internal class BudgetHttpTransport(
    internal val readTimeoutMillis: Int = 15_000,
    internal val maxResponseBytes: Int = DEFAULT_LIMIT,
    private val onServerDate: ((Long) -> Unit)? = null,
) : RecurringHttpTransport {
    override suspend fun execute(request: MobileRequest): RecurringHttpResponse = suspendCancellableCoroutine { pending ->
        Dispatchers.IO.dispatch(pending.context) {
            pending.resumeWith(runCatching {
                pending.context.ensureActive()
                val connection = try { openConnection(request) } catch (_: IOException) { throw TransportFailure.Offline }
                pending.invokeOnCancellation {
                    // A disconnect can itself wait for the reader. Keep it off the cancelling thread.
                    Dispatchers.IO.dispatch(EmptyCoroutineContext) { connection.disconnect() }
                }
                try {
                    pending.context.ensureActive()
                    executeBlocking(connection, request)
                } finally { connection.disconnect() }
            })
        }
    }

    private fun openConnection(request: MobileRequest): HttpURLConnection =
        (URL(request.url).openConnection() as HttpURLConnection).apply {
            requestMethod = request.method
            instanceFollowRedirects = false
            connectTimeout = 15_000
            readTimeout = readTimeoutMillis
            request.headers.forEach { (name, value) -> setRequestProperty(name, value) }
            setRequestProperty("Cache-Control", "no-store")
            request.body?.let {
                doOutput = true
                // Do not buffer POSTs for transparent retry after a lost reply.
                setFixedLengthStreamingMode(it.size)
            }
        }

    private fun readResponse(stream: InputStream, limit: Int): ByteArray {
        val output = ByteArrayOutputStream()
        val buffer = ByteArray(8192)
        while (true) {
            val count = stream.read(buffer, 0, minOf(buffer.size, limit - output.size() + 1))
            if (count < 0) return output.toByteArray()
            if (output.size() + count > limit) throw TransportFailure.Unavailable
            output.write(buffer, 0, count)
        }
    }

    private fun responseBody(connection: HttpURLConnection, success: Boolean): ByteArray {
        val limit = if (success) maxResponseBytes else DEFAULT_LIMIT
        val length = connection.getHeaderField("Content-Length")?.toLongOrNull()
        if (length != null && length > limit) throw TransportFailure.Unavailable
        val input = if (success) connection.inputStream else connection.errorStream ?: return ByteArray(0)
        return input.use { decode(it, connection.contentEncoding, limit) }
    }

    private fun decode(input: InputStream, encoding: String?, limit: Int): ByteArray =
        when (encoding?.lowercase()) {
            null, "identity" -> readResponse(input, limit)
            "gzip" -> GZIPInputStream(input).use { readResponse(it, limit) }
            else -> throw TransportFailure.Unavailable
        }

    private fun executeBlocking(connection: HttpURLConnection, request: MobileRequest): RecurringHttpResponse {
        return try {
            request.body?.let { bytes -> connection.outputStream.use { it.write(bytes) } }
            val status = connection.responseCode
            if (status in 200..299) onServerDate?.invoke(connection.date)
            RecurringHttpResponse(status, responseBody(connection, status in 200..299))
        } catch (_: IOException) { throw TransportFailure.Offline }
    }
}
