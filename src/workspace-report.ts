import type { CurrencyCode } from './domain/currencies';
import { validChartSelection, type ChartSelection } from '../shared/chart-evidence';
import type { ReportAggregate, ReportCurrencyTotal, ReportDailyTotal, ReportingTimezone } from './domain/reporting';
import type { ReportWindow } from './domain/types';
import { isRecord, mapRegisteredCurrency, nonNegativeSafeInteger, safeInteger, stringOrNull, type ApiRecord } from './workspace-api-values';

type ConvertedTotals = Omit<ReportCurrencyTotal, 'currency'>;
type ConvertedDailyTotal = Omit<ReportDailyTotal, 'currency'>;

export interface ChineseBankBand {
  eligible: true;
  currency: CurrencyCode;
  baseMinorUnits: number;
  lowerMinorUnits: number;
  upperMinorUnits: number;
  percentageBasisPoints: 150;
}

interface ReportFx {
  provider: 'frankfurter';
  complete: boolean;
  unavailableSourceCurrencies: CurrencyCode[];
  lockedDateCount: number;
  observedDateRange: { earliest: string | null; latest: string | null };
  chineseBankBand: ChineseBankBand | null;
}

interface ReportConversion {
  reportingCurrency: CurrencyCode | null;
  convertedTotals: ConvertedTotals | null;
  convertedDailyTotals: ConvertedDailyTotal[];
  fx: ReportFx;
}

export interface OverviewReport extends ReportAggregate, ReportConversion {
  ledgerId: string;
  asOf: string | null;
  timeBasis: string;
  timeZone: string | null;
}

const sourceOnlyReportFx: ReportFx = {
  provider: 'frankfurter',
  complete: true,
  unavailableSourceCurrencies: [],
  lockedDateCount: 0,
  observedDateRange: { earliest: null, latest: null },
  chineseBankBand: null,
};

function readArray<T>(value: unknown, decode: (entry: unknown) => T | null): T[] | null {
  if (!Array.isArray(value)) return null;
  const result: T[] = [];
  for (const entry of value) {
    const decoded = decode(entry);
    if (decoded === null) return null;
    result.push(decoded);
  }
  return result;
}

function readObjectArray<T>(value: unknown, decode: (entry: ApiRecord) => T | null) {
  return readArray(value, (entry) => isRecord(entry) ? decode(entry) : null);
}

function validReportDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00.000Z');
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

function hasIntegerFields<const Key extends string>(
  value: ApiRecord,
  keys: readonly Key[],
  validate = Number.isSafeInteger,
): value is ApiRecord & Record<Key, number> {
  return keys.every((key) => validate(value[key]));
}

function amounts(value: ApiRecord) {
  if (!hasIntegerFields(value, ['confirmedMinorUnits', 'provisionalMinorUnits'])) return null;
  return { confirmedMinorUnits: value.confirmedMinorUnits, provisionalMinorUnits: value.provisionalMinorUnits };
}

function counts(value: ApiRecord, validate?: typeof Number.isSafeInteger) {
  if (!hasIntegerFields(value, ['confirmedCount', 'provisionalCount'], validate)) return null;
  return { confirmedCount: value.confirmedCount, provisionalCount: value.provisionalCount };
}

function sourceSpending(value: ApiRecord) {
  const currency = mapRegisteredCurrency(value.currency);
  const spending = amounts(value);
  return currency && spending ? { ...spending, currency } : null;
}

function mapCurrencyTotal(value: ApiRecord): ReportCurrencyTotal | null {
  const spending = sourceSpending(value);
  const entryCounts = counts(value);
  return spending && entryCounts ? { ...spending, ...entryCounts } : null;
}

function mapDailyTotal(value: ApiRecord): ReportDailyTotal | null {
  const spending = sourceSpending(value);
  const date = stringOrNull(value.date);
  return spending && date !== null ? { date, ...spending } : null;
}

function mapConvertedTotals(value: unknown): ConvertedTotals | null {
  if (!isRecord(value)) return null;
  const spending = amounts(value);
  const entryCounts = counts(value, (count) => nonNegativeSafeInteger(count) !== null);
  if (!spending || !entryCounts) return null;
  return { ...spending, ...entryCounts };
}

function mapConvertedDay(value: ApiRecord): ConvertedDailyTotal | null {
  if (!validReportDate(value.date)) return null;
  const spending = amounts(value);
  return spending ? { date: value.date, ...spending } : null;
}

function nullableReportDate(value: unknown): value is string | null {
  return value === null || validReportDate(value);
}

function mapObservationRange(value: unknown): ReportFx['observedDateRange'] | null {
  if (!isRecord(value)) return null;
  const { earliest, latest } = value;
  return nullableReportDate(earliest) && nullableReportDate(latest) ? { earliest, latest } : null;
}

function mapChineseBankBand(value: unknown): ChineseBankBand | null {
  if (!isRecord(value) || value.eligible !== true) return null;
  if (value.percentageBasisPoints !== 150) return null;
  const currency = mapRegisteredCurrency(value.currency);
  if (!currency) return null;
  if (!hasIntegerFields(value, ['baseMinorUnits', 'lowerMinorUnits', 'upperMinorUnits'])) return null;
  const { baseMinorUnits, lowerMinorUnits, upperMinorUnits } = value;
  return { eligible: true, currency, baseMinorUnits, lowerMinorUnits, upperMinorUnits, percentageBasisPoints: 150 };
}

function mapRateCoverage(value: ApiRecord) {
  const unavailableSourceCurrencies = readArray(value.unavailableSourceCurrencies, mapRegisteredCurrency);
  const lockedDateCount = nonNegativeSafeInteger(value.lockedDateCount);
  if (!unavailableSourceCurrencies || lockedDateCount === null) return null;
  const observedDateRange = mapObservationRange(value.observedDateRange);
  if (!observedDateRange) return null;
  return { unavailableSourceCurrencies, lockedDateCount, observedDateRange };
}

function mapReportFx(value: unknown): ReportFx | null {
  if (!isRecord(value)) return null;
  const { provider, complete } = value;
  if (provider !== 'frankfurter' || typeof complete !== 'boolean') return null;
  const coverage = mapRateCoverage(value);
  if (!coverage) return null;
  const band = value.chineseBankBand;
  const chineseBankBand = band === null ? null : mapChineseBankBand(band);
  if (band !== null && chineseBankBand === null) return null;
  return { provider, complete, ...coverage, chineseBankBand };
}

function mapSourceOnlyConversion(report: ApiRecord, convertedDailyTotals: ConvertedDailyTotal[]): ReportConversion | null {
  if (report.convertedTotals != null || convertedDailyTotals.length > 0) return null;
  const fx = report.fx === undefined ? sourceOnlyReportFx : mapReportFx(report.fx);
  return fx ? { reportingCurrency: null, convertedTotals: null, convertedDailyTotals, fx } : null;
}

function mapConversion(report: ApiRecord): ReportConversion | null {
  const days = report.convertedDailyTotals;
  const convertedDailyTotals = days === undefined ? [] : readObjectArray(days, mapConvertedDay);
  if (!convertedDailyTotals) return null;
  if (report.reportingCurrency == null) return mapSourceOnlyConversion(report, convertedDailyTotals);
  const reportingCurrency = mapRegisteredCurrency(report.reportingCurrency);
  const convertedTotals = mapConvertedTotals(report.convertedTotals);
  if (!reportingCurrency || !convertedTotals) return null;
  const fx = mapReportFx(report.fx);
  return fx ? { reportingCurrency, convertedTotals, convertedDailyTotals, fx } : null;
}

function mapSourceCoverage(value: unknown): Record<string, number> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(Object.entries(value).flatMap(([source, count]) => {
    const safeCount = safeInteger(count);
    return safeCount === null ? [] : [[source, safeCount]];
  }));
}

function mapSourceTotals(report: ApiRecord) {
  const currencyTotals = readObjectArray(report.currencyTotals, mapCurrencyTotal);
  const dailyTotals = readObjectArray(report.dailyTotals, mapDailyTotal);
  if (!currencyTotals || !dailyTotals) return null;
  if (!hasIntegerFields(report, ['reviewCount', 'excludedCount'])) return null;
  return { currencyTotals, dailyTotals, reviewCount: report.reviewCount, excludedCount: report.excludedCount, sourceCoverage: mapSourceCoverage(report.sourceCoverage) };
}

export function mapApiReport(value: unknown): OverviewReport | null {
  if (!isRecord(value)) return null;
  const report = isRecord(value.report) ? value.report : value;
  const ledgerId = stringOrNull(report.ledgerId);
  if (!ledgerId) return null;
  const source = mapSourceTotals(report);
  const conversion = mapConversion(report);
  if (!source || !conversion) return null;
  return {
    ledgerId,
    asOf: stringOrNull(report.asOf),
    timeBasis: stringOrNull(report.timeBasis) ?? 'accounting_date',
    timeZone: stringOrNull(report.timeZone),
    from: stringOrNull(report.from),
    to: stringOrNull(report.to),
    includeProvisional: report.includeProvisional === true,
    ...source,
    ...conversion,
  };
}

export function reportRequestPath(window: ReportWindow, includeProvisional: boolean, timeZone: ReportingTimezone, reportingCurrency: CurrencyCode | null = null) {
  const params = new URLSearchParams({
    from: window.start,
    to: window.end,
    includeProvisional: String(includeProvisional),
    timeZone,
  });
  if (reportingCurrency !== null) params.set('reportingCurrency', reportingCurrency);
  return `/api/reports/summary?${params.toString()}`;
}

export function chartEvidencePath(selection: ChartSelection) {
  if (!validChartSelection(selection)) throw new RangeError('Invalid evidence selection.');
  const { from, to, timeZone, filters, lens, reportingCurrency } = selection;
  const params = new URLSearchParams({ from, to, timeZone, includeProvisional: String(lens === 'with_provisional'), evidence: 'true' });
  if (filters.currency !== null) params.set('currency', filters.currency);
  if (filters.category !== null) params.set('category', filters.category);
  if (reportingCurrency !== null) params.set('reportingCurrency', reportingCurrency);
  return `/api/reports/summary?${params}`;
}
