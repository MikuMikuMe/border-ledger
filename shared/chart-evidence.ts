import { getCurrencyMeta } from '../src/domain/currencies';
import { validDateRange } from '../src/domain/reporting';
import type { ReportEvidenceRow, ReportScope } from './report-evidence';

type ApiRecord = Record<string, unknown>;

export function isRecord(value: unknown): value is ApiRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

type BoundedScope = ReportScope & { readonly from: string; readonly to: string };
export type ChartSelection = Omit<BoundedScope, 'revision' | 'coverage'> & Partial<Pick<ReportScope, 'revision' | 'coverage'>>;

export function validChartSelection(selection: ChartSelection) {
  const units = [selection.reportingCurrency, selection.filters.currency];
  return validDateRange(selection.from, selection.to)
    && Boolean(selection.ownerId && selection.ledgerId)
    && units.every(code => code === null || getCurrencyMeta(code) !== null)
    && ['America/Toronto', 'Asia/Shanghai', 'UTC'].includes(selection.timeZone);
}

function matchesRevision(scope: ApiRecord, selection: ChartSelection) {
  return typeof scope.revision === 'string' && scope.revision.length > 0
    && (selection.revision === undefined || scope.revision === selection.revision)
    && (selection.coverage === undefined || scope.coverage === selection.coverage);
}

export function matchesSelection(scope: unknown, selection: ChartSelection): scope is BoundedScope {
  if (!isRecord(scope) || !isRecord(scope.filters)) return false;
  if (!Array.isArray(scope.accountIds) || scope.accountIds.length !== selection.accountIds.length) return false;
  const keys = ['ownerId', 'ledgerId', 'from', 'to', 'timeZone', 'timeBasis', 'lens', 'transferPolicy', 'reportingCurrency'] as const;
  const filters = scope.filters;
  return [
    keys.every(key => scope[key] === selection[key]),
    validChartSelection(selection),
    matchesRevision(scope, selection),
    filters.currency === selection.filters.currency,
    filters.category === selection.filters.category,
    scope.accountIds.every((id, i) => id === selection.accountIds[i]),
  ].every(Boolean);
}

function signedAmount(row: ApiRecord) {
  if (typeof row.sourceMinorUnits !== 'number' || !Number.isSafeInteger(row.sourceMinorUnits)) return false;
  const sign = row.kind === 'refund' ? -1 : 1;
  return row.spendingMinorUnits === sign * Math.abs(row.sourceMinorUnits)
    && (row.convertedMinorUnits === null || (typeof row.convertedMinorUnits === 'number'
      && Number.isSafeInteger(row.convertedMinorUnits) && sign * row.convertedMinorUnits >= 0));
}

function matchesCurrency(row: ApiRecord, target: string | null) {
  if (typeof row.currency !== 'string' || !getCurrencyMeta(row.currency)) return false;
  if (target === null) return row.reason === 'original' && row.convertedMinorUnits === null;
  if (row.currency === target) return row.reason === 'identity' && row.spendingMinorUnits === row.convertedMinorUnits;
  if (row.convertedMinorUnits === null) return ['snapshot_unavailable', 'rate_unavailable'].some(reason => reason === row.reason);
  return row.reason === 'converted';
}

function matchesFilters(row: ApiRecord, {filters, lens}: BoundedScope) {
  if (filters.category !== null && filters.category !== row.category) return false;
  if (filters.currency !== null && filters.currency !== row.currency) return false;
  return row.status === 'confirmed' || (lens === 'with_provisional' && row.status === 'provisional');
}

const rowFields = new Set<string>([
  'id', 'accountId', 'revision', 'annotationRevision', 'date', 'source', 'merchant', 'category', 'kind', 'status',
  'currency', 'sourceMinorUnits', 'spendingMinorUnits', 'convertedMinorUnits', 'requestedDate', 'effectiveDate',
  'snapshotDigest', 'reason',
] satisfies (keyof ReportEvidenceRow)[]);

function matchesMetadata(row: ApiRecord) {
  const fields = ['id', 'source', 'merchant', 'category', 'requestedDate'];
  const versions = [row.revision, row.annotationRevision];
  return fields.every(key => typeof row[key] === 'string') && Boolean(row.id)
    && [row.effectiveDate, row.snapshotDigest].every(value => value === null || typeof value === 'string')
    && versions.every(value => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0);
}

function matchesRow(row: unknown, scope: BoundedScope, accounts: ReadonlySet<string>): row is ReportEvidenceRow {
  if (!isRecord(row) || typeof row.date !== 'string') return false;
  if (typeof row.accountId !== 'string' || !accounts.has(row.accountId)) return false;
  if (row.date < scope.from || row.date > scope.to) return false;
  return [
    Object.keys(row).every(key => rowFields.has(key)),
    validDateRange(row.date, row.date), matchesMetadata(row), matchesFilters(row, scope),
    ['expense', 'fee', 'refund'].some(kind => kind === row.kind),
    signedAmount(row), matchesCurrency(row, scope.reportingCurrency),
  ].every(Boolean);
}

function totals() {
  return { confirmedCount: 0, provisionalCount: 0, confirmedMinorUnits: 0n, provisionalMinorUnits: 0n };
}

type Totals = ReturnType<typeof totals>;

function add(total: Totals, status: ReportEvidenceRow['status'], amount: number) {
  total[`${status}Count`]++;
  total[`${status}MinorUnits`] += BigInt(amount);
}

function matchesTotals(actual: unknown, expected: Totals) {
  if (!isRecord(actual)) return false;
  return (['confirmed', 'provisional'] as const).every(status => {
    const amount = actual[`${status}MinorUnits`];
    return actual[`${status}Count`] === expected[`${status}Count`]
      && typeof amount === 'number' && Number.isSafeInteger(amount) && BigInt(amount) === expected[`${status}MinorUnits`];
  });
}

function matchesSourceTotals(values: unknown, byCurrency: Map<string, Totals>) {
  if (!Array.isArray(values)) return false;
  const seen = new Set<string>();
  for (const item of values) {
    if (!isRecord(item) || typeof item.currency !== 'string') return false;
    if (seen.has(item.currency) || !matchesTotals(item, byCurrency.get(item.currency) ?? totals())) return false;
    seen.add(item.currency);
  }
  return [...byCurrency.keys()].every(currency => seen.has(currency));
}

function matchesReport(report: ApiRecord, scope: BoundedScope) {
  return report.ledgerId === scope.ledgerId && report.timeZone === scope.timeZone && report.timeBasis === scope.timeBasis
    && report.from === scope.from && report.to === scope.to && report.reportingCurrency === scope.reportingCurrency
    && report.includeProvisional === (scope.lens === 'with_provisional');
}

function matchesCoverage(scope: BoundedScope, converted: Totals, count: number) {
  if (scope.reportingCurrency === null) return scope.coverage === 'original';
  const covered = converted.confirmedCount + converted.provisionalCount;
  if (covered === count) return scope.coverage === 'complete';
  return scope.coverage === (covered ? 'partial' : 'unavailable');
}

function readRows(input: readonly unknown[], scope: BoundedScope) {
  const accounts = new Set(scope.accountIds);
  const seen = new Set<string>();
  const rows: ReportEvidenceRow[] = [];
  const sources = new Map<string, Totals>();
  const converted = totals();
  for (const row of input) {
    if (!matchesRow(row, scope, accounts) || seen.has(row.id)) return null;
    seen.add(row.id);
    const source = sources.get(row.currency) ?? totals();
    add(source, row.status, row.spendingMinorUnits);
    sources.set(row.currency, source);
    if (row.convertedMinorUnits !== null) add(converted, row.status, row.convertedMinorUnits);
    rows.push(Object.freeze({ ...row }));
  }
  return { rows, converted, sources };
}

function reconciles(report: ApiRecord, scope: BoundedScope, data: NonNullable<ReturnType<typeof readRows>>) {
  if (!matchesSourceTotals(report.currencyTotals, data.sources)) return false;
  if (!matchesCoverage(scope, data.converted, data.rows.length)) return false;
  return scope.reportingCurrency === null || matchesTotals(report.convertedTotals, data.converted);
}

// A truncated evidence response must not turn dropped payments into empty days.
export function chartEvidence(report: unknown, selection: ChartSelection) {
  if (!isRecord(report) || !matchesSelection(report.scope, selection)) return null;
  const scope = report.scope;
  if (!matchesReport(report, scope) || !Array.isArray(report.rows)) return null;
  const data = readRows(report.rows, scope);
  if (!data || !reconciles(report, scope, data)) return null;
  const {rows} = data;
  const { ownerId, ledgerId, accountIds, from, to, timeZone, timeBasis, lens, transferPolicy, reportingCurrency, coverage, revision } = scope;
  const { currency, category } = scope.filters;
  const snapshot = Object.freeze({
    ownerId, ledgerId, accountIds: Object.freeze([...accountIds]), from, to, timeZone, timeBasis, lens, transferPolicy,
    reportingCurrency, coverage, revision, filters: Object.freeze({ currency, category }),
  });
  return { scope: snapshot, rows: Object.freeze(rows.sort((a, b) => a.date.localeCompare(b.date))) };
}
