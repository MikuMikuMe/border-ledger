package com.lofuyu.borderledger.api

import com.lofuyu.borderledger.auth.MobileRequest
import com.lofuyu.borderledger.budget.BudgetRequestRejected
import com.lofuyu.borderledger.ownerCredentials
import com.lofuyu.borderledger.recurring.RecurringHttpResponse
import com.lofuyu.borderledger.recurring.RecurringHttpTransport
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

class ClearFailureApiTest {
    private fun apiReturning(status: Int, body: String) =
        ManualTransactionApi("https://pf.example", "sandbox", ownerCredentials("owner-token"), RecurringHttpTransport {
            RecurringHttpResponse(status, body.encodeToByteArray())
        })

    @Test fun unavailable503IsNotSignOutAndYieldsClearMessage() = runTest {
        val api = apiReturning(503, """{"error":"The ledger database is busy right now. Your data is safe. Try again shortly.","code":"ledger_unavailable","retryable":true}""")
        val failure = runCatching { api.matches(0) }.exceptionOrNull()
        assertTrue(failure is LedgerUnavailable)
        assertEquals(
            "ledger_unavailable|The ledger database is busy right now. Your data is safe. Try again shortly.",
            bridgeFailureMessageFor(failure as Exception),
        )
    }

    @Test fun accessNotEnabled403StillRequiresSignIn() = runTest {
        val coded = apiReturning(403, """{"error":"Access is not enabled","code":"access_not_enabled"}""")
        assertSame(TransportFailure.Unauthorized, runCatching { coded.matches(0) }.exceptionOrNull())
        val legacy = apiReturning(403, """{"error":"Access is not enabled"}""")
        assertSame(TransportFailure.Unauthorized, runCatching { legacy.matches(0) }.exceptionOrNull())
        val unauthorized = apiReturning(401, """{"error":"Ledger API access is not configured."}""")
        assertSame(TransportFailure.Unauthorized, runCatching { unauthorized.matches(0) }.exceptionOrNull())
    }

    @Test fun other403KeepsSessionAsRequestRejected() = runTest {
        val api = apiReturning(403, """{"error":"A same-origin request is required.","code":"forbidden"}""")
        assertTrue(runCatching { api.matches(0) }.exceptionOrNull() is BudgetRequestRejected)
    }

    @Test fun nonLedgerTransportFailuresDoNotBecomeTheLedgerBusyMessage() {
        assertNull(bridgeFailureMessageFor(TransportFailure.Unavailable))
        assertNull(bridgeFailureMessageFor(TransportFailure.Retryable))
        assertNull(bridgeFailureMessageFor(TransportFailure.Offline))
        assertNull(bridgeFailureMessageFor(TransportFailure.Unauthorized))
    }

    @Test fun unrelated503DoesNotBecomeLedgerUnavailable() = runTest {
        val api = apiReturning(503, """{"error":"configuration","code":"configuration"}""")
        val failure = runCatching { api.matches(0) }.exceptionOrNull()
        assertTrue(failure is TransportFailure.Retryable)
        org.junit.Assert.assertNull(bridgeFailureMessageFor(failure as Exception))
    }

    @Test fun unrelated500DoesNotBecomeLedgerUnavailable() = runTest {
        val api = apiReturning(500, """{"error":"Plaid rejected the request.","code":"PLAID_REQUEST_FAILED"}""")
        val failure = runCatching { api.matches(0) }.exceptionOrNull()
        assertTrue(failure is TransportFailure.Retryable)
    }

    @Test fun ledgerUnavailableByCodeOnlyStillMapsToBusy() = runTest {
        val api = apiReturning(503, """{"error":"busy","code":"ledger_unavailable","retryable":true}""")
        val failure = runCatching { api.matches(0) }.exceptionOrNull()
        assertTrue(failure is LedgerUnavailable)
    }

    @Test fun cancelledAwaiterDoesNotDuplicateTheRunningRequest() = runTest {
        val gate = CompletableDeferred<Unit>()
        var calls = 0
        val api = ManualTransactionApi("https://pf.example", "sandbox", ownerCredentials("owner-token"), RecurringHttpTransport { _: MobileRequest ->
            calls++
            gate.await()
            RecurringHttpResponse(200, """{"matches":[]}""".encodeToByteArray())
        })
        // Holder makes the cancelled awaiter's coroutine cancellable: a plain
        // async child cancelled while blocked in await must not clear the
        // shared slot (the request lives in matchesScope, not the awaiter).
        val first = async(start = kotlinx.coroutines.CoroutineStart.UNDISPATCHED) { api.matches(0) }
        first.cancel()
        // Let the cancelled awaiter's finally run while the gate is still held.
        kotlinx.coroutines.yield()
        val second = async(start = kotlinx.coroutines.CoroutineStart.UNDISPATCHED) { api.matches(0) }
        gate.complete(Unit)
        assertEquals("""{"matches":[]}""", second.await())
        assertEquals(1, calls)
        // Sequential call after completion refetches.
        assertEquals("""{"matches":[]}""", api.matches(0))
        assertEquals(2, calls)
    }

    @Test fun failingFlightIsNotCachedForTheNextCall() = runTest {
        var calls = 0
        val api = ManualTransactionApi("https://pf.example", "sandbox", ownerCredentials("owner-token"), RecurringHttpTransport { _: MobileRequest ->
            calls++
            if (calls == 1) {
                RecurringHttpResponse(503, """{"error":"The ledger database is busy right now. Your data is safe. Try again shortly.","code":"ledger_unavailable","retryable":true}""".encodeToByteArray())
            } else {
                RecurringHttpResponse(200, """{"matches":[]}""".encodeToByteArray())
            }
        })
        val failure = runCatching { api.matches(0) }.exceptionOrNull()
        assertTrue(failure is LedgerUnavailable)
        assertEquals("""{"matches":[]}""", api.matches(0))
        assertEquals(2, calls)
    }

    @Test fun concurrentIdenticalMatchesShareOneRequestAndSequentialCallsRefetch() = runTest {
        val gate = CompletableDeferred<Unit>()
        var calls = 0
        val api = ManualTransactionApi("https://pf.example", "sandbox", ownerCredentials("owner-token"), RecurringHttpTransport { _: MobileRequest ->
            calls++
            gate.await()
            RecurringHttpResponse(200, """{"matches":[]}""".encodeToByteArray())
        })
        // Start both before releasing the gate so the test does not depend on
        // the scheduler running the two callers on Dispatchers.IO in any order.
        val first = async(start = kotlinx.coroutines.CoroutineStart.UNDISPATCHED) { api.matches(0) }
        val second = async(start = kotlinx.coroutines.CoroutineStart.UNDISPATCHED) { api.matches(0) }
        gate.complete(Unit)
        assertEquals("""{"matches":[]}""", first.await())
        assertEquals("""{"matches":[]}""", second.await())
        assertEquals(1, calls)
        assertEquals("""{"matches":[]}""", api.matches(0))
        assertEquals(2, calls)
    }
}
