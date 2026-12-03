import type { BankAlertEventInput } from '../src/domain/bank-alerts';
import { getCurrencyMeta } from '../src/domain/currencies';
import { MAX_ALERT_BATCH_BYTES, MAX_ALERT_BATCH_SIZE } from './alert-store';
import { parseRfc3339Instant } from './mobile-auth';

const EVENT_TYPES = new Set(['purchase_notice', 'authorization_reversal', 'declined', 'refund_notice', 'hold_notice', 'adjustment_notice', 'repayment_notice', 'transfer_notice', 'fee_notice', 'unknown']);
const DIRECTIONS = new Set(['outflow', 'inflow', 'none', 'unknown']);
const EVENT_TIME_BASES = new Set(['notification_posted', 'bank_transaction_date', 'statement_posting_date', 'unresolved']);
const MONEY_ROLES = new Set(['transaction', 'authorization', 'billing', 'fee']);
const FEE_TREATMENTS = new Set(['included', 'separate', 'unknown']);
const INSTRUMENT_HINT_KINDS = new Set(['card_suffix', 'account_hint', 'source_reference']);
const PRECISIONS = new Set(['minute', 'second', 'date', 'unknown']);
const YEAR_PROVENANCE = new Set(['explicit', 'inferred', 'two_digit', 'missing']);
export const ALERT_EVENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface ValidationFailure {
  eventId: string;
  reasonCodes: string[];
}

const REQUIRED_FIELDS = ['schemaVersion', 'eventId', 'observationId', 'sourceProfileId', 'parserVersion', 'notificationPostedAt', 'capturedAt', 'eventTimeBasis', 'eventType', 'direction', 'eventMoney', 'primaryMoneyRole', 'amounts', 'feeTreatment', 'bankDisplayedTime', 'completeness'];
const EVENT_FIELDS = [...REQUIRED_FIELDS, 'instrumentHint', 'bankReference', 'merchant'];
const BANK_TIME_FIELDS = ['localDateTime', 'zone', 'precision', 'yearProvenance'];

function record(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null) return null;
  return Array.isArray(value) ? null : value as Record<string, unknown>;
}

function keysAllowed(value: Record<string, unknown>, allowed: readonly string[]) {
  return Object.keys(value).every(key => allowed.includes(key));
}

function hasFields(value: Record<string, unknown>, fields: readonly string[]) {
  return fields.every(key => Object.prototype.hasOwnProperty.call(value, key));
}

function nonEmptyString(value: unknown, max: number): value is string {
  if (typeof value !== 'string' || value.length === 0) return false;
  return value.length <= max;
}

function nullableString(value: unknown, max: number) {
  if (value == null) return true;
  return typeof value === 'string' && value.length <= max;
}

function nullableNonEmptyString(value: unknown, max: number) {
  return value === null || nonEmptyString(value, max);
}

function validTimestamp(value: unknown) {
  if (typeof value !== 'string' || value.length > 64) return false;
  return parseRfc3339Instant(value) !== null;
}

function allowedValue(value: unknown, allowed: ReadonlySet<string>) {
  return typeof value === 'string' && allowed.has(value);
}

function validAmount(value: unknown) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) return false;
  return value > 0;
}

function knownCurrency(value: unknown) {
  return typeof value === 'string' && getCurrencyMeta(value) !== null;
}

function validMoneyFields(item: Record<string, unknown>) {
  return nonEmptyString(item.currency, 12) && knownCurrency(item.currency) && validAmount(item.amountMinor);
}

function validMoneyComponent(value: unknown) {
  const item = record(value);
  if (!item || !keysAllowed(item, ['role', 'currency', 'amountMinor'])) return false;
  return allowedValue(item.role, MONEY_ROLES) && validMoneyFields(item);
}

function invalidCurrency(item: Record<string, unknown>) {
  return typeof item.currency === 'string' && !knownCurrency(item.currency);
}

function invalidMoneyScale(item: Record<string, unknown>) {
  return typeof item.amountMinor === 'number' && !Number.isInteger(item.amountMinor);
}

function moneyReason(item: Record<string, unknown> | null) {
  if (item && invalidCurrency(item)) return 'invalid_currency';
  return item && invalidMoneyScale(item) ? 'invalid_money_scale' : 'invalid_money';
}

function primaryMoneyError(value: unknown) {
  if (value == null) return null;
  const item = record(value);
  if (!item) return 'invalid_money';
  if (keysAllowed(item, ['currency', 'amountMinor']) && validMoneyFields(item)) return null;
  return moneyReason(item);
}

function hasInvalidMoneyParts(item: Record<string, unknown>) {
  if (!knownCurrency(item.currency) || typeof item.amountMinor !== 'number') return true;
  return !Number.isInteger(item.amountMinor);
}

function componentMoneyError(value: unknown) {
  if (!Array.isArray(value)) return 'invalid_money';
  if (value.length <= 16 && value.every(validMoneyComponent)) return null;
  const firstInvalid = value.map(record).find(item => item && hasInvalidMoneyParts(item));
  return moneyReason(firstInvalid ?? null);
}

function validIdentity(item: Record<string, unknown>) {
  if (item.schemaVersion !== 1 || !nonEmptyString(item.observationId, 128)) return false;
  return nonEmptyString(item.sourceProfileId, 128) && nonEmptyString(item.parserVersion, 64);
}

function validEventEnums(item: Record<string, unknown>) {
  if (!allowedValue(item.eventTimeBasis, EVENT_TIME_BASES)) return false;
  if (!allowedValue(item.eventType, EVENT_TYPES) || !allowedValue(item.direction, DIRECTIONS)) return false;
  if (item.primaryMoneyRole !== null && !allowedValue(item.primaryMoneyRole, MONEY_ROLES)) return false;
  return allowedValue(item.feeTreatment, FEE_TREATMENTS);
}

function validInstrument(value: unknown) {
  if (value == null) return true;
  const hint = record(value);
  if (!hint || !keysAllowed(hint, ['kind', 'value'])) return false;
  return allowedValue(hint.kind, INSTRUMENT_HINT_KINDS) && nonEmptyString(hint.value, 128);
}

function validBankTime(value: unknown) {
  if (value == null) return true;
  const bankTime = record(value);
  if (!bankTime || !keysAllowed(bankTime, BANK_TIME_FIELDS)) return false;
  if (!hasFields(bankTime, BANK_TIME_FIELDS)) return false;
  if (!nullableNonEmptyString(bankTime.localDateTime, 40) || !nullableNonEmptyString(bankTime.zone, 64)) return false;
  return allowedValue(bankTime.precision, PRECISIONS) && allowedValue(bankTime.yearProvenance, YEAR_PROVENANCE);
}

function validCompleteness(value: unknown) {
  const item = record(value);
  const fields = ['individualTimestamp', 'supportedSource', 'labeledMoney'];
  return item && keysAllowed(item, fields) && fields.every(key => typeof item[key] === 'boolean');
}

function validTimes(item: Record<string, unknown>) {
  if (item.notificationPostedAt !== null && !validTimestamp(item.notificationPostedAt)) return false;
  return validTimestamp(item.capturedAt);
}

function requiredFieldsError(item: Record<string, unknown>, eventId: string) {
  if (!hasFields(item, REQUIRED_FIELDS)) return 'invalid_event';
  if (!ALERT_EVENT_ID.test(eventId)) return 'invalid_event_id';
  if (!validIdentity(item)) return 'invalid_event';
  if (!validTimes(item)) return 'invalid_time';
  if (!validEventEnums(item)) return 'invalid_event';
  if (!validInstrument(item.instrumentHint)) return 'invalid_instrument';
  return null;
}

function optionalFieldsError(item: Record<string, unknown>) {
  if (!nullableString(item.bankReference, 128) || !nullableString(item.merchant, 160)) return 'invalid_event';
  if (!validBankTime(item.bankDisplayedTime)) return 'invalid_time';
  return validCompleteness(item.completeness) ? null : 'invalid_event';
}

function eventValidationError(item: Record<string, unknown>, eventId: string) {
  return requiredFieldsError(item, eventId)
    ?? primaryMoneyError(item.eventMoney)
    ?? componentMoneyError(item.amounts)
    ?? optionalFieldsError(item);
}

type ParsedEvent = BankAlertEventInput | ValidationFailure;

function parseEvent(value: unknown): ParsedEvent {
  const item = record(value);
  const eventId = typeof item?.eventId === 'string' ? item.eventId : '';
  if (!item || !keysAllowed(item, EVENT_FIELDS)) return { eventId, reasonCodes: ['unknown_field'] };
  const error = eventValidationError(item, eventId);
  if (error) return { eventId, reasonCodes: [error] };
  return normalizedEvent(item, eventId);
}

function normalizedEvent(item: Record<string, unknown>, eventId: string): BankAlertEventInput {
  return {
    schemaVersion: 1,
    eventId,
    observationId: item.observationId as string,
    sourceProfileId: item.sourceProfileId as string,
    parserVersion: item.parserVersion as string,
    notificationPostedAt: item.notificationPostedAt as string | null,
    capturedAt: item.capturedAt as string,
    eventTimeBasis: item.eventTimeBasis as BankAlertEventInput['eventTimeBasis'],
    eventType: item.eventType as BankAlertEventInput['eventType'],
    direction: item.direction as BankAlertEventInput['direction'],
    instrumentHint: (item.instrumentHint ?? null) as BankAlertEventInput['instrumentHint'],
    eventMoney: (item.eventMoney ?? null) as BankAlertEventInput['eventMoney'],
    primaryMoneyRole: item.primaryMoneyRole as BankAlertEventInput['primaryMoneyRole'],
    amounts: item.amounts as BankAlertEventInput['amounts'],
    feeTreatment: item.feeTreatment as BankAlertEventInput['feeTreatment'],
    bankReference: (item.bankReference ?? null) as string | null,
    bankDisplayedTime: (item.bankDisplayedTime ?? null) as BankAlertEventInput['bankDisplayedTime'],
    merchant: (item.merchant ?? null) as string | null,
    completeness: item.completeness as BankAlertEventInput['completeness'],
  };
}

function validBatchSize(events: unknown): events is unknown[] {
  if (!Array.isArray(events) || events.length === 0) return false;
  return events.length <= MAX_ALERT_BATCH_SIZE;
}

function batchEvents(value: unknown) {
  const body = record(value);
  if (!body || !keysAllowed(body, ['events'])) return null;
  return validBatchSize(body.events) ? body.events : null;
}

export function parseAlertBatch(value: unknown): ParsedEvent[] {
  const events = batchEvents(value);
  if (!events) {
    throw new AlertBatchError('invalid_request', 'The alert envelope must contain between 1 and 50 events.');
  }
  const encoded = JSON.stringify(value);
  if (new TextEncoder().encode(encoded).byteLength > MAX_ALERT_BATCH_BYTES) throw new AlertBatchError('payload_too_large', 'The alert envelope is too large.');
  return events.map(parseEvent);
}

export class AlertBatchError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'AlertBatchError';
  }
}
