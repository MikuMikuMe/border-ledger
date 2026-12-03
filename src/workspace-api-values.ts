import { getCurrencyMeta, type CurrencyCode } from './domain/currencies';

export type ApiRecord = Record<string, unknown>;

export function isRecord(value: unknown): value is ApiRecord {
  return value !== null && typeof value === 'object';
}

export function stringOrNull(value: unknown) {
  return typeof value === 'string' ? value : null;
}

export function safeInteger(value: unknown) {
  return Number.isSafeInteger(value) ? value as number : null;
}

export function nonNegativeSafeInteger(value: unknown) {
  const integer = safeInteger(value);
  return integer !== null && integer >= 0 ? integer : null;
}

export function mapRegisteredCurrency(value: unknown): CurrencyCode | null {
  const code = stringOrNull(value);
  return code !== null && getCurrencyMeta(code) ? code : null;
}
