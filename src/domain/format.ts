import { getCurrencyMeta, type CurrencyCode, type CurrencyMeta, type CurrencyRegistry } from './currencies';

// Keep all minor digits even where division by a power of ten would round a safe integer.
function exactDecimal(minor: number, { minorUnitDigits: digits }: CurrencyMeta) {
  const absolute = String(Math.abs(minor)).padStart(digits + 1, '0');
  const number = digits ? absolute.slice(0, -digits) + '.' + absolute.slice(-digits) : absolute;
  return (minor < 0 ? '-' : '') + number;
}

// Intl accepts exact decimal strings, but the project's ES2022 types predate that overload.
export function formatDecimal(formatter: Intl.NumberFormat, value: string | number) {
  return (formatter.format as (input: string | number) => string)(value);
}

// Cache only the known table formats. Arbitrary caller options still go directly to Intl.
const moneyFormats = new Map<string, Intl.NumberFormat>();
const dateFormats = new Map<string, { formatter: Intl.DateTimeFormat; days: Map<string, string> }>();

function remember<K, T>(cache: Map<K, T>, key: K, value: T, limit: 16 | 64) {
  if (cache.size >= limit) cache.clear();
  cache.set(key, value);
}

function singleOption(options: object, name: 'signDisplay' | 'style' | 'year') {
  return Object.keys(options).length === 1 && Object.hasOwn(options, name);
}

function moneyVariant(options?: Intl.NumberFormatOptions) {
  if (!options) return '';
  if (options.style === 'decimal' && singleOption(options, 'style')) return ':decimal';
  if (options.signDisplay !== 'never') return null;
  return singleOption(options, 'signDisplay') ? ':unsigned' : null;
}

function moneyFormatter({code: currency, minorUnitDigits: digits}: CurrencyMeta, tag: string, options?: Intl.NumberFormatOptions) {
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
      remember(moneyFormats, key, formatter, 64);
    }
  }
  return formatter;
}

/** What stands in place of an amount that cannot be written correctly. */
function unknownAmount(currency: CurrencyCode) { return `${currency}\u00a0—`; }

export function formatMoney(amountMinor: number, currency: CurrencyCode, options?: Intl.NumberFormatOptions, registryOrLocale?: CurrencyRegistry | string) {
  const registry = typeof registryOrLocale === 'string' ? undefined : registryOrLocale;
  const meta = getCurrencyMeta(currency, registry);
  // Without the number of decimals 12345 could be 123.45 or 12345. A dash is honest, a wrong amount is not.
  if (!meta || !Number.isSafeInteger(amountMinor)) return unknownAmount(currency);
  const tag = typeof registryOrLocale === 'string' ? registryOrLocale : currency === 'CAD' ? 'en-CA' : 'zh-CN';
  let formatter: Intl.NumberFormat;
  try { formatter = moneyFormatter(meta, tag, options); } catch { return `${currency} ${exactDecimal(amountMinor, meta)}`; }
  return formatDecimal(formatter, exactDecimal(amountMinor, meta));
}

export function formatOriginalAmount(amountMinor: number, currency: CurrencyCode, locale?: string) {
  return formatSigned(amountMinor, currency, locale);
}

/** “−CAD 30.00”: the sign, the currency, the amount. */
export function formatSigned(amountMinor: number, currency: CurrencyCode, locale?: string) {
  if (!getCurrencyMeta(currency) || !Number.isSafeInteger(amountMinor)) return unknownAmount(currency);
  const sign = amountMinor > 0 ? '+' : amountMinor < 0 ? '−' : '';
  return `${sign}${currency}\u00a0${formatMoney(Math.abs(amountMinor), currency, { style: 'decimal' }, locale)}`;
}

function dateCacheKey(locale: string, options?: Intl.DateTimeFormatOptions) {
  if (!options) return locale;
  if (options.year !== 'numeric') return null;
  return singleOption(options, 'year') ? locale + ':year' : null;
}

function validDate(date: string) {
  return typeof date === 'string' && !Number.isNaN(new Date(`${date}T12:00:00Z`).valueOf());
}

export function formatDate(date: string, options?: Intl.DateTimeFormatOptions, locale = 'en-CA') {
  // A missing or half-typed date shows as written, never as a thrown range error.
  if (!validDate(date)) return typeof date === 'string' ? date : '';
  const key = dateCacheKey(locale, options);
  let entry = key === null ? undefined : dateFormats.get(key);
  if (!entry) {
    const formatter = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC', ...options });
    if (key === null) return formatter.format(new Date(`${date}T12:00:00Z`));
    entry = { formatter, days: new Map() };
    remember(dateFormats, key, entry, 16);
  }
  // A ledger page commonly repeats a small set of calendar days across many rows.
  const cached = entry.days.get(date);
  if (cached !== undefined) return cached;
  const label = entry.formatter.format(new Date(`${date}T12:00:00Z`));
  remember(entry.days, date, label, 64);
  return label;
}
