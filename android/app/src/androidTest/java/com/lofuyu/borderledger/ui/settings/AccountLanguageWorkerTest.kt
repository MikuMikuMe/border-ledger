package com.lofuyu.borderledger.ui.settings

import android.content.Intent
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.lofuyu.borderledger.BorderLedgerApplication
import com.lofuyu.borderledger.BuildConfig
import com.lofuyu.borderledger.react.ReactNativeActivity
import java.io.File
import java.time.Instant
import kotlinx.coroutines.delay
import androidx.test.platform.app.InstrumentationRegistry
import com.lofuyu.borderledger.auth.*
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith

/** Available only in the instrumentation APK. The host must explicitly provision disposable fixtures. */
@RunWith(AndroidJUnit4::class)
class AccountLanguageWorkerTest {
    private data class Client(val prefs: AccountLanguagePreferences, val binding: SessionBinding)

    private fun payload(loopback: String, run: String, name: String): JSONObject {
        val connection = URL("$loopback/__qa/mobile/$name").openConnection() as HttpURLConnection
        return try {
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 5000
            connection.readTimeout = 5000
            connection.setRequestProperty("X-QA-Run", run)
            JSONObject(connection.inputStream.bufferedReader().use { it.readText() })
        } finally { connection.disconnect() }
    }

    private fun fixture(loopback: String, run: String, name: String): Client {
        val payload = payload(loopback,run,name)
        val binding = SessionBinding(LedgerIdentity(payload.getString("userId"), payload.getString("ledgerId")), UUID.randomUUID().toString())
        val provider = object : OwnerCredentialProvider {
            override fun currentBinding() = binding
            override suspend fun accessToken(): String? = null
            override suspend fun accessTokenFor(expected: SessionBinding) = payload.getString("accessToken").takeIf { expected == binding }
        }
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        return Client(AccountLanguagePreferences(context,"https://fixture.invalid","instrumentation",provider,loopbackTransport("https://fixture.invalid",loopback)),binding)
    }

    private fun loopbackTransport(origin: String, loopback: String) = object : PreferencesHttpTransport {
            override suspend fun execute(request: MobileRequest): PreferencesHttpResponse {
                check(request.url == "$origin/api/mobile/v1/account/language")
                return UrlConnectionPreferencesTransport().execute(request.copy(url = "$loopback/api/mobile/v1/account/language"))
            }
        }

    private suspend fun Client.read() = withContext(OwnerWork(binding)) { prefs.read(binding.epoch) }
    private suspend fun Client.patch(tag: String, revision: Double) = withContext(OwnerWork(binding)) { prefs.patch(binding.epoch,tag,revision) }

    @Test fun interactive() = runBlocking {
        val args = InstrumentationRegistry.getArguments()
        val run = args.getString("qaRun").orEmpty()
        assumeTrue("Interactive disposable fixture only", args.getString("qaInteractive") == "1" && run.isNotEmpty())
        val port = requireNotNull(args.getString("qaPort")?.toIntOrNull())
        require(port in 1024..65535)
        val host = "127.0.0.1:$port"
        check(BuildConfig.DEBUG && BuildConfig.APPLICATION_ID == "com.lofuyu.borderledger.languageqa")
        check(BuildConfig.MOBILE_API_ORIGIN == "https://$host")
        val app = InstrumentationRegistry.getInstrumentation().targetContext.applicationContext as BorderLedgerApplication
        val container = app.container
        val fixture = payload("http://$host",run,"owner")
        val identity = LedgerIdentity(fixture.getString("userId"),fixture.getString("ledgerId"))
        val epoch = UUID.randomUUID().toString()
        val records = container.ownerSessionStore
        check(records.readSession() == null) { "Use a fresh disposable QA installation" }
        val ready = File(app.cacheDir,"qa-language-ready")
        val stop = File(app.cacheDir,"qa-language-stop")
        stop.delete()
        try {
            records.writeSession(OwnerSessionRecord(accessToken=fixture.getString("accessToken"),
                refreshToken="",expiresAt=Instant.now().plusSeconds(1200).toString(),scopes=listOf("ledger:read","preferences:write"),
                revision=1,revocationCapability="",deviceId=null,pendingDestination="settings",identity=identity,epoch=epoch))
            container.ownerSessionManager.restore()
            check(container.ownerSessionManager.currentBinding() == SessionBinding(identity,epoch))
            // Only this test process replaces the language transport. Every other API is still pinned to loopback.
            val preferences = AccountLanguagePreferences(app,BuildConfig.MOBILE_API_ORIGIN,BuildConfig.MOBILE_ENVIRONMENT,
                container.ownerSessionManager, loopbackTransport(BuildConfig.MOBILE_API_ORIGIN,"http://$host"))
            container.javaClass.getDeclaredField("accountLanguage").apply { isAccessible = true }.set(container, preferences)
            ActivityScenario.launch<ReactNativeActivity>(Intent(app,ReactNativeActivity::class.java)).use {
                ready.writeText("active")
                val deadline = android.os.SystemClock.elapsedRealtime() + 600_000
                while (!stop.exists() && android.os.SystemClock.elapsedRealtime() < deadline) delay(250)
                check(stop.exists()) { "Interactive QA timed out" }
            }
        } finally {
            ready.delete()
            stop.delete()
            records.clearSession()
        }
    }

    @Test fun roundTripAndConflict() = runBlocking {
        val args = InstrumentationRegistry.getArguments()
        val run = args.getString("qaRun").orEmpty()
        assumeTrue("Requires a disposable local Worker",run.isNotEmpty())
        val port = args.getString("qaPort")?.toIntOrNull() ?: 18197
        require(port in 1024..65535)
        val loopback = "http://127.0.0.1:$port"
        val owner = fixture(loopback,run,"owner")
        val second = fixture(loopback,run,"second")
        val before = second.read()
        val baseline = owner.read()
        assertEquals(200,baseline["status"])
        val revision = baseline["revision"] as Double
        val updated = owner.patch("ja",revision)
        assertEquals(mapOf("status" to 200,"language" to "ja","revision" to revision+1),updated)
        assertEquals(updated,owner.read())
        assertEquals(updated + ("status" to 409),owner.patch("fr",revision))
        assertEquals(before,second.read())
    }
}
