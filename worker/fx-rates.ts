import { parseLosslessJson } from './lossless-json';
import { integerInRange, isRecord, isIsoDate } from './input-bounds';
import { getCurrencyMeta, type CurrencyCode, type CurrencyMeta } from '../src/domain/currencies';

const FRANKFURTER_ENDPOINT = 'https://api.frankfurter.dev/v2/rates';
const FRANKFURTER_PROVIDER = 'frankfurter' as const;
const MAX_PROVIDER_BODY_BYTES = 64 * 1024;
const MAX_RATE_ROWS = 256;
const MAX_DECIMAL_TEXT_LENGTH = 128;
const MAX_DECIMAL_EXPONENT = 512;
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_SAFE_INTEGER_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE_INTEGER_BIGINT = BigInt(Number.MIN_SAFE_INTEGER);
const MAX_JSON_DEPTH = 8;
const MAX_JSON_VALUES = MAX_RATE_ROWS * 12;

export type ValidatedRateMap = Readonly<Record<string, string>>;

export interface ValidatedFxRates {
  effectiveDate: string;
  rates: ValidatedRateMap;
}

export interface FxProviderSnapshot extends ValidatedFxRates {
  provider: typeof FRANKFURTER_PROVIDER;
  requestedDate: string;
}

/**
 * The primary fields are sourceCurrency, targetCurrency, and rates. The
 * metadata aliases keep this boundary usable by callers that already carry
 * CurrencyMeta objects, while the implementation still validates every code
 * against the shared registry.
 */
export interface FxConversionInput {
  amountMinorUnits: number;
  sourceCurrency?: string | CurrencyMeta;
  targetCurrency?: string | CurrencyMeta;
  sourceCode?: string;
  targetCode?: string;
  source?: string | CurrencyMeta;
  target?: string | CurrencyMeta;
  rates?: ValidatedFxRates | FxProviderSnapshot | ValidatedRateMap | ReadonlyMap<string, string>;
  snapshot?: ValidatedFxRates | FxProviderSnapshot;
  rateSnapshot?: ValidatedFxRates | FxProviderSnapshot;
  sourceMinorUnitDigits?: number;
  targetMinorUnitDigits?: number;
  sourceMeta?: CurrencyMeta;
  targetMeta?: CurrencyMeta;
  sourceCurrencyMeta?: CurrencyMeta;
  targetCurrencyMeta?: CurrencyMeta;
  minorUnitDigits?: { source: number; target: number };
}

interface DecimalRational {
  numerator: bigint;
  denominator: bigint;
}

interface CurrencyDescriptor {
  code: CurrencyCode;
  minorUnitDigits?: number;
}

export type FxErrorKind = 'invalid_rates' | 'response_too_large' | 'empty_response' | 'malformed_response' | 'timeout' | 'provider_request';

export class FxProviderError extends Error {
  constructor(readonly kind: FxErrorKind, message: string) {
    super(message);
    this.name = 'FxProviderError';
  }
}

export function isFxProviderError(value: unknown): value is FxProviderError {
  return value instanceof FxProviderError;
}

function invalidRates(): never {
  throw new FxProviderError('invalid_rates', 'The Frankfurter rates payload is not valid.');
}

function parseProviderJson(text: string) {
  try {
    return parseLosslessJson(text, { depth: MAX_JSON_DEPTH, values: MAX_JSON_VALUES });
  } catch {
    throw new FxProviderError('malformed_response', 'The Frankfurter response is malformed.');
  }
}

export function isSupportedFxDate(value: string): boolean {
  return isIsoDate(value);
}

function decimalText(value: unknown): string | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return null;
    return String(value);
  }
  if (typeof value !== 'string' || value.length > MAX_DECIMAL_TEXT_LENGTH) return null;
  return value;
}

function parsePositiveDecimal(value: unknown): { rational: DecimalRational; canonical: string } | null {
  const text = decimalText(value) ?? '';
  const match = /^(\d+)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(text);
  if (!match) return null;

  const integerPart = match[1];
  const fractionPart = match[2] ?? '';
  const exponentText = match[3] ?? '0';
  const exponent = Number(exponentText);
  if (!integerInRange(exponent, -MAX_DECIMAL_EXPONENT, MAX_DECIMAL_EXPONENT)) return null;

  const digitsText = `${integerPart}${fractionPart}`.replace(/^0+/, '');
  if (digitsText.length === 0) return null;
  const rawScale = fractionPart.length - exponent;
  if (Math.abs(rawScale) > MAX_DECIMAL_EXPONENT) return null;

  const numerator = BigInt(digitsText) * 10n ** BigInt(Math.max(-rawScale, 0));
  const denominator = 10n ** BigInt(Math.max(rawScale, 0));
  return { rational: { numerator, denominator }, canonical: formatDecimal(digitsText, rawScale) };
}

function formatDecimal(digits: string, scale: number) {
  if (scale <= 0) return digits + '0'.repeat(-scale);
  const padded = digits.padStart(scale + 1, '0');
  return (padded.slice(0, -scale) + '.' + padded.slice(-scale)).replace(/0+$/, '').replace(/\.$/, '');
}

function boundedField(value: unknown, max: number): string {
  if (typeof value !== 'string' || value.length > max) return invalidRates();
  return value;
}

function readPayloadRow(row: unknown): { date: string; base: string; quote: string; rate: unknown } {
  if (!isRecord(row) || !('rate' in row)) return invalidRates();
  return { date: boundedField(row.date, 10), base: boundedField(row.base, 3), quote: boundedField(row.quote, 3), rate: row.rate };
}

function boundedRows(payload: unknown): unknown[] {
  if (!Array.isArray(payload) || !integerInRange(payload.length, 1, MAX_RATE_ROWS)) return invalidRates();
  return payload;
}

function registeredProviderQuote(row: unknown): boolean {
  if (!isRecord(row) || typeof row.quote !== 'string') return invalidRates();
  return row.quote !== 'EUR' && getCurrencyMeta(row.quote) !== null;
}

function providerObservation(payload: unknown, requestedDate: string): ValidatedFxRates {
  // The public feed includes non-currency assets, EUR itself and older observations for some quotes.
  const rows = boundedRows(payload).filter(registeredProviderQuote).map(readPayloadRow);
  const latestDate = rows.map((row) => row.date).sort().at(-1);
  if (latestDate && latestDate > requestedDate) return invalidRates();
  return parseFrankfurterRates(rows.filter((row) => row.date === latestDate));
}

function validateCurrencyPair(row: ReturnType<typeof readPayloadRow>) {
  if (!isSupportedFxDate(row.date) || row.base !== 'EUR') return invalidRates();
  if (row.quote === 'EUR' || !/^[A-Z]{3}$/.test(row.quote)) return invalidRates();
  if (!getCurrencyMeta(row.quote)) return invalidRates();
}

export function parseFrankfurterRates(payload: unknown): ValidatedFxRates {

  let effectiveDate: string | null = null;
  const rates: Record<string, string> = {};
  for (const candidate of boundedRows(payload)) {
    const row = readPayloadRow(candidate);
    validateCurrencyPair(row);
    if (effectiveDate === null) effectiveDate = row.date;
    if (effectiveDate !== row.date || Object.prototype.hasOwnProperty.call(rates, row.quote)) return invalidRates();

    const parsedRate = parsePositiveDecimal(row.rate);
    if (!parsedRate) return invalidRates();
    rates[row.quote] = parsedRate.canonical;
  }

  if (!effectiveDate) return invalidRates();
  return { effectiveDate, rates };
}

function descriptor(value: unknown): CurrencyDescriptor | null {
  if (typeof value === 'string') return { code: value };
  if (!isRecord(value) || typeof value.code !== 'string') return null;
  return {
    code: value.code,
    minorUnitDigits: typeof value.minorUnitDigits === 'number' ? value.minorUnitDigits : undefined,
  };
}

function rateMap(value: unknown): Readonly<Record<string, unknown>> | ReadonlyMap<string, unknown> | null {
  if (value instanceof Map) return value;
  if (!isRecord(value)) return null;
  if (isRecord(value.rates) || value.rates instanceof Map) return rateMap(value.rates);
  if (isRecord(value.quotes) || value.quotes instanceof Map) return rateMap(value.quotes);
  return value;
}

function rateValue(map: Readonly<Record<string, unknown>> | ReadonlyMap<string, unknown>, code: CurrencyCode): unknown {
  if (typeof (map as ReadonlyMap<string, unknown>).get === 'function') return (map as ReadonlyMap<string, unknown>).get(code);
  const objectMap = map as Readonly<Record<string, unknown>>;
  return Object.prototype.hasOwnProperty.call(objectMap, code) ? objectMap[code] : undefined;
}

function suppliedDigits(input: FxConversionInput, side: 'source' | 'target', descriptorValue: CurrencyDescriptor) {
  const explicit = side === 'source'
    ? input.sourceMinorUnitDigits ?? input.sourceMeta?.minorUnitDigits ?? input.sourceCurrencyMeta?.minorUnitDigits ?? input.minorUnitDigits?.source ?? descriptorValue.minorUnitDigits
    : input.targetMinorUnitDigits ?? input.targetMeta?.minorUnitDigits ?? input.targetCurrencyMeta?.minorUnitDigits ?? input.minorUnitDigits?.target ?? descriptorValue.minorUnitDigits;
  return explicit;
}

function validatedDigits(currency: CurrencyDescriptor, explicit: number | undefined): number | null {
  const metadata = getCurrencyMeta(currency.code);
  if (!metadata) return null;
  if (explicit === undefined) return metadata.minorUnitDigits;
  if (explicit !== metadata.minorUnitDigits || !Number.isInteger(explicit)) return null;
  return metadata.minorUnitDigits;
}

function oneUnit(): DecimalRational {
  return { numerator: 1n, denominator: 1n };
}

function requiredRate(map: Readonly<Record<string, unknown>> | ReadonlyMap<string, unknown> | null, code: CurrencyCode): DecimalRational | null {
  if (code === 'EUR') return oneUnit();
  if (!map) return null;
  const parsed = parsePositiveDecimal(rateValue(map, code));
  return parsed?.rational ?? null;
}

function conversionCurrency(input: FxConversionInput, side: 'source' | 'target') {
  const currency = side === 'source'
    ? descriptor(input.sourceCurrency ?? input.sourceCode ?? input.source)
    : descriptor(input.targetCurrency ?? input.targetCode ?? input.target);
  if (!currency) return null;
  const digits = validatedDigits(currency, suppliedDigits(input, side, currency));
  return digits === null ? null : { code: currency.code, scale: 10n ** BigInt(digits) };
}

export function convertMinorUnits(input: FxConversionInput): number | null {
  if (!input || !Number.isSafeInteger(input.amountMinorUnits)) return null;

  const source = conversionCurrency(input, 'source');
  const target = conversionCurrency(input, 'target');
  if (!source || !target) return null;

  if (source.code === target.code) return input.amountMinorUnits;

  const map = rateMap(input.rates ?? input.snapshot ?? input.rateSnapshot);
  const sourceRate = requiredRate(map, source.code);
  const targetRate = requiredRate(map, target.code);
  if (!sourceRate || !targetRate) return null;

  const ratio = {
    numerator: target.scale * targetRate.numerator * sourceRate.denominator,
    denominator: source.scale * targetRate.denominator * sourceRate.numerator,
  };
  return roundedConversion(input.amountMinorUnits, ratio);
}

function roundedConversion(amount: number, ratio: DecimalRational) {
  const magnitude = BigInt(Math.abs(amount));
  const numerator = magnitude * ratio.numerator;
  const denominator = ratio.denominator;
  if (denominator <= 0n) return null;

  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  const roundedMagnitude = quotient + (remainder * 2n >= denominator ? 1n : 0n);
  const signed = amount < 0 ? -roundedMagnitude : roundedMagnitude;
  if (signed > MAX_SAFE_INTEGER_BIGINT || signed < MIN_SAFE_INTEGER_BIGINT) return null;
  return Number(signed);
}

function assertActive(signal: AbortSignal) {
  if (signal.aborted) throw new FxProviderError('timeout', 'The Frankfurter request timed out.');
}

async function readBoundedBody(response: Response, signal: AbortSignal): Promise<string> {
  const declaredLength = response.headers.get('content-length');
  if (/^\d+$/.test(declaredLength ?? '')) checkBodySize(Number(declaredLength));

  assertActive(signal);
  const reader = response.body?.getReader();
  if (!reader) {
    const text = await response.text();
    checkBodySize(new TextEncoder().encode(text).byteLength);
    return text;
  }

  return readStream(reader, signal);
}

function checkBodySize(bytes: number) {
  if (bytes > MAX_PROVIDER_BODY_BYTES) throw new FxProviderError('response_too_large', 'The Frankfurter response is too large.');
}

async function readStream(reader: ReadableStreamDefaultReader<Uint8Array>, signal: AbortSignal) {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let totalBytes = 0;
  let text = '';
  try {
    while (true) {
      assertActive(signal);
      const chunk = await reader.read();
      if (chunk.done) break;
      totalBytes += chunk.value.byteLength;
      if (totalBytes > MAX_PROVIDER_BODY_BYTES) await reader.cancel().catch(() => undefined);
      checkBodySize(totalBytes);
      text += decoder.decode(chunk.value, { stream: true });
    }
    text += decoder.decode();
    return text;
  } finally {
    reader.releaseLock();
  }
}

function successfulResponse(response: Response) {
  if (!response || response.ok === false) return false;
  return typeof response.status !== 'number' || !(response.status < 200 || response.status >= 300);
}

async function requestObservation(requestedDate: string, fetcher: typeof fetch, signal: AbortSignal) {
  const endpoint = `${FRANKFURTER_ENDPOINT}?date=${requestedDate}&base=EUR`;
  const response = await fetcher(endpoint, {
    method: 'GET',
    headers: { accept: 'application/json' },
    cache: 'no-store',
    signal,
  });
  if (!successfulResponse(response)) {
    throw new FxProviderError('provider_request', 'The Frankfurter provider request failed.');
  }
  const text = await readBoundedBody(response, signal);
  if (text.trim().length === 0) throw new FxProviderError('empty_response', 'The Frankfurter response is empty.');
  const payload = parseProviderJson(text);
  const parsed = providerObservation(payload, requestedDate);
  return {
    provider: FRANKFURTER_PROVIDER,
    requestedDate,
    effectiveDate: parsed.effectiveDate,
    rates: parsed.rates,
  } satisfies FxProviderSnapshot;
}

export async function fetchFrankfurterSnapshot(requestedDate: string, fetcher: typeof fetch = fetch): Promise<FxProviderSnapshot> {
  if (!isSupportedFxDate(requestedDate)) throw new RangeError('The requested FX date is not valid.');

  const controller = new AbortController();
  let timedOut = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(new FxProviderError('timeout', 'The Frankfurter request timed out.'));
    }, REQUEST_TIMEOUT_MS);
  });

  const operation = requestObservation(requestedDate, fetcher, controller.signal);

  try {
    return await Promise.race([operation, timeoutPromise]);
  } catch (error) {
    if (timedOut || (error instanceof FxProviderError && error.kind === 'timeout')) {
      throw new FxProviderError('timeout', 'The Frankfurter request timed out.');
    }
    if (error instanceof FxProviderError) throw error;
    throw new FxProviderError('provider_request', 'The Frankfurter provider request failed.');
  } finally {
    if (timeout !== undefined) clearTimeout(timeout);
  }
}
