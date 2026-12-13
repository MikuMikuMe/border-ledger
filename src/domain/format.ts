import { getCurrencyMeta, type CurrencyCode, type CurrencyRegistry } from './currencies';

// Keep all minor digits even where division by a power of ten would round a safe integer.
function exactDecimal(minor: number, digits: number) {
  const absolute = String(Math.abs(minor)).padStart(digits + 1, '0');
  const number = digits ? absolute.slice(0, -digits) + '.' + absolute.slice(-digits) : absolute;
  return (minor < 0 ? '-' : '') + number;
}

// Intl accepts exact decimal strings, but the project's ES2022 types predate that overload.
export function formatDecimal(formatter: Intl.NumberFormat, value: string | number) {
  return (formatter.format as (input: string | number) => string)(value);
}

// Reuse the common table formatters. Custom options bypass the cache.
const moneyFormats = new Map<string, Intl.NumberFormat>();
const dateFormats = new Map<string, Intl.DateTimeFormat>();

export function formatMoney(amountMinor: number, currency: CurrencyCode, options?: Intl.NumberFormatOptions, registry?: CurrencyRegistry, locale?: string) {
  const meta = getCurrencyMeta(currency, registry);
  if (!meta || !Number.isSafeInteger(amountMinor)) throw new RangeError('Invalid currency or amount.');
  const tag = locale ?? (currency === 'CAD' ? 'en-CA' : 'zh-CN');
  const key = tag + ':' + currency + ':' + meta.minorUnitDigits;
  let formatter = options ? undefined : moneyFormats.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(tag, {
      style: 'currency',
      currency,
      minimumFractionDigits: meta.minorUnitDigits,
      maximumFractionDigits: meta.minorUnitDigits,
      ...options,
    });
    if (!options) {
      if (moneyFormats.size >= 64) moneyFormats.clear();
      moneyFormats.set(key, formatter);
    }
  }
  return formatDecimal(formatter, exactDecimal(amountMinor, meta.minorUnitDigits));
}

export function formatOriginalAmount(amountMinor: number, currency: CurrencyCode, locale?: string) {
  return `${formatMoney(amountMinor, currency, { style: 'decimal', signDisplay: 'exceptZero' }, undefined, locale)} ${currency}`;
}

export function formatDate(date: string, options?: Intl.DateTimeFormatOptions, locale = 'en-CA') {
  let formatter = options ? undefined : dateFormats.get(locale);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC', ...options });
    if (!options) {
      if (dateFormats.size >= 16) dateFormats.clear();
      dateFormats.set(locale, formatter);
    }
  }
  return formatter.format(new Date(`${date}T12:00:00Z`));
}

