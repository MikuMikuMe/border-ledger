package com.lofuyu.borderledger.imports

internal class StatementCsvReader(private val input: String) {
    private val records = mutableListOf<List<String>>()
    private val fields = mutableListOf<String>()
    private val field = StringBuilder()
    private var inQuotes = false
    private var afterClosingQuote = false
    private var index = 0

    fun read(): List<List<String>>? {
        while (index < input.length) {
            val character = input[index++]
            if (inQuotes) readQuoted(character)
            else if (!readUnquoted(character)) return null
        }
        if (inQuotes) return null
        finishRecord()
        return records
    }

    private fun readQuoted(character: Char) {
        if (character != '"' || skipNext('"')) {
            field.append(character)
        } else {
            inQuotes = false
            afterClosingQuote = true
        }
    }

    private fun readUnquoted(character: Char): Boolean = when (character) {
        '"' -> startQuote()
        ',' -> {
            finishField()
            true
        }
        '\r', '\n' -> {
            if (character == '\r') skipNext('\n')
            finishRecord()
            true
        }
        else -> appendUnquoted(character)
    }

    private fun startQuote(): Boolean {
        if (field.isNotEmpty() || afterClosingQuote) return false
        inQuotes = true
        return true
    }

    private fun appendUnquoted(character: Char): Boolean {
        if (afterClosingQuote && !character.isWhitespace()) return false
        field.append(character)
        return true
    }

    private fun skipNext(character: Char): Boolean {
        if (input.getOrNull(index) != character) return false
        index += 1
        return true
    }

    private fun finishField() {
        fields += field.toString()
        field.setLength(0)
        afterClosingQuote = false
    }

    private fun finishRecord() {
        finishField()
        if (fields.any { it.isNotEmpty() }) records += fields.toList()
        fields.clear()
    }
}
