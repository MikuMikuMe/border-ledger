package com.lofuyu.borderledger.ui.settings

import android.content.Context
import android.content.res.Configuration
import android.content.res.Resources
import android.view.ContextThemeWrapper
import java.util.Locale
import com.lofuyu.borderledger.api.TransportFailure
import com.lofuyu.borderledger.auth.ApiEnvironment
import com.lofuyu.borderledger.auth.MobileRequest
import com.lofuyu.borderledger.auth.OwnerAuthInterceptor
import com.lofuyu.borderledger.auth.OwnerCredentialProvider
import com.lofuyu.borderledger.auth.OwnerWork
import com.lofuyu.borderledger.auth.SessionBinding
import kotlin.coroutines.coroutineContext
import org.json.JSONObject
import java.io.IOException

internal class AccountLanguagePreferences(
    context: Context,
    private val origin: String,
    private val environment: String,
    private val owner: OwnerCredentialProvider,
    private val transport: PreferencesHttpTransport = UrlConnectionPreferencesTransport(),
) {
    private val prefs = context.getSharedPreferences("account_language", Context.MODE_PRIVATE)
    private val auth = OwnerAuthInterceptor(owner, ApiEnvironment(origin, environment))

    fun deviceLocales(): List<String> {
        val locales = Resources.getSystem().configuration.locales
        return listOfNotNull(prefs.getString(cacheKey(null), null)?.takeIf { it in supported }) +
            (0 until locales.size()).map { locales[it].toLanguageTag() }
    }

    private fun binding(epoch: String): SessionBinding? {
        val active = owner.currentBinding()
        if (epoch.isEmpty() && active == null) return null
        if (active == null || active.epoch != epoch) throw TransportFailure.Unauthorized
        return active
    }

    // A caller supplies only its expected session epoch. The key always comes from native authority.
    private fun cacheKey(binding: SessionBinding?): String = if (binding == null) "signed-out" else
        org.json.JSONArray(listOf(origin, environment, binding.identity.userId)).toString()

    fun readCache(epoch: String): String? {
        val current = binding(epoch)
        return prefs.getString(cacheKey(current), null).also { binding(epoch) }
    }

    fun writeCache(epoch: String, value: String) {
        require(value.length <= 8192)
        val current = binding(epoch)
        check(prefs.edit().putString(cacheKey(current), value).commit())
        binding(epoch)
    }

    fun setLocale(epoch: String, language: String) {
        require(language in supported)
        val current = binding(epoch)
        check(prefs.edit().putString("locale:" + cacheKey(current), language).commit())
        binding(epoch)
    }

    fun localizedContext(base: Context): Context {
        val current = owner.currentBinding()
        val language = prefs.getString("locale:" + cacheKey(current), null) ?: return base
        if (language !in supported || owner.currentBinding() != current) return base
        val configuration = Configuration().apply { setLocale(Locale.forLanguageTag(language)) }
        return ContextThemeWrapper(base, base.theme).apply { applyOverrideConfiguration(configuration) }
    }

    private companion object { val supported = setOf("en", "zh-Hans", "zh-Hant", "ja", "fr", "es") }

    suspend fun read(epoch: String) = exchange(epoch, null)

    suspend fun patch(epoch: String, language: String, revision: Double): Map<String, Any?> {
        require(language in supported)
        require(revision in 0.0..9007199254740991.0 && revision == revision.toLong().toDouble())
        return exchange(epoch, JSONObject().put("language", language).put("expectedRevision", revision.toLong()))
    }

    private suspend fun exchange(epoch: String, body: JSONObject?): Map<String, Any?> {
        val expected = requireNotNull(binding(epoch))
        check(coroutineContext[OwnerWork]?.binding == expected)
        val request = MobileRequest(if (body == null) "GET" else "PATCH", "$origin/api/mobile/v1/account/language",
            headers = mapOf("Content-Type" to "application/json"), body = body?.toString()?.toByteArray(Charsets.UTF_8))
        val response = try {
            transport.execute(auth.intercept(request))
        } catch (_: IOException) {
            throw TransportFailure.Offline
        }
        binding(epoch)
        val pair = if (response.statusCode == 200 || response.statusCode == 409) JSONObject(response.body) else null
        return mapOf("status" to response.statusCode,
            "language" to pair?.takeUnless { it.isNull("language") }?.getString("language"),
            "revision" to (pair?.getLong("revision")?.toDouble() ?: 0.0))
    }
}
