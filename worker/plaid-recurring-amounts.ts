import { getCurrencyMeta, type CurrencyMeta } from '../src/domain/currencies';
import type { Currency } from '../src/domain/types';
import { isRecord } from './input-bounds';

export interface AmountContext {
  field: string;
  isOutflow: boolean;
  expectedCurrency?: Currency;
}

function isFiniteAmount(value: unknown): value is Record<string, unknown> & { amount: number } {
  return isRecord(value) && typeof value.amount === 'number' && Number.isFinite(value.amount);
}

function providerCurrency({ iso_currency_code, unofficial_currency_code }: Record<string, unknown>) {
  const code = iso_currency_code ?? unofficial_currency_code ?? '';
  return getCurrencyMeta(String(code).toUpperCase());
}

function assertAmountDirection(amount: number, { field, isOutflow }: AmountContext) {
  const correctSign = isOutflow ? amount >= 0 : amount <= 0;
  if (!correctSign) {
    throw new Error(`Recurring ${field}.amount has an incompatible ${isOutflow ? 'outflow' : 'inflow'} sign.`);
  }
}

function scaleProviderAmount(amount: number, currency: CurrencyMeta, context: AmountContext) {
  const { field, expectedCurrency } = context;
  if (expectedCurrency && currency.code !== expectedCurrency) throw new Error(`Recurring ${field} currency does not match the stream currency.`);
  const amountMinor = Math.round(-amount * (10 ** currency.minorUnitDigits));
  if (!Number.isSafeInteger(amountMinor)) throw new Error(`Recurring ${field}.amount is outside the safe integer range.`);
  assertAmountDirection(amount, context);
  return { currency: currency.code, amountMinor };
}

export function signedMinor(value: unknown, context: AmountContext) {
  if (!isFiniteAmount(value)) throw new Error(`Recurring ${context.field}.amount must be finite.`);
  const currency = providerCurrency(value);
  if (!currency) return { currency: null, amountMinor: null };
  return scaleProviderAmount(value.amount, currency, context);
}

function optionalSignedMinor(value: unknown, context: AmountContext) {
  return value == null ? null : signedMinor(value, context);
}

export function secondaryAmounts(raw: Record<string, unknown>, context: Required<AmountContext>) {
  const last = optionalSignedMinor(raw.last_amount, { ...context, field: `${context.field}.last_amount` });
  const predicted = optionalSignedMinor(raw.predicted_amount, { ...context, field: `${context.field}.predicted_amount` });
  if (last?.amountMinor === null || predicted?.amountMinor === null) {
    throw new Error(`Recurring ${context.field} has an unsupported secondary amount currency.`);
  }
  return { lastAmountMinor: last?.amountMinor ?? null, predictedAmountMinor: predicted?.amountMinor ?? null };
}
