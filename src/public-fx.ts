import { parseLosslessJson } from '../worker/lossless-json';
import { isIsoDate } from '../worker/input-bounds';
import { getCurrencyMeta, type CurrencyCode } from './domain/currencies';
import { convertMinorUnits } from '../worker/fx-rates';

// Public Frankfurter daily rates for the landing explorer. The browser reads
// the latest observations directly from the fixed public endpoint; no amount,
// credential or private API is involved. Parsing reuses the worker's lossless
// JSON reader (rate lexemes stay exact strings, never binary floats) and
// conversion reuses the worker's convertMinorUnits; this module only adapts
// payloads and text input to those shared boundaries.
export const PUBLIC_FX_URL = 'https://api.frankfurter.dev/v2/rates?base=EUR';
export const PUBLIC_FX_PROVIDER = 'Frankfurter';

export interface PublicRates {
  // One validated observation per quote currency, keyed by ISO code.
  byQuote: ReadonlyMap<CurrencyCode, { date: string; rate: string }>;
}

const MAX_PROVIDER_ROWS = 256;
const MAX_BODY_BYTES = 64 * 1024;
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_DECIMAL_TEXT_LENGTH = 128;
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

function boundedField(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= max ? value : null;
}

function parseDecimalScale(text: string): number | null {
  const match = /^(\d+)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(text);
  if (!match) return null;
  const [, whole, fraction = '', exponentText = '0'] = match;
  const exponent = Number(exponentText);
  if (Math.abs(exponent) > 512) return null;
  if (!`${whole}${fraction}`.replace(/^0+/, '')) return null;
  const scale = fraction.length - exponent;
  return Math.abs(scale) > 512 ? null : scale;
}

function usableRateText(value: unknown) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return null;
    return String(value);
  }
  if (typeof value !== 'string' || value.length > MAX_DECIMAL_TEXT_LENGTH) return null;
  return parseDecimalScale(value) === null ? null : value;
}

function isRecordValue(value: unknown) {
  return Boolean(value) && typeof value === 'object';
}

function observation(row: unknown): { date: string; quote: CurrencyCode; rate: string } | null {
  if (!isRecordValue(row)) return null;
  const record = row as Record<string, unknown>;
  const date = boundedField(record.date, 10);
  const quote = boundedField(record.quote, 3);
  const rate = usableRateText(record.rate);
  const complete = Boolean(date) && Boolean(quote) && Boolean(rate);
  if (!complete) return null;
  const identityOk = record.base === 'EUR' && isIsoDate(date!) && getCurrencyMeta(quote!) !== null;
  if (!identityOk) return null;
  return { date: date!, quote: quote!, rate: rate! };
}

function remember(byQuote: Map<CurrencyCode, { date: string; rate: string }>, entry: { date: string; quote: CurrencyCode; rate: string }) {
  const current = byQuote.get(entry.quote);
  if (!current || entry.date >= current.date) byQuote.set(entry.quote, { date: entry.date, rate: entry.rate });
}

// Validates the provider payload into one observation per registered quote.
// Non-currency assets (crypto etc.) and unknown codes are skipped; a quote
// with an invalid rate or date makes that quote unavailable, not fatal.
function boundedRows(payload: unknown) {
  if (!Array.isArray(payload)) throw new Error('invalid rates payload');
  if (payload.length === 0) throw new Error('invalid rates payload');
  if (payload.length > MAX_PROVIDER_ROWS) throw new Error('invalid rates payload');
  return payload;
}

function latestByQuote(rows: unknown[]) {
  const byQuote = new Map<CurrencyCode, { date: string; rate: string }>();
  for (const row of rows) {
    const entry = observation(row);
    if (entry) remember(byQuote, entry);
  }
  return byQuote;
}

export function parsePublicRates(payload: unknown): PublicRates {
  const byQuote = latestByQuote(boundedRows(payload));
  if (byQuote.size === 0) throw new Error('no usable rates');
  return { byQuote };
}

export function parsePublicRatesText(text: string): PublicRates {
  return parsePublicRates(parseLosslessJson(text, { depth: 4, values: MAX_PROVIDER_ROWS * 6 }));
}

async function readBoundedStream(reader: ReadableStreamDefaultReader<Uint8Array>) {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let total = 0;
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw new Error('rates response too large');
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

function assertDeclaredLength(response: Response) {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) throw new Error('rates response too large');
}

function assertUsableText(text: string) {
  if (!text.trim()) throw new Error('rates response too large');
}

async function ratesText(response: Response) {
  assertDeclaredLength(response);
  const reader = response.body?.getReader();
  const text = reader ? await readBoundedStream(reader) : await response.text();
  if (!reader) {
    const bytes = new TextEncoder().encode(text).byteLength;
    const tooLarge = bytes > MAX_BODY_BYTES;
    if (tooLarge) throw new Error('rates response too large');
  }
  assertUsableText(text);
  return text;
}

export async function fetchPublicRates(
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<PublicRates> {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), REQUEST_TIMEOUT_MS);
  const combined = AbortSignal.any([signal ?? timeout.signal, timeout.signal]);
  try {
    const response = await fetcher(PUBLIC_FX_URL, {
      method: 'GET',
      headers: { accept: 'application/json' },
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: combined,
    });
    if (!response.ok) throw new Error('rates request failed');
    return parsePublicRatesText(await ratesText(response));
  } finally {
    clearTimeout(timer);
  }
}

// Per-mount landing warm start. LandingPage owns one handle per mount
// (React state), starts it in its mount effect so the single rates request
// runs in parallel with the lazy explorer chunk, and disposes it on unmount.
// The explorer takes the promise (or a settled value via peek) from that
// same handle instead of fetching again; start() is idempotent until
// dispose, so whichever effect runs first still issues exactly one request.
// A retry always fetches directly, so a failed warm attempt never replays.
// Nothing is kept at module scope, so a remount always starts fresh. The
// settled outcome is retained until dispose so an explorer that mounts
// after the response landed (or after it failed) still observes it once,
// without refetching. Unhandled rejections from a warm no one awaited are
// kept quiet by the internal handler below.
export interface LandingRatesWarm {
  start(): Promise<PublicRates>;
  take(): Promise<PublicRates> | undefined;
  peek(): PublicRates | undefined;
  dispose(): void;
}

export function createLandingRatesWarm(): LandingRatesWarm {
  let controller: AbortController | undefined;
  let promise: Promise<PublicRates> | undefined;
  let value: PublicRates | undefined;
  return {
    start() {
      if (promise) return promise;
      controller = new AbortController();
      value = undefined;
      const request = fetchPublicRates(fetch, controller.signal);
      promise = request;
      // The warm handlers are attached first, so a settled success is in
      // peek() before any later-attached observer runs; an explorer that
      // mounts after the response landed can read it in its first commit.
      void request.then(
        (rates) => { if (promise === request) value = rates; },
        () => undefined,
      );
      return request;
    },
    take() {
      return promise;
    },
    peek() {
      return value;
    },
    dispose() {
      controller?.abort();
      controller = undefined;
      promise = undefined;
      value = undefined;
    },
  };
}

function minorDigits(code: CurrencyCode) {
  return getCurrencyMeta(code)?.minorUnitDigits ?? null;
}

// Delegates to the worker conversion: one EUR-cross rounding at target
// precision, safe-integer bound, null for missing/invalid/overflow pairs.
export function convertAmountMinor(
  amountMinor: number,
  from: CurrencyCode,
  to: CurrencyCode,
  rates: PublicRates,
): number | null {
  const rateStrings = Object.fromEntries([...rates.byQuote].map(([code, entry]) => [code, entry.rate]));
  return convertMinorUnits({
    amountMinorUnits: amountMinor,
    sourceCurrency: from,
    targetCurrency: to,
    rates: { effectiveDate: '', rates: rateStrings },
  });
}

export type ConversionOutcome =
  | { kind: 'converted'; minor: number }
  | { kind: 'missing-rate' }
  | { kind: 'overflow' };

// Distinguishes a pair with no provider observation from a conversion whose
// result would exceed the safe-integer range, so the UI can offer Retry only
// for the former. Identity conversions never need a rate.
export function classifyConversion(
  amountMinor: number,
  from: CurrencyCode,
  to: CurrencyCode,
  rates: PublicRates,
): ConversionOutcome {
  if (!Number.isSafeInteger(amountMinor)) return { kind: 'overflow' };
  if (from === to) return { kind: 'converted', minor: amountMinor };
  const converted = convertAmountMinor(amountMinor, from, to, rates);
  if (converted !== null) return { kind: 'converted', minor: converted };
  const hasPair = (from === 'EUR' || rates.byQuote.has(from)) && (to === 'EUR' || rates.byQuote.has(to));
  return hasPair ? { kind: 'overflow' } : { kind: 'missing-rate' };
}

function rationalOf(text: string) {
  const match = /^(\d+)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(text);
  if (!match) return null;
  const [, whole, fraction = '', exponentText = '0'] = match;
  const digits = `${whole}${fraction}`.replace(/^0+/, '');
  if (!digits) return null;
  const scale = fraction.length - Number(exponentText);
  const numerator = BigInt(digits);
  return scale >= 0
    ? { numerator, denominator: 10n ** BigInt(scale) }
    : { numerator: numerator * 10n ** BigInt(-scale), denominator: 1n };
}

// Exact unit rate from the same EUR observations, rendered with enough
// significant digits that tiny rates (e.g. IRR -> KWD) never collapse to
// zero: 6 significant figures (8+ fraction places only when needed).
function eurText(rates: PublicRates, code: CurrencyCode) {
  return code === 'EUR' ? '1' : rates.byQuote.get(code)?.rate;
}

function unitRational(from: CurrencyCode, to: CurrencyCode, rates: PublicRates) {
  const fromText = eurText(rates, from);
  const toText = eurText(rates, to);
  if (!fromText || !toText) return null;
  const fromRate = rationalOf(fromText);
  const toRate = rationalOf(toText);
  if (!fromRate || !toRate) return null;
  return { numerator: toRate.numerator * fromRate.denominator, denominator: toRate.denominator * fromRate.numerator };
}

export function unitRateText(from: CurrencyCode, to: CurrencyCode, rates: PublicRates): string | null {
  const unit = unitRational(from, to, rates);
  if (!unit) return null;
  const places = fractionPlaces(unit.numerator, unit.denominator);
  return trimDecimal(formatScaled(roundedScaled(unit.numerator, unit.denominator, places), places));
}

function roundedScaled(numerator: bigint, denominator: bigint, places: number) {
  const scaledNumerator = numerator * 10n ** BigInt(places);
  let quotient = scaledNumerator / denominator;
  if ((scaledNumerator % denominator) * 2n >= denominator) quotient += 1n;
  return quotient;
}

// Number of fraction digits needed for 6 significant figures: for a value
// below 1 the leading zero run is skipped, so tiny rates keep precision.
function fractionPlaces(numerator: bigint, denominator: bigint) {
  let places = 6;
  let scaled = roundedScaled(numerator, denominator, places);
  if (scaled >= 10n ** 6n) return Math.max(0, 6 - (scaled.toString().length - 6));
  while (scaled < 10n ** 5n && places < 18) {
    places += 1;
    scaled = roundedScaled(numerator, denominator, places);
  }
  return places;
}

function formatScaled(value: bigint, places: number) {
  if (places === 0) return value.toString();
  const digits = value.toString().padStart(places + 1, '0');
  return `${digits.slice(0, -places)}.${digits.slice(-places)}`;
}

function trimDecimal(text: string) {
  if (!text.includes('.')) return text;
  return text.replace(/0+$/, '').replace(/\.$/, '') || '0';
}

export type AmountParse =
  | { ok: true; minor: number }
  | { ok: false; reason: 'blank' | 'invalid' | 'precision' | 'overflow' };

// Parses user text at the from-currency precision. Blank, malformed,
// over-precision and unsafe-magnitude inputs are reported distinctly so the
// UI can show localized feedback instead of silently converting to zero.
function parseScaledAmount(text: string, digits: number): AmountParse {
  const match = /^(-?)(\d+)(?:[.,](\d*))?$/.exec(text);
  if (!match) return { ok: false, reason: 'invalid' };
  const [, sign, whole, fraction = ''] = match;
  if (fraction.length > digits) return { ok: false, reason: 'precision' };
  const scaled = `${whole}${fraction.padEnd(digits, '0')}`.replace(/^0+/, '');
  if (scaled.length > 16) return { ok: false, reason: 'overflow' };
  const minor = BigInt(scaled || '0');
  if (minor > MAX_SAFE) return { ok: false, reason: 'overflow' };
  return { ok: true, minor: Number(sign === '-' ? -minor : minor) };
}

export function parseAmountText(text: string, currency: CurrencyCode): AmountParse {
  const digits = minorDigits(currency);
  if (digits === null) return { ok: false, reason: 'invalid' };
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, reason: 'blank' };
  return parseScaledAmount(trimmed, digits);
}
