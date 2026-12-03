package com.lofuyu.borderledger.ui.ledger

import android.util.JsonReader
import java.io.ByteArrayInputStream
import java.io.InputStreamReader
import java.nio.charset.StandardCharsets

sealed interface LedgerSnapshotDecodeResult {
    data class Ready(val snapshot: LedgerSnapshot) : LedgerSnapshotDecodeResult
    data class Unsupported(val message: String) : LedgerSnapshotDecodeResult
}

sealed interface LedgerReportDecodeResult {
    data class Ready(val report: LedgerReport) : LedgerReportDecodeResult
    data class Unsupported(val message: String) : LedgerReportDecodeResult
}

sealed interface LedgerTransactionPageDecodeResult {
    data class Ready(val page: LedgerTransactionPage) : LedgerTransactionPageDecodeResult
    data class Unsupported(val message: String) : LedgerTransactionPageDecodeResult
}

/**
 * Bounded decoder for the versioned owner snapshot JSON returned by the
 * mobile read API.  It intentionally rejects unknown versions and malformed
 * required fields instead of guessing at financial values.
 */
object LedgerSnapshotDecoder {
    private const val CURRENT_SCHEMA = 1
    private const val MAX_ACCOUNTS = 500
    private const val MAX_TRANSACTIONS = 5_000
    private const val MAX_RECURRING = 1_000
    private const val MAX_REVIEWS = 1_000

    fun decode(payload: ByteArray): LedgerSnapshotDecodeResult =
        decodePayload(payload, Payload.SNAPSHOT, LedgerSnapshotDecodeResult::Unsupported) {
            LedgerSnapshotDecodeResult.Ready(readSnapshot(it))
        }

    fun decodeReportSummary(payload: ByteArray, includeProvisional: Boolean): LedgerReportDecodeResult =
        decodePayload(payload, Payload.REPORT, LedgerReportDecodeResult::Unsupported) {
            LedgerReportDecodeResult.Ready(readReportSummary(it, includeProvisional))
        }

    fun decodeTransactions(payload: ByteArray): LedgerTransactionPageDecodeResult =
        decodePayload(payload, Payload.ACTIVITY, LedgerTransactionPageDecodeResult::Unsupported) {
            LedgerTransactionPageDecodeResult.Ready(readTransactionPage(it))
        }

    private enum class Payload(val label: String, val maxBytes: Int) {
        SNAPSHOT("The owner snapshot", 2 * 1024 * 1024),
        REPORT("The owner report", 512 * 1024),
        ACTIVITY("The owner Activity page", 512 * 1024),
    }

    private fun <T> decodePayload(payload: ByteArray, type: Payload, unsupported: (String) -> T, read: (JsonReader) -> T): T {
        if (payload.isEmpty()) return unsupported("${type.label} is empty.")
        if (payload.size > type.maxBytes) return unsupported("${type.label} is too large.")
        return runCatching {
            JsonReader(InputStreamReader(ByteArrayInputStream(payload), StandardCharsets.UTF_8)).use(read)
        }.getOrElse { unsupported("${type.label} could not be read safely.") }
    }

    private fun readSnapshot(reader: JsonReader): LedgerSnapshot {
        var schemaVersion: Int? = null
        var snapshotAt: String? = null
        var timeZone: String? = null
        var accounts: List<LedgerAccount> = emptyList()
        var transactions: List<LedgerTransaction> = emptyList()
        var recurring: List<RecurringSummary> = emptyList()
        var reviews: List<ReviewItem> = emptyList()
        var report: LedgerReport? = null

        reader.readFields { field ->
            when (field) {
                "schemaVersion" -> schemaVersion = reader.nextInt()
                "snapshotAt" -> snapshotAt = reader.nextStringBounded()
                "timeZone" -> timeZone = reader.nextStringBounded()
                "accounts" -> accounts = readArray(reader, MAX_ACCOUNTS) { readAccount(reader) }
                "transactions" -> transactions = readArray(reader, MAX_TRANSACTIONS) { readTransaction(reader) }
                "recurring" -> recurring = readArray(reader, MAX_RECURRING) { readRecurring(reader) }
                "reviews" -> reviews = readArray(reader, MAX_REVIEWS) { readReview(reader) }
                "report" -> report = readReport(reader)
                else -> reader.skipValue()
            }
        }

        require(schemaVersion == CURRENT_SCHEMA)
        require(!snapshotAt.isNullOrBlank())
        require(!timeZone.isNullOrBlank())
        return LedgerSnapshot(
            schemaVersion = requireNotNull(schemaVersion),
            snapshotAt = requireNotNull(snapshotAt),
            timeZone = requireNotNull(timeZone),
            accounts = accounts,
            transactions = transactions,
            recurring = recurring,
            reviews = reviews,
            report = report,
        )
    }

    private fun readTransactionPage(reader: JsonReader): LedgerTransactionPage {
        var items: List<LedgerTransaction> = emptyList()
        var nextCursor: String? = null
        var limit: Int? = null
        reader.readFields { field ->
            when (field) {
                "items" -> items = readArray(reader, 100) { readRemoteTransaction(reader) }
                "page" -> {
                    reader.readFields { field ->
                        when (field) {
                            "nextCursor" -> nextCursor = reader.nextNullableStringBounded(1024)
                            "limit" -> limit = reader.nextInt()
                            else -> reader.skipValue()
                        }
                    }
                }
                else -> reader.skipValue()
            }
        }
        val pageLimit = requireNotNull(limit)
        require(pageLimit in 1..100)
        return LedgerTransactionPage(items, nextCursor, pageLimit)
    }

    private inline fun JsonReader.readRecord(readField: (String) -> Unit): String {
        var id: String? = null
        readFields { field ->
            if (field == "id") id = nextStringBounded() else readField(field)
        }
        return requireNonBlank(id)
    }

    private fun readRemoteTransaction(reader: JsonReader): LedgerTransaction {
        var accountId: String? = null
        var occurredAt: String? = null
        var merchant: String? = null
        var amountMinor: Long? = null
        var currency: String? = null
        var category: String? = null
        var kind: String? = null
        var status: String? = null
        var source: String? = null
        var note: String? = null
        var revision = 0
        var editRevision: Int? = null
        val id = reader.readRecord { field ->
            when (field) {
                "accountId" -> accountId = reader.nextStringBounded()
                "date" -> occurredAt = reader.nextStringBounded()
                "merchant" -> merchant = reader.nextStringBounded()
                "amountMinor" -> amountMinor = reader.nextSafeLong()
                "currency" -> currency = reader.nextCurrency()
                "category" -> category = reader.nextStringBounded()
                "kind" -> kind = reader.nextStringBounded()
                "status" -> status = reader.nextStringBounded()
                "source" -> source = reader.nextStringBounded()
                "note" -> note = reader.nextNullableStringBounded()
                "revision" -> revision = reader.nextInt()
                "editRevision" -> editRevision = reader.nextInt().also { require(it >= 0) }
                else -> reader.skipValue()
            }
        }
        val transactionKind = requireNonBlank(kind)
        val rawAmount = requireNotNull(amountMinor)
        val signedAmount = if (transactionKind == "refund") -kotlin.math.abs(rawAmount) else kotlin.math.abs(rawAmount)
        require(revision >= 0)
        return LedgerTransaction(
            id = id,
            occurredAt = requireNonBlank(occurredAt),
            currency = requireCurrency(currency),
            signedMinorUnits = signedAmount,
            merchant = requireNonBlank(merchant),
            accountLabel = null,
            status = requireNonBlank(status),
            sourceLabel = requireNonBlank(source),
            category = requireNonBlank(category),
            note = note,
            kind = transactionKind,
            revision = revision,
            accountId = requireNonBlank(accountId),
            editRevision = editRevision,
            sourceAmountMinor = rawAmount,
        )
    }

    private fun readAccount(reader: JsonReader): LedgerAccount {
        var displayName: String? = null
        var institution: String? = null
        var instrument: String? = null
        var currencies = emptyList<String>()
        var lastSuccessfulSyncAt: String? = null
        val id = reader.readRecord { field ->
            when (field) {
                "displayName" -> displayName = reader.nextStringBounded()
                "institution" -> institution = reader.nextNullableStringBounded()
                "instrument" -> instrument = reader.nextNullableStringBounded()
                "currencies" -> currencies = readCurrencyArray(reader, 16)
                "lastSuccessfulSyncAt" -> lastSuccessfulSyncAt = reader.nextNullableStringBounded()
                else -> reader.skipValue()
            }
        }
        return LedgerAccount(
            id = id,
            displayName = requireNonBlank(displayName),
            institution = institution,
            instrument = instrument,
            currencies = currencies,
            lastSuccessfulSyncAt = lastSuccessfulSyncAt,
        )
    }

    private fun readTransaction(reader: JsonReader): LedgerTransaction {
        var accountId: String? = null
        var occurredAt: String? = null
        var currency: String? = null
        var signedMinorUnits: Long? = null
        var merchant: String? = null
        var accountLabel: String? = null
        var status: String? = null
        var sourceLabel: String? = null
        var category: String? = null
        var note: String? = null
        var kind = "expense"
        var revision = 0
        val id = reader.readRecord { field ->
            when (field) {
                "accountId" -> accountId = reader.nextStringBounded()
                "occurredAt" -> occurredAt = reader.nextStringBounded()
                "currency" -> currency = reader.nextCurrency()
                "signedMinorUnits" -> signedMinorUnits = reader.nextSafeLong()
                "merchant" -> merchant = reader.nextNullableStringBounded()
                "accountLabel" -> accountLabel = reader.nextNullableStringBounded()
                "status" -> status = reader.nextStringBounded()
                "sourceLabel" -> sourceLabel = reader.nextNullableStringBounded()
                "category" -> category = reader.nextNullableStringBounded()
                "note" -> note = reader.nextNullableStringBounded()
                "kind" -> kind = reader.nextStringBounded()
                "revision" -> revision = reader.nextInt()
                else -> reader.skipValue()
            }
        }
        return LedgerTransaction(
            id = id,
            occurredAt = requireNonBlank(occurredAt),
            currency = requireCurrency(currency),
            signedMinorUnits = requireNotNull(signedMinorUnits),
            merchant = merchant,
            accountLabel = accountLabel,
            status = requireNonBlank(status),
            sourceLabel = sourceLabel,
            category = category,
            note = note,
            kind = kind,
            revision = revision,
            accountId = accountId,
        )
    }

    private enum class MoneyRow(
        val amountField: String,
        val requiredText: Set<String>,
        val optionalText: Set<String>,
    ) {
        RECURRING("monthlyMinorUnits", setOf("label"), setOf("classification", "nextDueAt")),
        REVIEW("affectedMinorUnits", setOf("reason", "status"), setOf("candidateLabel")),
    }

    private data class SnapshotMoneyRow(
        val id: String,
        val currency: String?,
        val amountMinor: Long?,
        val text: Map<String, String?>,
    )

    private fun JsonReader.readMoneyRow(schema: MoneyRow): SnapshotMoneyRow {
        var currency: String? = null
        var amountMinor: Long? = null
        val text = mutableMapOf<String, String?>()
        val id = readRecord { field ->
            when (field) {
                "currency" -> currency = if (schema == MoneyRow.RECURRING) nextCurrency() else nextNullableCurrency()
                schema.amountField -> amountMinor = nextNullableSafeLong()
                in schema.requiredText -> text[field] = nextStringBounded()
                in schema.optionalText -> text[field] = nextNullableStringBounded()
                else -> skipValue()
            }
        }
        return SnapshotMoneyRow(id, currency, amountMinor, text)
    }

    private fun readRecurring(reader: JsonReader): RecurringSummary {
        val row = reader.readMoneyRow(MoneyRow.RECURRING)
        return RecurringSummary(
            id = row.id,
            label = requireNonBlank(row.text["label"]),
            currency = requireCurrency(row.currency),
            monthlyMinorUnits = row.amountMinor,
            classification = row.text["classification"],
            nextDueAt = row.text["nextDueAt"],
        )
    }

    private fun readReview(reader: JsonReader): ReviewItem {
        val row = reader.readMoneyRow(MoneyRow.REVIEW)
        return ReviewItem(
            id = row.id,
            reason = requireNonBlank(row.text["reason"]),
            currency = row.currency,
            affectedMinorUnits = row.amountMinor,
            candidateLabel = row.text["candidateLabel"],
            status = requireNonBlank(row.text["status"]),
        )
    }
}
