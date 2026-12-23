import { validDateRange } from '../src/domain/reporting';
import { chartEvidence, matchesSelection, validChartSelection, type ChartSelection } from './chart-evidence';
import type { ReportEvidenceRow } from './report-evidence';
import { chartBuckets } from './spending-periods';

export type ChartSeries = NonNullable<ReturnType<typeof chartSeries>>;

function hasSnapshot({effectiveDate, requestedDate, snapshotDigest}: ReportEvidenceRow) {
  return effectiveDate && validDateRange(effectiveDate, requestedDate)
    && snapshotDigest && /^[a-f0-9]{64}$/.test(snapshotDigest);
}

export function evidenceAmount(row: ReportEvidenceRow) {
  if (row.reason === 'original') return row.spendingMinorUnits;
  if (row.reason === 'converted' && !hasSnapshot(row)) return null;
  return row.convertedMinorUnits;
}

function minor(value: bigint) {
  const result = Number(value);
  return Number.isSafeInteger(result) ? result : null;
}

function prefixSums(rows: readonly ReportEvidenceRow[]) {
  const sums = [0n];
  const gaps = [0];
  for (const row of rows) {
    const value = evidenceAmount(row);
    sums.push(sums[sums.length - 1] + BigInt(value ?? 0));
    gaps.push(gaps[gaps.length - 1] + Number(value === null));
  }
  const missing = gaps[rows.length];
  const coveredMinor = missing > 0 && missing === rows.length ? null : minor(sums[rows.length]);
  return { sums, gaps, coveredMinor, totalMinor: missing ? null : coveredMinor };
}

function boundary(rows: readonly ReportEvidenceRow[], date: string, inclusive: boolean) {
  let left = 0;
  let right = rows.length;
  while (left < right) {
    const mid = Math.floor((left + right) / 2);
    const before = inclusive ? rows[mid].date <= date : rows[mid].date < date;
    if (before) left = mid + 1;
    else right = mid;
  }
  return left;
}

type Evidence = NonNullable<ReturnType<typeof chartEvidence>>;

function chartPoint(rows: Evidence['rows'], {sums, gaps}: ReturnType<typeof prefixSums>, date: string, end: string) {
  const first = boundary(rows, date, false);
  const next = boundary(rows, end, true);
  return {
    date, end, rows: rows.slice(first, next),
    amountMinor: gaps[next] === gaps[first] ? minor(sums[next] - sums[first]) : null,
    throughMinor: gaps[next] === 0 ? minor(sums[next]) : null,
  };
}

function chartLane({scope, rows}: Evidence, currency: string) {
  const totals = prefixSums(rows);
  const { coveredMinor, totalMinor } = totals;
  function range(date: string, end: string) {
    if (date < scope.from || end > scope.to) return null;
    if (!validDateRange(date, end)) return null;
    return chartPoint(rows, totals, date, end);
  }
  const select = (date: string) => range(date, date);
  const points = chartBuckets(scope).map(({ date, end }) => chartPoint(rows, totals, date, end));
  return { currency, rows, points, select, range, coveredMinor, totalMinor };
}

function laneCurrencies(rows: Evidence['rows'], unit: string | null) {
  return unit ? [unit] : [...new Set(rows.map(row => row.currency))].sort();
}

export function chartSeries(payload: unknown, selection: ChartSelection) {
  const evidence = chartEvidence(payload, selection);
  if (!evidence) return null;
  const {scope, rows} = evidence;
  const unit = scope.reportingCurrency ?? scope.filters.currency;
  const lanes = laneCurrencies(rows, unit).map(currency => chartLane({
    scope, rows: unit ? rows : rows.filter(row => row.currency === currency),
  }, currency));
  return { scope, lanes, totalMinor: lanes.length === 1 ? lanes[0].totalMinor : null };
}

export async function readSelectedChart(selection: ChartSelection, read: (pinned: ChartSelection) => Promise<unknown>) {
  if (!validChartSelection(selection)) return null;
  const pinned = {
    ...selection, accountIds: [...selection.accountIds], filters: { ...selection.filters },
  };
  const chart = chartSeries(await read(pinned), pinned);
  return chart && matchesSelection(chart.scope, selection) ? chart : null;
}

/** The currency shown first when totals are not converted. */
export function originalLane(chart:ChartSeries){
  if(chart.scope.reportingCurrency||chart.scope.filters.currency)return;
  if(chart.lanes.some(lane=>lane.currency==='CAD'))return 'CAD';
  return chart.lanes[0]?.currency;
}
