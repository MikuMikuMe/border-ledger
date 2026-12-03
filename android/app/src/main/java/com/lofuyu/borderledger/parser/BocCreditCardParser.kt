package com.lofuyu.borderledger.parser

import com.lofuyu.borderledger.capture.NotificationContentCapability
import com.lofuyu.borderledger.capture.ObservationDisposition
import com.lofuyu.borderledger.capture.ObservedBankMessage
import com.lofuyu.borderledger.capture.SourceProfile
import com.lofuyu.borderledger.capture.SourceProfileKind
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.util.Locale

private data class ComponentParse(
    val components: List<MoneyComponent>,
    val failure: ParseReviewReason? = null,
)

/**
 * Synthetic BOC credit-card adapter. It accepts only an explicitly approved
 * SourceProfile and bounded accessible text; screenshots and generic OS text
 * are never interpreted as a richer bank template.
 */
class BocCreditCardParser(
    private val currencies: CurrencyRegistry = CurrencyRegistry(),
    private val eventIdProvider: EventIdProvider,
) : BankAlertParser {
    private inner class Template(val message: ObservedBankMessage) {
        val raw = message.scalarText()
        val normalized = normalizeText(raw)
        val headers = normalized.lineSequence().map { it.trim().lowercase(Locale.ROOT) }
            .filter { it.isNotBlank() && it.length <= MAX_TYPE_TOKEN_CHARS && ':' !in it && '=' !in it }
            .toSet()
    }

    override fun parse(message: ObservedBankMessage, profile: SourceProfile): ParseResult {
        sourceRejection(message, profile)?.let { return it }
        val template = Template(message)
        if (message.contentCapability != NotificationContentCapability.BOUNDED_TEXT) {
            return unknownEvent(template, profile, ParseReviewReason.UNSUPPORTED_NOTIFICATION_CONTENT)
        }
        val eventType = classifyType(template)
        if (eventType == BankAlertEventType.UNKNOWN) return unknownEvent(template, profile, ParseReviewReason.UNKNOWN_EVENT_TYPE)

        // Classify the header before scanning labeled amounts in the template.
        val amounts = parseComponents(template)
        val event = buildEvent(template, profile, eventType, amounts.components)
        val reasons = linkedSetOf<ParseReviewReason>()
        amounts.failure?.let(reasons::add)
        addObservationReasons(reasons, template)
        addMoneyReasons(reasons, event, amounts.failure, profile)
        return if (reasons.isEmpty()) ParseResult.Complete(event)
        else ParseResult.NeedsReview(message.observationId, reasons.toList(), event)
    }

    private fun sourceRejection(message: ObservedBankMessage, profile: SourceProfile): ParseResult? {
        if (!profile.approved || profile.sourceKind != SourceProfileKind.BOC_CREDIT_CARD) {
            return ParseResult.Ignored(message.observationId, ParseIgnoreReason.UNAPPROVED_PROFILE)
        }
        if (!matchesProfile(message, profile)) {
            return ParseResult.Ignored(message.observationId, ParseIgnoreReason.UNRELATED_SOURCE)
        }
        if (message.capturedAtMillis <= 0L) {
            return ParseResult.NeedsReview(message.observationId, listOf(ParseReviewReason.UNRESOLVED_TIME), null)
        }

        return null
    }

    private fun matchesProfile(message: ObservedBankMessage, profile: SourceProfile): Boolean =
        message.sourceProfileId == profile.sourceProfileId && profile.matchesPackage(message.packageName) &&
            profile.matchesChannel(message.channelId) && profile.matchesSender(message.senderDisplayName)

    private fun unknownEvent(template: Template, profile: SourceProfile, reason: ParseReviewReason): ParseResult {
        val event = buildEvent(template, profile, BankAlertEventType.UNKNOWN, emptyList())
        return ParseResult.NeedsReview(template.message.observationId, listOf(reason), event)
    }

    private fun addObservationReasons(reasons: MutableSet<ParseReviewReason>, template: Template) {
        val message = template.message
        if (message.notificationPostedAtMillis == null || !message.individualTimestampVerified) reasons += ParseReviewReason.UNRESOLVED_TIME
        if (hasInvalidBankDisplayedTime(template)) reasons += ParseReviewReason.INVALID_BANK_DISPLAYED_TIME
        when (message.observationDisposition) {
            ObservationDisposition.HISTORICAL_REVIEW -> reasons += ParseReviewReason.HISTORICAL_REVIEW
            ObservationDisposition.POSSIBLE_DUPLICATE_REVIEW -> reasons += ParseReviewReason.POSSIBLE_DUPLICATE
            ObservationDisposition.UNSTABLE_IDENTITY_REVIEW, ObservationDisposition.SUMMARY_ONLY_REVIEW -> reasons += ParseReviewReason.UNSTABLE_IDENTITY
            ObservationDisposition.ELIGIBLE -> Unit
        }
    }

    private fun addMoneyReasons(reasons: MutableSet<ParseReviewReason>, event: BankAlertEventInput, failure: ParseReviewReason?, profile: SourceProfile) {
        if (event.eventMoney == null && failure == null) reasons += ParseReviewReason.UNRESOLVED_MONEY
        if (event.eventMoney != null && event.eventMoney.currency !in profile.allowedCurrencies) reasons += ParseReviewReason.INVALID_MONEY
        addNoticeReasons(reasons, event, failure)
    }

    private fun addNoticeReasons(reasons: MutableSet<ParseReviewReason>, event: BankAlertEventInput, failure: ParseReviewReason?) {
        if (event.eventType in INSTRUMENT_REQUIRED && event.instrumentHint == null) reasons += ParseReviewReason.UNRESOLVED_INSTRUMENT
        if (failure == null && event.hasUnknownFeeTreatment()) reasons += ParseReviewReason.FEE_TREATMENT_UNKNOWN
        if (event.eventType == BankAlertEventType.REFUND_NOTICE && event.direction != MoneyDirection.INFLOW) reasons += ParseReviewReason.INVALID_DIRECTION
    }

    private fun BankAlertEventInput.hasUnknownFeeTreatment() =
        eventType == BankAlertEventType.FEE_NOTICE && eventMoney != null && feeTreatment == FeeTreatment.UNKNOWN

    private fun classifyType(template: Template): BankAlertEventType =
        TEMPLATES.firstOrNull { (_, tokens) -> tokens.any(template.headers::contains) }?.first ?: BankAlertEventType.UNKNOWN

    private fun parseComponents(template: Template): ComponentParse {
        val parsed = template.normalized.lineSequence().mapNotNull(::parseMoneyLine).toList()
        val components = parsed.flatMap(ComponentParse::components)
        val firstFailure = parsed.firstNotNullOfOrNull(ComponentParse::failure)
        val duplicateRole = components.distinctBy(MoneyComponent::role).size != components.size
        return ComponentParse(components, firstFailure ?: ParseReviewReason.AMBIGUOUS_CURRENCY.takeIf { duplicateRole })
    }

    private fun parseMoneyLine(raw: String): ComponentParse? {
        val line = raw.trim()
        if (isNonMoneyScalar(line)) return null
        val label = LABEL_PATTERN.find(line) ?: return null
        val role = roleForLabel(label.groupValues[1]) ?: return null
        val money = MONEY_PATTERN.matchEntire(label.groupValues[2].trim()) ?: return invalidComponent(ParseReviewReason.INVALID_MONEY)
        val currency = componentCurrency(money) ?: return invalidComponent(ParseReviewReason.AMBIGUOUS_CURRENCY)
        val amount = currencies.parseMinor(money.groupValues[2], currency) ?: return invalidComponent(ParseReviewReason.INVALID_MONEY)
        return ComponentParse(listOf(MoneyComponent(role, currency, amount)))
    }

    private fun invalidComponent(reason: ParseReviewReason) = ComponentParse(emptyList(), reason)

    private fun componentCurrency(money: MatchResult): String? {
        val leading = money.groupValues[1].takeIf(String::isNotBlank)
        val trailing = money.groupValues[3].takeIf(String::isNotBlank)
        val leadingCode = currencies.resolveCurrencyToken(leading)
        val trailingCode = currencies.resolveCurrencyToken(trailing)
        if (leading == null) return trailingCode
        if (trailing == null) return leadingCode
        return leadingCode.takeIf { it == trailingCode }
    }

    private fun buildEvent(
        template: Template,
        profile: SourceProfile,
        eventType: BankAlertEventType,
        components: List<MoneyComponent>,
    ): BankAlertEventInput {
        val message = template.message
        val primary = primaryRoleFor(eventType)?.let { role -> components.firstOrNull { it.role == role } }
        val hasPostedTime = message.notificationPostedAtMillis != null && message.individualTimestampVerified
        val eventTimeBasis = if (hasPostedTime) EventTimeBasis.NOTIFICATION_POSTED else EventTimeBasis.UNRESOLVED
        val fee = feeTreatment(template)
        return BankAlertEventInput(
            schemaVersion = 1,
            eventId = eventIdProvider.eventIdFor(message),
            observationId = message.observationId,
            sourceProfileId = profile.sourceProfileId,
            parserVersion = profile.parserVersion,
            notificationPostedAt = if (hasPostedTime) instantString(message.notificationPostedAtMillis) else null,
            capturedAt = instantString(message.capturedAtMillis),
            eventTimeBasis = eventTimeBasis,
            eventType = eventType,
            direction = directionFor(eventType),
            instrumentHint = profile.instrumentHint,
            eventMoney = primary?.let { Money(it.currency, it.amountMinor) },
            primaryMoneyRole = primary?.role,
            amounts = components,
            feeTreatment = fee,
            bankReference = extractScalarValue(template, REFERENCE_PATTERN, MAX_REFERENCE_CHARS),
            bankDisplayedTime = parseBankDisplayedTime(template.raw),
            merchant = extractScalarValue(template, MERCHANT_PATTERN, MAX_MERCHANT_CHARS),
            completeness = EventCompleteness(
                individualTimestamp = hasPostedTime,
                supportedSource = true,
                labeledMoney = primary != null,
            ),
        )
    }

    private fun primaryRoleFor(eventType: BankAlertEventType): MoneyRole? = when (eventType) {
        BankAlertEventType.HOLD_NOTICE -> MoneyRole.AUTHORIZATION
        BankAlertEventType.FEE_NOTICE -> MoneyRole.FEE
        BankAlertEventType.UNKNOWN -> null
        else -> MoneyRole.TRANSACTION
    }

    private fun directionFor(eventType: BankAlertEventType): MoneyDirection = when (eventType) {
        BankAlertEventType.PURCHASE_NOTICE, BankAlertEventType.FEE_NOTICE -> MoneyDirection.OUTFLOW
        BankAlertEventType.REFUND_NOTICE -> MoneyDirection.INFLOW
        BankAlertEventType.UNKNOWN -> MoneyDirection.UNKNOWN
        else -> MoneyDirection.NONE
    }

    private fun feeTreatment(template: Template): FeeTreatment {
        val headerLines = template.headers
        val normalized = template.normalized.lowercase(Locale.ROOT)
        return when {
            headerLines.any { it in setOf("含手续费", "含手續費", "fee included", "included fee") } -> FeeTreatment.INCLUDED
            headerLines.any { it in setOf("手续费", "手續費", "手续费通知", "手續費通知", "separate fee", "fee", "interest", "interest notice") } ||
                normalized.lineSequence().any { Regex("^(?:手续费|手續費|fee|interest)\\s*[:=]").containsMatchIn(it.trim()) } -> FeeTreatment.SEPARATE
            else -> FeeTreatment.UNKNOWN
        }
    }

    private fun parseBankDisplayedTime(text: String): BankDisplayedTime? {
        val line = text.lines().firstOrNull { TIME_PATTERN.containsMatchIn(it) } ?: return null
        val match = TIME_PATTERN.find(line) ?: return null
        val raw = match.groupValues[1].trim().replace('/', '-')
        val dateAndTime = raw.split(Regex("\\s+"))
        val parts = dateAndTime.first().split('-')
        val date = localDate(parts) ?: return null
        val provenance = if (parts[0].length == 2) BankYearProvenance.TWO_DIGIT else BankYearProvenance.EXPLICIT
        val time = dateAndTime.getOrNull(1) ?: return BankDisplayedTime(date.toString(), null, BankTimePrecision.DATE, provenance)
        val formatted = displayedTime(time) ?: return null
        return BankDisplayedTime("$date ${formatted.first}", null, formatted.second, provenance)
    }

    private fun localDate(parts: List<String>): LocalDate? {
        val year = when (parts[0].length) {
            2 -> parts[0].toInt() + 2000
            4 -> parts[0].toInt()
            else -> return null
        }
        if (year < 1) return null
        return runCatching { LocalDate.of(year, parts[1].toInt(), parts[2].toInt()) }.getOrNull()
    }

    private fun displayedTime(time: String): Pair<String, BankTimePrecision>? {
        val parts = time.split(':').map(String::toInt)
        val local = runCatching { LocalTime.of(parts[0], parts[1], parts.getOrElse(2) { 0 }) }.getOrNull() ?: return null
        return if (parts.size == 2) {
            "%02d:%02d".format(Locale.ROOT, local.hour, local.minute) to BankTimePrecision.MINUTE
        } else {
            "%02d:%02d:%02d".format(Locale.ROOT, local.hour, local.minute, local.second) to BankTimePrecision.SECOND
        }
    }

    private fun hasInvalidBankDisplayedTime(template: Template): Boolean = template.normalized
        .lineSequence()
        .map(String::trim)
        .filter(BANK_TIME_LABEL_PATTERN::matches)
        .any { parseBankDisplayedTime(it) == null }

    private fun extractScalarValue(template: Template, pattern: Regex, limit: Int): String? =
        pattern.find(template.normalized)?.groupValues?.getOrNull(1)?.trim()?.take(limit)?.ifBlank { null }

    private fun instantString(millis: Long): String = Instant.ofEpochMilli(millis).toString()

    private fun roleForLabel(label: String): MoneyRole? {
        val lower = label.lowercase(Locale.ROOT)
        return when {
            containsAny(lower, "授权金额", "授權金額", "預授權金額", "authorization amount", "authorized amount") -> MoneyRole.AUTHORIZATION
            containsAny(lower, "入账金额", "入賬金額", "账单金额", "帳單金額", "billing amount", "posted amount") -> MoneyRole.BILLING
            containsAny(lower, "手续费", "手續費", "fee", "interest") -> MoneyRole.FEE
            containsAny(lower, "交易金额", "交易金額", "消费金额", "消費金額", "退款金额", "退款金額", "撤销金额", "撤銷金額", "purchase amount", "refund amount", "transaction amount", "amount") -> MoneyRole.TRANSACTION
            else -> null
        }
    }

    private fun isNonMoneyScalar(line: String): Boolean = containsAny(
        line.lowercase(Locale.ROOT),
        "余额", "餘額", "可用额度", "可用額度", "信用额度", "信用額度", "balance", "available limit", "credit limit", "exchange rate", "汇率", "匯率", "fx:",
    )

    private fun normalizeText(value: String): String = value
        .replace('\uFF1A', ':')
        .replace('\uFF1D', '=')
        .replace('\uFF0C', ',')
        .replace('\uFF0E', '.')
        .map { character ->
            when {
                character in '\uFF10'..'\uFF19' -> ('0'.code + character.code - '\uFF10'.code).toChar()
                character in '\uFF21'..'\uFF3A' -> ('A'.code + character.code - '\uFF21'.code).toChar()
                character in '\uFF41'..'\uFF5A' -> ('a'.code + character.code - '\uFF41'.code).toChar()
                character == '\uFF04' -> '$'
                character == '\uFFE5' -> '¥'
                else -> character
            }
        }
        .joinToString("")

    private fun containsAny(value: String, vararg candidates: String): Boolean = candidates.any(value::contains)

    companion object {
        private val TEMPLATES = listOf(
            BankAlertEventType.DECLINED to setOf("交易失败提醒", "交易失败", "交易失敗提醒", "交易失敗", "declined", "declined notice", "failed", "failed notice", "failure", "transaction failed", "transaction declined"),
            BankAlertEventType.AUTHORIZATION_REVERSAL to setOf("撤销", "撤銷", "取消", "reversal", "reversed", "reversal notice", "authorization reversal"),
            BankAlertEventType.REFUND_NOTICE to setOf("退款", "退款通知", "refund", "refund notice"),
            BankAlertEventType.HOLD_NOTICE to setOf("预授权", "預授權", "预授权提醒", "預授權提醒", "preauthorization", "pre-authorisation", "preauthorization notice", "hold", "hold notice"),
            BankAlertEventType.REPAYMENT_NOTICE to setOf("还款", "還款", "还款通知", "還款通知", "repayment", "repayment notice"),
            BankAlertEventType.TRANSFER_NOTICE to setOf("转账", "轉帳", "转账通知", "轉帳通知", "transfer", "transfer notice", "wallet funding"),
            BankAlertEventType.FEE_NOTICE to setOf("手续费", "手續費", "利息", "手续费通知", "手續費通知", "fee", "fee notice", "interest", "interest notice"),
            BankAlertEventType.ADJUSTMENT_NOTICE to setOf("调整", "調整", "调整通知", "調整通知", "adjustment", "adjustment notice"),
            BankAlertEventType.PURCHASE_NOTICE to setOf("交易提醒", "交易提示", "消费", "消費", "purchase", "purchase notice", "transaction purchase"),
        )
        private val INSTRUMENT_REQUIRED = setOf(BankAlertEventType.PURCHASE_NOTICE, BankAlertEventType.REFUND_NOTICE, BankAlertEventType.FEE_NOTICE)
        private const val MAX_MERCHANT_CHARS = 120
        private const val MAX_REFERENCE_CHARS = 80
        private const val MAX_TYPE_TOKEN_CHARS = 64
        private const val CURRENCY_TOKEN_PATTERN = "(RMB|人民币|人民幣|美元|港币|港幣|加元|CA\\$|US\\$|HK\\$|C\\$|CN¥|CNY¥|\\$|¥|￥|﹩|€|£|[A-Za-z]{2,8}|\\p{L}{1,8})"
        private val LABEL_PATTERN = Regex("^(交易金额|交易金額|消费金额|消費金額|退款金额|退款金額|撤销金额|撤銷金額|授权金额|授權金額|入账金额|入賬金額|账单金额|帳單金額|手续费|手續費|金额|金額|purchase amount|refund amount|transaction amount|authorization amount|authorized amount|billing amount|posted amount|fee|interest|amount)\\s*[:=]\\s*(.+)$", RegexOption.IGNORE_CASE)
        private val MONEY_PATTERN = Regex("^\\s*(?:(?:$CURRENCY_TOKEN_PATTERN)\\s*)?([0-9]+(?:[,][0-9]{3})*(?:\\.[0-9]+)?)\\s*(?:(?:$CURRENCY_TOKEN_PATTERN))?\\s*$", RegexOption.IGNORE_CASE)
        private val MERCHANT_PATTERN = Regex("(?im)^(?:商户名称|商戶名稱|商户|商戶|merchant)\\s*[:=]\\s*(.{1,200})$")
        private val REFERENCE_PATTERN = Regex("(?im)^(?:参考号|參考號|参考编号|參考編號|reference)\\s*[:=]\\s*([A-Za-z0-9_-]{1,100})$")
        private val TIME_PATTERN = Regex("(?im)^(?:交易时间|交易時間|日期时间|日期時間|bank time|time)\\s*[:=]\\s*([0-9]{2,4}[-/][0-9]{1,2}[-/][0-9]{1,2}(?:\\s+[0-9]{1,2}:[0-9]{2}(?::[0-9]{2})?)?)$")
        private val BANK_TIME_LABEL_PATTERN = Regex("^(?:交易时间|交易時間|日期时间|日期時間|bank time|time)\\s*[:=].*$", RegexOption.IGNORE_CASE)
    }
}
