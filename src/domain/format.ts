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

// Cache only the known table formats. Arbitrary caller options still go directly to Intl.
const originalAmountOptions = { style: 'decimal', signDisplay: 'exceptZero' } as const;
const moneyFormats = new Map<string, Intl.NumberFormat>();
const dateFormats = new Map<string, { formatter: Intl.DateTimeFormat; days: Map<string, string> }>();

function moneyVariant(options?: Intl.NumberFormatOptions) {
  if (!options) return '';
  if (options === originalAmountOptions) return ':original';
  if (options.signDisplay !== 'never') return null;
  return Object.keys(options).length === 1 && Object.hasOwn(options, 'signDisplay')
    ? ':unsigned' : null;
}

function moneyFormatter(currency: CurrencyCode, digits: number, tag: string, options?: Intl.NumberFormatOptions) {
  const variant = moneyVariant(options);
  const key = tag + ':' + currency + ':' + digits + variant;
  let formatter = variant === null ? undefined : moneyFormats.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(tag, {
      style: 'currency',
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
      ...options,
    });
    if (variant !== null) {
      if (moneyFormats.size >= 64) moneyFormats.clear();
      moneyFormats.set(key, formatter);
    }
  }
  return formatter;
}

export function formatMoney(amountMinor: number, currency: CurrencyCode, options?: Intl.NumberFormatOptions, registryOrLocale?: CurrencyRegistry | string) {
  const registry = typeof registryOrLocale === 'string' ? undefined : registryOrLocale;
  const meta = getCurrencyMeta(currency, registry);
  if (!meta || !Number.isSafeInteger(amountMinor)) throw new RangeError('Invalid currency or amount.');
  const tag = typeof registryOrLocale === 'string' ? registryOrLocale : currency === 'CAD' ? 'en-CA' : 'zh-CN';
  const formatter = moneyFormatter(currency, meta.minorUnitDigits, tag, options);
  return formatDecimal(formatter, exactDecimal(amountMinor, meta.minorUnitDigits));
}

export function formatOriginalAmount(amountMinor: number, currency: CurrencyCode, locale?: string) {
  return `${formatMoney(amountMinor, currency, originalAmountOptions, locale)} ${currency}`;
}

function dateCacheKey(locale: string, options?: Intl.DateTimeFormatOptions) {
  if (!options) return locale;
  if (options.year !== 'numeric') return null;
  return Object.keys(options).length === 1 && Object.hasOwn(options, 'year')
    ? locale + ':year' : null;
}

export function formatDate(date: string, options?: Intl.DateTimeFormatOptions, locale = 'en-CA') {
  const key = dateCacheKey(locale, options);
  let entry = key === null ? undefined : dateFormats.get(key);
  if (!entry) {
    const formatter = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC', ...options });
    if (key === null) return formatter.format(new Date(`${date}T12:00:00Z`));
    if (dateFormats.size >= 16) dateFormats.clear();
    entry = { formatter, days: new Map() };
    dateFormats.set(key, entry);
  }
  // A ledger page commonly repeats a small set of calendar days across many rows.
  const cached = entry.days.get(date);
  if (cached !== undefined) return cached;
  const label = entry.formatter.format(new Date(`${date}T12:00:00Z`));
  if (entry.days.size >= 64) entry.days.clear();
  entry.days.set(date, label);
  return label;
}
