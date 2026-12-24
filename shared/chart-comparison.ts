import { canCompareReportScopes, shopKey, type ReportEvidenceRow } from './report-evidence';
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

type Rows = readonly ReportEvidenceRow[];
const samePayment = (row: ReportEvidenceRow) => JSON.stringify([shopKey(row.merchant), row.currency, row.sourceMinorUnits]);

function byPayment(rows: Rows) {
  const groups = new Map<string, ReportEvidenceRow[]>();
  for (const row of rows) {
    const key = samePayment(row), group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

const categoriesOf = (rows: Rows) => [...new Set(rows.map(row => row.category))];

/** Payments of one amount to one shop that only changed category between the periods. */
function movedPayments(current: Rows, previous: Rows) {
  const earlier = byPayment(previous);
  return [...byPayment(current)].flatMap(([key, rows]) => {
    const before = earlier.get(key) ?? [];
    const [from, ...older] = categoriesOf(before), [to, ...newer] = categoriesOf(rows);
    // Two categories within one period are a choice, not a move.
    if (older.length + newer.length || from === to) return [];
    return before.length ? [{ merchant: rows[0].merchant, from, to, ids: [...before, ...rows].map(row => row.id) }] : [];
  });
}
export type MovedPayment = ReturnType<typeof movedPayments>[number];

// A payment that was only filed elsewhere is no change in spending, so read it under its category of today.
function refiled(rows: Rows, moved: readonly MovedPayment[]) {
  const category = new Map(moved.flatMap(({ ids, to }) => ids.map(id => [id, to])));
  return rows.map(row => ({ ...row, category: category.get(row.id) ?? row.category }));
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

function breakdown(current: Rows, previous: Rows, dimension: Dimension) {
  const entries = new Map<string, Entry>();
  accumulate(entries, dimension, 'current', current);
  accumulate(entries, dimension, 'previous', previous);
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
  const rows = current.lanes[0].rows, earlier = previous.lanes[0].rows;
  const moved = movedPayments(rows, earlier);
  const categories = breakdown(rows, refiled(earlier, moved), 'category');
  const merchants = breakdown(rows, earlier, 'merchant');
  if (!categories || !merchants) return null;
  return {
    currency, deltaMinor, currentMinor: current.totalMinor, previousMinor: previous.totalMinor,
    currentScope: current.scope, previousScope: previous.scope, categories, merchants, moved, canExplain: deltaMinor !== 0,
  };
}
