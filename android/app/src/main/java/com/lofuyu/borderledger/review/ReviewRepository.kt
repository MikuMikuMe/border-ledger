package com.lofuyu.borderledger.review

import com.lofuyu.borderledger.api.TransportFailure
import com.lofuyu.borderledger.api.openJsonConnection
import com.lofuyu.borderledger.auth.ApiEnvironment
import com.lofuyu.borderledger.auth.MobileRequest
import com.lofuyu.borderledger.auth.OwnerAuthInterceptor
import com.lofuyu.borderledger.auth.OwnerCredentialProvider
import com.lofuyu.borderledger.parser.CurrencyRegistry
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.time.Instant

object ReviewLimits {
    const val MAX_PAGE_ITEMS = 100
    const val MAX_RESPONSE_BYTES = 512 * 1024
    const val MAX_STRING_LENGTH = 512
    const val MAX_ID_LENGTH = 128
    const val MAX_REASON_CODES = 8
    const val MAX_PROVENANCE = 8
    const val MAX_CANDIDATES = 5
    const val MAX_LINKS = 8
    const val MAX_CATEGORY_LENGTH = 120
    const val MAX_NOTE_LENGTH = 1_000
    const val MAX_MONEY_AMOUNT_MINOR = 9_007_199_254_740_991L
}

data class ReviewQuery(
    val cursor: String? = null,
    val limit: Int = 50,
) {
    init {
        require(limit in 1..ReviewLimits.MAX_PAGE_ITEMS)
        require(cursor.fits(ReviewLimits.MAX_STRING_LENGTH))
    }
}

data class ReviewMoney(
    val currency: String,
    val amountMinor: Long,
) {
    init {
        require(CurrencyRegistry().metadata(currency) != null)
        require(amountMinor in 1..ReviewLimits.MAX_MONEY_AMOUNT_MINOR)
    }
}

data class ReviewProvenanceDto(
    val sourceKind: String,
    val sourceId: String,
    val basis: String,
    val revision: Int,
)

data class ReviewSourceEvidenceDto(
    val sourceProfileId: String,
    val parserVersion: String,
    val eventTimeBasis: String,
    val capturedAt: String,
    val notificationPostedAt: String?,
    val bankReference: String?,
    val merchant: String?,
    val eventMoney: ReviewMoney?,
)

data class ReviewTransactionComparisonDto(
    val id: String,
    val date: String,
    val merchant: String,
    val amountMinor: Long,
    val currency: String,
    val kind: String,
    val status: String,
    val source: String,
) {
    init {
        require(id.isBoundedText(ReviewLimits.MAX_ID_LENGTH))
        require(date.matches(DATE_PATTERN))
        require(merchant.isBoundedText(160))
        require(amountMinor in -ReviewLimits.MAX_MONEY_AMOUNT_MINOR..ReviewLimits.MAX_MONEY_AMOUNT_MINOR)
        require(currency.matches(CURRENCY_PATTERN))
        require(kind in VALID_TRANSACTION_KINDS)
        require(status in VALID_TRANSACTION_STATES)
        require(source == "statement")
    }
}

data class ReviewCandidateDto(
    val id: String,
    val statementTransactionId: String,
    val candidateTransactionId: String,
    val score: Int,
    val reasonCodes: List<String>,
    val status: String,
    val evidenceBasis: String,
    val relation: ReviewRelation?,
    val targetTransaction: ReviewTransactionComparisonDto,
)

data class ReviewLinkEvidenceDto(
    val id: String,
    val targetEventId: String?,
    val targetTransactionId: String?,
    val relation: ReviewRelation,
    val allocatedMoney: ReviewMoney?,
    val evidenceBasis: String,
    val revision: Int,
)

data class ReviewLinkActionDto(
    val targetId: String,
    val candidateTransactionId: String,
    val relation: ReviewRelation,
    val allocatedMoney: ReviewMoney?,
)

data class ReviewAnnotationDto(
    val transactionId: String,
    val expectedRevision: Int,
    val category: String,
    val note: String?,
) {
    init {
        require(transactionId.isBoundedText(ReviewLimits.MAX_ID_LENGTH))
        require(expectedRevision >= 0)
        require(category.isBoundedText(ReviewLimits.MAX_CATEGORY_LENGTH))
        require(note.fits(ReviewLimits.MAX_NOTE_LENGTH))
    }
}

data class ReviewAlertDto(
    val eventId: String,
    val eventType: String,
    val state: String,
    val countedMoney: ReviewMoney?,
    val reportingDate: String?,
    val revision: Int,
    val reasonCodes: List<String> = emptyList(),
    val sourceEvidence: ReviewSourceEvidenceDto? = null,
    val provenance: List<ReviewProvenanceDto> = emptyList(),
    val affectedMoney: ReviewMoney? = null,
    val candidates: List<ReviewCandidateDto> = emptyList(),
    val links: List<ReviewLinkEvidenceDto> = emptyList(),
    val linkAction: ReviewLinkActionDto? = null,
    val linkDisabledReason: String? = null,
    val transactionId: String? = null,
    val annotation: ReviewAnnotationDto? = null,
    val annotationDisabledReason: String? = null,
) {
    init {
        require(eventId.matches(EVENT_ID_PATTERN))
        require(eventType in VALID_EVENT_TYPES)
        require(state in VALID_STATES)
        require(reportingDate == null || reportingDate.matches(DATE_PATTERN))
        require(revision >= 0)
        require(reasonCodes.size <= ReviewLimits.MAX_REASON_CODES)
        require(reasonCodes.all { it.isBoundedText(64) })
        require(provenance.size <= ReviewLimits.MAX_PROVENANCE)
        require(candidates.size <= ReviewLimits.MAX_CANDIDATES)
        require(links.size <= ReviewLimits.MAX_LINKS)
        require(linkDisabledReason.fits(ReviewLimits.MAX_STRING_LENGTH))
        require(transactionId == null || transactionId.isBoundedText(ReviewLimits.MAX_ID_LENGTH))
        require(annotation == null || annotation.transactionId == transactionId)
        require(annotationDisabledReason.fits(ReviewLimits.MAX_STRING_LENGTH))
    }
}

data class ReviewPageDto(
    val items: List<ReviewAlertDto>,
    val nextCursor: String?,
    val limit: Int,
) {
    init {
        require(items.size <= ReviewLimits.MAX_PAGE_ITEMS)
        require(limit in 1..ReviewLimits.MAX_PAGE_ITEMS)
        require(nextCursor.fits(ReviewLimits.MAX_STRING_LENGTH))
    }
}

enum class ReviewDecision(val wireValue: String) {
    KEEP_SEPARATE("keep_separate"),
    IGNORE("ignore"),
    LINK("link"),
    CLASSIFY("classify"),
}

enum class ReviewRelation(val wireValue: String) {
    CANCELS("cancels"),
    PARTIALLY_REVERSES("partially_reverses"),
    REPLACES_AUTHORIZATION("replaces_authorization"),
    REFUND_OF("refund_of"),
    CONFIRMS("confirms"),
    POSSIBLE_DUPLICATE("possible_duplicate"),

    ;

    companion object {
        fun fromWire(value: String): ReviewRelation? = values().firstOrNull { it.wireValue == value }
    }
}

data class ReviewRevisionAck(
    val id: String,
    val revision: Int,
    val updatedAt: String,
)

data class ReviewLinkRequest(
    val targetId: String? = null,
    val candidateTransactionId: String? = null,
    val relation: ReviewRelation? = null,
    val allocatedMoney: ReviewMoney? = null,
)

data class ReviewRequest(
    val eventId: String,
    val expectedRevision: Int,
    val decision: ReviewDecision,
    val link: ReviewLinkRequest = ReviewLinkRequest(),
)

interface ReviewRepository {
    suspend fun readAlerts(query: ReviewQuery = ReviewQuery()): ReviewPageDto

    suspend fun reviewAlert(request: ReviewRequest): ReviewRevisionAck

    suspend fun annotateTransaction(annotation: ReviewAnnotationDto): ReviewRevisionAck
}

data class ReviewHttpResponse(val statusCode: Int, val body: String)

fun interface ReviewHttpTransport {
    suspend fun execute(request: MobileRequest): ReviewHttpResponse
}

class ReviewRevisionConflict(val currentRevision: Int?) : IOException(
    "This review changed elsewhere; refresh before saving.",
)

class ReviewRouteUnavailable(
    val statusCode: Int,
    val route: String,
) : IOException("The owner Review route is unavailable (HTTP $statusCode): $route")

class ReviewResponseInvalid(message: String) : IOException(message)

class ReviewRequestFailed(
    val statusCode: Int,
    val code: String?,
    message: String,
) : IOException(message)

class HttpWorkerReviewRepository(
    private val origin: String,
    environment: String,
    ownerCredentials: OwnerCredentialProvider,
    private val transport: ReviewHttpTransport = UrlConnectionReviewHttpTransport(),
) : ReviewRepository {
    private val ownerInterceptor = OwnerAuthInterceptor(ownerCredentials, ApiEnvironment(origin, environment))

    override suspend fun readAlerts(query: ReviewQuery): ReviewPageDto {
        val path = buildString {
            append("/api/mobile/v1/alerts?limit=").append(query.limit)
            query.cursor?.let { append("&cursor=").append(it.urlEncoded()) }
        }
        return ReviewJson.decodePage(execute(MobileRequest("GET", "$origin$path")))
    }

    override suspend fun reviewAlert(request: ReviewRequest): ReviewRevisionAck {
        require(request.eventId.isBoundedText(ReviewLimits.MAX_ID_LENGTH)) { "eventId is not valid." }
        require(request.expectedRevision >= 0)
        require(request.link.targetId.fits(ReviewLimits.MAX_ID_LENGTH))
        require(request.link.candidateTransactionId.fits(ReviewLimits.MAX_ID_LENGTH))
        val path = "/api/mobile/v1/alerts/${request.eventId.urlEncoded()}/review"
        return patch(path, ReviewJson.reviewBody(request))
    }

    override suspend fun annotateTransaction(annotation: ReviewAnnotationDto): ReviewRevisionAck {
        val path = "/api/mobile/v1/transactions/${annotation.transactionId.urlEncoded()}/annotation"
        return patch(path, ReviewJson.annotationBody(annotation))
    }

    private suspend fun patch(path: String, body: String): ReviewRevisionAck {
        val response = execute(
            MobileRequest(
                method = "PATCH",
                url = "$origin$path",
                headers = JSON_HEADERS,
                body = body.toByteArray(StandardCharsets.UTF_8),
            ),
        )
        return ReviewJson.decodeAck(response)
    }

    private suspend fun execute(request: MobileRequest): JSONObject {
        val response = transport.execute(ownerInterceptor.intercept(request))
        if (response.body.toByteArray(StandardCharsets.UTF_8).size > ReviewLimits.MAX_RESPONSE_BYTES) {
            throw ReviewResponseInvalid("The owner Review response is too large.")
        }
        if (response.statusCode in 200..299) return response.jsonBody()
        failRequest(request, response)
    }

    private fun failRequest(request: MobileRequest, response: ReviewHttpResponse): Nothing {
        val error = runCatching { JSONObject(response.body) }.getOrNull()
        val currentRevision = error?.optInt("currentRevision", -1)?.takeIf { it >= 0 }
        when (response.statusCode) {
            HttpURLConnection.HTTP_UNAUTHORIZED, HttpURLConnection.HTTP_FORBIDDEN -> throw TransportFailure.Unauthorized
            HttpURLConnection.HTTP_NOT_FOUND, HttpURLConnection.HTTP_NOT_IMPLEMENTED -> throw ReviewRouteUnavailable(response.statusCode, request.url.removePrefix(origin))
            HttpURLConnection.HTTP_CONFLICT -> throw ReviewRevisionConflict(currentRevision)
        }
        val code = error?.optString("code")?.takeIf { it.isNotBlank() }
        val message = error?.optString("message")?.takeIf { it.isNotBlank() }
            ?: "The owner Review request failed (HTTP ${response.statusCode})."
        throw ReviewRequestFailed(response.statusCode, code, message)
    }

    private fun ReviewHttpResponse.jsonBody(): JSONObject = runCatching { JSONObject(body) }.getOrElse {
        throw ReviewResponseInvalid("The owner Review response is not valid JSON.")
    }

    private fun String.urlEncoded(): String = URLEncoder.encode(this, StandardCharsets.UTF_8.name()).replace("+", "%20")

    private companion object {
        val JSON_HEADERS = mapOf(
            "Accept" to "application/json",
            "Content-Type" to "application/json; charset=utf-8",
        )
    }
}

internal object ReviewJson {
    fun decodePage(root: JSONObject): ReviewPageDto {
        val items = pageItems(root)
        val page = root.optJSONObject("page") ?: throw ReviewResponseInvalid("The Review page metadata is missing.")
        val limit = page.field("limit").requiredInteger()
        if (limit !in 1..ReviewLimits.MAX_PAGE_ITEMS) throw ReviewResponseInvalid("The Review page limit is invalid.")
        val nextCursor = page.field("nextCursor").nullableText(ReviewLimits.MAX_STRING_LENGTH)
        return ReviewPageDto(
            items = items.readObjects("Review item", ::decodeAlert),
            nextCursor = nextCursor,
            limit = limit,
        )
    }

    private fun pageItems(root: JSONObject): JSONArray {
        val items = root.optJSONArray("items") ?: throw ReviewResponseInvalid("The Review page items are missing.")
        if (items.length() > ReviewLimits.MAX_PAGE_ITEMS) throw ReviewResponseInvalid("The Review page is too large.")
        return items
    }

    fun decodeAck(root: JSONObject): ReviewRevisionAck {
        val id = root.field("id").requiredId()
        val revision = root.field("revision").requiredInteger()
        if (revision < 1) throw ReviewResponseInvalid("The Review acknowledgement revision is invalid.")
        val updatedAt = root.field("updatedAt").requiredText(ReviewLimits.MAX_STRING_LENGTH)
        if (runCatching { Instant.parse(updatedAt) }.isFailure) {
            throw ReviewResponseInvalid("The Review acknowledgement timestamp is invalid.")
        }
        return ReviewRevisionAck(id, revision, updatedAt)
    }

    fun reviewBody(request: ReviewRequest): String = JSONObject()
        .put("expectedRevision", request.expectedRevision)
        .put("decision", request.decision.wireValue)
        .also { body ->
            request.link.targetId?.let { body.put("targetId", it) }
            request.link.candidateTransactionId?.let { body.put("candidateTransactionId", it) }
            request.link.relation?.let { body.put("relation", it.wireValue) }
            request.link.allocatedMoney?.let {
                body.put("allocatedMoney", JSONObject().put("currency", it.currency).put("amountMinor", it.amountMinor))
            }
        }
        .toString()

    fun annotationBody(annotation: ReviewAnnotationDto): String = JSONObject()
        .put("expectedRevision", annotation.expectedRevision)
        .put("category", annotation.category)
        .put("note", annotation.note ?: JSONObject.NULL)
        .toString()

    private fun decodeAlert(value: JSONObject): ReviewAlertDto {
        return try {
            val eventId = value.field("eventId").requiredId()
            if (!eventId.matches(EVENT_ID_PATTERN)) throw ReviewResponseInvalid("The alert event ID is invalid.")
            val countedMoney = value.field("countedMoney").nullableObject()?.let(::decodeMoney)
            val affectedMoney = value.field("affectedMoney").nullableObject()?.let(::decodeMoney)
            val reasonCodes = reasonCodes(value)
            val sourceEvidence = decodeSourceEvidence(value.optJSONObject("sourceEvidence") ?: invalid("Alert sourceEvidence"))
            val provenance = decodeProvenance(value)
            val candidates = decodeCandidates(value)
            val links = decodeLinks(value)
            val linkAction = decodeLinkAction(value)
            val transactionId = value.field("transactionId").nullableId()
            val annotation = decodeAnnotation(value)
            ReviewAlertDto(
                eventId = eventId,
                eventType = value.field("eventType").requiredText(ReviewLimits.MAX_STRING_LENGTH),
                state = value.field("state").requiredText(ReviewLimits.MAX_STRING_LENGTH),
                countedMoney = countedMoney,
                reportingDate = value.field("reportingDate").nullableText(ReviewLimits.MAX_STRING_LENGTH),
                revision = value.field("revision").requiredInteger(),
                reasonCodes = reasonCodes,
                sourceEvidence = sourceEvidence,
                provenance = provenance,
                affectedMoney = affectedMoney,
                candidates = candidates,
                links = links,
                linkAction = linkAction,
                linkDisabledReason = value.field("linkDisabledReason").nullableText(ReviewLimits.MAX_STRING_LENGTH),
                transactionId = transactionId,
                annotation = annotation,
                annotationDisabledReason = value.field("annotationDisabledReason").nullableText(ReviewLimits.MAX_STRING_LENGTH),
            )
        } catch (error: ReviewResponseInvalid) {
            throw error
        } catch (_: IllegalArgumentException) {
            throw ReviewResponseInvalid("The alert DTO is invalid.")
        }
    }

    private fun decodeMoney(money: JSONObject): ReviewMoney {
        return ReviewMoney(
            currency = money.field("currency").requiredText(3),
            amountMinor = money.field("amountMinor").requiredLong(),
        )
    }

    private fun decodeSourceEvidence(value: JSONObject): ReviewSourceEvidenceDto {
        val eventMoney = if (!value.has("eventMoney")) invalid("Alert sourceEvidence.eventMoney") else if (value.isNull("eventMoney")) null else {
            val money = value.optJSONObject("eventMoney") ?: invalid("Alert sourceEvidence.eventMoney")
            decodeMoney(money)
        }
        return ReviewSourceEvidenceDto(
            sourceProfileId = value.field("sourceProfileId").requiredId(),
            parserVersion = value.field("parserVersion").requiredText(64),
            eventTimeBasis = value.field("eventTimeBasis").requiredText(64),
            capturedAt = value.field("capturedAt").requiredText(64),
            notificationPostedAt = value.field("notificationPostedAt").nullableText(64),
            bankReference = value.field("bankReference").nullableText(128),
            merchant = value.field("merchant").nullableText(160),
            eventMoney = eventMoney,
        )
    }

    private fun decodeProvenance(value: JSONObject): List<ReviewProvenanceDto> {
        val array = value.optJSONArray("provenance") ?: invalid("Alert provenance")
        if (array.length() > ReviewLimits.MAX_PROVENANCE) throw ReviewResponseInvalid("The alert provenance is too large.")
        return array.readObjects("Alert provenance", ::readProvenance)
    }

    private fun readProvenance(item: JSONObject): ReviewProvenanceDto {
        return ReviewProvenanceDto(
            sourceKind = item.field("sourceKind").requiredText(64),
            sourceId = item.field("sourceId").requiredId(),
            basis = item.field("basis").requiredText(64),
            revision = item.field("revision").requiredInteger().also { if (it < 1) invalid("Alert provenance revision") },
        )
    }

    private fun decodeCandidates(value: JSONObject): List<ReviewCandidateDto> {
        val array = value.optJSONArray("candidates") ?: invalid("Alert candidates")
        if (array.length() > ReviewLimits.MAX_CANDIDATES) throw ReviewResponseInvalid("The alert candidates are too large.")
        return array.readObjects("Alert candidate", ::readCandidate)
    }

    private fun readCandidate(item: JSONObject): ReviewCandidateDto {
        val score = item.field("score").requiredInteger()
        if (score !in 0..100) invalid("Alert candidate score")
        val relation = item.field("relation").nullableRelation()
        val status = item.field("status").requiredText(32)
        if (status !in VALID_CANDIDATE_STATES) invalid("Alert candidate status")
        val evidenceBasis = item.field("evidenceBasis").requiredText(64)
        if (evidenceBasis !in VALID_CANDIDATE_EVIDENCE) invalid("Alert candidate evidence")
        return ReviewCandidateDto(
            id = item.field("id").requiredId(),
            statementTransactionId = item.field("statementTransactionId").requiredId(),
            candidateTransactionId = item.field("candidateTransactionId").requiredId(),
            score = score,
            reasonCodes = reasonCodes(item),
            status = status,
            evidenceBasis = evidenceBasis,
            relation = relation,
            targetTransaction = decodeTransaction(item.optJSONObject("targetTransaction") ?: invalid("Alert candidate targetTransaction")),
        )
    }

    private fun decodeLinks(value: JSONObject): List<ReviewLinkEvidenceDto> {
        val array = value.optJSONArray("links") ?: invalid("Alert links")
        if (array.length() > ReviewLimits.MAX_LINKS) throw ReviewResponseInvalid("The alert links are too large.")
        return array.readObjects("Alert link", ::readLink)
    }

    private fun readLink(item: JSONObject): ReviewLinkEvidenceDto {
        val targetEventId = item.field("targetEventId").nullableId()
        val targetTransactionId = item.field("targetTransactionId").nullableId()
        if ((targetEventId == null) == (targetTransactionId == null)) invalid("Alert link target")
        val relation = ReviewRelation.fromWire(item.field("relation").requiredText(64)) ?: invalid("Alert link relation")
        val evidenceBasis = item.field("evidenceBasis").requiredText(64)
        if (evidenceBasis !in VALID_LINK_EVIDENCE) invalid("Alert link evidence")
        return ReviewLinkEvidenceDto(
            id = item.field("id").requiredId(),
            targetEventId = targetEventId,
            targetTransactionId = targetTransactionId,
            relation = relation,
            allocatedMoney = item.field("allocatedMoney").nullableObject()?.let(::decodeMoney),
            evidenceBasis = evidenceBasis,
            revision = item.field("revision").requiredInteger().also { if (it < 1) invalid("Alert link revision") },
        )
    }

    private fun decodeLinkAction(value: JSONObject): ReviewLinkActionDto? {
        val item = value.field("linkAction").nullableObject() ?: return null
        return ReviewLinkActionDto(
            targetId = item.field("targetId").requiredId(),
            candidateTransactionId = item.field("candidateTransactionId").requiredId(),
            relation = ReviewRelation.fromWire(item.field("relation").requiredText(64)) ?: invalid("Alert linkAction relation"),
            allocatedMoney = item.field("allocatedMoney").nullableObject()?.let(::decodeMoney),
        )
    }

    private fun decodeAnnotation(value: JSONObject): ReviewAnnotationDto? {
        val item = value.field("annotation").nullableObject() ?: return null
        val expectedRevision = item.field("expectedRevision").requiredInteger()
        if (expectedRevision < 0) invalid("Alert annotation expectedRevision")
        val note = item.field("note").nullableText(ReviewLimits.MAX_NOTE_LENGTH)
        return ReviewAnnotationDto(
            transactionId = item.field("transactionId").requiredId(),
            expectedRevision = expectedRevision,
            category = item.field("category").requiredText(ReviewLimits.MAX_CATEGORY_LENGTH),
            note = note,
        )
    }

    private fun decodeTransaction(value: JSONObject): ReviewTransactionComparisonDto = ReviewTransactionComparisonDto(
        id = value.field("id").requiredId(),
        date = value.field("date").requiredText(32),
        merchant = value.field("merchant").requiredText(160),
        amountMinor = value.field("amountMinor").requiredLong(),
        currency = value.field("currency").requiredText(3),
        kind = value.field("kind").requiredText(32),
        status = value.field("status").requiredText(32),
        source = value.field("source").requiredText(32),
    )

    private fun reasonCodes(value: JSONObject): List<String> {
        val array = value.optJSONArray("reasonCodes") ?: invalid("Alert reasonCodes")
        if (array.length() > ReviewLimits.MAX_REASON_CODES) throw ReviewResponseInvalid("The alert reasonCodes is too large.")
        return List(array.length()) { index -> ReviewField("reasonCodes", array.opt(index)).requiredText(64) }
    }

    private fun <T> JSONArray.readObjects(label: String, decode: (JSONObject) -> T): List<T> =
        List(length()) { index -> decode(optJSONObject(index) ?: invalid(label)) }

    private fun JSONObject.field(name: String): ReviewField = ReviewField(name, opt(name))

    private class ReviewField(private val name: String, private val raw: Any?) {
        fun requiredId(): String = requiredText(ReviewLimits.MAX_ID_LENGTH)

        fun nullableId(): String? = nullableText(ReviewLimits.MAX_ID_LENGTH)

        fun requiredText(max: Int): String {
            val text = raw as? String ?: invalidValue()
            if (!text.isBoundedText(max)) invalidValue()
            return text
        }

        fun nullableText(max: Int): String? {
            if (raw == null) throw ReviewResponseInvalid("The Review field $name is missing.")
            if (raw === JSONObject.NULL) return null
            val text = raw as? String ?: invalidValue()
            if (text.length > max) invalidValue()
            return text
        }

        fun nullableObject(): JSONObject? {
            if (raw === JSONObject.NULL) return null
            return raw as? JSONObject ?: invalid("Alert $name")
        }

        fun nullableRelation(): ReviewRelation? {
            if (raw === JSONObject.NULL) return null
            if (raw == null) invalid("Alert $name")
            return ReviewRelation.fromWire(requiredText(64)) ?: invalid("Alert $name")
        }

        fun requiredInteger(): Int {
            val parsed = requiredLong()
            if (parsed !in Int.MIN_VALUE.toLong()..Int.MAX_VALUE.toLong()) invalidValue()
            return parsed.toInt()
        }

        fun requiredLong(): Long {
            val text = (raw as? Number)?.toString() ?: invalidValue()
            if (!text.matches(INTEGER_PATTERN)) invalidValue()
            return text.toLongOrNull() ?: invalidValue()
        }

        private fun invalidValue(): Nothing = throw ReviewResponseInvalid("The Review field $name is invalid.")
    }

    private fun invalid(field: String): Nothing = throw ReviewResponseInvalid("The $field is invalid.")
}

private class UrlConnectionReviewHttpTransport : ReviewHttpTransport {
    override suspend fun execute(request: MobileRequest): ReviewHttpResponse = withContext(Dispatchers.IO) {
        val connection = request.openJsonConnection(15_000)
        try {
            request.body?.let { body ->
                connection.setFixedLengthStreamingMode(body.size)
                connection.outputStream.use { it.write(body) }
            }
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val body = stream?.use(::readResponseBody).orEmpty()
            ReviewHttpResponse(status, body)
        } catch (error: TransportFailure) {
            throw error
        } catch (error: ReviewResponseInvalid) {
            throw error
        } catch (_: IOException) {
            throw TransportFailure.Offline
        } finally {
            connection.disconnect()
        }
    }
    private fun readResponseBody(input: InputStream): String {
        val output = ByteArrayOutputStream()
        val buffer = ByteArray(8 * 1024)
        while (true) {
            val count = input.read(buffer)
            if (count < 0) break
            if (output.size() + count > ReviewLimits.MAX_RESPONSE_BYTES) {
                throw ReviewResponseInvalid("The owner Review response is too large.")
            }
            output.write(buffer, 0, count)
        }
        return output.toString(StandardCharsets.UTF_8.name())
    }

}

private val INTEGER_PATTERN = Regex("^-?\\d+$")

private fun String?.fits(max: Int): Boolean = this == null || length <= max

private fun String.isBoundedText(max: Int): Boolean = isNotBlank() && length <= max

private val EVENT_ID_PATTERN = Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-4[0-9a-fA-F]{3}-[89aAbB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$")
private val CURRENCY_PATTERN = Regex("^[A-Z]{3}$")
private val DATE_PATTERN = Regex("^\\d{4}-\\d{2}-\\d{2}$")
private val VALID_EVENT_TYPES = setOf(
    "purchase_notice",
    "authorization_reversal",
    "declined",
    "refund_notice",
    "hold_notice",
    "adjustment_notice",
    "repayment_notice",
    "transfer_notice",
    "fee_notice",
    "unknown",
)
private val VALID_STATES = setOf("provisional", "non_spending", "needs_review", "voided", "superseded")
private val VALID_TRANSACTION_KINDS = setOf("expense", "income", "transfer", "refund", "fee")
private val VALID_TRANSACTION_STATES = setOf("confirmed", "provisional", "needs_review")
private val VALID_CANDIDATE_STATES = setOf("open", "accepted", "dismissed")
private val VALID_CANDIDATE_EVIDENCE = setOf("candidate_rank", "bank_reference", "user_review")
private val VALID_LINK_EVIDENCE = setOf("bank_reference", "user_review")
