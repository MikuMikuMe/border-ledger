package com.lofuyu.borderledger.ui.ledger

import android.util.JsonReader
import android.util.JsonToken

internal fun readReport(reader: JsonReader): LedgerReport {
    var timeBasis: String? = null
    var from: String? = null
    var to: String? = null
    var includeProvisional = false
    var timeZone: String? = null
    var asOf: String? = null
    var currencyTotals: List<LedgerReportCurrencyTotal> = emptyList()
    var dailyTotals: List<LedgerReportDailyTotal> = emptyList()
    var reportingCurrency: String? = null
    var convertedTotals: LedgerReportConvertedTotals? = null
    var convertedDailyTotals: List<LedgerReportConvertedDailyTotal> = emptyList()
    var fx = LedgerReportFx.EMPTY
    var reviewCount = 0
    var excludedCount = 0
    var sourceCoverage: Map<String, Int> = emptyMap()
    reader.readFields { field ->
        when (field) {
            "timeBasis" -> timeBasis = reader.nextStringBounded()
            "from" -> from = reader.nextNullableStringBounded()
            "to" -> to = reader.nextNullableStringBounded()
            "includeProvisional" -> includeProvisional = reader.nextBoolean()
            "timeZone" -> timeZone = reader.nextStringBounded()
            "asOf" -> asOf = reader.nextStringBounded()
            // These are full-window aggregates. Their safety bound is the
            // snapshot payload limit, not the bounded render-array limits.
            "currencyTotals" -> currencyTotals = readArray(reader) { readReportCurrency(reader) }
            "dailyTotals" -> dailyTotals = readArray(reader) { readReportDaily(reader) }
            "reportingCurrency" -> reportingCurrency = reader.nextNullableCurrency()
            "convertedTotals" -> convertedTotals = readNullableConvertedTotals(reader)
            "convertedDailyTotals" -> convertedDailyTotals = readArray(reader) { readDailyAmounts(reader) { reader.skipValue() } }
            "fx" -> fx = readNullableFx(reader) ?: LedgerReportFx.EMPTY
            "reviewCount" -> reviewCount = reader.nextInt()
            "excludedCount" -> excludedCount = reader.nextInt()
            "sourceCoverage" -> sourceCoverage = readIntMap(reader, 64)
            else -> reader.skipValue()
        }
    }
    return LedgerReport(
        timeBasis = requireNonBlank(timeBasis),
        currencyTotals = currencyTotals,
        dailyTotals = dailyTotals,
        reviewCount = reviewCount,
        excludedCount = excludedCount,
        from = from,
        to = to,
        includeProvisional = includeProvisional,
        timeZone = timeZone,
        asOf = asOf,
        sourceCoverage = sourceCoverage,
        reportingCurrency = reportingCurrency,
        convertedTotals = convertedTotals,
        convertedDailyTotals = convertedDailyTotals,
        fx = fx,
    )
}

internal fun readReportSummary(reader: JsonReader, requestedIncludeProvisional: Boolean): LedgerReport {
    var startDate: String? = null
    var endDate: String? = null
    var checkedAt: String? = null
    var timeBasis: String? = null
    var timeZone: String? = null
    var confirmedByCurrency: Map<String, Long> = emptyMap()
    var provisionalByCurrency: Map<String, Long> = emptyMap()
    var dailyTotals: List<LedgerReportDailyTotal> = emptyList()
    var reportingCurrency: String? = null
    var convertedTotals: LedgerReportConvertedTotals? = null
    var convertedDailyTotals: List<LedgerReportConvertedDailyTotal> = emptyList()
    var fx = LedgerReportFx.EMPTY
    var reviewCount = 0
    var excludedCount = 0
    var sourceCoverage: Map<String, Int> = emptyMap()
    var nestedReport: LedgerReport? = null

    reader.readFields { field ->
        when (field) {
            "startDate" -> startDate = reader.nextStringBounded()
            "endDate" -> endDate = reader.nextStringBounded()
            "checkedAt" -> checkedAt = reader.nextStringBounded()
            "timeBasis" -> timeBasis = reader.nextStringBounded()
            "timeZone" -> timeZone = reader.nextStringBounded()
            "confirmedByCurrency" -> confirmedByCurrency = readLongMap(reader, 162)
            "provisionalByCurrency" -> provisionalByCurrency = readLongMap(reader, 162)
            "dailyTotals" -> dailyTotals = readArray(reader) { readReportDaily(reader) }
            "reportingCurrency" -> reportingCurrency = reader.nextNullableCurrency()
            "convertedTotals" -> convertedTotals = readNullableConvertedTotals(reader)
            "convertedDailyTotals" -> convertedDailyTotals = readArray(reader) { readDailyAmounts(reader) { reader.skipValue() } }
            "fx" -> fx = readNullableFx(reader) ?: LedgerReportFx.EMPTY
            "reviewCount" -> reviewCount = reader.nextInt()
            "excludedCount" -> excludedCount = reader.nextInt()
            "sourceCoverage" -> sourceCoverage = readIntMap(reader, 64)
            "report" -> nestedReport = readReport(reader)
            else -> reader.skipValue()
        }
    }
    nestedReport?.let { return it }

    val currencies = (confirmedByCurrency.keys + provisionalByCurrency.keys).distinct().sorted()
    val totals = currencies.map { currency ->
        LedgerReportCurrencyTotal(
            currency = currency,
            confirmedMinorUnits = confirmedByCurrency[currency] ?: 0L,
            provisionalMinorUnits = provisionalByCurrency[currency] ?: 0L,
            confirmedCount = 0,
            provisionalCount = 0,
        )
    }
    return LedgerReport(
        timeBasis = requireNonBlank(timeBasis),
        currencyTotals = totals,
        dailyTotals = dailyTotals,
        reviewCount = reviewCount,
        excludedCount = excludedCount,
        from = requireNonBlank(startDate),
        to = requireNonBlank(endDate),
        includeProvisional = requestedIncludeProvisional,
        timeZone = timeZone,
        asOf = checkedAt,
        sourceCoverage = sourceCoverage,
        reportingCurrency = reportingCurrency,
        convertedTotals = convertedTotals,
        convertedDailyTotals = convertedDailyTotals,
        fx = fx,
    )
}

private fun readReportCurrency(reader: JsonReader): LedgerReportCurrencyTotal {
    var currency: String? = null
    var confirmed: Long? = null
    var provisional: Long? = null
    var confirmedCount = 0
    var provisionalCount = 0
    reader.readFields { field ->
        when (field) {
            "currency" -> currency = reader.nextCurrency()
            "confirmedMinorUnits" -> confirmed = reader.nextSafeLong()
            "provisionalMinorUnits" -> provisional = reader.nextSafeLong()
            "confirmedCount" -> confirmedCount = reader.nextNonNegativeInt()
            "provisionalCount" -> provisionalCount = reader.nextNonNegativeInt()
            else -> reader.skipValue()
        }
    }
    return LedgerReportCurrencyTotal(requireCurrency(currency), requireNotNull(confirmed), requireNotNull(provisional), confirmedCount, provisionalCount)
}

private fun readReportDaily(reader: JsonReader): LedgerReportDailyTotal {
    var currency: String? = null
    val totals = readDailyAmounts(reader) { field ->
        if (field == "currency") currency = reader.nextCurrency() else reader.skipValue()
    }
    return LedgerReportDailyTotal(totals.date, requireCurrency(currency), totals.confirmedMinorUnits, totals.provisionalMinorUnits)
}

private fun readNullableConvertedTotals(reader: JsonReader): LedgerReportConvertedTotals? {
    if (reader.peek() == JsonToken.NULL) {
        reader.nextNull()
        return null
    }
    var confirmed: Long? = null
    var provisional: Long? = null
    var confirmedCount: Int? = null
    var provisionalCount: Int? = null
    reader.readFields { field ->
        when (field) {
            "confirmedMinorUnits" -> confirmed = reader.nextSafeLong()
            "provisionalMinorUnits" -> provisional = reader.nextSafeLong()
            "confirmedCount" -> confirmedCount = reader.nextNonNegativeInt()
            "provisionalCount" -> provisionalCount = reader.nextNonNegativeInt()
            else -> reader.skipValue()
        }
    }
    return LedgerReportConvertedTotals(
        confirmedMinorUnits = requireNotNull(confirmed),
        provisionalMinorUnits = requireNotNull(provisional),
        confirmedCount = requireNotNull(confirmedCount),
        provisionalCount = requireNotNull(provisionalCount),
    )
}

private fun readDailyAmounts(reader: JsonReader, otherField: (String) -> Unit): LedgerReportConvertedDailyTotal {
    var date: String? = null
    var confirmed: Long? = null
    var provisional: Long? = null
    reader.readFields { field ->
        when (field) {
            "date" -> date = reader.nextStringBounded()
            "confirmedMinorUnits" -> confirmed = reader.nextSafeLong()
            "provisionalMinorUnits" -> provisional = reader.nextSafeLong()
            else -> otherField(field)
        }
    }
    return LedgerReportConvertedDailyTotal(requireNonBlank(date), requireNotNull(confirmed), requireNotNull(provisional))
}

private fun readNullableFx(reader: JsonReader): LedgerReportFx? {
    if (reader.peek() == JsonToken.NULL) {
        reader.nextNull()
        return null
    }
    var provider: String? = null
    var complete: Boolean? = null
    var unavailable = emptyList<String>()
    var lockedDateCount: Int? = null
    var observedDateRange = LedgerFxDateRange(null, null)
    var chineseBankBand: ChineseBankBand? = null
    reader.readFields { field ->
        when (field) {
            "provider" -> provider = reader.nextStringBounded()
            "complete" -> complete = reader.nextBoolean()
            "unavailableSourceCurrencies" -> unavailable = readCurrencyArray(reader, 162)
            "lockedDateCount" -> lockedDateCount = reader.nextNonNegativeInt()
            "observedDateRange" -> observedDateRange = readDateRange(reader)
            "chineseBankBand" -> chineseBankBand = readNullableChineseBankBand(reader)
            else -> reader.skipValue()
        }
    }
    return LedgerReportFx(
        provider = requireNonBlank(provider),
        complete = requireNotNull(complete),
        unavailableSourceCurrencies = unavailable,
        lockedDateCount = requireNotNull(lockedDateCount),
        observedDateRange = observedDateRange,
        chineseBankBand = chineseBankBand,
    )
}

private fun readDateRange(reader: JsonReader): LedgerFxDateRange {
    var earliest: String? = null
    var latest: String? = null
    reader.readFields { field ->
        when (field) {
            "earliest" -> earliest = reader.nextNullableStringBounded()
            "latest" -> latest = reader.nextNullableStringBounded()
            else -> reader.skipValue()
        }
    }
    return LedgerFxDateRange(earliest, latest)
}

private fun readNullableChineseBankBand(reader: JsonReader): ChineseBankBand? {
    if (reader.peek() == JsonToken.NULL) {
        reader.nextNull()
        return null
    }
    var eligible: Boolean? = null
    var currency: String? = null
    var base: Long? = null
    var lower: Long? = null
    var upper: Long? = null
    var basisPoints: Int? = null
    reader.readFields { field ->
        when (field) {
            "eligible" -> eligible = reader.nextBoolean()
            "currency" -> currency = reader.nextCurrency()
            "baseMinorUnits" -> base = reader.nextSafeLong()
            "lowerMinorUnits" -> lower = reader.nextSafeLong()
            "upperMinorUnits" -> upper = reader.nextSafeLong()
            "percentageBasisPoints" -> basisPoints = reader.nextNonNegativeInt()
            else -> reader.skipValue()
        }
    }
    require(eligible == true)
    require(basisPoints == 150)
    return ChineseBankBand(
        eligible = true,
        currency = requireCurrency(currency),
        baseMinorUnits = requireNotNull(base),
        lowerMinorUnits = requireNotNull(lower),
        upperMinorUnits = requireNotNull(upper),
        percentageBasisPoints = 150,
    )
}
