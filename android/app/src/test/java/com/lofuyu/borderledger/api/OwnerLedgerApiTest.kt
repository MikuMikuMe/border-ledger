package com.lofuyu.borderledger.api

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class OwnerLedgerApiTest {
    @Test
    fun onlyTheScopedEvidenceRequestAddsTheOptInFlag() {
        val query = OwnerReportQuery("2026-03-01", "2026-03-09", category = "Food & Dining")
        val summary = ownerReportRequestUrl("https://pf.example", query)
        assertTrue(!summary.contains("evidence"))
        assertEquals("$summary&evidence=true", ownerReportRequestUrl("https://pf.example", query.copy(evidence = true)))
    }

    @Test
    fun evidenceLargerThanOneReplyFallsBackToNoEvidenceButAReportDoesNot() = kotlinx.coroutines.runBlocking {
        val body = ByteArray(2 * 1024 * 1024 + 1) { ' '.code.toByte() }
        val api = HttpWorkerOwnerLedgerApi("https://pf.example", "sandbox", com.lofuyu.borderledger.ownerCredentials("token")) {
            object : java.net.HttpURLConnection(java.net.URL(it.url)) {
                override fun connect() = Unit
                override fun disconnect() = Unit
                override fun usingProxy() = false
                override fun getResponseCode() = 200
                override fun getInputStream() = body.inputStream()
            }
        }
        val query = OwnerReportQuery("2016-01-01", "2026-03-09")
        assertEquals("{\"report\":{}}", api.readReport(query.copy(evidence = true)).decodeToString())
        assertTrue(runCatching { api.readReport(query) }.exceptionOrNull() is TransportFailure.Unavailable)
    }

    @Test
    fun reportQuerySeparatesSourceCurrencyFromReportingTargetInTheSerializedPath() {
        val query = OwnerReportQuery(
            startDate = "2026-10-01",
            endDate = "2026-10-14",
            currency = "USD",
            reportingCurrency = "CAD",
            category = "Food & Dining",
        )

        val path = ownerReportRequestUrl("https://pf.example", query)

        assertEquals(
            "https://pf.example/api/mobile/v1/reports/summary?startDate=2026-10-01&endDate=2026-10-14&includeProvisional=false&timeZone=America%2FToronto&currency=USD&reportingCurrency=CAD&category=Food+%26+Dining",
            path,
        )
    }

    @Test
    fun transactionPageKeepsAccountAndDateScope() {
        val base = "https://pf.example/api/mobile/v1/transactions?limit=50"
        val query = OwnerTransactionQuery(
            cursor = "page+2", from = "2026-11-30", to = "2026-12-01", accountId = "A&B /+1",
        )
        assertEquals(base, ownerTransactionRequestUrl("https://pf.example", OwnerTransactionQuery()))
        assertEquals(
            "$base&cursor=page%2B2&from=2026-11-30&to=2026-12-01&accountId=A%26B+%2F%2B1",
            ownerTransactionRequestUrl("https://pf.example", query),
        )
    }

    @Test
    fun accountFilterIsOptionalAndBounded() {
        assertEquals(null, OwnerTransactionQuery().accountId)
        val id = "a".repeat(256)
        assertEquals(id, OwnerTransactionQuery(accountId = id).accountId)
        for (invalid in listOf("", " ", "$id!", "abc\n")) {
            assertTrue(runCatching { OwnerTransactionQuery(accountId = invalid) }.isFailure)
        }
    }

    @Test
    fun transactionQueryAcceptsMaximumTransactionIdLength() {
        assertEquals(160, OwnerTransactionQuery(query = "a".repeat(160)).query?.length)
        assertTrue(runCatching { OwnerTransactionQuery(query = "a".repeat(161)) }.isFailure)
        assertEquals(1024, OwnerTransactionQuery(cursor = "a".repeat(1024)).cursor?.length)
        assertTrue(runCatching { OwnerTransactionQuery(cursor = "a".repeat(1025)) }.isFailure)
    }

    @Test
    fun reportQueryRejectsUnregisteredReportingTargets() {
        var rejected = false
        try {
            OwnerReportQuery("2026-10-01", "2026-10-14", reportingCurrency = "XYZ")
        } catch (_: IllegalArgumentException) {
            rejected = true
        }
        assertTrue(rejected)
    }
}
