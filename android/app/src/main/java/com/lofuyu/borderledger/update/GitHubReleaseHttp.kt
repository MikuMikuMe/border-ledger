package com.lofuyu.borderledger.update

import java.io.ByteArrayOutputStream
import java.io.FilterInputStream
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URI

internal const val MAX_MANIFEST_BYTES = 16 * 1024
private const val MAX_RELEASE_PAGE_BYTES = 2 * 1024 * 1024
private const val MAX_REDIRECTS = 3
private val redirectStatuses = setOf(301, 302, 303, 307, 308)
private val assetAuthorities = setOf(
    "release-assets.githubusercontent.com", "release-assets.githubusercontent.com:443",
    "objects.githubusercontent.com", "objects.githubusercontent.com:443",
)
private val metadataHeaders = listOf("ETag", "Last-Modified", "Link", "Retry-After", "X-RateLimit-Reset", "X-RateLimit-Remaining")

internal fun openReleaseApk(candidate: AndroidReleaseCandidate): InputStream = GitHubReleaseHttp().openApk(candidate)

internal data class ReleaseMetadataResponse(val status: Int, val headers: Map<String, String>, val bytes: ByteArray)

internal class GitHubReleaseHttp(
    private val connect: (URI) -> HttpURLConnection = ::connectReleaseUrl,
) {
    fun metadata(uri: URI, validators: Map<String, String>): ReleaseMetadataResponse {
        val isAsset = uri.host == "github.com"
        val maxBytes = if (isAsset) MAX_MANIFEST_BYTES else MAX_RELEASE_PAGE_BYTES
        val connection = open(uri, isAsset, validators)
        try {
            val status = connection.responseCode
            val headers = metadataHeaders.mapNotNull { name -> connection.getHeaderField(name)?.let { name to it } }.toMap()
            val bytes = if (status == HttpURLConnection.HTTP_OK) connection.inputStream.use { it.readBounded(maxBytes) }
            else ByteArray(0)
            return ReleaseMetadataResponse(status, headers, bytes)
        } finally {
            connection.disconnect()
        }
    }

    fun openApk(candidate: AndroidReleaseCandidate): InputStream {
        val connection = open(apkUri(candidate), isAsset = true)
        try {
            if (connection.responseCode != HttpURLConnection.HTTP_OK) throw IOException("GitHub APK download failed")
            val length = connection.getHeaderField("Content-Length")
            if (length != null && length.toLongOrNull() != candidate.apkSize) throw IOException("Unexpected APK download size")
            return GitHubAssetStream(connection)
        } catch (failure: IOException) {
            connection.disconnect()
            throw failure
        }
    }

    private fun apkUri(candidate: AndroidReleaseCandidate): URI {
        val version = candidate.versionName
        val expectedUrl = "$RELEASE_DOWNLOAD_ROOT/android-v$version/border-ledger-$version.apk"
        if (!androidVersionName.matches(version) || candidate.apkUrl != expectedUrl) throw IOException("Invalid Android release APK source")
        if (candidate.apkSize !in 1..MAX_RELEASE_APK_BYTES) throw IOException("Invalid Android release APK size")
        return URI.create(expectedUrl)
    }

    private fun open(uri: URI, isAsset: Boolean, validators: Map<String, String> = emptyMap()): HttpURLConnection {
        var target = uri
        for (hop in 0..MAX_REDIRECTS) {
            val connection = configure(target, isAsset, validators)
            try {
                if (connection.responseCode !in redirectStatuses) return connection
                if (!isAsset || hop == MAX_REDIRECTS) throw IOException("Unexpected GitHub release redirect")
                val location = connection.getHeaderField("Location") ?: throw IOException("Missing GitHub release redirect")
                target = assetRedirect(target, location)
            } catch (failure: IOException) {
                connection.disconnect()
                throw failure
            }
            connection.disconnect()
        }
        throw IOException("GitHub release redirect limit exceeded")
    }

    private fun configure(uri: URI, isAsset: Boolean, validators: Map<String, String>): HttpURLConnection {
        val connection = connect(uri)
        connection.instanceFollowRedirects = false
        connection.useCaches = false
        connection.connectTimeout = 5_000
        connection.readTimeout = 10_000
        connection.setRequestProperty("User-Agent", "BorderLedger-Android")
        connection.setRequestProperty("Accept", if (isAsset) "application/octet-stream" else "application/vnd.github+json")
        if (!isAsset) connection.setRequestProperty("X-GitHub-Api-Version", "2022-11-28")
        validators["ETag"]?.let { connection.setRequestProperty("If-None-Match", it) }
        validators["Last-Modified"]?.let { connection.setRequestProperty("If-Modified-Since", it) }
        return connection
    }

    private fun assetRedirect(base: URI, location: String): URI {
        val target = try {
            base.resolve(location)
        } catch (failure: IllegalArgumentException) {
            throw IOException("Invalid GitHub release redirect", failure)
        }
        if (target.rawAuthority !in assetAuthorities) throw IOException("Untrusted GitHub release redirect host")
        if (target.scheme != "https" || target.fragment != null) throw IOException("Invalid GitHub release redirect URL")
        return target
    }
}

private fun connectReleaseUrl(uri: URI): HttpURLConnection = uri.toURL().openConnection() as HttpURLConnection

private class GitHubAssetStream(private val connection: HttpURLConnection) : FilterInputStream(connection.inputStream) {
    override fun close() {
        try {
            super.close()
        } finally {
            connection.disconnect()
        }
    }
}

private fun InputStream.readBounded(maxBytes: Int): ByteArray {
    val bytes = ByteArrayOutputStream()
    val buffer = ByteArray(8 * 1024)
    while (true) {
        val read = read(buffer)
        if (read == -1) return bytes.toByteArray()
        if (bytes.size() + read > maxBytes) throw IOException("GitHub release metadata exceeds its size limit")
        bytes.write(buffer, 0, read)
    }
}
