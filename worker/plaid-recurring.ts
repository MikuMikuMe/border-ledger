import type {
  RecurringFrequency,
  RecurringMembership,
  RecurringStream,
} from '../src/domain/recurring';
import { isIsoDate, isRecord } from './input-bounds';
import { secondaryAmounts, signedMinor, type AmountContext } from './plaid-recurring-amounts';

export interface PlaidRecurringAmount {
  amount: number;
  iso_currency_code?: string | null;
  unofficial_currency_code?: string | null;
}

export interface PlaidRecurringMembership {
  transaction_id: string;
  pending_transaction_id?: string | null;
  date: string;
  amount: number;
  iso_currency_code?: string | null;
  unofficial_currency_code?: string | null;
}

export interface PlaidRecurringStream {
  account_id: string;
  stream_id: string;
  merchant_name?: string | null;
  description?: string | null;
  merchant_entity_id?: string | null;
  frequency: string;
  status: string;
  is_outflow?: boolean;
  average_amount: PlaidRecurringAmount;
  last_amount?: PlaidRecurringAmount | null;
  predicted_amount?: PlaidRecurringAmount | null;
  first_date?: string | null;
  last_date?: string | null;
  predicted_next_date?: string | null;
  transactions?: readonly PlaidRecurringMembership[];
}

export interface PlaidRecurringResponse {
  updated_at?: string | null;
  request_id?: string;
  history_complete?: boolean;
  inflow_streams: readonly PlaidRecurringStream[];
  outflow_streams: readonly PlaidRecurringStream[];
}

export interface NormalizedRecurringSnapshot {
  itemId: string;
  sourceUpdatedAt: string | null;
  requestId: string | null;
  historyComplete: boolean | null;
  streams: RecurringStream[];
  coverageWarnings: string[];
}

const supportedFrequencies = new Set<RecurringFrequency>(['WEEKLY', 'BIWEEKLY', 'SEMI_MONTHLY', 'MONTHLY', 'ANNUALLY', 'UNKNOWN']);

function requireRecord(value: unknown, field: string) {
  if (!isRecord(value)) throw new Error(`Recurring ${field} must be an object.`);
  return value;
}

function requireArray(value: unknown, field: string): readonly unknown[] {
  if (!Array.isArray(value)) throw new Error(`Recurring ${field} must be an array.`);
  return value;
}

function requireString(value: unknown, field: string) {
  if (typeof value !== 'string' || value.trim().length === 0) throw new Error(`Recurring ${field} is required.`);
  return value;
}

function optionalString(value: unknown, field: string) {
  if (value == null) return null;
  if (typeof value !== 'string') throw new Error(`Recurring ${field} must be a string or null.`);
  return value;
}

function validDate(value: unknown, field: string) {
  if (value == null) return null;
  if (!isIsoDate(value)) throw new Error(`Recurring ${field} is not a valid provider date.`);
  return value;
}

function validTimestamp(value: unknown) {
  if (value == null) return null;
  if (typeof value !== 'string' || Number.isNaN(new Date(value).valueOf())) throw new Error('Recurring updated_at is not a valid timestamp.');
  return value;
}

function normalizeFrequency(value: string) {
  const frequency = value as RecurringFrequency;
  return supportedFrequencies.has(frequency) ? frequency : 'UNKNOWN';
}

function normalizeMembership(value: unknown, context: Required<AmountContext>): RecurringMembership {
  const { field, expectedCurrency } = context;
  const entry = requireRecord(value, field);
  const transactionId = requireString(entry.transaction_id, `${field}.transaction_id`);
  const date = validDate(entry.date, `${field}.date`);
  if (!date) throw new Error(`Recurring ${field}.date is required.`);
  const amount = signedMinor(entry, context);
  if (amount.amountMinor === null) throw new Error(`Recurring ${field} uses an unsupported currency.`);
  return {
    providerTransactionId: transactionId,
    pendingProviderTransactionId: optionalString(entry.pending_transaction_id, `${field}.pending_transaction_id`),
    date,
    amountMinor: amount.amountMinor,
    currency: expectedCurrency,
  };
}

function normalizeMemberships(value: unknown, context: Required<AmountContext>): RecurringMembership[] {
  const field = `${context.field}.transactions`;
  const entries = requireArray(value ?? [], field);
  return entries.map((entry, index) => normalizeMembership(entry, { ...context, field: `${field}[${index}]` }));
}

interface SnapshotContext {
  itemId: string;
  accountMappings: ReadonlyMap<string, string>;
  warnings: Set<string>;
}

function readFlowDirection(value: unknown, { field, defaultOutflow }: { field: string; defaultOutflow: boolean }) {
  if (value === undefined) return defaultOutflow;
  if (typeof value !== 'boolean') throw new Error(`Recurring ${field}.is_outflow must be boolean.`);
  return value;
}

function optionalMerchantName(value: unknown, field: string) {
  return value == null ? null : requireString(value, field).trim();
}

function normalizeStream(value: unknown, { itemId, accountMappings, warnings }: SnapshotContext, location: { field: string; defaultOutflow: boolean }): RecurringStream | null {
  const { field } = location;
  const raw = requireRecord(value, field);
  const accountId = requireString(raw.account_id, `${field}.account_id`);
  if (!accountMappings.has(accountId)) {
    warnings.add('unapproved_account');
    return null;
  }
  const streamId = requireString(raw.stream_id, `${field}.stream_id`);
  const frequencySource = requireString(raw.frequency, `${field}.frequency`).toUpperCase();
  const sourceStatus = requireString(raw.status, `${field}.status`).toUpperCase();
  const isOutflow = readFlowDirection(raw.is_outflow, location);
  const average = signedMinor(raw.average_amount, { field: `${field}.average_amount`, isOutflow });
  if (average.currency === null) {
    warnings.add('unsupported_currency');
    return null;
  }
  const amountContext = { field, isOutflow, expectedCurrency: average.currency };
  const amounts = secondaryAmounts(raw, amountContext);
  const memberships = normalizeMemberships(raw.transactions, amountContext);
  return {
    id: `${itemId}:${streamId}`,
    itemId,
    streamId,
    accountId: accountMappings.get(accountId)!,
    merchantName: optionalMerchantName(raw.merchant_name, `${field}.merchant_name`),
    merchantEntityId: optionalString(raw.merchant_entity_id, `${field}.merchant_entity_id`),
    currency: average.currency,
    sourceStatus,
    sourceFrequency: frequencySource,
    frequency: normalizeFrequency(frequencySource),
    isOutflow,
    firstDate: validDate(raw.first_date, `${field}.first_date`),
    lastDate: validDate(raw.last_date, `${field}.last_date`),
    predictedNextDate: validDate(raw.predicted_next_date, `${field}.predicted_next_date`),
    averageAmountMinor: average.amountMinor,
    ...amounts,
    memberships,
    sourceUpdatedAt: null,
  };
}

function normalizeStreamGroup(streams: readonly unknown[], context: SnapshotContext, defaultOutflow: boolean) {
  return streams.map((stream, index) => normalizeStream(stream, context, { field: `stream[${index}]`, defaultOutflow }));
}

export function normalizeRecurringSnapshot(raw: PlaidRecurringResponse, itemId: string, accountMappings: ReadonlyMap<string, string>): NormalizedRecurringSnapshot {
  const response = requireRecord(raw, 'response');
  const inflows = requireArray(response.inflow_streams, 'inflow_streams');
  const outflows = requireArray(response.outflow_streams, 'outflow_streams');
  const sourceUpdatedAt = validTimestamp(response.updated_at);
  const warnings = new Set<string>();
  const context = { itemId, accountMappings, warnings };
  const streams = [
    ...normalizeStreamGroup(outflows, context, true),
    ...normalizeStreamGroup(inflows, context, false),
  ].filter((stream): stream is RecurringStream => stream !== null).map((stream) => ({ ...stream, sourceUpdatedAt }));
  return {
    itemId,
    sourceUpdatedAt,
    requestId: typeof response.request_id === 'string' ? response.request_id : null,
    historyComplete: typeof response.history_complete === 'boolean' ? response.history_complete : null,
    streams,
    coverageWarnings: [...warnings],
  };
}
