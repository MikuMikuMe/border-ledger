package com.lofuyu.borderledger.ui.settings

import android.content.Context
import android.content.SharedPreferences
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

// The bridge uses an empty epoch for signed-out preferences. This wire value
// is never an account key. Only binding() can resolve it to native authority.
internal typealias LanguageSessionEpoch = String

internal class AccountLanguagePreferences(
    context: Context,
    origin: String,
    environment: String,
    private val owner: OwnerCredentialProvider,
    private val transport: PreferencesHttpTransport = UrlConnectionPreferencesTransport(),
) {
    private val prefs = context.getSharedPreferences("account_language", Context.MODE_PRIVATE)
    private val api = ApiEnvironment(origin, environment)
    private val auth = OwnerAuthInterceptor(owner, api)

    fun deviceLocales(): List<String> {
        val locales = Resources.getSystem().configuration.locales
        return listOfNotNull(prefs.getString(cacheKey(null), null)?.takeIf { it in supported }) +
            (0 until locales.size()).map { locales[it].toLanguageTag() }
    }

    private fun binding(epoch: LanguageSessionEpoch): SessionBinding? {
        val active = owner.currentBinding()
        if (epoch.isEmpty() && active == null) return null
        if (active == null || active.epoch != epoch) throw TransportFailure.Unauthorized
        return active
    }

    private fun verify(expected: SessionBinding?) {
        if (owner.currentBinding() != expected) throw TransportFailure.Unauthorized
    }

    // A caller supplies only its expected session epoch. The key always comes from native authority.
    private fun cacheKey(binding: SessionBinding?): String = if (binding == null) "signed-out" else
        org.json.JSONArray(listOf(api.canonicalOrigin, api.environment, binding.identity.userId)).toString()

    private fun commit(current: SessionBinding?, edit: SharedPreferences.Editor) {
        check(edit.commit())
        verify(current)
    }

    fun readCache(epoch: LanguageSessionEpoch): String? {
        val current = binding(epoch)
        return prefs.getString(cacheKey(current), null).also { verify(current) }
    }

    fun writeCache(epoch: LanguageSessionEpoch, value: String) {
        require(value.length <= 8192)
        val current = binding(epoch)
        commit(current, prefs.edit().putString(cacheKey(current), value))
    }

    fun setLocale(epoch: LanguageSessionEpoch, language: String) {
        require(language in supported)
        val current = binding(epoch)
        commit(current, prefs.edit().putString("locale:" + cacheKey(current), language))
    }

    private companion object {
        val supported = listOf("en", "zh-Hans", "zh-Hant", "ja", "fr", "es").associateWith(Locale::forLanguageTag)
    }

    private fun storedLocale(current: SessionBinding?): Locale? {
        val tag = prefs.getString("locale:" + cacheKey(current), null) ?: return null
        return supported[tag]
    }

    fun localizedContext(base: Context): Context {
        val current = owner.currentBinding()
        val locale = storedLocale(current) ?: return base
        if (owner.currentBinding() != current) return base
        return withLocale(base, locale)
    }

    private fun withLocale(base: Context, locale: Locale): Context {
        val configuration = Configuration().apply { setLocale(locale) }
        return ContextThemeWrapper(base, base.theme).apply { applyOverrideConfiguration(configuration) }
    }

    suspend fun read(epoch: LanguageSessionEpoch) = exchange(requireNotNull(binding(epoch)), null)

    suspend fun patch(epoch: LanguageSessionEpoch, language: String, revision: Double): Map<String, Any?> {
        val locale = requireNotNull(supported[language])
        require(revision in 0.0..9007199254740991.0 && revision == revision.toLong().toDouble())
        return exchange(requireNotNull(binding(epoch)), change(locale, revision.toLong()))
    }

    private fun change(locale: Locale, revision: Long) = JSONObject()
        .put("language", locale.toLanguageTag())
        .put("expectedRevision", revision)

    private suspend fun exchange(expected: SessionBinding, body: JSONObject?): Map<String, Any?> {
        check(coroutineContext[OwnerWork]?.binding == expected)
        val response = execute(request(body))
        verify(expected)
        return decode(response)
    }

    private fun request(body: JSONObject?) = MobileRequest(if (body == null) "GET" else "PATCH", "${api.canonicalOrigin}/api/mobile/v1/account/language",
            headers = mapOf("Content-Type" to "application/json"), body = body?.toString()?.toByteArray(Charsets.UTF_8))

    private suspend fun execute(request: MobileRequest) = try {
        transport.execute(auth.intercept(request))
    } catch (_: IOException) {
        throw TransportFailure.Offline
    }

    private fun decode(response: PreferencesHttpResponse): Map<String, Any?> {
        val pair = if (response.statusCode == 200 || response.statusCode == 409) JSONObject(response.body) else null
        return mapOf("status" to response.statusCode,
            "language" to pair?.takeUnless { it.isNull("language") }?.getString("language"),
            "revision" to (pair?.getLong("revision")?.toDouble() ?: 0.0))
    }
}
