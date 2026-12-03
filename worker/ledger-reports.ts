import type { LedgerContext } from './tenant-context';
import type { D1Database } from './db-types';
import { getCurrencyMeta } from '../src/domain/currencies';
import { manualMatchPredicate } from './manual-match-predicate';
import { convertReportRows, safeInteger, type ConversionRow } from './ledger-report-conversion';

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

export interface LedgerReport {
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
  currency: string;
  confirmed_minor_units: number | null;
  provisional_minor_units: number | null;
  confirmed_count: number;
  provisional_count: number;
}

interface DailyRow {
  date: string;
  currency: string;
  confirmed_minor_units: number | null;
  provisional_minor_units: number | null;
}

interface CountRow {
  count: number;
}

interface SourceRow {
  source: string;
  count: number;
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
    clauses.push(`COALESCE((SELECT a.category FROM annotation_revisions a WHERE a.ledger_id=t.ledger_id AND a.transaction_id=t.id AND a.revision>t.override_annotation_revision ORDER BY a.revision DESC LIMIT 1),t.category) = ?`);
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

interface ConversionSelection {
  where: string;
  bindings: unknown[];
  countedSpending: string;
}

async function readConvertedReport(
  db: D1Database,
  selection: ConversionSelection,
  currency: NonNullable<LedgerReportQuery['reportingCurrency']>,
  dependencies: LedgerReportDependencies,
) {
  const rows = await db.prepare(`SELECT t.date, COALESCE(t.fx_lock_date, t.date) AS lock_date,
      t.amount_minor, t.currency, t.kind, t.status, COALESCE(a.institution, '') AS institution
    FROM effective_transactions t
    JOIN accounts a ON a.id = t.account_id AND a.ledger_id = t.ledger_id
    WHERE ${selection.where} AND ${selection.countedSpending}
    ORDER BY t.date, t.id`).bind(...selection.bindings).all<ConversionRow>();
  return convertReportRows(db, rows.results ?? [], currency, dependencies);
}

/**
 * Read report aggregates directly from D1. This is intentionally separate
 * from the paginated Activity endpoint: charts and totals cover the whole
 * selected window, while the activity list can remain bounded.
 */
export async function readLedgerReport(
  db: D1Database,
  context: LedgerContext,
  input: LedgerReportQuery = {},
  dependencies: LedgerReportDependencies = {},
): Promise<LedgerReport> {
  const query = validateQuery(input);
  const { where, bindings } = whereFor(context, query);
  const spending = "t.kind IN ('expense', 'refund', 'fee')";
  const signedAmount = "CASE WHEN t.kind = 'refund' THEN -ABS(t.amount_minor) ELSE ABS(t.amount_minor) END";
  const confirmed = `t.status = 'confirmed' AND ${spending}`;
  const provisional = query.includeProvisional ? `t.status = 'provisional' AND ${spending}` : '0';
  const countedSpending = `(${confirmed} OR ${provisional})`;

  const summary = await db.prepare(`SELECT t.currency,
      COALESCE(SUM(CASE WHEN ${confirmed} THEN ${signedAmount} ELSE 0 END), 0) AS confirmed_minor_units,
      COALESCE(SUM(CASE WHEN ${provisional} THEN ${signedAmount} ELSE 0 END), 0) AS provisional_minor_units,
      SUM(CASE WHEN ${confirmed} THEN 1 ELSE 0 END) AS confirmed_count,
      SUM(CASE WHEN ${provisional} THEN 1 ELSE 0 END) AS provisional_count
    FROM effective_transactions t WHERE ${where} GROUP BY t.currency ORDER BY t.currency`).bind(...bindings).all<SummaryRow>();
  const daily = await db.prepare(`SELECT t.date, t.currency,
      COALESCE(SUM(CASE WHEN ${confirmed} THEN ${signedAmount} ELSE 0 END), 0) AS confirmed_minor_units,
      COALESCE(SUM(CASE WHEN ${provisional} THEN ${signedAmount} ELSE 0 END), 0) AS provisional_minor_units
    FROM effective_transactions t WHERE ${where} GROUP BY t.date, t.currency ORDER BY t.date, t.currency`).bind(...bindings).all<DailyRow>();
  const reviews = await db.prepare(`SELECT COUNT(*) AS count FROM effective_transactions t WHERE ${where} AND t.status = 'needs_review'`).bind(...bindings).first<CountRow>();
  const excluded = await db.prepare(`SELECT COUNT(*) AS count FROM effective_transactions t WHERE ${where}
    AND status <> 'needs_review' AND NOT ${countedSpending}`).bind(...bindings).first<CountRow>();
  const sources = await db.prepare(`SELECT t.source, COUNT(*) AS count FROM effective_transactions t WHERE ${where} GROUP BY t.source ORDER BY t.source`).bind(...bindings).all<SourceRow>();
  const converted = query.reportingCurrency
    ? await readConvertedReport(db, { where, bindings, countedSpending }, query.reportingCurrency, dependencies)
    : { convertedTotals: null, convertedDailyTotals: [], fx: emptyFx() };

  return {
    ledgerId: context.ledgerId,
    asOf: (dependencies.now?.() ?? new Date()).toISOString(),
    timeBasis: 'accounting_date',
    timeZone: query.timeZone,
    from: query.from,
    to: query.to,
    includeProvisional: query.includeProvisional,
    currencyTotals: (summary.results ?? []).map((row) => ({
      currency: row.currency,
      confirmedMinorUnits: safeInteger(row.confirmed_minor_units ?? 0, 'Source confirmed total'),
      provisionalMinorUnits: safeInteger(row.provisional_minor_units ?? 0, 'Source provisional total'),
      confirmedCount: safeInteger(row.confirmed_count ?? 0, 'Source confirmed count'),
      provisionalCount: safeInteger(row.provisional_count ?? 0, 'Source provisional count'),
    })),
    dailyTotals: (daily.results ?? []).map((row) => ({
      date: row.date,
      currency: row.currency,
      confirmedMinorUnits: safeInteger(row.confirmed_minor_units ?? 0, 'Source daily confirmed total'),
      provisionalMinorUnits: safeInteger(row.provisional_minor_units ?? 0, 'Source daily provisional total'),
    })),
    reportingCurrency: query.reportingCurrency,
    convertedTotals: converted.convertedTotals,
    convertedDailyTotals: converted.convertedDailyTotals,
    fx: converted.fx,
    reviewCount: safeInteger(reviews?.count ?? 0, 'Review count'),
    excludedCount: safeInteger(excluded?.count ?? 0, 'Excluded count'),
    sourceCoverage: Object.fromEntries((sources.results ?? []).map((row) => [row.source, safeInteger(row.count, `Source coverage for ${row.source}`)])),
  };
}
