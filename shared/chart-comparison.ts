import { canCompareReportScopes, type ReportEvidenceRow } from './report-evidence';
import { previousChartPeriod, type PeriodKey } from './spending-periods';
import type { ChartSeries } from './spending-series';

type Dimension = 'category' | 'merchant';
type Side = 'current' | 'previous';
type Entry = {
  name: string;
  currentMinor: bigint;
  previousMinor: bigint;
  currentIds: string[];
  previousIds: string[];
};

function accumulate(entries: Map<string, Entry>, dimension: Dimension, side: Side, rows: readonly ReportEvidenceRow[]) {
  for (const row of rows) {
    const name = row[dimension];
    const entry: Entry = entries.get(name) ?? { name, currentMinor: 0n, previousMinor: 0n, currentIds: [], previousIds: [] };
    entry[`${side}Minor`] += BigInt(row.convertedMinorUnits ?? row.spendingMinorUnits);
    entry[`${side}Ids`].push(row.id);
    entries.set(name, entry);
  }
}

function summarize(entry: Entry) {
  const currentMinor = Number(entry.currentMinor);
  const previousMinor = Number(entry.previousMinor);
  const deltaMinor = Number(entry.currentMinor - entry.previousMinor);
  return { ...entry, currentMinor, previousMinor, deltaMinor };
}

type Change = ReturnType<typeof summarize>;

function topChanges(rows: Change[]) {
  const ordered = rows.filter(row => row.deltaMinor !== 0).sort((a, b) =>
    Math.abs(b.deltaMinor) - Math.abs(a.deltaMinor) || (a.name < b.name ? -1 : 1));
  const changes = ordered.slice(0, 3);
  // Keep a genuine offset visible even when three larger changes share a sign.
  const offset = ordered.find(row => Math.sign(row.deltaMinor) !== Math.sign(ordered[0].deltaMinor));
  if (offset && !changes.includes(offset)) changes[2] = offset;
  return changes;
}

function breakdown(current: ChartSeries, previous: ChartSeries, dimension: Dimension) {
  const entries = new Map<string, Entry>();
  accumulate(entries, dimension, 'current', current.lanes[0].rows);
  accumulate(entries, dimension, 'previous', previous.lanes[0].rows);
  const rows = [...entries.values()].map(summarize);
  if (rows.some(row => ![row.currentMinor, row.previousMinor, row.deltaMinor].every(Number.isSafeInteger))) return null;
  const changes = topChanges(rows);
  const rest = rows.filter(row => !changes.includes(row));
  const remainderMinor = Number(rest.reduce((sum, row) => sum + BigInt(row.deltaMinor), 0n));
  if (!Number.isSafeInteger(remainderMinor)) return null;
  return {
    changes, remainderMinor, remainderCurrentIds: rest.flatMap(row => row.currentIds),
    remainderPreviousIds: rest.flatMap(row => row.previousIds),
  };
}

function comparable(current: ChartSeries, previous: ChartSeries, key: PeriodKey) {
  if (!canCompareReportScopes(current.scope, previous.scope)) return false;
  const window = previousChartPeriod(current.scope, key);
  if (!window || previous.scope.from !== window.from) return false;
  if (previous.scope.to !== window.to || !previous.lanes[0].rows.length) return false;
  if (current.lanes[0].currency !== previous.lanes[0].currency) return false;
  const ids = new Set(current.lanes[0].rows.map(row => row.id));
  return !previous.lanes[0].rows.some(row => ids.has(row.id));
}

function hasTotal(chart: ChartSeries | null): chart is ChartSeries & { readonly totalMinor: number } {
  return chart?.totalMinor != null;
}

export function compareCharts(current: ChartSeries | null, previous: ChartSeries | null, key: PeriodKey) {
  if (!hasTotal(current) || !hasTotal(previous)) return null;
  if (!comparable(current, previous, key)) return null;
  const currency = current.lanes[0].currency;
  const deltaMinor = current.totalMinor - previous.totalMinor;
  if (!Number.isSafeInteger(deltaMinor)) return null;
  const categories = breakdown(current, previous, 'category');
  const merchants = breakdown(current, previous, 'merchant');
  if (!categories || !merchants) return null;
  return {
    currency, deltaMinor, currentMinor: current.totalMinor, previousMinor: previous.totalMinor,
    currentScope: current.scope, previousScope: previous.scope, categories, merchants, canExplain: deltaMinor !== 0,
  };
}
