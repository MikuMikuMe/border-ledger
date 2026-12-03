package com.lofuyu.borderledger.imports

import android.content.ContentResolver
import android.content.Intent
import android.database.Cursor
import android.net.Uri
import android.provider.OpenableColumns
import java.io.ByteArrayOutputStream
import java.io.FileNotFoundException
import java.io.IOException
import java.io.InputStream
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.CodingErrorAction
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.util.Locale
import com.lofuyu.borderledger.parser.CurrencyRegistry

/** The only document format accepted by the native import flow at this scope. */
const val MAX_IMPORT_FILE_BYTES: Long = 10L * 1024L * 1024L

/** A narrow seam around Android's document provider so the parser is testable without a device. */
interface StatementDocumentSource {
    fun displayName(uri: Uri): String
    fun mimeType(uri: Uri): String?
    fun length(uri: Uri): Long
    fun persistReadPermission(uri: Uri)
    fun open(uri: Uri): InputStream
}

/** ContentResolver implementation used by a document-picker host. */
class ContentResolverStatementDocumentSource(
    private val resolver: ContentResolver,
) : StatementDocumentSource {
    override fun displayName(uri: Uri): String = queryString(uri, OpenableColumns.DISPLAY_NAME)
        ?: uri.lastPathSegment
        ?: "statement.csv"

    override fun mimeType(uri: Uri): String? = resolver.getType(uri)

    override fun length(uri: Uri): Long = queryLong(uri, OpenableColumns.SIZE) ?: -1L

    override fun persistReadPermission(uri: Uri) {
        resolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }

    override fun open(uri: Uri): InputStream = resolver.openInputStream(uri)
        ?: throw FileNotFoundException("The selected document could not be opened.")

    private fun queryString(uri: Uri, column: String): String? = resolver.query(
        uri,
        arrayOf(column),
        null,
        null,
        null,
    )?.use { cursor ->
        if (cursor.moveToFirst()) cursor.getStringOrNull(column) else null
    }

    private fun queryLong(uri: Uri, column: String): Long? = resolver.query(
        uri,
        arrayOf(column),
        null,
        null,
        null,
    )?.use { cursor ->
        if (cursor.moveToFirst()) cursor.getLongOrNull(column) else null
    }

    private fun Cursor.getStringOrNull(column: String): String? {
        val index = getColumnIndex(column)
        return if (index >= 0 && !isNull(index)) getString(index) else null
    }

    private fun Cursor.getLongOrNull(column: String): Long? {
        val index = getColumnIndex(column)
        return if (index >= 0 && !isNull(index)) getLong(index) else null
    }
}

typealias AndroidStatementDocumentSource = ContentResolverStatementDocumentSource

data class StatementRow(
    val rowId: String,
    val rowIndex: Int,
    val date: String,
    val merchant: String,
    val amountMinor: Long,
    val currency: String,
    val category: String = "Uncategorized",
    val kind: String = "expense",
    val status: String = "confirmed",
    val source: String = "statement",
    val fingerprint: String,
    val note: String? = null,
    val bankReference: String? = null,
)

sealed interface DocumentReadResult {
    data object Canceled : DocumentReadResult
    data object PermissionLost : DocumentReadResult
    data object TooLarge : DocumentReadResult
    data object UnsupportedFormat : DocumentReadResult
    data class Corrupt(val reason: String) : DocumentReadResult
    data class Unavailable(val reason: String) : DocumentReadResult

    data class Success(
        val fileName: String,
        val fileSizeBytes: Long,
        val fileSha256: String,
        val rows: List<StatementRow>,
        val errors: List<String> = emptyList(),
    ) : DocumentReadResult
}

/**
 * Reads a picker URI with a hard byte ceiling, strict UTF-8 and a small RFC-4180 CSV
 * parser. It deliberately returns explicit non-success outcomes for picker and format
 * failures so callers cannot turn a missing document into an empty import.
 */
class StatementDocumentReader(
    private val source: StatementDocumentSource,
    private val maxFileBytes: Long = MAX_IMPORT_FILE_BYTES,
    private val currencies: CurrencyRegistry = CurrencyRegistry(),
) {
    init {
        require(maxFileBytes > 0) { "The document limit must be positive." }
    }

    fun read(uri: Uri?): DocumentReadResult {
        if (uri == null) return DocumentReadResult.Canceled

        val name: String
        val mime: String?
        val declaredLength: Long
        try {
            source.persistReadPermission(uri)
            name = source.displayName(uri)
            mime = source.mimeType(uri)
            declaredLength = source.length(uri)
        } catch (_: SecurityException) {
            return DocumentReadResult.PermissionLost
        } catch (_: FileNotFoundException) {
            return DocumentReadResult.PermissionLost
        } catch (_: IOException) {
            return DocumentReadResult.Unavailable("metadata_unavailable")
        } catch (_: RuntimeException) {
            return DocumentReadResult.Unavailable("metadata_unavailable")
        }

        if (declaredLength > maxFileBytes) return DocumentReadResult.TooLarge
        if (!isCsv(name, mime)) return DocumentReadResult.UnsupportedFormat

        return readCsv(uri, name)
    }

    private fun readCsv(uri: Uri, name: String): DocumentReadResult {
        val bytes = try {
            source.open(uri).use { readBounded(it) }
        } catch (_: SecurityException) {
            return DocumentReadResult.PermissionLost
        } catch (_: FileNotFoundException) {
            return DocumentReadResult.PermissionLost
        } catch (_: TooLargeException) {
            return DocumentReadResult.TooLarge
        } catch (_: IOException) {
            return DocumentReadResult.Unavailable("read_failed")
        }

        val text = try {
            decodeUtf8(bytes)
        } catch (_: CharacterCodingException) {
            return DocumentReadResult.Corrupt("invalid_utf8")
        }
        val fileHash = sha256(bytes)
        val records = StatementCsvReader(text).read() ?: return DocumentReadResult.Corrupt("invalid_csv")
        val (rows, errors) = StatementCsvRows(currencies, fileHash).parse(records)
        return DocumentReadResult.Success(name, bytes.size.toLong(), fileHash, rows, errors)
    }

    fun createOpenDocumentIntent(): Intent = Intent(Intent.ACTION_OPEN_DOCUMENT)
        .addCategory(Intent.CATEGORY_OPENABLE)
        .setType("text/csv")
        .putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("text/csv", "text/plain"))
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)

    private fun readBounded(input: InputStream): ByteArray {
        val output = ByteArrayOutputStream(minOf(maxFileBytes, 64L * 1024L).toInt())
        val buffer = ByteArray(16 * 1024)
        var total = 0L
        while (true) {
            val remaining = maxFileBytes - total
            val requested = minOf(buffer.size.toLong(), remaining + 1L).toInt()
            val count = input.read(buffer, 0, requested)
            if (count < 0) break
            total += count
            if (total > maxFileBytes) throw TooLargeException
            output.write(buffer, 0, count)
        }
        return output.toByteArray()
    }

    private fun decodeUtf8(bytes: ByteArray): String {
        val decoder = StandardCharsets.UTF_8.newDecoder()
            .onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT)
        val value = decoder.decode(ByteBuffer.wrap(bytes)).toString()
        return value.removePrefix("\uFEFF")
    }

    private fun isCsv(name: String, mime: String?): Boolean {
        val extension = name.lowercase(Locale.ROOT).substringAfterLast('.', "")
        if (extension in UNSUPPORTED_EXTENSIONS) return false
        return extension == "csv" || mime.orEmpty().lowercase(Locale.ROOT) in CSV_MIME_TYPES
    }

    private fun sha256(bytes: ByteArray): String = MessageDigest.getInstance("SHA-256")
        .digest(bytes)
        .joinToString("") { byte -> "%02x".format(byte) }

    private object TooLargeException : RuntimeException()

    companion object {
        const val MAX_FILE_BYTES: Int = 10 * 1024 * 1024
        private val UNSUPPORTED_EXTENSIONS = setOf("pdf", "xls", "xlsx")
        private val CSV_MIME_TYPES = setOf("text/csv", "text/comma-separated-values", "text/plain", "application/csv")
    }
}
