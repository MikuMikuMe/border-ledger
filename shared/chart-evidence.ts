import { getCurrencyMeta } from '../src/domain/currencies';
import { validDateRange } from '../src/domain/reporting';
import type { ReportEvidenceRow, ReportScope } from './report-evidence';
import { matches } from './pulse-operations';

type ApiRecord = Record<string, unknown>;

export function isRecord(value: unknown): value is ApiRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

type BoundedScope = ReportScope & { readonly from: string; readonly to: string };
export type ChartSelection = Omit<BoundedScope, 'revision' | 'coverage'> & Partial<Pick<ReportScope, 'revision' | 'coverage'>>;

export function isAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

function isRevision(value: unknown) {
  return isAmount(value) && value >= 0;
}

function validCurrency(code: string | null) {
  return code === null || getCurrencyMeta(code) !== null;
}

export function validChartSelection(selection: ChartSelection) {
  const units = [selection.reportingCurrency, selection.filters.currency];
  return validDateRange(selection.from, selection.to)
    && [selection.ownerId, selection.ledgerId].every(Boolean)
    && units.every(validCurrency)
    && ['America/Toronto', 'Asia/Shanghai', 'UTC'].includes(selection.timeZone);
}

function matchesRevision(scope: ApiRecord, selection: ChartSelection) {
  if (typeof scope.revision !== 'string' || !scope.revision.length) return false;
  return (['revision', 'coverage'] as const).every(key => selection[key] === undefined || scope[key] === selection[key]);
}

function matchesAccounts(ids: unknown, expected: readonly string[]) {
  return Array.isArray(ids) && ids.length === expected.length && ids.every((id, i) => id === expected[i]);
}

export function matchesSelection(scope: unknown, selection: ChartSelection): scope is BoundedScope {
  if (!isRecord(scope) || !isRecord(scope.filters)) return false;
  const keys = ['ownerId', 'ledgerId', 'from', 'to', 'timeZone', 'timeBasis', 'lens', 'transferPolicy', 'reportingCurrency'] as const;
  const filters = scope.filters;
  return [
    keys.every(key => scope[key] === selection[key]),
    validChartSelection(selection),
    matchesRevision(scope, selection),
    filters.currency === selection.filters.currency,
    filters.category === selection.filters.category,
    matchesAccounts(scope.accountIds, selection.accountIds),
  ].every(Boolean);
}

function signedAmount(row: ApiRecord) {
  if (!isAmount(row.sourceMinorUnits)) return false;
  const sign = row.kind === 'refund' ? -1 : 1;
  return row.spendingMinorUnits === sign * Math.abs(row.sourceMinorUnits)
    && (row.convertedMinorUnits === null || (isAmount(row.convertedMinorUnits) && sign * row.convertedMinorUnits >= 0));
}

function matchesCurrency(row: ApiRecord, target: string | null) {
  if (typeof row.currency !== 'string' || !getCurrencyMeta(row.currency)) return false;
  if (target === null) return row.reason === 'original' && row.convertedMinorUnits === null;
  if (row.currency === target) return row.reason === 'identity' && row.spendingMinorUnits === row.convertedMinorUnits;
  if (row.convertedMinorUnits === null) return ['snapshot_unavailable', 'rate_unavailable'].some(reason => reason === row.reason);
  return row.reason === 'converted';
}

function matchesFilters(row: ApiRecord, {filters, lens}: BoundedScope) {
  const keys = ['category', 'currency'] as const;
  if (!keys.every(key => filters[key] === null || filters[key] === row[key])) return false;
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
    && versions.every(isRevision);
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
      && isAmount(amount) && BigInt(amount) === expected[`${status}MinorUnits`];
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
  const {ledgerId, timeZone, timeBasis, from, to, reportingCurrency, lens} = scope;
  return matches(report, {ledgerId, timeZone, timeBasis, from, to, reportingCurrency, includeProvisional: lens === 'with_provisional'});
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

function snapshot(scope: BoundedScope) {
  const { ownerId, ledgerId, accountIds, from, to, timeZone, timeBasis, lens, transferPolicy, reportingCurrency, coverage, revision } = scope;
  const { currency, category } = scope.filters;
  return Object.freeze({
    ownerId, ledgerId, accountIds: Object.freeze([...accountIds]), from, to, timeZone, timeBasis, lens, transferPolicy,
    reportingCurrency, coverage, revision, filters: Object.freeze({ currency, category }),
  });
}

// A truncated evidence response must not turn dropped payments into empty days.
export function chartEvidence(report: unknown, selection: ChartSelection) {
  if (!isRecord(report) || !matchesSelection(report.scope, selection)) return null;
  const scope = report.scope;
  if (!matchesReport(report, scope) || !Array.isArray(report.rows)) return null;
  const data = readRows(report.rows, scope);
  if (!data || !reconciles(report, scope, data)) return null;
  const {rows} = data;
  return { scope: snapshot(scope), rows: Object.freeze(rows.sort((a, b) => a.date.localeCompare(b.date))) };
}
