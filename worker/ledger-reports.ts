import { analysisInputError } from './ai-input-error';
import type { LedgerContext } from './tenant-context';
import type { D1Database } from './db-types';
import { getCurrencyMeta } from '../src/domain/currencies';
import { manualMatchPredicate } from './manual-match-predicate';
import { convertReportRows, originalEvidence, safeInteger, type ConversionRow, type SummaryRow as ConversionAmount } from './ledger-report-conversion';
import { assertFinancialAuthority, immutableFinancialContext } from './financial-authority';
import { hashBytes } from './mobile-auth';
import { merchantKey, readMerchantAliases } from './merchant-aliases';
import { reportConversionState } from '../src/domain/reporting';
import type { ReportScope, ReportEvidenceRow } from '../shared/report-evidence';

export { computeFxSnapshotDigest, FxSnapshotIntegrityError, warmFxSnapshot } from './ledger-report-snapshots';

export interface LedgerReportQuery {
  from?: string | null;
  to?: string | null;
  currency?: string | null;
  reportingCurrency?: string | null;
  category?: string | null;
  includeProvisional?: boolean;
  timeZone?: string;
}

export interface LedgerReportDependencies {
  fetcher?: typeof fetch;
  now?: () => Date;
}

export interface LedgerReportCurrencyTotal {
  currency: string;
  confirmedMinorUnits: number;
  provisionalMinorUnits: number;
  confirmedCount: number;
  provisionalCount: number;
}

export interface LedgerReportDailyTotal {
  date: string;
  currency: string;
  confirmedMinorUnits: number;
  provisionalMinorUnits: number;
}

export interface LedgerReportConvertedTotals {
  confirmedMinorUnits: number;
  provisionalMinorUnits: number;
  confirmedCount: number;
  provisionalCount: number;
}

export interface LedgerReportConvertedDailyTotal {
  date: string;
  confirmedMinorUnits: number;
  provisionalMinorUnits: number;
}

export interface LedgerReportChineseBankBand {
  eligible: true;
  currency: string;
  baseMinorUnits: number;
  lowerMinorUnits: number;
  upperMinorUnits: number;
  percentageBasisPoints: 150;
}

export interface LedgerReportFx {
  provider: 'frankfurter';
  complete: boolean;
  unavailableSourceCurrencies: string[];
  lockedDateCount: number;
  observedDateRange: { earliest: string | null; latest: string | null };
  chineseBankBand: LedgerReportChineseBankBand | null;
}

export interface LedgerReport extends LedgerReportSummary {
  readonly scope: ReportScope;
  readonly rows: readonly ReportEvidenceRow[];
}

export interface LedgerReportSummary {
  ledgerId: string;
  asOf: string;
  timeBasis: 'accounting_date';
  timeZone: string;
  from: string | null;
  to: string | null;
  includeProvisional: boolean;
  currencyTotals: LedgerReportCurrencyTotal[];
  dailyTotals: LedgerReportDailyTotal[];
  reportingCurrency: string | null;
  convertedTotals: LedgerReportConvertedTotals | null;
  convertedDailyTotals: LedgerReportConvertedDailyTotal[];
  fx: LedgerReportFx;
  reviewCount: number;
  excludedCount: number;
  sourceCoverage: Record<string, number>;
}

interface SummaryRow {
  date: string | null;
  source: null;
  currency: string;
  confirmed_minor_units: number | null;
  provisional_minor_units: number | null;
  confirmed_count: number;
  provisional_count: number;
}

interface SourceRow {
  source: string;
  count: number;
  review_count: number;
  excluded_count: number;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_TIMEZONES = new Set(['America/Toronto', 'Asia/Shanghai', 'UTC']);

/** Keep report reads aligned with the canonical activity query. */
export function notSupersededAlertTransactionPredicate(alias = 't') {
  // A confirmation rebinds alert_projections.transaction_id to the statement
  // transaction. The source record's event_id remains the immutable link to
  // the preserved alert transaction; retain the direct lookup for legacy rows
  // that predate transaction_source_records.
  return `NOT EXISTS (SELECT 1 FROM manual_transaction_matches manual_match JOIN effective_transactions bank_match ON bank_match.id=manual_match.bank_id
    WHERE manual_match.ledger_id=${alias}.ledger_id AND manual_match.manual_id=${alias}.id AND manual_match.decision='confirmed' AND ${manualMatchPredicate(alias, 'bank_match')}) AND NOT (${alias}.source = 'alert' AND (
    EXISTS (
      SELECT 1
      FROM transaction_source_records alert_source
      JOIN alert_projections superseded_alert
        ON superseded_alert.ledger_id = alert_source.ledger_id
        AND superseded_alert.event_id = alert_source.event_id
      WHERE alert_source.ledger_id = ${alias}.ledger_id
        AND alert_source.source_kind = 'alert'
        AND alert_source.transaction_id = ${alias}.id
        AND superseded_alert.state = 'superseded'
    )
    OR EXISTS (
      SELECT 1 FROM alert_projections superseded_alert
      WHERE superseded_alert.ledger_id = ${alias}.ledger_id AND superseded_alert.transaction_id = ${alias}.id AND superseded_alert.state = 'superseded'
    )
  ))`;
}

function isCalendarDate(value: string) {
  if (!DATE_RE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

function validReportCategory(value:string) { return Boolean(value.trim()) && value.length<=120 && !/[\u0000-\u001f\u007f]/.test(value); }
function validateCategory(value:string|null) {
  if(value===null)return null;
  if(!validReportCategory(value))throw new RangeError('The report category is not valid.');
  return value;
}

function validDateBoundary(value: LedgerReport['from']) {
  return !value || isCalendarDate(value);
}

function validateDateRange({ from, to }: Pick<LedgerReport, 'from' | 'to'>) {
  const dateError = 'The report date range is not valid.';
  if (!validDateBoundary(from) || !validDateBoundary(to)) throw new RangeError(dateError);
  if (to && (from ?? '') > to) throw new RangeError(dateError);
}

function validateCurrency(value: LedgerReportQuery['currency'], message: string) {
  if (value == null) return null;
  if (getCurrencyMeta(value) === null) throw new RangeError(message);
  return value;
}

function validateQuery(input: LedgerReportQuery) {
  const from = input.from ?? null;
  const to = input.to ?? null;
  validateDateRange({ from, to });
  const currency = validateCurrency(input.currency, 'The report currency is not valid.');
  const reportingCurrency = validateCurrency(input.reportingCurrency, 'The reporting currency is not valid.');
  const category=validateCategory(input.category??null);
  const timeZone = input.timeZone ?? 'America/Toronto';
  if (!VALID_TIMEZONES.has(timeZone)) throw new RangeError('The report timezone is not supported.');
  return { from, to, currency, reportingCurrency, category, timeZone, includeProvisional: input.includeProvisional === true };
}

function whereFor(context: LedgerContext, query: ReturnType<typeof validateQuery>) {
  const clauses: string[] = ['t.ledger_id = ?', notSupersededAlertTransactionPredicate('t')];
  const bindings: unknown[] = [context.ledgerId];
  if (query.from) {
    clauses.push('t.date >= ?');
    bindings.push(query.from);
  }
  if (query.to) {
    clauses.push('t.date <= ?');
    bindings.push(query.to);
  }
  if (query.currency) {
    clauses.push('t.currency = ?');
    bindings.push(query.currency);
  }
  if(query.category) {
    clauses.push('t.category = ?');
    bindings.push(query.category);
  }
  return { where: clauses.join(' AND '), bindings };
}

function emptyFx(): LedgerReportFx {
  return {
    provider: 'frankfurter',
    complete: true,
    unavailableSourceCurrencies: [],
    lockedDateCount: 0,
    observedDateRange: { earliest: null, latest: null },
    chineseBankBand: null,
  };
}

type ReportQuery = ReturnType<typeof validateQuery>;

function selectionFor(context: LedgerContext, query: ReportQuery) {
  const spending = "t.kind IN ('expense', 'refund', 'fee')";
  const confirmed = `t.status = 'confirmed' AND ${spending}`;
  const provisional = query.includeProvisional ? `t.status = 'provisional' AND ${spending}` : '0';
  return { ...whereFor(context, query), confirmed, provisional, countedSpending: `(${confirmed} OR ${provisional})` };
}

function reportRows(db: D1Database, selection: ReturnType<typeof selectionFor>, details: boolean) {
  const projection = details ? `t.id, t.account_id AS accountId, t.category, t.merchant,
      t.override_revision AS revision, COALESCE((SELECT MAX(r.revision) FROM annotation_revisions r
        WHERE r.ledger_id=t.ledger_id AND r.transaction_id=t.id), t.override_annotation_revision) AS annotationRevision,` : '';
  return db.prepare(`SELECT ${projection} ${selection.countedSpending} AS counted,
      t.date, COALESCE(t.fx_lock_date, t.date) AS lock_date, t.amount_minor AS sourceMinorUnits, t.currency, t.kind, t.status, t.source,
      COALESCE(a.institution, '') AS institution
    FROM effective_transactions t
    LEFT JOIN accounts a ON a.id = t.account_id AND a.ledger_id = t.ledger_id
    WHERE ${selection.where}
    ORDER BY t.date, t.id`).bind(...selection.bindings);
}

type Selected<T> = ({ counted: 1 } & T) | { counted: 0 };

async function readInputs(db: D1Database, context: LedgerContext, selection: ReturnType<typeof selectionFor>) {
  const accounts = await db.prepare('SELECT id FROM accounts WHERE ledger_id = ? ORDER BY id')
    .bind(context.ledgerId).all<{ id: string }>();
  const rows = await reportRows(db, selection, true).all<Selected<ConversionRow>>();
  return { accountIds: Object.freeze(accounts.results.map(account => account.id)), rows: rows.results };
}

export class ReportChangedError extends Error {
  constructor() {
    super('The report changed. Refresh and retry.');
    this.name = 'ReportChangedError';
  }
}

function assertStable(original: unknown, current: unknown) {
  if (JSON.stringify(current) !== JSON.stringify(original)) throw new ReportChangedError();
}

async function reportScope(context: LedgerContext, query: ReportQuery, accountIds: readonly string[], report: Omit<LedgerReport, 'scope'>): Promise<ReportScope> {
  const { asOf, ...facts } = report;
  const filters = Object.freeze({ currency: query.currency, category: query.category });
  const revision = await hashBytes(new TextEncoder().encode(JSON.stringify([context.userId, accountIds, filters, facts])));
  return Object.freeze({
    ownerId: context.userId, ledgerId: context.ledgerId, accountIds, filters, revision,
    from: query.from, to: query.to, timeZone: query.timeZone, timeBasis: report.timeBasis,
    lens: query.includeProvisional ? 'with_provisional' : 'confirmed', transferPolicy: 'exclude',
    reportingCurrency: query.reportingCurrency, coverage: reportConversionState(report, query.includeProvisional) ?? 'original',
  });
}

export async function readLedgerReport(
  db: D1Database,
  authority: LedgerContext,
  input: LedgerReportQuery = {},
  dependencies: LedgerReportDependencies = {},
): Promise<LedgerReport> {
  const query = validateQuery(input);
  const context = immutableFinancialContext(authority);
  await assertFinancialAuthority(db, context, 'ledger:read');
  const selection = selectionFor(context, query);
  const inputs = await readInputs(db, context, selection);
  const groups = await readMerchantAliases(db, context);
  const rows = inputs.rows.filter(row => row.counted === 1)
    .map(({ counted, ...row }) => ({ ...row, merchant: groups.get(merchantKey(row.merchant)) ?? row.merchant }));
  const source = await readSourceReport(db, context, query, selection);
  const converted = query.reportingCurrency
    ? await convertReportRows(db, rows, query.reportingCurrency, dependencies)
    : { rows: Object.freeze(rows.map(originalEvidence)) };
  const report = { ...source, ...converted, asOf: (dependencies.now?.() ?? new Date()).toISOString() };
  const scope = await reportScope(context, query, inputs.accountIds, report);
  // An edit, link or account switch can race a dated provider lookup.
  const current = await readInputs(db, context, selection);
  await assertFinancialAuthority(db, context, 'ledger:read');
  assertStable(inputs, current);
  return { ...report, scope };
}

function wantsEvidence(input: { evidence?: string[] }) {
  return input.evidence?.length === 1 && input.evidence[0] === 'true';
}

function requireEvidenceRange(input: LedgerReportQuery) {
  if (!input.from || !input.to) throw analysisInputError('Report evidence requires a date range.');
}

async function applyConvertedSummary(
  db: D1Database,
  report: LedgerReportSummary,
  results: Selected<ConversionAmount>[],
  statement: ReturnType<typeof reportRows>,
  reportingCurrency: string,
  dependencies: LedgerReportDependencies,
) {
  const selected = results.filter(row => row.counted === 1);
  const { rows, ...converted } = await convertReportRows(db, selected, reportingCurrency, dependencies);
  Object.assign(report, converted);
  assertStable(results, (await statement.all()).results);
}

export async function readRequestedReport(
  db: D1Database,
  authority: LedgerContext,
  input: LedgerReportQuery & { evidence?: string[] },
  dependencies: LedgerReportDependencies = {},
): Promise<LedgerReportSummary> {
  if (wantsEvidence(input)) {
    requireEvidenceRange(input);
    return readLedgerReport(db, authority, input, dependencies);
  }
  const context = immutableFinancialContext(authority);
  const query = validateQuery(input);
  await assertFinancialAuthority(db, context, 'ledger:read');
  const selection = selectionFor(context, query);
  const statement = reportRows(db, selection, false);
  const inputs = query.reportingCurrency ? await statement.all<Selected<ConversionAmount>>() : null;
  const report = await readSourceReport(db, context, query, selection);
  if (inputs && query.reportingCurrency) {
    await applyConvertedSummary(db, report, inputs.results, statement, query.reportingCurrency, dependencies);
  }
  await assertFinancialAuthority(db, context, 'ledger:read');
  return { ...report, asOf: (dependencies.now?.() ?? new Date()).toISOString() };
}

/**
 * Read report aggregates directly from D1. This is intentionally separate
 * from the paginated Activity endpoint: charts and totals cover the whole
 * selected window, while the activity list can remain bounded.
 */
async function readSourceReport(
  db: D1Database,
  context: LedgerContext,
  query: ReportQuery,
  { where, bindings, confirmed, provisional }: ReturnType<typeof selectionFor>,
): Promise<LedgerReportSummary> {
  const signedAmount = "CASE WHEN t.kind = 'refund' THEN -ABS(t.amount_minor) ELSE ABS(t.amount_minor) END";

  // Materialize the effective window once so a concurrent import cannot split the aggregates.
  const totals = `SUM(confirmed) AS confirmed_minor_units, SUM(provisional) AS provisional_minor_units,
      COUNT(confirmed) AS confirmed_count, COUNT(provisional) AS provisional_count`;
  const { results } = await db.prepare(`WITH selected AS MATERIALIZED (
      SELECT t.date, t.currency, t.source, t.status,
        CASE WHEN ${confirmed} THEN ${signedAmount} END AS confirmed,
        CASE WHEN ${provisional} THEN ${signedAmount} END AS provisional
      FROM effective_transactions t WHERE ${where}
    )
    SELECT NULL AS date, currency, ${totals}, NULL AS source, NULL AS count, NULL AS review_count, NULL AS excluded_count
      FROM selected GROUP BY currency
    UNION ALL
    SELECT date, currency, ${totals}, NULL, NULL, NULL, NULL
      FROM selected GROUP BY date, currency
    UNION ALL
    SELECT NULL, NULL, NULL, NULL, NULL, NULL, source, COUNT(*), SUM(status = 'needs_review'),
        SUM(status <> 'needs_review' AND confirmed IS NULL AND provisional IS NULL)
      FROM selected GROUP BY source
    ORDER BY date, currency, source`).bind(...bindings).all<SummaryRow | SourceRow>();
  const spending = results.filter(row => row.source === null);
  const sources = results.filter(row => row.source !== null);
  return {
    ledgerId: context.ledgerId,
    asOf: new Date().toISOString(),
    timeBasis: 'accounting_date',
    timeZone: query.timeZone,
    from: query.from,
    to: query.to,
    includeProvisional: query.includeProvisional,
    currencyTotals: spending.filter(row => row.date === null).map((row) => ({
      currency: row.currency,
      confirmedMinorUnits: safeInteger(row.confirmed_minor_units ?? 0, 'Source confirmed total'),
      provisionalMinorUnits: safeInteger(row.provisional_minor_units ?? 0, 'Source provisional total'),
      confirmedCount: safeInteger(row.confirmed_count ?? 0, 'Source confirmed count'),
      provisionalCount: safeInteger(row.provisional_count ?? 0, 'Source provisional count'),
    })),
    dailyTotals: spending.flatMap(row => row.date === null ? [] : [{
      date: row.date,
      currency: row.currency,
      confirmedMinorUnits: safeInteger(row.confirmed_minor_units ?? 0, 'Source daily confirmed total'),
      provisionalMinorUnits: safeInteger(row.provisional_minor_units ?? 0, 'Source daily provisional total'),
    }]),
    reportingCurrency: query.reportingCurrency,
    convertedTotals: null,
    convertedDailyTotals: [],
    fx: emptyFx(),
    reviewCount: safeInteger(sources.reduce((sum, row) => sum + row.review_count, 0), 'Review count'),
    excludedCount: safeInteger(sources.reduce((sum, row) => sum + row.excluded_count, 0), 'Excluded count'),
    sourceCoverage: Object.fromEntries(sources.map((row) => [row.source, safeInteger(row.count, `Source coverage for ${row.source}`)])),
  };
}
