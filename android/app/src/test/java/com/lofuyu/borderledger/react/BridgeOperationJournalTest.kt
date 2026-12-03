package com.lofuyu.borderledger.react

import android.net.Uri
import com.lofuyu.borderledger.core.SecureRecordPort
import com.lofuyu.borderledger.exports.ExportHandoff
import com.lofuyu.borderledger.exports.ExportFailure
import com.lofuyu.borderledger.exports.ExportSelection
import com.lofuyu.borderledger.exports.ExportState
import com.lofuyu.borderledger.exports.LedgerExportRequest
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.test.runTest
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.security.MessageDigest

class BridgeOperationJournalTest {
    @Test fun manualRecoveryRequiresTheSameOwnerAndPayload()=runTest {
        val disk=MemoryRecords()
        val request=BridgeOperationRequest("manual-retry-1","manual_create","create:original","owner")
        BridgeOperationJournal(disk).start(request) { error("response lost") }
        val restored=BridgeOperationJournal(disk)
        try {
            restored.retryMatchingRequest(request.copy(fingerprint="create:changed")) { fail("changed payload was sent"); null }
            fail("changed payload was accepted")
        } catch (_: IllegalArgumentException) { }
        assertEquals("completed",restored.retryMatchingRequest(request) { "saved" }.status)
    }
    @Test fun budgetRevisionConflictIsTerminalAndPermitsAReviewedRetry()=runTest {
        val journal=BridgeOperationJournal(MemoryRecords())
        val conflict=journal.start(BridgeOperationRequest("budget-conflict","budget_rollover","payload","owner")) { throw com.lofuyu.borderledger.budget.BudgetRevisionConflict() }
        assertEquals("revision_conflict",conflict.status)
        var writes=0
        val retried=journal.start(BridgeOperationRequest("budget-reviewed","budget_rollover","new-revision","owner")) { writes++; null }
        assertEquals("completed",retried.status)
        assertEquals(1,writes)
    }
    @Test fun recreatedRuntimeCanDiscoverLostOperationIdsWithoutJsStorage()=runTest {
        val disk=MemoryRecords()
        BridgeOperationJournal(disk).start(BridgeOperationRequest("discover-1","review","p","owner")) { error("lost response") }
        val list=BridgeOperationJournal(disk).list(BridgeOperationPage("owner",0,50))
        assertEquals(listOf("discover-1"),list.map { it.operationId })
        assertEquals("reconciliation_required",list.single().status)
        assertTrue(BridgeOperationJournal(disk).list(BridgeOperationPage("other-owner",0,50)).isEmpty())
    }
    @Test fun lostRecurringResponseRemainsUnresolvedWithoutRepeatingTheRepositoryMutation()=runTest {
        val disk=MemoryRecords()
        var applied=0
        val repository=com.lofuyu.borderledger.recurring.RecurringRepository(object: com.lofuyu.borderledger.recurring.OwnerRecurringApi {
            override suspend fun readPage(query: com.lofuyu.borderledger.recurring.RecurringQuery)=error("Not called")
            override suspend fun readSummary(query: com.lofuyu.borderledger.recurring.RecurringDateRange)=error("Not called")
            override suspend fun readDetail(query: com.lofuyu.borderledger.recurring.RecurringDetailQuery)=error("Not called")
            override suspend fun classify(change: com.lofuyu.borderledger.recurring.RecurringClassificationChange): com.lofuyu.borderledger.recurring.RecurringClassificationAck {
                val (id, expectedRevision, classification) = change
                assertEquals("stream-1",id); assertEquals(3,expectedRevision); assertEquals("bill",classification)
                applied++
                throw com.lofuyu.borderledger.api.TransportFailure.Retryable
            }
        })
        val submit: suspend () -> String? = {
            repository.classify(com.lofuyu.borderledger.recurring.RecurringClassificationChange("stream-1", 3, "bill"))
            null
        }
        BridgeOperationJournal(disk).start(BridgeOperationRequest("recurring-1","recurring_classify","stream-1:3:bill","owner"),submit)
        val result=BridgeOperationJournal(disk).start(BridgeOperationRequest("recurring-2","recurring_classify","stream-1:3:bill","owner"),submit)
        assertEquals(1,applied)
        assertEquals("recurring-1",result.operationId)
        assertEquals("reconciliation_required",result.status)
    }
    @Test fun aConfirmedRevisionConflictIsNotAnAmbiguousSuccess()=runTest {
        val result=BridgeOperationJournal(MemoryRecords()).start(BridgeOperationRequest("conflict-1","recurring_classify","p","owner")) { throw com.lofuyu.borderledger.recurring.RecurringRevisionConflict(4) }
        assertEquals("revision_conflict",result.status)
        assertNull(result.resultId)
    }
    @Test fun wealthRejectionReceiptPreservesTheServerReason()=runTest {
        val result=BridgeOperationJournal(MemoryRecords()).start(BridgeOperationRequest("wealth-guard-1","wealth_account","p","owner")) {
            throw com.lofuyu.borderledger.wealth.WealthRequestRejected("Only brokerage accounts support holdings plus cash representation.")
        }
        assertEquals("rejected", result.status)
        val receipt = JSONObject(requireNotNull(result.resultId))
        assertEquals("request_rejected", receipt.getString("code"))
        assertEquals("Only brokerage accounts support holdings plus cash representation.", receipt.getString("reason"))
    }
    @Test fun aNewJsRequestIdCannotRetryAnUnresolvedIdenticalWrite() = runTest {
        val disk=MemoryRecords(); var writes=0
        BridgeOperationJournal(disk).start(BridgeOperationRequest("original-1","review","payload","owner")) { writes++; error("timeout") }
        val result=BridgeOperationJournal(disk).start(BridgeOperationRequest("new-id-22","review","payload","owner")) { writes++; "wrong" }
        assertEquals(1,writes)
        assertEquals("original-1",result.operationId)
        assertEquals("reconciliation_required",result.status)
    }
    @Test fun externalCallbackAfterRecreationIsClaimedOnceAndCancelDiscardsLateResult() = runTest {
        val disk=MemoryRecords()
        BridgeOperationJournal(disk).awaitExternal(BridgeOperationRequest("external-1", "import", "a", "owner"))
        val restored=BridgeOperationJournal(disk)
        var writes=0
        assertEquals("completed", restored.completeExternal(BridgeOperationKey("external-1", "owner")) { writes++; "receipt" }.status)
        restored.completeExternal(BridgeOperationKey("external-1", "owner")) { writes++; "wrong" }
        assertEquals(1,writes)
        restored.awaitExternal(BridgeOperationRequest("external-2", "import", "a", "owner"))
        assertEquals("canceled", restored.cancel(BridgeOperationKey("external-2", "owner"))?.status)
        restored.completeExternal(BridgeOperationKey("external-2", "owner")) { writes++; "wrong" }
        assertEquals(1,writes)
    }

    @Test fun claimedCallbackWithLostProcessRemainsAmbiguousAndNeverResubmits() = runTest {
        val disk=MemoryRecords()
        val first=BridgeOperationJournal(disk)
        first.awaitExternal(BridgeOperationRequest("external-3", "plaid", "a", "owner"))
        first.completeExternal(BridgeOperationKey("external-3", "owner")) { error("lost response") }
        var writes=0
        val result=BridgeOperationJournal(disk).completeExternal(BridgeOperationKey("external-3", "owner")) { writes++; "wrong" }
        assertEquals("reconciliation_required",result.status)
        assertEquals(0,writes)
    }

    @Test fun plaidRecoveryReplaysOnlyTheSameIdempotentExternalOperation() = runTest {
        val disk = MemoryRecords()
        val first = BridgeOperationJournal(disk)
        first.awaitExternal(BridgeOperationRequest("plaid-replay-1", "plaid", "{}", "owner"))
        assertEquals("reconciliation_required", first.completeExternal(BridgeOperationKey("plaid-replay-1", "owner")) {
            error("response lost after the request was submitted")
        }.status)

        var calls = 0
        val recovered = BridgeOperationJournal(disk).retryExternalWithSameIdempotency(BridgeOperationKey("plaid-replay-1", "owner")) {
            calls += 1
            "pending-connection-1"
        }

        assertEquals(1, calls)
        assertEquals("completed", recovered.status)
        assertEquals("pending-connection-1", recovered.resultId)
    }

    @Test fun plaidRecoveryDoesNotRaceAnExchangeThatIsStillActive() = runTest {
        val journal = BridgeOperationJournal(MemoryRecords())
        journal.awaitExternal(BridgeOperationRequest("plaid-active-1", "plaid", "{}", "owner"))
        val entered = CompletableDeferred<Unit>()
        val release = CompletableDeferred<Unit>()
        val first = async {
            journal.completeExternal(BridgeOperationKey("plaid-active-1", "owner")) {
                entered.complete(Unit)
                release.await()
                "pending-connection-1"
            }
        }
        entered.await()
        var retries = 0
        val duplicate = journal.retryExternalWithSameIdempotency(BridgeOperationKey("plaid-active-1", "owner")) {
            retries += 1
            "wrong"
        }

        assertEquals("running", duplicate.status)
        assertEquals(0, retries)
        release.complete(Unit)
        assertEquals("completed", first.await().status)
    }
    @Test fun lostPromiseAndRecreationNeverReplayFinancialWrite() = runTest {
        val disk = MemoryRecords()
        var writes = 0
        BridgeOperationJournal(disk).start(BridgeOperationRequest("request-1", "review", "same", "owner")) { writes++; error("secret token") }
        val result = BridgeOperationJournal(disk).start(BridgeOperationRequest("request-1", "review", "same", "owner")) { writes++; "receipt" }
        assertEquals(1, writes)
        assertEquals("reconciliation_required", result.status)
        assertFalse(result.toString().contains("secret"))
    }

    @Test fun simultaneousDuplicateStartUsesOneWrite() = runTest {
        val journal = BridgeOperationJournal(MemoryRecords())
        val entered = CompletableDeferred<Unit>()
        val release = CompletableDeferred<Unit>()
        var writes = 0
        val first = async { journal.start(BridgeOperationRequest("request-2", "sync", "same", "owner")) { writes++; entered.complete(Unit); release.await(); "receipt" } }
        entered.await()
        val second = journal.start(BridgeOperationRequest("request-2", "sync", "same", "owner")) { writes++; "wrong" }
        assertEquals("running", second.status)
        release.complete(Unit)
        assertEquals("completed", first.await().status)
        assertEquals(1, writes)
    }

    @Test fun terminalFingerprintEntriesArePrunedBeforeCapacityWhileUnresolvedEntriesRemain() = runTest {
        val disk = MemoryRecords()
        val owner = "owner"
        val index = JSONObject()
        val terminalFingerprint = "terminal-fingerprint-0"

        repeat(9_999) { number ->
            val id = "terminal-op-${number.toString().padStart(5, '0')}"
            val fingerprint = "terminal-fingerprint-$number"
            val request = BridgeOperationRequest(id, "review", fingerprint, owner)
            index.put(indexFingerprint(request), id)
            disk.records[operationKey(request.id)] = operationRecord(request, "completed")
        }
        val pendingId = "pending-op-0001"
        val pendingFingerprint = "pending-fingerprint"
        val pendingRequest = BridgeOperationRequest(pendingId, "review", pendingFingerprint, owner)
        index.put(indexFingerprint(pendingRequest), pendingId)
        disk.records[operationKey(pendingRequest.id)] = operationRecord(pendingRequest, "reconciliation_required")
        disk.records[indexKey(owner)] = index.toString().encodeToByteArray()

        var writes = 0
        val replacement = BridgeOperationJournal(disk).start(
            BridgeOperationRequest("replacement-op-1", "review", terminalFingerprint, owner),
        ) { writes++; "receipt" }
        val unresolved = BridgeOperationJournal(disk).start(
            BridgeOperationRequest("pending-op-0002", "review", pendingFingerprint, owner),
        ) { writes++; "must-not-run" }
        val savedIndex = JSONObject(disk.records.getValue(indexKey(owner)).decodeToString())

        assertEquals("completed", replacement.status)
        assertEquals("pending-op-0001", unresolved.operationId)
        assertEquals("reconciliation_required", unresolved.status)
        assertTrue(savedIndex.has(indexFingerprint(pendingRequest)))
        assertTrue(savedIndex.length() <= 2)
        assertEquals(1, writes)
    }

    @Test fun definitiveExportErrorsAreTerminalButMissingWorkerReceiptsRemainUnresolved() = runTest {
        val journal = BridgeOperationJournal(MemoryRecords())
        val failedRequest = BridgeOperationRequest("export-failure-1", "export_picker", "csv", "owner")
        journal.awaitExternal(failedRequest)
        val failed = journal.completeExternal(BridgeOperationKey(failedRequest.id, failedRequest.owner)) {
            BridgeExportOperations.requireReceipt(
                ExportState.Error(null, ExportFailure("export_failed", "The destination could not be written.")),
            ).receiptId
        }
        val nextWrite = journal.start(BridgeOperationRequest("settings-write-1", "settings_write", "theme=dark", "owner")) {
            "settings-receipt"
        }

        val pendingRequest = BridgeOperationRequest("export-pending-1", "export_picker", "csv-pending", "owner")
        journal.awaitExternal(pendingRequest)
        val pending = journal.completeExternal(BridgeOperationKey(pendingRequest.id, pendingRequest.owner)) {
            BridgeExportOperations.requireReceipt(
                ExportState.AwaitingWorkerReceipt(
                    LedgerExportRequest(ExportSelection.All),
                    Uri.parse("content://test/export.csv"),
                    128,
                    ExportHandoff.Save,
                ),
            ).receiptId
        }

        assertEquals("failed_local", failed.status)
        assertEquals("completed", nextWrite.status)
        assertEquals("reconciliation_required", pending.status)
    }

    @Test fun mismatchedPayloadAndOwnerCannotReuseOrInspectOperation() = runTest {
        val journal = BridgeOperationJournal(MemoryRecords())
        journal.start(BridgeOperationRequest("request-3", "sync", "a", "owner")) { "receipt" }
        try { journal.start(BridgeOperationRequest("request-3", "sync", "b", "owner")) { "wrong" }; fail() } catch (_: IllegalArgumentException) { }
        assertNull(journal.query(BridgeOperationKey("request-3", "different-owner")))
    }

    @Test fun cancellationNeverClaimsToUndoSubmittedWrite() = runTest {
        val journal = BridgeOperationJournal(MemoryRecords())
        journal.start(BridgeOperationRequest("request-4", "review", "same", "owner")) { error("offline") }
        assertEquals("reconciliation_required", journal.cancel(BridgeOperationKey("request-4", "owner"))?.status)
    }

    private class MemoryRecords : SecureRecordPort {
        val records = mutableMapOf<String, ByteArray>()
        override suspend fun read(record: String) = records[record]?.copyOf()
        override suspend fun write(record: String, value: ByteArray) { records[record] = value.copyOf() }
        override suspend fun delete(record: String) { records.remove(record) }
    }

    private fun indexKey(owner: String) = "rn_op_index_v1_${digest(owner)}"
    private fun operationKey(id: String) = "rn_operation_v1_${digest(id)}"
    private fun indexFingerprint(request: BridgeOperationRequest) = digest(listOf(request.owner, request.kind, request.fingerprint).toString())
    private fun operationRecord(request: BridgeOperationRequest, status: String) = JSONObject()
        .put("version", 1)
        .put("owner", request.owner)
        .put("kind", request.kind)
        .put("fingerprint", digest(request.fingerprint))
        .put("status", status)
        .put("updatedAt", "2026-10-19T00:00:00Z")
        .toString()
        .encodeToByteArray()
    private fun digest(value: String) = MessageDigest.getInstance("SHA-256").digest(value.encodeToByteArray())
        .joinToString("") { "%02x".format(it) }
}
