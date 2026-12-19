package com.lofuyu.borderledger.api

import com.lofuyu.borderledger.auth.MobileRequest
import com.lofuyu.borderledger.ownerCredentials
import com.lofuyu.borderledger.recurring.RecurringHttpResponse
import com.lofuyu.borderledger.recurring.RecurringHttpTransport
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.json.JSONObject

class ManualTransactionApiTest {
    @Test fun onlyCreatedPaymentIdIsKeptForUndo() = runTest {
        var response = """{"id":"actual-ledger-id","merchant":"Private shop"}"""
        val api = ManualTransactionApi("https://pf.example", "sandbox", ownerCredentials("owner-token"), RecurringHttpTransport {
            RecurringHttpResponse(201, response.encodeToByteArray())
        })
        assertEquals("actual-ledger-id", api.write("create", "{}"))
        assertEquals(null, api.write("match", "{}"))
        for (malformed in listOf("{}", """{"id":42}""", """{"id":""}""", "not json")) {
            response = malformed
            assertEquals(null, api.write("create", "{}"))
        }
    }

    @Test fun originalIsOwnerScopedAndOnlyProjectsComparisonFields() = runTest {
        val requests = mutableListOf<MobileRequest>()
        val api = ManualTransactionApi("https://pf.example", "sandbox", ownerCredentials("owner-token"), RecurringHttpTransport {
            requests.add(it)
            RecurringHttpResponse(200, """{"accountId":"a","date":"2026-10-24","merchant":"Bakery","amountMinor":"-1600","currency":"CAD","kind":"expense","category":"Food","note":"private"}""".encodeToByteArray())
        })
        val original = api.original("t/../x")
        assertEquals("https://pf.example/api/mobile/v1/transactions/original", requests.single().url)
        assertEquals("Bearer owner-token", requests.single().headers["Authorization"])
        assertEquals("-1600", original["amountMinor"])
        assertEquals(setOf("accountId", "date", "merchant", "amountMinor", "currency", "kind"), original.keys)
        assertTrue(runCatching { api.original("") }.isFailure)
    }
    @Test fun originalDoesNotRequireClassification() = runTest {
        val api = ManualTransactionApi("https://pf.example", "sandbox", ownerCredentials("owner-token"), RecurringHttpTransport {
            RecurringHttpResponse(200, """{"accountId":"a","date":"2026-10-24","merchant":"Bakery","amountMinor":"-1600","currency":"CAD","kind":"expense"}""".encodeToByteArray())
        })
        assertEquals("Bakery", api.original("t")["merchant"])
    }
    @Test fun routesAreFixedAndOwnerAuthenticated() = runTest {
        val requests = mutableListOf<MobileRequest>()
        val api = ManualTransactionApi("https://pf.example", "sandbox", ownerCredentials("owner-token"), RecurringHttpTransport {
            requests.add(it)
            RecurringHttpResponse(200, "{}".encodeToByteArray())
        })
        api.categoryAction("preview", "{}")
        api.categoryAction("create", "{\"name\":\"Coffee\",\"parent\":null,\"treeVersion\":\"tree-1\"}")
        api.categoryAction("move", "{\"name\":\"Coffee\",\"parent\":\"Food\",\"before\":null,\"treeVersion\":\"tree-1\"}")
        api.categoryAction("remove", "{\"name\":\"Coffee\",\"treeVersion\":\"tree-1\"}")
        api.categoryAction("restore", "{}")
        api.categoryAction("reversal-preview", "{}")
        api.categoryAction("reverse", "{}")
        api.categories()
        api.createCategory("Food")
        api.matches(200)
        api.write("create", "{}")
        api.write("match", "{}")
        assertEquals(listOf("https://pf.example/api/mobile/v1/categories/preview", "https://pf.example/api/mobile/v1/categories/create", "https://pf.example/api/mobile/v1/categories/move", "https://pf.example/api/mobile/v1/categories/remove", "https://pf.example/api/mobile/v1/categories/restore", "https://pf.example/api/mobile/v1/categories/reversal-preview", "https://pf.example/api/mobile/v1/categories/reverse", "https://pf.example/api/mobile/v1/categories", "https://pf.example/api/mobile/v1/categories", "https://pf.example/api/mobile/v1/transactions/manual-matches?offset=200", "https://pf.example/api/mobile/v1/transactions", "https://pf.example/api/mobile/v1/transactions/manual-matches"), requests.map { it.url })
        assertTrue(requests.all { it.headers["Authorization"] == "Bearer owner-token" })
        assertTrue(runCatching { api.categoryAction("../session", "{}") }.isFailure)
        assertTrue(runCatching { api.write("../session", "{}") }.isFailure)
    }
    @Test fun permanentCategoryDeletionUsesReviewedOwnerRequestsAndSurfacesStaleChanges() = runTest {
        val requests = mutableListOf<MobileRequest>()
        val api = ManualTransactionApi("https://pf.example", "sandbox", ownerCredentials("owner-token"), RecurringHttpTransport {
            requests.add(it)
            RecurringHttpResponse(if (requests.size == 1) 200 else 409, "{}".encodeToByteArray())
        })
        val review = """{"name":"Old","categoryId":"old-id","treeVersion":"tree-1"}"""
        val confirmation = JSONObject(review).put("confirm", true).put("version", "a".repeat(64)).toString()
        api.categoryAction("purge-preview", review)
        val conflict = runCatching { api.categoryAction("purge", confirmation) }.exceptionOrNull()
        assertTrue(conflict is com.lofuyu.borderledger.budget.BudgetRevisionConflict)
        assertTrue(runCatching { api.categoryAction("purge/extra", review) }.isFailure)
        assertEquals(listOf("purge-preview", "purge").map { "https://pf.example/api/mobile/v1/categories/$it" }, requests.map { it.url })
        assertEquals(listOf(review, confirmation), requests.map { it.body?.decodeToString() })
        assertTrue(requests.all { it.method == "POST" && it.headers["Authorization"] == "Bearer owner-token" })
    }
    @Test fun transactionMutationsUseEncodedOwnerRoutes() = runTest {
        val requests = mutableListOf<MobileRequest>()
        val api = ManualTransactionApi("https://pf.example", "sandbox", ownerCredentials("owner-token"), RecurringHttpTransport {
            requests.add(it)
            RecurringHttpResponse(200, "{}".encodeToByteArray())
        })
        api.deleted()
        for (action in listOf("edit", "delete", "restore")) api.write(action, """{"transactionId":"tx-1","requestId":"operation-123456"}""")
        assertEquals(listOf("https://pf.example/api/mobile/v1/transactions/deleted", "https://pf.example/api/mobile/v1/transactions/by-id/edit", "https://pf.example/api/mobile/v1/transactions/by-id/delete", "https://pf.example/api/mobile/v1/transactions/by-id/restore"), requests.map { it.url })
        assertTrue(requests.all { it.headers["Authorization"] == "Bearer owner-token" })
        api.write("edit", JSONObject().put("transactionId", "a".repeat(158) + "/b").toString())
        assertEquals("https://pf.example/api/mobile/v1/transactions/by-id/edit", requests.last().url)
        api.write("edit", """{"transactionId":"../auth"}""")
        assertEquals("https://pf.example/api/mobile/v1/transactions/by-id/edit", requests.last().url)
    }

}
