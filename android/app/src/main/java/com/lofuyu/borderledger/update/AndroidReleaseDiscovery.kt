package com.lofuyu.borderledger.update

import android.content.pm.PackageInfo
import androidx.core.content.pm.PackageInfoCompat
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.IOException
import java.net.URI
import java.security.MessageDigest
import java.time.Instant
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException

internal const val PRODUCTION_SIGNING_CERTIFICATE_SHA256 = "5827e817ebad9d478ca2c3c470a3742d783fc7d2bfbffb8cc58219b5f3e68417"
internal const val MAX_RELEASE_APK_BYTES = 256L * 1024 * 1024
internal const val RELEASE_DOWNLOAD_ROOT = "https://github.com/MikuMikuMe/border-ledger/releases/download"
internal val androidVersionName = Regex("[0-9]+\\.[0-9]+\\.[0-9]+")

internal fun installedVersionCode(info: PackageInfo): Long = PackageInfoCompat.getLongVersionCode(info)

internal data class AndroidReleaseCandidate(
    val versionCode: Long,
    val versionName: String,
    val apkUrl: String,
    val apkSize: Long,
    val apkSha256: String,
    val signingCertificateSha256: String,
)

internal sealed interface ReleaseCheckResult {
    data class Available(val candidate: AndroidReleaseCandidate) : ReleaseCheckResult
    data object Current : ReleaseCheckResult
    data object Unavailable : ReleaseCheckResult
    data class Throttled(val retryAtMillis: Long) : ReleaseCheckResult
}

internal class AndroidReleaseDiscovery(
    private val http: GitHubReleaseHttp = GitHubReleaseHttp(),
    private val now: () -> Long = System::currentTimeMillis,
) {
    private val cache = linkedMapOf<URI, ReleaseMetadataResponse>()
    private var retryAtMillis = 0L

    @Synchronized
    fun check(installedVersionCode: Long): ReleaseCheckResult {
        if (now() < retryAtMillis) return ReleaseCheckResult.Throttled(retryAtMillis)
        return try {
            val release = newestPublishedAndroid() ?: return ReleaseCheckResult.Current
            val candidate = candidate(release)
            if (candidate.versionCode > installedVersionCode) ReleaseCheckResult.Available(candidate)
            else ReleaseCheckResult.Current
        } catch (_: IOException) {
            if (now() < retryAtMillis) ReleaseCheckResult.Throttled(retryAtMillis) else ReleaseCheckResult.Unavailable
        } catch (_: JSONException) {
            ReleaseCheckResult.Unavailable
        } catch (_: DateTimeParseException) {
            ReleaseCheckResult.Unavailable
        }
    }

    private fun newestPublishedAndroid(): PublishedAndroidRelease? {
        var newest: PublishedAndroidRelease? = null
        for (page in 1..MAX_RELEASE_PAGES) {
            val response = fetch(URI.create("$API_RELEASES?per_page=100&page=$page"))
            val newestOnPage = JSONArray(response.bytes.decodeToString()).objects()
                .mapNotNull(::publishedAndroidRelease).maxByOrNull(PublishedAndroidRelease::publishedAt)
            newest = listOfNotNull(newest, newestOnPage).maxByOrNull(PublishedAndroidRelease::publishedAt)
            if (!nextLink.containsMatchIn(response.headers["Link"].orEmpty())) return newest
        }
        // shortcut: five pages cover 500 releases, revisit if this repository approaches the limit.
        throw IOException("Release listing exceeded its page limit")
    }

    private fun publishedAndroidRelease(release: JSONObject): PublishedAndroidRelease? {
        val tag = release.getString("tag_name")
        val versionName = tag.removePrefix("android-v")
        if (tag == versionName || !androidVersionName.matches(versionName)) return null
        val draft = release.flag("draft")
        val prerelease = release.flag("prerelease")
        if (draft || prerelease) return null
        return PublishedAndroidRelease(tag, versionName, Instant.parse(release.getString("published_at")), release)
    }

    private fun candidate(release: PublishedAndroidRelease): AndroidReleaseCandidate {
        val apk = release.asset(ReleaseAssetKind.Apk)
        val manifest = release.asset(ReleaseAssetKind.Manifest)
        val manifestBytes = fetch(manifest.url).bytes
        if (manifestBytes.size.toLong() != manifest.size || manifestBytes.sha256() != manifest.sha256) {
            throw IOException("Release manifest failed integrity validation")
        }

        val metadata = JSONObject(manifestBytes.decodeToString().removePrefix("\uFEFF"))
        val versionCode = metadata.positiveInteger("versionCode", Int.MAX_VALUE.toLong())
        validateManifest(metadata, release, apk)
        return AndroidReleaseCandidate(versionCode, release.versionName, apk.url.toString(), apk.size, apk.sha256, PRODUCTION_SIGNING_CERTIFICATE_SHA256)
    }

    private fun validateManifest(metadata: JSONObject, release: PublishedAndroidRelease, apk: ReleaseAsset) {
        metadata.requireFields(mapOf(
            "packageId" to "com.lofuyu.borderledger",
            "mobileEnvironment" to "production",
            "schemaVersion" to 1,
            "versionName" to release.versionName,
            "apkFileName" to apk.name,
            "apkSha256" to apk.sha256,
            "signingCertificateSha256" to PRODUCTION_SIGNING_CERTIFICATE_SHA256,
        ))
    }

    private fun PublishedAndroidRelease.asset(kind: ReleaseAssetKind): ReleaseAsset {
        val asset = metadata.getJSONArray("assets").objects().filter { kind.matches(it.getString("name")) }.singleOrNull()
            ?: throw IOException("Missing or ambiguous Android release asset")
        val name = asset.getString("name")
        if (name != kind.expectedFileName(this)) throw IOException("Asset file name differs from its release contract")
        val url = "$RELEASE_DOWNLOAD_ROOT/$tag/$name"
        asset.requireFields(mapOf("state" to "uploaded", "browser_download_url" to url))
        val size = asset.positiveInteger("size", kind.maxBytes)
        val digest = sha256Digest.matchEntire(asset.getString("digest")) ?: throw IOException("Invalid release asset digest")
        return ReleaseAsset(name, URI.create(url), size, digest.groupValues[1].lowercase())
    }

    private fun fetch(url: URI): ReleaseMetadataResponse {
        val previous = cache[url]
        val response = http.metadata(url, previous?.headers.orEmpty())
        when (response.status) {
            304 -> return previous ?: throw IOException("GitHub returned 304 without cached release metadata")
            403, 429 -> retryAtMillis = retryAt(response.headers, now())
            200 -> {
                cache.remove(url)
                if (cache.size == MAX_RELEASE_PAGES + 1) cache.remove(cache.keys.first())
                cache[url] = response
                return response
            }
        }
        throw IOException("GitHub release request failed with HTTP ${response.status}")
    }

    private data class PublishedAndroidRelease(val tag: String, val versionName: String, val publishedAt: Instant, val metadata: JSONObject)
    private data class ReleaseAsset(val name: String, val url: URI, val size: Long, val sha256: String)

    private enum class ReleaseAssetKind(val maxBytes: Long) {
        Apk(MAX_RELEASE_APK_BYTES), Manifest(MAX_MANIFEST_BYTES.toLong());

        fun matches(name: String) = when (this) {
            Apk -> name.endsWith(".apk", ignoreCase = true)
            Manifest -> name == "release-manifest.json"
        }

        fun expectedFileName(release: PublishedAndroidRelease) = when (this) {
            Apk -> "border-ledger-${release.versionName}.apk"
            Manifest -> "release-manifest.json"
        }
    }

    private companion object {
        const val API_RELEASES = "https://api.github.com/repos/MikuMikuMe/border-ledger/releases"
        const val MAX_RELEASE_PAGES = 5
        val nextLink = Regex(""";\s*rel="next"""")
        val sha256Digest = Regex("sha256:([0-9a-fA-F]{64})")

        fun ByteArray.sha256() = MessageDigest.getInstance("SHA-256").digest(this).toHexString()

        fun JSONArray.objects(): Sequence<JSONObject> = (0 until length()).asSequence().map(::getJSONObject)

        fun JSONObject.requireFields(expected: Map<String, Any>) {
            for ((name, value) in expected) {
                if (opt(name) != value) throw IOException("Invalid release field $name")
            }
        }

        fun JSONObject.flag(name: String): Boolean = opt(name) as? Boolean ?: throw IOException("Invalid release flag $name")

        fun JSONObject.positiveInteger(name: String, max: Long): Long {
            val number = opt(name)
            val value = if (number is Int) number.toLong() else number as? Long ?: throw IOException("Invalid release field $name")
            if (value !in 1..max) throw IOException("Release field $name is out of bounds")
            return value
        }

        fun retryAt(headers: Map<String, String>, now: Long): Long {
            val retryAfter = headers["Retry-After"]?.let { value ->
                value.toLongOrNull()?.takeIf { it in 1..(Long.MAX_VALUE - now) / 1_000 }?.let { now + it * 1_000 }
                    ?: try {
                        ZonedDateTime.parse(value, DateTimeFormatter.RFC_1123_DATE_TIME).toInstant().toEpochMilli()
                    } catch (_: DateTimeParseException) {
                        null
                    }
            }
            val remaining = headers["X-RateLimit-Remaining"]?.toIntOrNull() ?: 0
            val reset = headers["X-RateLimit-Reset"]?.takeIf { remaining == 0 }
                ?.toLongOrNull()?.takeIf { it in 1..Long.MAX_VALUE / 1_000 }?.times(1_000)
            return maxOf(retryAfter ?: now, reset ?: now).takeIf { it > now } ?: (now + 60_000)
        }
    }
}
