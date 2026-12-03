package com.lofuyu.borderledger.imports

import com.lofuyu.borderledger.parser.CurrencyMeta
import com.lofuyu.borderledger.parser.CurrencyRegistry
import java.math.BigDecimal
import java.math.RoundingMode
import java.time.LocalDate
import java.time.format.DateTimeParseException
import java.util.Locale

internal class StatementCsvRows(
    private val currencies: CurrencyRegistry,
    private val fileHash: String,
) {
    data class Result(val rows: List<StatementRow>, val errors: List<String>)

    fun parse(records: List<List<String>>): Result {
        val header = records.firstOrNull() ?: return Result(emptyList(), listOf("The CSV has no header row."))
        val columns = StatementColumns(header)
        val missing = columns.missingRequiredColumns()
        if (missing.isNotEmpty()) return Result(emptyList(), missing)

        val errors = mutableListOf<String>()
        val rows = records.asSequence().drop(1).withIndex()
            .filterNot { (_, record) -> record.all(String::isBlank) }
            .mapNotNull { row -> parseRow(row, columns, errors) }
            .toList()
        return Result(rows, errors)
    }

    private fun parseRow(
        row: IndexedValue<List<String>>,
        columns: StatementColumns,
        errors: MutableList<String>,
    ): StatementRow? {
        val (dataIndex, record) = row
        val displayIndex = dataIndex + 2
        val errorCount = errors.size
        fun valueAt(column: Int): String = record.getOrNull(column)?.trim().orEmpty()
        val date = valueAt(columns.date)
        val merchant = valueAt(columns.merchant)
        val currency = valueAt(columns.currency).uppercase(Locale.ROOT)
        if (!isDate(date)) errors += "Row $displayIndex has an invalid date."
        if (merchant.isBlank()) errors += "Row $displayIndex has an empty Description."
        val currencyMeta = currencies.metadata(currency)
        if (currencyMeta == null) errors += "Row $displayIndex has an invalid currency."
        val amount = currencyMeta?.let { parseAmount(valueAt(columns.amount), it, columns.amountInMinorUnits) }
        if (amount == null) errors += columns.amountError(displayIndex)
        if (errors.size != errorCount) return null

        val minorUnits = requireNotNull(amount)
        return StatementRow(
            rowId = "row-${dataIndex + 1}",
            rowIndex = dataIndex,
            date = date,
            merchant = merchant,
            amountMinor = minorUnits,
            currency = currency,
            category = valueAt(columns.category).ifBlank { "Uncategorized" },
            kind = if (minorUnits > 0) "income" else "expense",
            fingerprint = "statement:$fileHash:$dataIndex",
            note = valueAt(columns.note).ifBlank { null },
            bankReference = valueAt(columns.bankReference).ifBlank { null },
        )
    }

    private fun parseAmount(raw: String, currency: CurrencyMeta, amountInMinorUnits: Boolean): Long? {
        val normalized = raw.replace('−', '-')
        if (amountInMinorUnits) return normalized.takeIf(MINOR_AMOUNT::matches)?.toLongOrNull()
        return parseMajor(normalized.replace(",", ""), currency)
    }

    private fun parseMajor(normalized: String, metadata: CurrencyMeta): Long? {
        if (normalized.isBlank()) return null
        return try {
            val negative = normalized.startsWith("-")
            val magnitude = normalized.removePrefix("-").removePrefix("+")
            val minorUnits = BigDecimal(magnitude)
                .setScale(metadata.minorUnitDigits, RoundingMode.UNNECESSARY)
                .movePointRight(metadata.minorUnitDigits)
                .longValueExact()
            if (minorUnits > CurrencyRegistry.MAX_SAFE_INTEGER) return null
            if (negative) -minorUnits else minorUnits
        } catch (_: ArithmeticException) {
            null
        } catch (_: NumberFormatException) {
            null
        }
    }

    private fun isDate(value: String): Boolean = try {
        LocalDate.parse(value)
        true
    } catch (_: DateTimeParseException) {
        false
    }

    private companion object {
        val MINOR_AMOUNT = Regex("[+-]?\\d+")
    }
}

private class StatementColumns(header: List<String>) {
    private val names = header.map { it.trim().removePrefix("\uFEFF").lowercase(Locale.ROOT) }
    val date = index("date")
    val merchant = index("description", "merchant", "name")
    private val amountMinor = index("amountminor", "amount minor", "minorunits", "minor units")
    val amountInMinorUnits = amountMinor >= 0
    val amount = if (amountInMinorUnits) amountMinor else index("amount", "amountmajor", "amount major", "value")
    val currency = index("currency", "iso currency")
    val category = index("category")
    val note = index("note", "notes")
    val bankReference = index("bankreference", "bank reference", "reference")

    fun missingRequiredColumns(): List<String> = buildList {
        if (date < 0) add("Missing required column: Date")
        if (merchant < 0) add("Missing required column: Description")
        if (amount < 0) add("Missing required column: Amount")
        if (currency < 0) add("Missing required column: Currency")
    }

    fun amountError(row: Int): String = if (amountInMinorUnits) {
        "Row $row AmountMinor must be a signed integer."
    } else {
        "Row $row amount does not match the currency scale."
    }

    private fun index(vararg aliases: String): Int = names.indexOfFirst { it in aliases }
}
