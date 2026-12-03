package com.lofuyu.borderledger.update

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.security.MessageDigest

class AndroidReleaseDiscoveryTest {
    @Test fun newerProductionReleaseIsOfferedWithBoundAsset() {
        val github = GitHubFixture()
        github.publish()

        val result = github.discovery.check(1088) as ReleaseCheckResult.Available
        assertEquals(AndroidReleaseCandidate(1091, "0.2.34", apkUrl, 107_150_198, apkHash, signingHash), result.candidate)
        assertEquals(listOf(page1, manifestUrl), github.requests.map { it.url.toString() })
        assertNull(github.requests.first().getRequestProperty("Authorization"))
    }

    @Test fun equalAndOlderCodesAreCurrentIncludingAnInstalledLongCode() {
        for (installed in listOf(1091L, 1200L, 4_294_968_387L)) {
            val github = GitHubFixture()
            github.publish()
            assertEquals(ReleaseCheckResult.Current, github.discovery.check(installed))
        }
    }

    @Test fun findsNewestPublishedStableAndroidReleaseAcrossPages() {
        val github = GitHubFixture()
        github.respond(page1, jsonArray(
            release("v9.0.0"),
            release("android-v9.0.0").put("prerelease", true),
            release("android-v10.0.0").put("draft", true),
            release("android-v0.2.32").put("published_at", "2026-11-08T14:00:00Z"),
        ), headers = mapOf("Link" to "<https://api.github.com/repositories/1416789703/releases?page=2>; rel=\"next\""))
        github.respond(page2, jsonArray(release()))
        github.respond(manifestUrl, manifest())

        val result = github.discovery.check(10) as ReleaseCheckResult.Available
        assertEquals("0.2.34", result.candidate.versionName)
        assertEquals(listOf(page1, page2, manifestUrl), github.requests.map { it.url.toString() })
    }

    @Test fun noAndroidReleaseIsCurrent() {
        val github = GitHubFixture()
        github.respond(page1, jsonArray(release("web-v1.2.3")))
        assertEquals(ReleaseCheckResult.Current, github.discovery.check(10))
    }

    @Test fun inconsistentManifestValuesNeverOfferAnUpdate() {
        val invalidValues = listOf(
            "schemaVersion" to 2,
            "packageId" to "com.lofuyu.borderledger.probe",
            "mobileEnvironment" to "development",
            "versionName" to "0.2.35",
            "versionCode" to 0,
            "versionCode" to 1.5,
            "versionCode" to "1091",
            "versionCode" to 2_147_483_648L,
            "apkFileName" to "other.apk",
            "apkSha256" to "bad-hash",
            "apkSha256" to "d".repeat(64),
            "signingCertificateSha256" to "c".repeat(64),
        )
        for ((field, value) in invalidValues) {
            val github = GitHubFixture()
            github.publish(JSONObject(manifest()).put(field, value).toString())
            assertEquals("$field=$value", ReleaseCheckResult.Unavailable, github.discovery.check(10))
        }
    }

    @Test fun missingAmbiguousOrUntrustedAssetsNeverOfferAnUpdate() {
        val original = assets(manifest())
        val invalidAssets = listOf(
            JSONArray().put(original.getJSONObject(0)),
            JSONArray().put(original.getJSONObject(1)),
            assets(manifest()).put(apk().put("name", "other.APK")),
            assets(manifest()).put(original.getJSONObject(1)),
            JSONArray().put(apk().put("size", 0)).put(original.getJSONObject(1)),
            JSONArray().put(apk().put("size", 1_000_000_000)).put(original.getJSONObject(1)),
            JSONArray().put(apk().put("state", "new")).put(original.getJSONObject(1)),
            JSONArray().put(apk().put("browser_download_url", apkUrl.replace("github.com", "github.com.invalid")))
                .put(original.getJSONObject(1)),
        )
        for (invalid in invalidAssets) {
            val github = GitHubFixture()
            github.respond(page1, jsonArray(release().put("assets", invalid)))
            assertEquals(invalid.toString(), ReleaseCheckResult.Unavailable, github.discovery.check(10))
            assertEquals(1, github.requests.size)
        }
    }

    @Test fun malformedResponsesAndOfflineRequestsAreUnavailable() {
        val malformedPage = GitHubFixture()
        malformedPage.respond(page1, "{\"unexpected\":true}")
        assertEquals(ReleaseCheckResult.Unavailable, malformedPage.discovery.check(10))

        val malformedManifest = GitHubFixture()
        malformedManifest.publish("{]")
        assertEquals(ReleaseCheckResult.Unavailable, malformedManifest.discovery.check(10))

        val offline = GitHubFixture()
        assertEquals(ReleaseCheckResult.Unavailable, offline.discovery.check(10))
    }

    @Test fun manifestBodyMustMatchPublishedSizeAndDigest() {
        for (tampered in listOf(manifest() + " ", manifest().replace("1091", "1092"))) {
            val github = GitHubFixture()
            github.respond(page1, jsonArray(release()))
            github.respond(manifestUrl, tampered)
            assertEquals(ReleaseCheckResult.Unavailable, github.discovery.check(10))
        }
    }

    @Test fun cacheValidatorsReuseVerifiedBytesOn304() {
        val github = GitHubFixture()
        val gitDate = "Mon, 09 Nov 2026 14:00:00 GMT"
        github.respond(page1, jsonArray(release()), headers = mapOf("ETag" to "\"release-page\""))
        github.respond(manifestUrl, manifest(), headers = mapOf("Last-Modified" to gitDate))
        github.respond(page1, status = 304)
        github.respond(manifestUrl, status = 304)

        val initial = github.discovery.check(10)
        assertTrue(initial is ReleaseCheckResult.Available)
        assertEquals(initial, github.discovery.check(10))
        assertEquals("\"release-page\"", github.requests[2].getRequestProperty("If-None-Match"))
        assertEquals(gitDate, github.requests[3].getRequestProperty("If-Modified-Since"))
    }

    @Test fun throttlingEnforcesRetryAfterOrRateResetBeforeAnyNewRequest() {
        val cases = listOf(
            Triple(429, mapOf("Retry-After" to "120"), 120_000L),
            Triple(429, mapOf("Retry-After" to "Thu, 01 Jan 1970 00:18:40 GMT"), 120_000L),
            Triple(403, mapOf("X-RateLimit-Remaining" to "0", "X-RateLimit-Reset" to "1200"), 200_000L),
            Triple(403, mapOf("X-RateLimit-Reset" to "1200"), 200_000L),
        )
        for ((status, headers, waitMillis) in cases) {
            val github = GitHubFixture()
            github.respond(page1, status = status, headers = headers)
            github.publish()

            val expected = ReleaseCheckResult.Throttled(1_000_000L + waitMillis)
            assertEquals(expected, github.discovery.check(10))
            github.now += waitMillis - 1
            assertEquals(expected, github.discovery.check(10))
            assertEquals(1, github.requests.size)
            github.now += 1
            assertTrue(github.discovery.check(10) is ReleaseCheckResult.Available)
        }
    }

    @Test fun assetRedirectsAllowOnlyHttpsGitHubStorageWithABoundedChain() {
        val cdn = "https://release-assets.githubusercontent.com/asset?signature=example"
        val disk = GitHubFixture()
        disk.respond(page1, jsonArray(release()))
        disk.respond(manifestUrl, status = 302, headers = mapOf("Location" to cdn))
        disk.respond(cdn, manifest())
        assertTrue(disk.discovery.check(10) is ReleaseCheckResult.Available)

        val unsafe = listOf(
            "http://release-assets.githubusercontent.com/asset",
            "https://release-assets.githubusercontent.com.invalid/asset",
            "https://release-assets.githubusercontent.com:8443/asset",
            "https://user@release-assets.githubusercontent.com/asset",
            "https://release-assets.githubusercontent.com/asset#fragment",
            "https://example.org/asset",
        )
        for (bad in unsafe) {
            val github = GitHubFixture()
            github.respond(page1, jsonArray(release()))
            github.respond(manifestUrl, status = 302, headers = mapOf("Location" to bad))
            assertEquals(ReleaseCheckResult.Unavailable, github.discovery.check(10))
            assertEquals(2, github.requests.size)
        }

        val loop = GitHubFixture()
        loop.respond(page1, jsonArray(release()))
        loop.respond(manifestUrl, status = 302, headers = mapOf("Location" to cdn))
        repeat(12) { loop.respond(cdn, status = 302, headers = mapOf("Location" to cdn)) }
        assertEquals(ReleaseCheckResult.Unavailable, loop.discovery.check(10))
        assertTrue(loop.requests.size < 12)
    }

    @Test fun closingApkStreamDisconnectsAndAssetIdentityIsCheckedBeforeNetworkUse() {
        val github = GitHubFixture()
        val candidate = AndroidReleaseCandidate(1091, "0.2.34", apkUrl, 3, apkHash, signingHash)
        github.respond(apkUrl, "apk", headers = mapOf("Content-Length" to "3"))
        github.http.openApk(candidate).use { assertEquals("apk", it.reader().readText()) }
        assertTrue(github.requests.single().disconnected)

        assertThrows(IOException::class.java) {
            github.http.openApk(candidate.copy(apkUrl = apkUrl.replace("0.2.34", "0.2.35")))
        }
        assertEquals(1, github.requests.size)
    }

    @Test fun rejectsUnexpectedApkContentLengthBeforeExposingAStream() {
        val github = GitHubFixture()
        val candidate = AndroidReleaseCandidate(1091, "0.2.34", apkUrl, 3, apkHash, signingHash)
        github.respond(apkUrl, "apk", headers = mapOf("Content-Length" to "4"))

        assertThrows(IOException::class.java) { github.http.openApk(candidate) }
        assertTrue(github.requests.single().disconnected)
    }

    private class GitHubFixture {
        val requests = mutableListOf<StubConnection>()
        private val responses = mutableMapOf<String, ArrayDeque<StubConnection>>()
        var now = 1_000_000L
        val http = GitHubReleaseHttp { uri ->
            val connection = responses[uri.toString()]?.removeFirstOrNull() ?: throw IOException("Fixture offline")
            requests.add(connection)
            connection
        }
        val discovery = AndroidReleaseDiscovery(http) { now }

        fun publish(body: String = manifest()) {
            respond(page1, jsonArray(release().put("assets", assets(body))))
            respond(manifestUrl, body)
        }

        fun respond(url: String, body: String = "", status: Int = 200, headers: Map<String, String> = emptyMap()) {
            responses.getOrPut(url, ::ArrayDeque).add(StubConnection(url, body, status, headers))
        }
    }

    private class StubConnection(
        url: String,
        private val body: String,
        private val status: Int,
        private val headers: Map<String, String>,
    ) : HttpURLConnection(URI(url).toURL()) {
        var disconnected = false
        override fun disconnect() { disconnected = true }
        override fun connect() = Unit
        override fun usingProxy() = false
        override fun getResponseCode() = status
        override fun getHeaderField(name: String) = headers[name]
        override fun getInputStream() = body.byteInputStream()
    }

    private companion object {
        const val page1 = "https://api.github.com/repos/MikuMikuMe/border-ledger/releases?per_page=100&page=1"
        const val page2 = "https://api.github.com/repos/MikuMikuMe/border-ledger/releases?per_page=100&page=2"
        const val base = "https://github.com/MikuMikuMe/border-ledger/releases/download/android-v0.2.34"
        const val apkUrl = "$base/border-ledger-0.2.34.apk"
        const val manifestUrl = "$base/release-manifest.json"
        const val apkHash = "958233a74ad8d49fc7c1aaee951f137fde35346209d76788589f4b3e44eda086"
        const val signingHash = "5827e817ebad9d478ca2c3c470a3742d783fc7d2bfbffb8cc58219b5f3e68417"

        fun manifest() = """{"schemaVersion":1,"packageId":"com.lofuyu.borderledger","mobileEnvironment":"production","versionCode":1091,"versionName":"0.2.34","apkFileName":"border-ledger-0.2.34.apk","apkSha256":"$apkHash","signingCertificateSha256":"$signingHash"}"""

        fun apk() = JSONObject()
            .put("name", "border-ledger-0.2.34.apk")
            .put("size", 107_150_198)
            .put("state", "uploaded")
            .put("browser_download_url", apkUrl)
            .put("digest", "sha256:$apkHash")

        fun assets(body: String) = JSONArray().put(apk()).put(JSONObject()
            .put("name", "release-manifest.json")
            .put("size", body.toByteArray().size)
            .put("state", "uploaded")
            .put("browser_download_url", manifestUrl)
            .put("digest", "sha256:${MessageDigest.getInstance("SHA-256").digest(body.toByteArray()).joinToString("") { "%02x".format(it) }}"))

        fun release(tag: String = "android-v0.2.34") = JSONObject()
            .put("tag_name", tag)
            .put("draft", false)
            .put("prerelease", false)
            .put("published_at", "2026-11-09T14:00:00Z")
            .put("assets", assets(manifest()))

        fun jsonArray(vararg items: JSONObject): String = JSONArray(items.toList()).toString()
    }
}
