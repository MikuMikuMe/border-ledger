import { translatorFor, type Locale } from '../shared/i18n';
import type { ChartRange } from './components/ChartRangePicker';
import { getCurrencyMeta, type CurrencyCode } from './domain/currencies';
import { reportConversionState } from './domain/reporting';
import type { ReportWindow } from './domain/types';
import { chartEvidencePath, type OverviewReport } from './workspace-report';
import { readSelectedChart } from '../shared/spending-series';
import type { ChartSelection } from '../shared/chart-evidence';

export type CurrencyTotals = Record<string, number>;

interface ChartEntry {
  day: string;
  totals: CurrencyTotals;
}

export function orderedCurrencies(currencies: Iterable<string>, preferredCurrency: CurrencyCode | null = null) {
  const ordered = [...new Set(currencies)]
    .filter((currency) => getCurrencyMeta(currency) !== null)
    .sort((left, right) => {
      const priority = (currency: string) => currency === 'CAD' ? 0 : currency === 'CNY' ? 1 : 2;
      return priority(left) - priority(right) || left.localeCompare(right);
    });
  if (!preferredCurrency || !ordered.includes(preferredCurrency)) return ordered;
  return [preferredCurrency, ...ordered.filter((currency) => currency !== preferredCurrency)];
}

function sumChartEntries(entries: ChartEntry[]) {
  return entries.reduce<CurrencyTotals>((totals, { totals: entry }) => {
    for (const [currency, amount] of Object.entries(entry)) totals[currency] = (totals[currency] ?? 0) + amount;
    return totals;
  }, {});
}

function spendingAmount(entry: Pick<OverviewReport['dailyTotals'][number], 'confirmedMinorUnits' | 'provisionalMinorUnits'>, includeProvisional: boolean) {
  return entry.confirmedMinorUnits + (includeProvisional ? entry.provisionalMinorUnits : 0);
}

export function reportTotals(report: OverviewReport, includeProvisional: boolean) {
  return report.currencyTotals.reduce<CurrencyTotals>((totals, entry) => {
    totals[entry.currency] = spendingAmount(entry, includeProvisional);
    return totals;
  }, {});
}

export function convertedReportTotal(report: OverviewReport, includeProvisional: boolean) {
  if (!report.reportingCurrency || !report.convertedTotals) return null;
  if (reportConversionState(report, includeProvisional) === 'unavailable') return null;
  const amount = spendingAmount(report.convertedTotals, includeProvisional);
  return Number.isSafeInteger(amount) ? amount : null;
}

export function chartCurrenciesForReport(report: OverviewReport, preferredCurrency: CurrencyCode | null = null) {
  if (report.reportingCurrency) return [report.reportingCurrency];
  return orderedCurrencies([
    ...report.currencyTotals.map((entry) => entry.currency),
    ...report.dailyTotals.map((entry) => entry.currency),
  ], preferredCurrency);
}

function chartDay(date: string, window: ReportWindow) { return window.key === 'custom' ? date : date.slice(8); }

function reportDays(report: OverviewReport) {
  const currency = report.reportingCurrency;
  if (!currency) return report.dailyTotals;
  return report.convertedDailyTotals.map((entry) => ({ ...entry, currency }));
}

function chartDays(report: OverviewReport, includeProvisional: boolean, selectedWindow: ReportWindow): ChartEntry[] {
  const daily = new Map<string, CurrencyTotals>();
  for (const entry of reportDays(report)) {
    if (entry.date < selectedWindow.start || entry.date > selectedWindow.end) continue;
    const totals = daily.get(entry.date) ?? {};
    const amount = spendingAmount(entry, includeProvisional);
    // The chart shows magnitude and direction separately, and exposes the signed amount in its table.
    totals[entry.currency] = (totals[entry.currency] ?? 0) + amount;
    daily.set(entry.date, totals);
  }
  const dates = [...daily.keys()].sort();
  return dates.map((day) => ({ day, totals: daily.get(day) ?? {} }));
}

export function chartDataForRange(range: ChartRange, report: OverviewReport, includeProvisional: boolean, selectedWindow: ReportWindow): ChartEntry[] {
  const days = chartDays(report, includeProvisional, selectedWindow);
  if (range === 'daily') {
    const entries = days.length > 0 ? days : [{ day: selectedWindow.end, totals: {} }];
    return entries.slice(-12).map((entry) => ({ ...entry, day: chartDay(entry.day, selectedWindow) }));
  }
  if (range === 'weekly') {
    const split = Math.max(1, Math.ceil(days.length / 2));
    return [
      { day: 'W1', totals: sumChartEntries(days.slice(0, split)) },
      { day: 'W2', totals: sumChartEntries(days.slice(split)) },
    ];
  }
  return [{ day: selectedWindow.end.slice(0, 7).replace('-', ' '), totals: sumChartEntries(days) }];
}

function chartDate(value: string, locale: string, options: Intl.DateTimeFormatOptions) {
  const date = new Date(`${value}T12:00:00Z`);
  // A bank row with a missing or odd date shows as it is; it must not stop the chart drawing.
  if (Number.isNaN(date.valueOf())) return value;
  return new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...options }).format(date);
}

export function chartEntryLabel(day: string, range: ChartRange, language: Locale) {
  const t = translatorFor('web', language);
  if (range === 'weekly') return t('W{week}', { week: day.slice(1) });
  if (range === 'monthly') return chartDate(day.replace(' ', '-') + '-01', language, { year: 'numeric', month: 'short' });
  return day.length === 10 ? chartDate(day, language, { month: 'numeric', day: 'numeric' }) : day;
}

export function chartPeriodLabel(range: ChartRange, selectedWindow: ReportWindow, language: Locale = 'en') {
  const t = translatorFor('web', language);
  if (selectedWindow.key === 'custom') return t('Custom range').toLocaleUpperCase(language);
  const month = chartDate(selectedWindow.end, language, { month: 'short' }).toLocaleUpperCase(language);
  if (range === 'weekly') return t('W1 — W2 {month}', { month });
  if (range === 'monthly') return chartDate(selectedWindow.end, language, { month: 'short', year: 'numeric' }).toLocaleUpperCase(language);
  return [selectedWindow.start, selectedWindow.end].map(day => chartDate(day, language, { month: 'numeric', day: 'numeric' })).join(' · ');
}

export function readWebChart(read: (path: string) => Promise<unknown>, selection: ChartSelection) {
  return readSelectedChart(selection, pinned => read(chartEvidencePath(pinned)));
}

export { chartSeries as webChart } from '../shared/spending-series';
export { previousChartPeriod } from '../shared/spending-periods';
export { compareCharts } from '../shared/chart-comparison';
