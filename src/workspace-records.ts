import type {AccountBalance} from '../shared/i18n/pulse-accounts';
import { parseAccountCurrencies } from './components/ManualTransactions';
import type { CurrencyCode } from './domain/currencies';
import type { ReportingTimezone } from './domain/reporting';
import type { Account, Transaction } from './domain/types';
import { isRecord, mapRegisteredCurrency, nonNegativeSafeInteger, stringOrNull, type ApiRecord } from './workspace-api-values';

type AccountProvider = 'plaid' | 'lunchflow' | null;
export type AppAccount = AccountBalance & Omit<Account, 'currency' | 'provider'> & { currency: CurrencyCode; provider: AccountProvider; currencies?: string[] };

export interface ReportingPreferences {
  reportingTimezone: ReportingTimezone;
  weekStart: 0 | 1;
  preferredCurrency: CurrencyCode | null;
  revision: number;
}

function choice<const T extends string | number>(choices: readonly T[], value: unknown): T | null {
  return choices.find((candidate) => candidate === value) ?? null;
}

function hasTextFields<const Key extends string>(
  value: ApiRecord,
  keys: readonly Key[],
): value is ApiRecord & Record<Key, string> {
  return keys.every((key) => typeof value[key] === 'string');
}

export function mapApiAccount(value: ApiRecord): AppAccount | null {
  if (!hasTextFields(value, ['id', 'name', 'institution'])) return null;
  const currency = mapRegisteredCurrency(value.currency);
  const kind = choice(['savings', 'credit', 'chequing'], value.kind);
  if (!currency || !kind) return null;
  return {
    id: value.id,
    name: value.name,
    institution: value.institution,
    currency,
    currencies: parseAccountCurrencies(value.currencies_json, currency),
    kind,
    status: choice(['connected', 'needs_attention'], value.status) ?? 'import_only',
    lastSyncedAt: stringOrNull(value.last_synced_at),
    balanceMinor:stringOrNull(value.balanceMinor),
    balanceObservedAt:stringOrNull(value.balanceObservedAt),
    balanceStale:value.balanceStale===true,
    plaidItemId: stringOrNull(value.plaid_item_id),
    provider: choice(['plaid', 'lunchflow'], value.provider),
  };
}

export function mapApiPreferences(value: unknown): ReportingPreferences | null {
  if (!isRecord(value)) return null;
  const reportingTimezone = choice(['Asia/Shanghai', 'America/Toronto'], value.reportingTimezone);
  const weekStart = choice([0, 1], value.weekStart);
  if (!reportingTimezone || weekStart === null) return null;
  const revision = Number.isInteger(value.revision) ? Number(value.revision) : -1;
  if (revision < 0) return null;
  return { reportingTimezone, weekStart, preferredCurrency: mapRegisteredCurrency(value.preferredCurrency), revision };
}

function mapSourceTime(value: unknown): Transaction['sourceTime'] {
  if (!isRecord(value)) return undefined;
  const { kind, time, zone, precision } = value;
  if (typeof time !== 'string' || !time.trim()) return undefined;
  if (kind !== 'bank' && kind !== 'notification') return undefined;
  return { kind, time, zone: stringOrNull(zone), precision: stringOrNull(precision) };
}

function transactionClassification(value: ApiRecord) {
  const kind = choice(['expense', 'income', 'transfer', 'refund', 'fee'], value.kind);
  const status = choice(['confirmed', 'provisional', 'needs_review'], value.status);
  const source = choice(['statement', 'plaid', 'alert', 'manual', 'lunchflow'], value.source);
  if (kind === null) return null;
  if (status === null) return null;
  if (source === null) return null;
  return { kind, status, source };
}

export function mapApiTransaction(value: ApiRecord): Transaction | null {
  if (!hasTextFields(value, ['id', 'account_id', 'date', 'merchant', 'category', 'fingerprint'])) return null;
  if (!Number.isInteger(value.amount_minor)) return null;
  const currency = mapRegisteredCurrency(value.currency);
  const classification = transactionClassification(value);
  if (!currency || !classification) return null;
  return {
    id: value.id,
    accountId: value.account_id,
    date: value.date,
    merchant: value.merchant,
    amountMinor: value.amount_minor as number,
    category: value.category,
    fingerprint: value.fingerprint,
    ...classification,
    currency,
    sourceTime: mapSourceTime(value.source_time),
    note: stringOrNull(value.note) ?? undefined,
    editRevision: nonNegativeSafeInteger(value.override_revision) ?? undefined,
    annotationRevision: nonNegativeSafeInteger(value.annotation_revision) ?? undefined,
  };
}
