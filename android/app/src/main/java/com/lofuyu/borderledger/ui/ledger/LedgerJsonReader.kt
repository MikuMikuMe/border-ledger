package com.lofuyu.borderledger.ui.ledger

import android.util.JsonReader
import android.util.JsonToken
import com.lofuyu.borderledger.parser.CurrencyRegistry

private const val MAX_STRING = 512

internal fun readLongMap(reader: JsonReader, max: Int): Map<String, Long> =
    readMap(reader, max) { key -> requireCurrency(key) to reader.nextSafeLong() }

internal fun readIntMap(reader: JsonReader, max: Int): Map<String, Int> =
    readMap(reader, max) { key -> key to reader.nextInt().also { require(it >= 0) } }

private fun <T> readMap(reader: JsonReader, max: Int, readEntry: (String) -> Pair<String, T>): Map<String, T> {
    val values = LinkedHashMap<String, T>()
    reader.readFields { key ->
        require(values.size < max)
        require(key.isNotBlank() && key.length <= MAX_STRING)
        values += readEntry(key)
    }
    return values
}

internal inline fun JsonReader.readFields(read: (String) -> Unit) {
    beginObject()
    while (hasNext()) read(nextName())
    endObject()
}

internal fun <T> readArray(reader: JsonReader, max: Int = Int.MAX_VALUE, readItem: () -> T): List<T> {
    val values = ArrayList<T>()
    reader.beginArray()
    while (reader.hasNext()) {
        require(values.size < max)
        values += readItem()
    }
    reader.endArray()
    return values
}

internal fun readCurrencyArray(reader: JsonReader, max: Int): List<String> =
    readArray(reader, max) { reader.nextCurrency() }

internal fun requireNonBlank(value: String?): String = requireNotNull(value).also { require(it.isNotBlank()) }

internal fun requireCurrency(value: String?): String {
    val normalized = requireNonBlank(value)
    return requireNotNull(CurrencyRegistry().metadata(normalized)?.code) { "Currency is not registered." }
}

internal fun JsonReader.nextStringBounded(maxLength: Int = MAX_STRING): String {
    require(peek() == JsonToken.STRING)
    return nextString().also { require(it.length <= maxLength) }
}

internal fun JsonReader.nextNullableStringBounded(maxLength: Int = MAX_STRING): String? = if (peek() == JsonToken.NULL) {
    nextNull()
    null
} else {
    nextStringBounded(maxLength)
}

internal fun JsonReader.nextCurrency(): String = requireCurrency(nextStringBounded())

internal fun JsonReader.nextNullableCurrency(): String? = if (peek() == JsonToken.NULL) {
    nextNull()
    null
} else {
    nextCurrency()
}

internal fun JsonReader.nextNullableSafeLong(): Long? = if (peek() == JsonToken.NULL) {
    nextNull()
    null
} else {
    nextSafeLong()
}

internal fun JsonReader.nextSafeLong(): Long {
    require(peek() == JsonToken.NUMBER)
    val raw = nextString()
    require(INTEGER_NUMBER.matches(raw))
    val value = raw.toLongOrNull() ?: throw IllegalArgumentException("Number is outside Long range.")
    require(value in CurrencyRegistry.MIN_SAFE_INTEGER..CurrencyRegistry.MAX_SAFE_INTEGER)
    return value
}

internal fun JsonReader.nextNonNegativeInt(): Int {
    val value = nextSafeLong()
    require(value in 0..Int.MAX_VALUE)
    return value.toInt()
}

private val INTEGER_NUMBER = Regex("-?(0|[1-9]\\d*)")
