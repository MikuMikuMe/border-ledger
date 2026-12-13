package com.lofuyu.borderledger.ui.settings

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.lofuyu.borderledger.api.TransportFailure
import com.lofuyu.borderledger.auth.*
import java.net.ServerSocket
import java.net.InetAddress
import kotlin.concurrent.thread
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class AccountLanguagePreferencesTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val a = SessionBinding(LedgerIdentity("fixture-a","ledger-a"),"session-a")
    private val b = SessionBinding(LedgerIdentity("fixture-b","ledger-b"),"session-b")
    private val provider = object : OwnerCredentialProvider {
        var active: SessionBinding? = a
        override fun currentBinding() = active
        override suspend fun accessToken(): String? = null
        override suspend fun accessTokenFor(expected: SessionBinding) = "fixture".takeIf { expected == active }
    }
    private fun preferences(transport: PreferencesHttpTransport = UrlConnectionPreferencesTransport()) =
        AccountLanguagePreferences(context, "https://test.invalid", "instrumentation", provider, transport)

    @Test fun cacheFollowsAuthenticatedUserAcrossSessions() {
        val prefs = preferences()
        prefs.writeCache(a.epoch, "language-a")
        prefs.setLocale(a.epoch, "ja")
        assertEquals("ja", prefs.localizedContext(context).resources.configuration.locales[0].language)
        provider.active = b
        prefs.writeCache(b.epoch, "language-b")
        assertThrows(TransportFailure.Unauthorized::class.java) { prefs.readCache(a.epoch) }
        assertEquals("language-b", prefs.readCache(b.epoch))
        provider.active = a.copy(epoch="session-a-2")
        assertEquals("language-a", preferences().readCache("session-a-2"))
        provider.active = null
        prefs.writeCache("", "signed-out")
        assertEquals("signed-out", prefs.readCache(""))
        assertThrows(TransportFailure.Unauthorized::class.java) { prefs.readCache(b.epoch) }
    }

    @Test fun switchesDiscardInflightRead() = runBlocking {
        val prefs = preferences(object : PreferencesHttpTransport {
            override suspend fun execute(request: MobileRequest): PreferencesHttpResponse {
                provider.active = b
                return PreferencesHttpResponse(200,"""{"language":"ja","revision":1}""")
            }
        })
        val failure = runCatching { withContext(OwnerWork(a)) { prefs.read(a.epoch) } }.exceptionOrNull()
        assertTrue(failure is TransportFailure.Unauthorized)
    }

    @Test fun conflictSurvivesActualHttpURLConnection() = runBlocking {
        val body = """{"language":"fr","revision":3}"""
        ServerSocket(0, 1, InetAddress.getByName("127.0.0.1")).use { server ->
            server.soTimeout = 5000
            val writer = thread {
                server.accept().use { socket ->
                    val headers = socket.getInputStream().bufferedReader()
                    var length = 0
                    while (true) {
                        val line = headers.readLine() ?: break
                        if (line.isEmpty()) break
                        if (line.startsWith("Content-Length:", ignoreCase=true)) length = line.substringAfter(':').trim().toInt()
                    }
                    repeat(length) { headers.read() }
                    val bytes = "HTTP/1.1 409 Conflict\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n$body"
                    socket.getOutputStream().write(bytes.toByteArray())
                }
            }
            // Exercise the real Android HTTP stack against loopback without sending a credential.
            val transport = object : PreferencesHttpTransport {
                override suspend fun execute(request: MobileRequest): PreferencesHttpResponse {
                    assertEquals("PATCH", request.method)
                    assertEquals("2", request.headers["X-Ledger-Protocol"])
                    return UrlConnectionPreferencesTransport().execute(request.copy(
                        url="http://127.0.0.1:${server.localPort}/api/mobile/v1/account/language",
                        headers=mapOf("Content-Type" to "application/json")))
                }
            }
            val response = withContext(OwnerWork(a)) { preferences(transport).patch(a.epoch, "ja", 2.0) }
            assertEquals(mapOf("status" to 409, "language" to "fr", "revision" to 3.0), response)
            writer.join(5000)
        }
    }
}
