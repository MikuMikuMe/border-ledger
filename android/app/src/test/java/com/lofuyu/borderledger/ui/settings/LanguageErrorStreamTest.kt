package com.lofuyu.borderledger.ui.settings

import com.lofuyu.borderledger.auth.MobileRequest
import java.net.InetAddress
import java.net.ServerSocket
import kotlin.concurrent.thread
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Test

class LanguageErrorStreamTest {
    @Test fun conflictBodyIsReadableOnTheRealHttpTransport() = runBlocking {
        val payload = """{"language":"zh-Hant","revision":4}"""
        ServerSocket(0,1,InetAddress.getLoopbackAddress()).use { listener ->
            listener.soTimeout = 5000
            val server = thread {
                listener.accept().use { connection ->
                    val input = connection.getInputStream().bufferedReader()
                    while (!input.readLine().isNullOrEmpty()) { /* consume headers */ }
                    val response = "HTTP/1.1 409 Conflict\r\nContent-Length: ${payload.length}\r\nConnection: close\r\n\r\n$payload"
                    connection.getOutputStream().write(response.toByteArray())
                }
            }
            val url = "http://127.0.0.1:${listener.localPort}/api/mobile/v1/account/language"
            val result = UrlConnectionPreferencesTransport().execute(MobileRequest("GET",url))
            assertEquals(409,result.statusCode)
            assertEquals(payload,result.body)
            server.join(5000)
        }
    }
}
