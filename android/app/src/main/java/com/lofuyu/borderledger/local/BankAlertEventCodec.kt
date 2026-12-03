package com.lofuyu.borderledger.local

import com.lofuyu.borderledger.capture.CaptureIntakeLimits
import com.lofuyu.borderledger.parser.BankAlertEventInput
import com.lofuyu.borderledger.parser.BankAlertEventType
import com.lofuyu.borderledger.parser.BankDisplayedTime
import com.lofuyu.borderledger.parser.BankTimePrecision
import com.lofuyu.borderledger.parser.BankYearProvenance
import com.lofuyu.borderledger.parser.EventCompleteness
import com.lofuyu.borderledger.parser.EventTimeBasis
import com.lofuyu.borderledger.parser.FeeTreatment
import com.lofuyu.borderledger.parser.InstrumentHint
import com.lofuyu.borderledger.parser.InstrumentHintKind
import com.lofuyu.borderledger.parser.Money
import com.lofuyu.borderledger.parser.MoneyComponent
import com.lofuyu.borderledger.parser.MoneyDirection
import com.lofuyu.borderledger.parser.MoneyRole
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream

/** Stable, bounded wire bytes for the normalized event kept in the local outbox. */
object BankAlertEventCodec {
    private const val FORMAT_VERSION = 1
    private const val CANONICAL_OBSERVATION_ID = "canonical-observation"
    private const val CANONICAL_CAPTURED_AT = "1970-01-01T00:00:00Z"

    /** Compare event content across observations without replay-local identity/time. */
    fun canonicalPayload(event: BankAlertEventInput): ByteArray = encode(
        event.copy(
            observationId = CANONICAL_OBSERVATION_ID,
            capturedAt = CANONICAL_CAPTURED_AT,
        ),
    )

    fun encode(event: BankAlertEventInput): ByteArray = ByteArrayOutputStream().use { bytes ->
        DataOutputStream(bytes).use { output ->
            output.writeInt(FORMAT_VERSION)
            output.writeInt(event.schemaVersion)
            output.writeUTF(event.eventId)
            output.writeUTF(event.observationId)
            output.writeUTF(event.sourceProfileId)
            output.writeUTF(event.parserVersion)
            writeNullable(output, event.notificationPostedAt)
            output.writeUTF(event.capturedAt)
            output.writeUTF(event.eventTimeBasis.wireValue)
            output.writeUTF(event.eventType.wireValue)
            output.writeUTF(event.direction.wireValue)
            writeHint(output, event.instrumentHint)
            writeMoney(output, event.eventMoney)
            writeNullable(output, event.primaryMoneyRole?.wireValue)
            output.writeInt(event.amounts.size)
            event.amounts.forEach { amount ->
                output.writeUTF(amount.role.wireValue)
                output.writeUTF(amount.currency)
                output.writeLong(amount.amountMinor)
            }
            output.writeUTF(event.feeTreatment.wireValue)
            writeNullable(output, event.bankReference)
            writeBankTime(output, event.bankDisplayedTime)
            writeNullable(output, event.merchant)
            output.writeBoolean(event.completeness.individualTimestamp)
            output.writeBoolean(event.completeness.supportedSource)
            output.writeBoolean(event.completeness.labeledMoney)
        }
        bytes.toByteArray().also { require(it.size <= CaptureIntakeLimits.MAX_BATCH_BYTES) }
    }

    fun decode(bytes: ByteArray): BankAlertEventInput = try {
        DataInputStream(ByteArrayInputStream(bytes)).use { input ->
            if (input.readInt() != FORMAT_VERSION) throw SecureStorageException("Capture event format is not supported.")
            val schemaVersion = input.readInt()
            val eventId = input.readUTF()
            val observationId = input.readUTF()
            val sourceProfileId = input.readUTF()
            val parserVersion = input.readUTF()
            val notificationPostedAt = readNullable(input)
            val capturedAt = input.readUTF()
            val eventTimeBasis = enumByWire(input.readUTF(), EventTimeBasis.values()) { it.wireValue }
            val eventType = enumByWire(input.readUTF(), BankAlertEventType.values()) { it.wireValue }
            val direction = enumByWire(input.readUTF(), MoneyDirection.values()) { it.wireValue }
            val hint = readHint(input)
            val eventMoney = readMoney(input)
            val primaryRole = readNullable(input)?.let { value -> enumByWire(value, MoneyRole.values()) { it.wireValue } }
            val amountCount = input.readInt()
            if (amountCount !in 0..CaptureIntakeLimits.MAX_BATCH_EVENTS) throw SecureStorageException("Capture event amount count is not valid.")
            val amounts = List(amountCount) {
                MoneyComponent(
                    role = enumByWire(input.readUTF(), MoneyRole.values()) { it.wireValue },
                    currency = input.readUTF(),
                    amountMinor = input.readLong(),
                )
            }
            val fee = enumByWire(input.readUTF(), FeeTreatment.values()) { it.wireValue }
            val reference = readNullable(input)
            val bankTime = readBankTime(input)
            val merchant = readNullable(input)
            val completeness = EventCompleteness(input.readBoolean(), input.readBoolean(), input.readBoolean())
            BankAlertEventInput(
                schemaVersion, eventId, observationId, sourceProfileId, parserVersion,
                notificationPostedAt, capturedAt, eventTimeBasis, eventType, direction,
                hint, eventMoney, primaryRole, amounts, fee, reference, bankTime, merchant, completeness,
            )
        }
    } catch (error: SecureStorageException) {
        throw error
    } catch (error: Exception) {
        throw SecureStorageException("Capture event could not be opened.", error)
    }

    private fun writeHint(output: DataOutputStream, value: InstrumentHint?) {
        output.writeBoolean(value != null)
        if (value != null) {
            output.writeUTF(value.kind.wireValue)
            output.writeUTF(value.value)
        }
    }

    private fun readHint(input: DataInputStream): InstrumentHint? = if (input.readBoolean()) {
        InstrumentHint(
            enumByWire(input.readUTF(), InstrumentHintKind.values()) { it.wireValue },
            input.readUTF(),
        )
    } else {
        null
    }

    private fun writeMoney(output: DataOutputStream, value: Money?) {
        output.writeBoolean(value != null)
        if (value != null) {
            output.writeUTF(value.currency)
            output.writeLong(value.amountMinor)
        }
    }

    private fun readMoney(input: DataInputStream): Money? = if (input.readBoolean()) Money(input.readUTF(), input.readLong()) else null

    private fun writeBankTime(output: DataOutputStream, value: BankDisplayedTime?) {
        output.writeBoolean(value != null)
        if (value != null) {
            writeNullable(output, value.localDateTime)
            writeNullable(output, value.zone)
            output.writeUTF(value.precision.wireValue)
            output.writeUTF(value.yearProvenance.wireValue)
        }
    }

    private fun readBankTime(input: DataInputStream): BankDisplayedTime? = if (input.readBoolean()) {
        BankDisplayedTime(
            readNullable(input),
            readNullable(input),
            enumByWire(input.readUTF(), BankTimePrecision.values()) { it.wireValue },
            enumByWire(input.readUTF(), BankYearProvenance.values()) { it.wireValue },
        )
    } else {
        null
    }

    private fun writeNullable(output: DataOutputStream, value: String?) {
        output.writeBoolean(value != null)
        if (value != null) output.writeUTF(value)
    }

    private fun readNullable(input: DataInputStream): String? = if (input.readBoolean()) input.readUTF() else null

    private fun <T> enumByWire(value: String, values: Array<T>, wire: (T) -> String): T =
        values.firstOrNull { wire(it) == value } ?: throw SecureStorageException("Capture event enum is not valid.")
}
