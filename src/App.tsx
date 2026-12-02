import {CategorySpending} from './components/CategorySpending';
import {useDismissible} from './components/useDismissible';
import { TransactionDetail } from './components/TransactionDetail';
import { ActivityRecords, LedgerReview, reviewCountLabel } from './components/TransactionRecords';
import {ChartRangePicker,chartRangeLabels,type ChartRange} from './components/ChartRangePicker';
import {StateBadge,TransactionTable} from './components/TransactionTable';
import type { LedgerApi } from './domain/api';
import {AnalysisPanel} from './components/AnalysisPanel';
import {BudgetView} from './components/BudgetView';
import { PrivateSession, useLedgerApi } from './components/PrivateSession';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BadgeCheck,
  BarChart3,
  Bell,
  CircleAlert,
  CircleHelp,
  CloudUpload,
  Database,
  FileCheck2,
  FileUp,
  Landmark,
  LayoutDashboard,
  ListFilter,
  Menu,
  MoreHorizontal,
  RefreshCw,
  Repeat2,
  Search,
  Settings2,
  ShieldCheck,
  UploadCloud,
  WalletCards,
  X,
} from 'lucide-react';
import { calculateSpending, filterTransactions } from './domain/ledger';
import { parseStatementCsv } from './domain/imports';
import { demoAccounts, demoDaily, demoTransactions } from './domain/demo-data';
import { formatDate, formatMoney } from './domain/format';
import { LedgerApiError } from './domain/api';
import { serializeTransactionsCsv } from './domain/export';
import { openPlaidLink, type PlaidAccountMetadata, type PlaidInstitutionMetadata } from './plaid-link';
import { formatReportingDay, getReportWindows, reportConversionState, type ReportingTimezone, type WeekStartsOn, type ReportCurrencyTotal, type ReportDailyTotal } from './domain/reporting';
import type { Account, ReportWindow, Transaction } from './domain/types';
import { CustomWindowPicker, CustomChartNote } from './components/CustomWindowPicker';
import { getCurrencyMeta, supportedCurrencyCodes, type CurrencyCode } from './domain/currencies';
import RecurringView from './components/RecurringView';
import { WealthView } from './components/wealth/WealthView';
import './wealth.css';
import './overview-conversion.css';
import MobileAuthorizationPage from './MobileAuthorizationPage';
import { LunchFlowSection } from './lunchflow';
import { ManualTransactions, parseAccountCurrencies } from './components/ManualTransactions';
import { CategoryManager } from './components/CategoryManager';
import { SourceConversionNote } from './components/SourceConversionNote';
import { readTheme, setTheme, type Theme } from './theme';
export {TransactionTable} from './components/TransactionTable';

type View = 'analysis' | 'overview' | 'budget' | 'recurring' | 'wealth' | 'transactions' | 'imports' | 'accounts';
type UtilityPanel = 'notifications' | 'profile' | null;
type AppRoute = 'landing' | 'workspace' | 'mobile-authorization';
type AccountProvider = 'plaid' | 'lunchflow' | null;
type AppAccount = Omit<Account, 'currency' | 'provider'> & { currency: CurrencyCode; provider: AccountProvider; currencies?: string[] };
type CurrencyTotals = Record<string, number>;
interface ChartEntry {
  day: string;
  totals: CurrencyTotals;
}

interface ConvertedTotals {
  confirmedMinorUnits: number;
  provisionalMinorUnits: number;
  confirmedCount: number;
  provisionalCount: number;
}

interface ConvertedDailyTotal {
  date: string;
  confirmedMinorUnits: number;
  provisionalMinorUnits: number;
}

interface ChineseBankBand {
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

interface OverviewReport {
  ledgerId: string;
  asOf: string | null;
  timeBasis: string;
  timeZone: string | null;
  from: string | null;
  to: string | null;
  includeProvisional: boolean;
  currencyTotals: ReportCurrencyTotal[];
  dailyTotals: ReportDailyTotal[];
  reportingCurrency: CurrencyCode | null;
  convertedTotals: ConvertedTotals | null;
  convertedDailyTotals: ConvertedDailyTotal[];
  fx: ReportFx;
  reviewCount: number;
  excludedCount: number;
  sourceCoverage: Record<string, number>;
}

interface ReportingPreferences {
  reportingTimezone: ReportingTimezone;
  weekStart: 0 | 1;
  preferredCurrency: CurrencyCode | null;
  revision: number;
}

const landingWindows: ReportWindow[] = [
  { key: 'today', label: 'Today', start: '2026-10-12', end: '2026-10-12' },
  { key: 'week', label: 'This week', start: '2026-10-06', end: '2026-10-12' },
  { key: 'month', label: 'This month', start: '2026-10-01', end: '2026-10-12' },
];

const navItems: Array<{ id: View; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'analysis', label: 'AI analysis', icon: BarChart3 },
  { id: 'budget', label: 'Budget', icon: WalletCards },
  { id: 'recurring', label: 'Recurring payments', icon: Repeat2 },
  { id: 'wealth', label: 'Wealth', icon: BarChart3 },
  { id: 'transactions', label: 'Transactions', icon: ListFilter },
  { id: 'imports', label: 'Import & review', icon: FileUp },
  { id: 'accounts', label: 'Accounts & settings', icon: Landmark },
];

function orderedCurrencies(currencies: Iterable<string>, preferredCurrency: CurrencyCode | null = null) {
  const ordered = [...new Set(currencies)]
    .filter((currency) => getCurrencyMeta(currency) !== null)
    .sort((left, right) => {
      const priority = (currency: string) => currency === 'CAD' ? 0 : currency === 'CNY' ? 1 : 2;
      return priority(left) - priority(right) || left.localeCompare(right);
    });
  if (!preferredCurrency || !ordered.includes(preferredCurrency)) return ordered;
  return [preferredCurrency, ...ordered.filter((currency) => currency !== preferredCurrency)];
}

function sumChartEntries(entries: CurrencyTotals[]) {
  return entries.reduce<CurrencyTotals>((totals, entry) => {
    for (const [currency, amount] of Object.entries(entry)) totals[currency] = (totals[currency] ?? 0) + amount;
    return totals;
  }, {});
}

function reportTotals(report: OverviewReport, includeProvisional: boolean) {
  return report.currencyTotals.reduce<CurrencyTotals>((totals, entry) => {
    totals[entry.currency] = entry.confirmedMinorUnits + (includeProvisional ? entry.provisionalMinorUnits : 0);
    return totals;
  }, {});
}

function convertedReportTotal(report: OverviewReport, includeProvisional: boolean) {
  if (!report.reportingCurrency || !report.convertedTotals) return null;
  if (reportConversionState(report, includeProvisional) === 'unavailable') return null;
  const amount = report.convertedTotals.confirmedMinorUnits + (includeProvisional ? report.convertedTotals.provisionalMinorUnits : 0);
  return Number.isSafeInteger(amount) ? amount : null;
}

function chartCurrenciesForReport(report: OverviewReport, preferredCurrency: CurrencyCode | null = null) {
  if (report.reportingCurrency) return [report.reportingCurrency];
  return orderedCurrencies([
    ...report.currencyTotals.map((entry) => entry.currency),
    ...report.dailyTotals.map((entry) => entry.currency),
  ], preferredCurrency);
}

function chartDay(date: string, window: ReportWindow) { return window.key === 'custom' ? date : date.slice(8); }

function chartDataForRange(range: ChartRange, report: OverviewReport, includeProvisional: boolean, selectedWindow: ReportWindow): ChartEntry[] {
  const daily = new Map<string, CurrencyTotals>();
  const dailyTotals = report.reportingCurrency
    ? report.convertedDailyTotals.map((entry) => ({ ...entry, currency: report.reportingCurrency! }))
    : report.dailyTotals;
  for (const entry of dailyTotals) {
    if (entry.date < selectedWindow.start || entry.date > selectedWindow.end) continue;
    const current = daily.get(entry.date) ?? {};
    const amount = entry.confirmedMinorUnits + (includeProvisional ? entry.provisionalMinorUnits : 0);
    // Preserve signed refunds in the chart model. The visual uses magnitude
    // only for bar height and marks the direction; the table exposes the
    // signed amount to assistive technology.
    current[entry.currency] = (current[entry.currency] ?? 0) + amount;
    daily.set(entry.date, current);
  }
  const dates = [...daily.keys()].sort();
  if (range === 'daily') {
    return (dates.length > 0 ? dates : [selectedWindow.end]).slice(-12).map((date) => ({
      day: chartDay(date, selectedWindow),
      totals: daily.get(date) ?? {},
    }));
  }
  if (range === 'weekly') {
    const split = Math.max(1, Math.ceil(dates.length / 2));
    return [
      { day: 'W1', totals: sumChartEntries(dates.slice(0, split).map((date) => daily.get(date) ?? {})) },
      { day: 'W2', totals: sumChartEntries(dates.slice(split).map((date) => daily.get(date) ?? {})) },
    ];
  }
  return [{ day: selectedWindow.end.slice(0, 7).replace('-', ' '), totals: sumChartEntries(dates.map((date) => daily.get(date) ?? {})) }];
}

function chartPeriodLabel(range: ChartRange, selectedWindow: ReportWindow) {
  if (selectedWindow.key === 'custom') return 'CUSTOM RANGE';
  const month = new Intl.DateTimeFormat('en-CA', { month: 'short' }).format(new Date(`${selectedWindow.end}T12:00:00Z`)).toUpperCase();
  if (range === 'weekly') return `W1 — W2 ${month}`;
  if (range === 'monthly') return `${month} ${selectedWindow.end.slice(0, 4)}`;
  return `${selectedWindow.start.slice(5)} — ${selectedWindow.end.slice(5)}`;
}

function syncLabel(accounts: AppAccount[]) {
  const latest = accounts
    .map((account) => account.lastSyncedAt ? new Date(account.lastSyncedAt).valueOf() : 0)
    .filter((value) => value > 0)
    .sort((left, right) => right - left)[0];
  if (!latest) return 'Not synced yet';
  const minutes = Math.max(0, Math.floor((Date.now() - latest) / 60000));
  if (minutes < 1) return 'Updated just now';
  if (minutes === 1) return 'Updated 1 min ago';
  if (minutes < 60) return `Updated ${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return `Updated ${hours} hour${hours === 1 ? '' : 's'} ago`;
}

function syncTimestampLabel(value: string | null) {
  if (!value) return 'not yet';
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return 'not yet';
  return new Intl.DateTimeFormat('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(date);
}

function mapAccountKind(value: unknown): Account['kind'] | null {
  return value === 'savings' || value === 'credit' || value === 'chequing' ? value : null;
}

function mapAccountProvider(value: unknown): AccountProvider {
  return value === 'plaid' || value === 'lunchflow' ? value : null;
}

function accountIdentity(value: Record<string, unknown>) {
  if (typeof value.id !== 'string' || typeof value.name !== 'string' || typeof value.institution !== 'string') return null;
  return { id: value.id, name: value.name, institution: value.institution };
}

function mapAccountStatus(value: unknown): Account['status'] {
  if (value === 'connected') return 'connected';
  if (value === 'needs_attention') return 'needs_attention';
  return 'import_only';
}

function mapApiAccount(value: Record<string, unknown>): AppAccount | null {
  const currency = typeof value.currency === 'string' && getCurrencyMeta(value.currency) ? value.currency : null;
  const kind = mapAccountKind(value.kind);
  const identity = accountIdentity(value);
  if (!identity || !currency || !kind) return null;
  return {
    ...identity,
    currency,
    currencies: parseAccountCurrencies(value.currencies_json, currency),
    kind,
    status: mapAccountStatus(value.status),
    lastSyncedAt: typeof value.last_synced_at === 'string' ? value.last_synced_at : null,
    plaidItemId: typeof value.plaid_item_id === 'string' ? value.plaid_item_id : null,
    provider: mapAccountProvider(value.provider),
  };
}

function mapApiPreferences(value: unknown): ReportingPreferences | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const reportingTimezone = record.reportingTimezone === 'Asia/Shanghai' ? 'Asia/Shanghai' : record.reportingTimezone === 'America/Toronto' ? 'America/Toronto' : null;
  const weekStart = record.weekStart === 0 ? 0 : record.weekStart === 1 ? 1 : null;
  const preferredCurrency = record.preferredCurrency === null || record.preferredCurrency === undefined
    ? null
    : typeof record.preferredCurrency === 'string' && getCurrencyMeta(record.preferredCurrency)
      ? record.preferredCurrency
      : null;
  if (!reportingTimezone || weekStart === null || !Number.isInteger(record.revision) || Number(record.revision) < 0) return null;
  return { reportingTimezone, weekStart, preferredCurrency, revision: Number(record.revision) };
}

function mapApiTransactionSource(value: unknown): Transaction['source'] | null {
  const sourceValue = typeof value === 'string' ? value : '';
  return ['statement', 'plaid', 'alert', 'manual', 'lunchflow'].includes(sourceValue) ? sourceValue as Transaction['source'] : null;
}

function mapApiTransaction(value: Record<string, unknown>): Transaction | null {
  const currency = typeof value.currency === 'string' && getCurrencyMeta(value.currency) ? value.currency : null;
  const kind = ['expense', 'income', 'transfer', 'refund', 'fee'].includes(value.kind as string) ? value.kind as Transaction['kind'] : null;
  const status = ['confirmed', 'provisional', 'needs_review'].includes(value.status as string) ? value.status as Transaction['status'] : null;
  const source = mapApiTransactionSource(value.source);
  if (typeof value.id !== 'string' || typeof value.account_id !== 'string' || typeof value.date !== 'string' || typeof value.merchant !== 'string' || typeof value.amount_minor !== 'number' || !Number.isInteger(value.amount_minor) || !currency || !kind || !status || !source || typeof value.category !== 'string' || typeof value.fingerprint !== 'string') return null;
  return {
    id: value.id,
    accountId: value.account_id,
    date: value.date,
    merchant: value.merchant,
    amountMinor: value.amount_minor,
    currency,
    category: value.category,
    kind,
    status,
    source,
    fingerprint: value.fingerprint,
    note: typeof value.note === 'string' ? value.note : undefined,
    annotationRevision: nonNegativeSafeInteger(value.annotation_revision) ?? undefined,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function safeInteger(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : null;
}

function nonNegativeSafeInteger(value: unknown) {
  const integer = safeInteger(value);
  return integer !== null && integer >= 0 ? integer : null;
}

function mapRegisteredCurrency(value: unknown): CurrencyCode | null {
  return typeof value === 'string' && getCurrencyMeta(value) ? value : null;
}

function validReportDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

function mapConvertedTotals(value: unknown): ConvertedTotals | null {
  if (!isRecord(value)) return null;
  const confirmedMinorUnits = safeInteger(value.confirmedMinorUnits);
  const provisionalMinorUnits = safeInteger(value.provisionalMinorUnits);
  const confirmedCount = nonNegativeSafeInteger(value.confirmedCount);
  const provisionalCount = nonNegativeSafeInteger(value.provisionalCount);
  if (confirmedMinorUnits === null || provisionalMinorUnits === null || confirmedCount === null || provisionalCount === null) return null;
  return { confirmedMinorUnits, provisionalMinorUnits, confirmedCount, provisionalCount };
}

function mapConvertedDailyTotals(value: unknown): ConvertedDailyTotal[] | null {
  if (!Array.isArray(value)) return null;
  const totals: ConvertedDailyTotal[] = [];
  for (const entry of value) {
    if (!isRecord(entry) || !validReportDate(entry.date)) return null;
    const confirmedMinorUnits = safeInteger(entry.confirmedMinorUnits);
    const provisionalMinorUnits = safeInteger(entry.provisionalMinorUnits);
    if (confirmedMinorUnits === null || provisionalMinorUnits === null) return null;
    totals.push({ date: entry.date, confirmedMinorUnits, provisionalMinorUnits });
  }
  return totals;
}

function mapReportFx(value: unknown): ReportFx | null {
  if (!isRecord(value) || value.provider !== 'frankfurter' || typeof value.complete !== 'boolean') return null;
  if (!Array.isArray(value.unavailableSourceCurrencies)) return null;
  const unavailableSourceCurrencies: CurrencyCode[] = [];
  for (const currency of value.unavailableSourceCurrencies) {
    const code = mapRegisteredCurrency(currency);
    if (!code) return null;
    unavailableSourceCurrencies.push(code);
  }
  const lockedDateCount = nonNegativeSafeInteger(value.lockedDateCount);
  if (lockedDateCount === null || !isRecord(value.observedDateRange)) return null;
  const earliest = value.observedDateRange.earliest;
  const latest = value.observedDateRange.latest;
  if (earliest !== null && !validReportDate(earliest)) return null;
  if (latest !== null && !validReportDate(latest)) return null;

  let chineseBankBand: ChineseBankBand | null = null;
  if (value.chineseBankBand !== null) {
    if (!isRecord(value.chineseBankBand) || value.chineseBankBand.eligible !== true) return null;
    const currency = mapRegisteredCurrency(value.chineseBankBand.currency);
    const baseMinorUnits = safeInteger(value.chineseBankBand.baseMinorUnits);
    const lowerMinorUnits = safeInteger(value.chineseBankBand.lowerMinorUnits);
    const upperMinorUnits = safeInteger(value.chineseBankBand.upperMinorUnits);
    if (!currency || baseMinorUnits === null || lowerMinorUnits === null || upperMinorUnits === null || value.chineseBankBand.percentageBasisPoints !== 150) return null;
    chineseBankBand = { eligible: true, currency, baseMinorUnits, lowerMinorUnits, upperMinorUnits, percentageBasisPoints: 150 };
  }

  return {
    provider: 'frankfurter',
    complete: value.complete,
    unavailableSourceCurrencies,
    lockedDateCount,
    observedDateRange: { earliest, latest },
    chineseBankBand,
  };
}

const sourceOnlyReportFx: ReportFx = {
  provider: 'frankfurter',
  complete: true,
  unavailableSourceCurrencies: [],
  lockedDateCount: 0,
  observedDateRange: { earliest: null, latest: null },
  chineseBankBand: null,
};

export function mapApiReport(value: unknown): OverviewReport | null {
  if (!isRecord(value)) return null;
  const report = isRecord(value.report) ? value.report : value;
  if (!Array.isArray(report.currencyTotals) || !Array.isArray(report.dailyTotals)) return null;
  const currencyTotals: ReportCurrencyTotal[] = [];
  for (const entry of report.currencyTotals) {
    if (!isRecord(entry) || typeof entry.currency !== 'string' || getCurrencyMeta(entry.currency) === null) return null;
    const confirmedMinorUnits = safeInteger(entry.confirmedMinorUnits);
    const provisionalMinorUnits = safeInteger(entry.provisionalMinorUnits);
    const confirmedCount = safeInteger(entry.confirmedCount);
    const provisionalCount = safeInteger(entry.provisionalCount);
    if (confirmedMinorUnits === null || provisionalMinorUnits === null || confirmedCount === null || provisionalCount === null) return null;
    currencyTotals.push({ currency: entry.currency, confirmedMinorUnits, provisionalMinorUnits, confirmedCount, provisionalCount });
  }
  const dailyTotals: ReportDailyTotal[] = [];
  for (const entry of report.dailyTotals) {
    if (!isRecord(entry) || typeof entry.date !== 'string' || typeof entry.currency !== 'string' || getCurrencyMeta(entry.currency) === null) return null;
    const confirmedMinorUnits = safeInteger(entry.confirmedMinorUnits);
    const provisionalMinorUnits = safeInteger(entry.provisionalMinorUnits);
    if (confirmedMinorUnits === null || provisionalMinorUnits === null) return null;
    dailyTotals.push({ date: entry.date, currency: entry.currency, confirmedMinorUnits, provisionalMinorUnits });
  }
  const reviewCount = safeInteger(report.reviewCount);
  const excludedCount = safeInteger(report.excludedCount);
  if (reviewCount === null || excludedCount === null) return null;

  let reportingCurrency: CurrencyCode | null = null;
  if (report.reportingCurrency !== undefined && report.reportingCurrency !== null) {
    reportingCurrency = mapRegisteredCurrency(report.reportingCurrency);
    if (!reportingCurrency) return null;
  }
  let convertedTotals: ConvertedTotals | null = null;
  if (report.convertedTotals !== undefined && report.convertedTotals !== null) {
    convertedTotals = mapConvertedTotals(report.convertedTotals);
    if (!convertedTotals || reportingCurrency === null) return null;
  }
  let convertedDailyTotals: ConvertedDailyTotal[] = [];
  if (report.convertedDailyTotals !== undefined) {
    const mappedDailyTotals = mapConvertedDailyTotals(report.convertedDailyTotals);
    if (!mappedDailyTotals || (reportingCurrency === null && mappedDailyTotals.length > 0)) return null;
    convertedDailyTotals = mappedDailyTotals;
  }
  let fx = sourceOnlyReportFx;
  if (report.fx !== undefined) {
    const mappedFx = mapReportFx(report.fx);
    if (!mappedFx) return null;
    fx = mappedFx;
  }
  if (reportingCurrency !== null && (convertedTotals === null || report.fx === undefined)) return null;
  const sourceCoverage = isRecord(report.sourceCoverage)
    ? Object.fromEntries(Object.entries(report.sourceCoverage).flatMap(([source, count]) => {
      const safeCount = safeInteger(count);
      return safeCount === null ? [] : [[source, safeCount]];
    }))
    : {};
  if (typeof report.ledgerId !== 'string' || !report.ledgerId) return null;
  return {
    ledgerId: report.ledgerId as string,
    asOf: typeof report.asOf === 'string' ? report.asOf : null,
    timeBasis: typeof report.timeBasis === 'string' ? report.timeBasis : 'accounting_date',
    timeZone: typeof report.timeZone === 'string' ? report.timeZone : null,
    from: typeof report.from === 'string' ? report.from : null,
    to: typeof report.to === 'string' ? report.to : null,
    includeProvisional: report.includeProvisional === true,
    currencyTotals,
    dailyTotals,
    reportingCurrency,
    convertedTotals,
    convertedDailyTotals,
    fx,
    reviewCount,
    excludedCount,
    sourceCoverage,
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

function connectionErrorMessage(error: unknown) {
  if (error instanceof LedgerApiError && error.status === 401) return 'This private connection needs Cloudflare Access before it can open.';
  if (error instanceof LedgerApiError && error.status === 404) return 'The local Worker API is not serving this preview yet.';
  if (error instanceof Error) return error.message;
  return 'The bank connection could not be completed. Try again.';
}

interface AppProps {
  initialRoute?: AppRoute;
  authorizationRequestId?: string | null;
  authorizationState?: string | null;
}

interface PendingPlaidConnection {
  publicToken: string;
  institutionName: string;
  accounts: PlaidAccountMetadata[];
}

function App({ initialRoute = 'workspace', authorizationRequestId = null, authorizationState = null }: AppProps) {
  if (initialRoute === 'landing') return <LandingPage />;
  if (initialRoute === 'mobile-authorization') {
    return <MobileAuthorizationPage requestId={authorizationRequestId} state={authorizationState} />;
  }
  return <PrivateSession><WorkspaceApp /></PrivateSession>;
}

function WorkspaceApp() {
  const ledgerApi = useLedgerApi();
  const [theme, setThemePreference] = useState(readTheme);
  const [activeView, setActiveView] = useState<View>('overview');
  const [selectedWindowKey, setSelectedWindowKey] = useState<ReportWindow['key']>('month');
  const [customWindow, setCustomWindow] = useState<ReportWindow | null>(null);
  const [reportingNow, setReportingNow] = useState(() => new Date());
  const [reportingTimezone, setReportingTimezone] = useState<ReportingTimezone>('America/Toronto');
  const [weekStartsOn, setWeekStartsOn] = useState<WeekStartsOn>('monday');
  const [preferredCurrency, setPreferredCurrency] = useState<CurrencyCode | null>(null);
  const [preferencesRevision, setPreferencesRevision] = useState(0);
  const [preferencesBusy, setPreferencesBusy] = useState(false);
  const [includeProvisional, setIncludeProvisional] = useState(false);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [accounts, setAccounts] = useState<AppAccount[]>([]);
  const [workspaceStatus, setWorkspaceStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [reports, setReports] = useState<{ selected: OverviewReport; month: OverviewReport } | null>(null);
  const [reportStatus, setReportStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [reportError, setReportError] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const mobileNavTrigger=useRef<HTMLButtonElement>(null);
  const closeMobileNav=()=>{setMobileNavOpen(false);mobileNavTrigger.current?.focus();};
  const [utilityPanel, setUtilityPanel] = useState<UtilityPanel>(null);
  const {container:utilityRef,dismiss:dismissUtility} = useDismissible(utilityPanel,()=>setUtilityPanel(null));
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [plaidBusy, setPlaidBusy] = useState(false);
  const [plaidNotice, setPlaidNotice] = useState<string | null>(null);
  const [plaidNoticeError, setPlaidNoticeError] = useState(false);
  const [pendingPlaidConnection, setPendingPlaidConnection] = useState<PendingPlaidConnection | null>(null);

  const reportingWindows = useMemo(() => getReportWindows(reportingNow, reportingTimezone, weekStartsOn), [reportingNow, reportingTimezone, weekStartsOn]);
  const selectedWindow = (selectedWindowKey === 'custom' ? customWindow : reportingWindows.find((window) => window.key === selectedWindowKey)) ?? reportingWindows[2];
  const monthWindow = reportingWindows.find((window) => window.key === 'month') ?? reportingWindows[2];

  const refreshWorkspace = async (throwOnFailure = false) => {
    setWorkspaceStatus('loading');
    setWorkspaceError(null);
    try {
      const [accountsResponse, transactionsResponse] = await Promise.all([
        ledgerApi<{ accounts: Array<Record<string, unknown>> }>('/api/accounts'),
        ledgerApi<{ transactions: Array<Record<string, unknown>> }>('/api/transactions'),
      ]);
      setAccounts((Array.isArray(accountsResponse.accounts) ? accountsResponse.accounts : []).map(mapApiAccount).filter((account): account is AppAccount => account !== null));
      setTransactions((Array.isArray(transactionsResponse.transactions) ? transactionsResponse.transactions : []).map(mapApiTransaction).filter((transaction): transaction is Transaction => transaction !== null));
      setWorkspaceStatus('ready');
    } catch (error) {
      setAccounts([]);
      setTransactions([]);
      setWorkspaceStatus('error');
      setWorkspaceError(connectionErrorMessage(error));
      if (throwOnFailure === true) throw error;
    }
  };

  useEffect(() => { void refreshWorkspace(); }, []);

  useEffect(() => {
    let cancelled = false;
    const loadPreferences = async () => {
      try {
        const preferences = mapApiPreferences(await ledgerApi<unknown>('/api/preferences'));
        if (!preferences || cancelled) return;
        setReportingTimezone(preferences.reportingTimezone);
        setWeekStartsOn(preferences.weekStart === 0 ? 'sunday' : 'monday');
        setPreferredCurrency(preferences.preferredCurrency);
        setPreferencesRevision(preferences.revision);
      } catch {
        // The legacy web surface can still be served without the shared preference route.
        // Keep the documented defaults until the protected route is available.
      }
    };
    void loadPreferences();
    return () => { cancelled = true; };
  }, []);

  const updateReportingPreferences = async (next: {
    reportingTimezone: ReportingTimezone;
    weekStartsOn: WeekStartsOn;
    preferredCurrency: CurrencyCode | null;
  }) => {
    setReportingTimezone(next.reportingTimezone);
    setWeekStartsOn(next.weekStartsOn);
    setPreferredCurrency(next.preferredCurrency);
    setPreferencesBusy(true);
    try {
      const saved = mapApiPreferences(await ledgerApi<unknown>('/api/preferences', {
        method: 'PATCH',
        body: JSON.stringify({
          expectedRevision: preferencesRevision,
          reportingTimezone: next.reportingTimezone,
          weekStart: next.weekStartsOn === 'sunday' ? 0 : 1,
          preferredCurrency: next.preferredCurrency,
        }),
      }));
      if (!saved) throw new Error('The reporting preferences response was incomplete.');
      setReportingTimezone(saved.reportingTimezone);
      setWeekStartsOn(saved.weekStart === 0 ? 'sunday' : 'monday');
      setPreferredCurrency(saved.preferredCurrency);
      setPreferencesRevision(saved.revision);
    } catch (error) {
      setActionNotice(connectionErrorMessage(error));
      try {
        const refreshed = mapApiPreferences(await ledgerApi<unknown>('/api/preferences'));
        if (refreshed) {
          setReportingTimezone(refreshed.reportingTimezone);
          setWeekStartsOn(refreshed.weekStart === 0 ? 'sunday' : 'monday');
          setPreferredCurrency(refreshed.preferredCurrency);
          setPreferencesRevision(refreshed.revision);
        }
      } catch {
        // Preserve the optimistic value if the protected route is temporarily unavailable.
      }
    } finally {
      setPreferencesBusy(false);
    }
  };

  useEffect(() => {
    if (workspaceStatus !== 'ready') return;
    let cancelled = false;
    setReports(null);
    setReportStatus('loading');
    setReportError(null);

    const loadReports = async () => {
      try {
        const selectedRequest = ledgerApi<unknown>(reportRequestPath(selectedWindow, includeProvisional, reportingTimezone, preferredCurrency));
        const monthRequest = selectedWindow.start === monthWindow.start && selectedWindow.end === monthWindow.end
          ? selectedRequest
          : ledgerApi<unknown>(reportRequestPath(monthWindow, includeProvisional, reportingTimezone, preferredCurrency));
        const [selectedResponse, monthResponse] = await Promise.all([selectedRequest, monthRequest]);
        const selectedReport = mapApiReport(selectedResponse);
        const monthReport = mapApiReport(monthResponse);
        if (!selectedReport || !monthReport) throw new Error('The reporting service returned an incomplete response.');
        if (!cancelled) {
          setReports({ selected: selectedReport, month: monthReport });
          setReportStatus('ready');
        }
      } catch (error) {
        if (!cancelled) {
          setReports(null);
          setReportStatus('error');
          setReportError(connectionErrorMessage(error));
        }
      }
    };

    void loadReports();
    return () => { cancelled = true; };
  }, [includeProvisional, monthWindow.end, monthWindow.start, preferredCurrency, reportingTimezone, selectedWindow.end, selectedWindow.start, workspaceStatus]);

  useEffect(() => {
    const refreshClock = () => setReportingNow(new Date());
    window.addEventListener('focus', refreshClock);
    document.addEventListener('visibilitychange', refreshClock);
    const timer = window.setInterval(refreshClock, 60_000);
    return () => {
      window.removeEventListener('focus', refreshClock);
      document.removeEventListener('visibilitychange', refreshClock);
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!mobileNavOpen && utilityPanel === null) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if(mobileNavOpen)closeMobileNav();
        setUtilityPanel(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileNavOpen, utilityPanel]);

  const connectPlaid = async () => {
    setPlaidBusy(true);
    setPlaidNotice(null);
    setPlaidNoticeError(false);
    try {
      const { link_token: linkToken } = await ledgerApi<{ link_token: string }>('/api/plaid/link-token', { method: 'POST' });
      await openPlaidLink({
        token: linkToken,
        onSuccess: (publicToken, metadata: PlaidInstitutionMetadata) => {
          const accounts = metadata.accounts ?? [];
          if (accounts.length === 0) {
            setPlaidBusy(false);
            setPlaidNoticeError(true);
            setPlaidNotice('Plaid did not return selectable accounts. Close the connection and try again.');
            return;
          }
          setPendingPlaidConnection({
            publicToken,
            institutionName: metadata.institution?.name ?? 'Bank',
            accounts,
          });
          setPlaidBusy(false);
          setPlaidNoticeError(false);
          setPlaidNotice('Choose the accounts this ledger is allowed to sync.');
        },
        onExit: (error) => {
          setPlaidBusy(false);
          setPendingPlaidConnection(null);
          if (error) {
            setPlaidNoticeError(true);
            setPlaidNotice(error.display_message ?? 'Plaid Link closed before the connection was completed.');
          }
        },
      });
    } catch (error) {
      setPlaidBusy(false);
      setPlaidNoticeError(true);
      setPlaidNotice(connectionErrorMessage(error));
    }
  };

  const confirmPlaidConnection = async (accountIds: string[]) => {
    if (!pendingPlaidConnection) return;
    setPlaidBusy(true);
    setPlaidNotice(null);
    setPlaidNoticeError(false);
    try {
      const response = await ledgerApi<{ institution?: string; queued?: boolean }>('/api/plaid/exchange', {
        method: 'POST',
        body: JSON.stringify({ publicToken: pendingPlaidConnection.publicToken, accountIds }),
      });
      setPendingPlaidConnection(null);
      await refreshWorkspace();
      setPlaidNoticeError(false);
      setPlaidNotice(`${response.institution ?? pendingPlaidConnection.institutionName} connected. ${response.queued ? 'The first transaction sync is queued.' : 'The connection is saved; refresh is not queued yet.'}`);
    } catch (error) {
      setPlaidNoticeError(true);
      setPlaidNotice(connectionErrorMessage(error));
    } finally {
      setPlaidBusy(false);
    }
  };

  const cancelPlaidConnection = () => {
    setPendingPlaidConnection(null);
    setPlaidBusy(false);
    setPlaidNoticeError(false);
    setPlaidNotice('The connection was not saved.');
  };

  const syncPlaid = async () => {
    setPlaidBusy(true);
    setPlaidNotice(null);
    setPlaidNoticeError(false);
    try {
      const response = await ledgerApi<{ queued: string[]; recurringQueued?: string[] }>('/api/plaid/sync', { method: 'POST', body: JSON.stringify({}) });
      setPlaidNoticeError(false);
      setPlaidNotice(response.queued.length > 0 || (response.recurringQueued?.length ?? 0) > 0 ? 'A fresh transaction and recurring refresh is queued.' : 'There are no saved Plaid connections to sync yet.');
    } catch (error) {
      setPlaidNoticeError(true);
      setPlaidNotice(connectionErrorMessage(error));
    } finally {
      setPlaidBusy(false);
    }
  };

  const disconnectPlaid = async (itemId: string, institution: string) => {
    if (!window.confirm(`Disconnect ${institution} from Plaid? Existing ledger history will stay here, but new bank syncs will stop.`)) return;
    setPlaidBusy(true);
    setPlaidNotice(null);
    setPlaidNoticeError(false);
    try {
      await ledgerApi<{ disconnected: boolean }>('/api/plaid/disconnect', {
        method: 'POST',
        body: JSON.stringify({ itemId }),
      });
      await refreshWorkspace();
      setPlaidNotice('The Plaid connection was revoked. Existing ledger history was preserved.');
    } catch (error) {
      setPlaidNoticeError(true);
      setPlaidNotice(connectionErrorMessage(error));
    } finally {
      setPlaidBusy(false);
    }
  };

  const exportLedger = () => {
    const csv = serializeTransactionsCsv(transactions);
    const message = `CSV export prepared for ${transactions.length} ledger records.`;

    if (typeof URL.createObjectURL !== 'function') {
      setActionNotice(message);
      return;
    }

    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'border-ledger.csv';
    link.click();
    URL.revokeObjectURL(url);
    setActionNotice(message);
  };

  const reviewTransactions = transactions.filter((transaction) => transaction.status === 'needs_review');
  const reviewCount = reviewTransactions.length;

  const handleImport = async (imported: Transaction[], errors: string[], fileSha256: string | null, filename: string): Promise<boolean> => {
    if (errors.length > 0 || imported.length === 0) {
      setImportNotice(`${imported.length} row${imported.length === 1 ? '' : 's'} ready; ${errors.length} row${errors.length === 1 ? '' : 's'} need attention.`);
      return false;
    }
    if (!fileSha256) {
      setImportNotice('The statement could not be identified safely. Choose the file again.');
      return false;
    }
    try {
      const result = await ledgerApi<{ accepted: number; duplicates: number; needsReview: number }>('/api/imports/commit', {
        method: 'POST',
        body: JSON.stringify({
          accountId: imported[0].accountId,
          filename,
          fileSha256,
          operationId: crypto.randomUUID(),
          transactions: imported,
        }),
      });
      await refreshWorkspace();
      setImportNotice(`${result.accepted} row${result.accepted === 1 ? '' : 's'} saved; ${result.duplicates} replay${result.duplicates === 1 ? '' : 's'} skipped${result.needsReview > 0 ? `; ${result.needsReview} need review` : ''}.`);
      return true;
    } catch (error) {
      setImportNotice(connectionErrorMessage(error));
      return false;
    }
  };

  return (
    <div className="app-shell">
      <aside id="mobile-navigation" className={`app-nav ${mobileNavOpen ? 'is-open' : ''}`}>
        <div className="brand-lockup">
          <div className="brand-mark" aria-hidden="true"><span>↗</span><span>↙</span></div>
          <div>
            <p className="brand-name">Border Ledger</p>
            <p className="brand-caption">private spending desk</p>
          </div>
          <button type="button" className="icon-button nav-close" onClick={closeMobileNav} aria-label="Close navigation"><X size={18} /></button>
        </div>

        <div className="nav-section-label">Workspace</div>
        <nav aria-label="Main navigation">
          {navItems.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              className={`nav-item ${activeView === id ? 'is-active' : ''}`}
              onClick={() => { setActiveView(id); if (mobileNavOpen) closeMobileNav(); }}
              aria-current={activeView === id ? 'page' : undefined}
            >
              <Icon size={17} strokeWidth={1.8} />
              <span>{label}</span>
              {id === 'imports' && reviewCount > 0 ? <span className="nav-count">{reviewCount}</span> : null}
            </button>
          ))}
        </nav>
      </aside>

      {mobileNavOpen ? (
        <button type="button" className="nav-backdrop" onClick={closeMobileNav} aria-label="Close navigation menu" />
      ) : null}

      <main className="main-column">
        <div ref={utilityRef}><header className="topbar">
          <button type="button" className="icon-button mobile-menu" ref={mobileNavTrigger} onClick={() => setMobileNavOpen(true)} aria-label="Open navigation" aria-expanded={mobileNavOpen} aria-controls="mobile-navigation"><Menu size={21} /></button>
          <div className="breadcrumb"><span>Personal</span><span className="breadcrumb-slash">/</span><strong>{navItems.find((item) => item.id === activeView)?.label}</strong></div>
          <div className="topbar-actions">
            <span className="sync-label"><span className="live-dot" /> {syncLabel(accounts)}</span>
            <button type="button" className="icon-button" onClick={() => setUtilityPanel((current) => current === 'notifications' ? null : 'notifications')} aria-label="Notifications" aria-expanded={utilityPanel === 'notifications'} aria-controls="notifications-panel"><Bell size={18} />{reviewCount > 0 ? <span className="notification-dot" /> : null}</button>
            <button type="button" className="avatar" onClick={() => setUtilityPanel((current) => current === 'profile' ? null : 'profile')} aria-label="Open profile menu" aria-expanded={utilityPanel === 'profile'} aria-controls="profile-panel">LM</button>
          </div>
        </header>

        {utilityPanel === 'notifications' ? (
          <section id="notifications-panel" className="utility-panel" role="region" aria-label="Notifications">
            <div className="utility-panel-heading"><h2>Ledger review</h2><button type="button" className="icon-button" onClick={dismissUtility} aria-label="Close notifications"><X size={16} /></button></div>
            <p>{reviewCountLabel(reviewCount)}</p>
            <button type="button" className="text-button" onClick={() => { setActiveView('imports'); setUtilityPanel(null); }}>Open review desk <ArrowUpRight size={14} /></button>
          </section>
        ) : null}
        {utilityPanel === 'profile' ? (
          <section id="profile-panel" className="utility-panel" role="region" aria-label="Profile">
            <div className="utility-panel-heading"><div><p className="eyebrow">PRIVATE SESSION</p><h2>Profile</h2></div><button type="button" className="icon-button" onClick={dismissUtility} aria-label="Close profile menu"><X size={16} /></button></div>
            <p>GitHub sign-in through Cloudflare Access</p>
            <span className="utility-panel-note">This personal ledger is protected before it reaches the Worker.</span>
            <label className="theme-control">Appearance <select value={theme} onChange={(event) => {
              const next = event.target.value as Theme;
              setTheme(next);
              setThemePreference(next);
            }}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
          </section>
        ) : null}

        </div>
        {actionNotice ? <div className="notice-banner app-notice" role="status"><CircleHelp size={17} /><span>{actionNotice}</span><button type="button" className="icon-button" onClick={() => setActionNotice(null)} aria-label="Dismiss action notice"><X size={16} /></button></div> : null}

        <div className="page-content">
          {activeView === 'overview' && workspaceStatus === 'ready' && transactions.length > 0 && (
            <header className="page-intro overview-intro">
              <OverviewPeriodHeading window={selectedWindow} timeZone={reportingTimezone} />
              <CustomWindowPicker windows={reportingWindows} selectedWindow={selectedWindow} onPreset={setSelectedWindowKey} onApply={(start, end) => { setCustomWindow({key: 'custom', label: 'Custom', start, end}); setSelectedWindowKey('custom'); }} />
            </header>
          )}
          {activeView === 'overview' ? workspaceStatus === 'loading' || workspaceStatus === 'error' || transactions.length === 0 ? (
            <WorkspaceStatePanel status={workspaceStatus === 'ready' ? 'empty' : workspaceStatus} error={workspaceError} onRetry={refreshWorkspace} />
          ) : reportStatus === 'loading' ? (
            <WorkspaceStatePanel status="loading" error={null} onRetry={refreshWorkspace} />
          ) : reportStatus === 'error' || !reports ? (
            <WorkspaceStatePanel status="error" error={reportError} onRetry={refreshWorkspace} />
          ) : (
            <><Overview
              selectedWindow={selectedWindow}
              report={reports.selected}
              monthReport={reports.month}
              preferredCurrency={preferredCurrency}
              includeProvisional={includeProvisional}
              setIncludeProvisional={setIncludeProvisional}
              transactions={transactions}
              onNavigate={setActiveView}
            /><CategorySpending api={ledgerApi} from={selectedWindow.start} to={selectedWindow.end} timeZone={reportingTimezone} includeProvisional={includeProvisional} reportingCurrency={preferredCurrency} onChanged={()=>refreshWorkspace(true)}/></>
          ) : null}
          {activeView === 'analysis' ? <div className="budget-page"><header className="page-intro"><h1>AI analysis</h1></header><AnalysisPanel api={ledgerApi} month={monthWindow.end.slice(0,7)} through={monthWindow.end}/></div> : null}
          {activeView === 'budget' ? <BudgetView api={ledgerApi} initialMonth={monthWindow.end.slice(0,7)} accounts={accounts.filter(account=>account.kind==='chequing'||account.kind==='savings').map(account=>({id:account.id,name:account.name,currency:account.currency}))} /> : null}
          {activeView === 'recurring' ? <RecurringView today={monthWindow.end} startDate={monthWindow.start} endDate={monthWindow.end} accounts={accounts} onOpenConnections={() => setActiveView('accounts')} /> : null}
          {activeView === 'wealth' ? <WealthView api={ledgerApi} linkedAccounts={accounts} /> : null}
          {activeView === 'transactions' ? <TransactionsView accounts={accounts} transactions={transactions} onExport={exportLedger} api={ledgerApi} onChanged={() => refreshWorkspace(true)} /> : null}
          {activeView === 'imports' ? (
            <ImportsView
              accounts={accounts}
              reviewTransactions={reviewTransactions}
              api={ledgerApi}
              notice={importNotice}
              onChanged={() => refreshWorkspace(true)}
              onImport={handleImport}
              onClearNotice={() => setImportNotice(null)}
            />
          ) : null}
          {activeView === 'accounts' ? <AccountsView api={ledgerApi} accounts={accounts} connectionBusy={plaidBusy} connectionNotice={plaidNotice} connectionNoticeError={plaidNoticeError} pendingConnection={pendingPlaidConnection} reportingTimezone={reportingTimezone} weekStartsOn={weekStartsOn} preferredCurrency={preferredCurrency} preferencesBusy={preferencesBusy} onReportingPreferencesChange={(next) => { void updateReportingPreferences(next); }} onConnect={connectPlaid} onConfirmConnection={confirmPlaidConnection} onCancelConnection={cancelPlaidConnection} onSync={syncPlaid} onDisconnect={disconnectPlaid} onNavigate={setActiveView} onWorkspaceRefresh={refreshWorkspace} /> : null}
        </div>
      </main>
    </div>
  );
}

function landingTransactionsForWindow(window: ReportWindow) {
  return demoTransactions.filter((transaction) => transaction.date >= window.start && transaction.date <= window.end);
}

function landingChartDataForWindow(window: ReportWindow) {
  if (window.key === 'today') return demoDaily.slice(-1);
  if (window.key === 'week') return demoDaily.slice(-7);
  return demoDaily;
}

function LandingPage() {
  const [selectedWindow, setSelectedWindow] = useState<ReportWindow>(landingWindows[2]);
  const [includeProvisional, setIncludeProvisional] = useState(false);
  const [pulse, setPulse] = useState(0);
  const windowTransactions = useMemo(() => landingTransactionsForWindow(selectedWindow), [selectedWindow]);
  const summary = useMemo(
    () => calculateSpending(windowTransactions, { includeProvisional }),
    [includeProvisional, windowTransactions],
  );
  const reviewCount = windowTransactions.filter((transaction) => transaction.status !== 'confirmed').length;

  useEffect(() => {
    const interval = window.setInterval(() => setPulse((current) => current + 1), 5000);
    return () => window.clearInterval(interval);
  }, []);

  return (
    <main className="landing-page">
      <div className="landing-rule-field" aria-hidden="true" />
      <header className="landing-header">
        <a className="landing-brand" href="/" aria-label="Border Ledger home">
          <span className="brand-mark" aria-hidden="true"><span>↗</span><span>↙</span></span>
          <span><strong>Border Ledger</strong><small>private spending desk</small></span>
        </a>
        <nav className="landing-nav" aria-label="Landing page navigation">
          <a href="#how-it-works">How it works</a>
          <a href="#boundaries">Boundaries</a>
        </nav>
      </header>

      <div className="landing-body">
        <section className="landing-hero" aria-labelledby="landing-title">
          <div className="landing-hero-copy">
            <h1 id="landing-title">See the whole border, <em>one ledger at a time.</em></h1>
            <p className="landing-lede">Track spending in CAD and CNY. See which transactions are confirmed and which still need review.</p>
            <div className="landing-actions">
              <a className="primary-button landing-primary-action" href="/app">Enter private ledger <ArrowUpRight size={16} /></a>
            </div>
            <div className="landing-trust-note"><ShieldCheck size={16} /><span>Bank passwords never enter the ledger. Your workspace stays behind its own access boundary.</span></div>
          </div>

          <LandingLedgerSnapshot
            selectedWindow={selectedWindow}
            setSelectedWindow={setSelectedWindow}
            includeProvisional={includeProvisional}
            onToggleProvisional={() => setIncludeProvisional((current) => !current)}
            windowTransactions={windowTransactions}
            summary={summary}
            reviewCount={reviewCount}
            pulse={pulse}
          />
        </section>

        <section id="how-it-works" className="landing-story" aria-labelledby="story-title">
          <div className="landing-story-intro">
            <h2 id="story-title">Make the uncertain parts legible.</h2>
            <p>Border Ledger is built for the quiet work after a payment happens: bringing sources together, checking what belongs, and knowing why a total moved.</p>
          </div>
          <div className="landing-sequence">
            <article className="landing-sequence-row">
              <div className="landing-sequence-icon"><CloudUpload size={19} /></div>
              <div><h3>Bring in the source</h3><p>Connect a supported bank feed or import a statement locally. Every entry keeps its original currency and date.</p></div>
              <span className="landing-sequence-tag">IMPORT</span>
            </article>
            <article className="landing-sequence-row">
              <div className="landing-sequence-icon"><BadgeCheck size={19} /></div>
              <div><h3>Check before it counts</h3><p>Transfers, refunds, and provisional alerts stay distinct so a tidy total never hides a messy source.</p></div>
              <span className="landing-sequence-tag">REVIEW</span>
            </article>
            <article className="landing-sequence-row">
              <div className="landing-sequence-icon"><ShieldCheck size={19} /></div>
              <div><h3>Trust the shape of it</h3><p>Read CAD and CNY side by side, then choose when a converted view is useful—and see the rate date with it.</p></div>
              <span className="landing-sequence-tag">RECONCILE</span>
            </article>
          </div>
        </section>

        <section id="boundaries" className="landing-boundaries" aria-labelledby="boundaries-title">
          <div className="landing-boundaries-copy">
            <h2 id="boundaries-title">The ledger keeps its boundaries.</h2>
            <p>Personal finance should feel clear without asking you to trade away control. The private workspace is designed around explicit inputs, visible states, and small decisions you can undo.</p>
          </div>
          <div className="landing-boundary-table">
            <div><span>Source of truth</span><strong>Statements stay reviewable</strong></div>
            <div><span>Currency policy</span><strong>CAD and CNY stay separate</strong></div>
            <div><span>Access boundary</span><strong>Private workspace via Cloudflare Access</strong></div>
          </div>
        </section>

        <section className="landing-cta-band" aria-labelledby="cta-title">
          <div><h2 id="cta-title">Start with a clearer view.</h2><p>Your workspace is ready when you are.</p></div>
          <a className="primary-button landing-band-action" href="/app">Enter private ledger <ArrowUpRight size={16} /></a>
        </section>
      </div>

      <footer className="landing-footer">
        <span>Border Ledger · private spending desk</span>
        <span>Public page values are representative. Your ledger stays private.</span>
      </footer>
    </main>
  );
}

function LandingLedgerSnapshot({
  selectedWindow,
  setSelectedWindow,
  includeProvisional,
  onToggleProvisional,
  windowTransactions,
  summary,
  reviewCount,
  pulse,
}: {
  selectedWindow: ReportWindow;
  setSelectedWindow: (window: ReportWindow) => void;
  includeProvisional: boolean;
  onToggleProvisional: () => void;
  windowTransactions: Transaction[];
  summary: CurrencyTotals;
  reviewCount: number;
  pulse: number;
}) {
  const chartData = landingChartDataForWindow(selectedWindow);
  const chartMax = Math.max(...chartData.map((entry) => entry.CAD + entry.CNY), 1);
  const statusLabel = includeProvisional ? 'Provisional included' : 'Confirmed only';
  const activity = windowTransactions.slice(0, 3);

  return (
    <section className="landing-snapshot" aria-label="Interactive ledger snapshot">
      <div className="landing-snapshot-topline">
        <div><p className="snapshot-kicker">LIVE LEDGER SNAPSHOT</p><h2>What the ledger keeps visible</h2></div>
        <span className="snapshot-updated"><span className="live-dot" />{pulse % 2 === 0 ? 'Updated moments ago' : 'Updated just now'}</span>
      </div>
      <div className="landing-window-picker" role="group" aria-label="Snapshot reporting window">
        {landingWindows.map((window) => (
          <button key={window.key} type="button" className={selectedWindow.key === window.key ? 'is-selected' : ''} onClick={() => setSelectedWindow(window)} aria-pressed={selectedWindow.key === window.key}>
            {window.label}
          </button>
        ))}
      </div>
      <div className="landing-snapshot-total">
        <span className="snapshot-label">CONFIRMED SPENDING · {selectedWindow.label.toUpperCase()}</span>
        <strong>{formatMoney(summary.CAD, 'CAD')}</strong>
        <span>{statusLabel} · after transfers and refunds</span>
      </div>
      <div className="landing-currency-grid">
        <div className="landing-currency-cell cad"><span>CAD</span><strong>{formatMoney(summary.CAD, 'CAD')}</strong><small>Canadian dollars</small></div>
        <div className="landing-currency-cell cny"><span>CNY</span><strong>{formatMoney(summary.CNY, 'CNY')}</strong><small>Chinese yuan</small></div>
      </div>
      <div className="landing-snapshot-controls">
        <button type="button" className="landing-toggle" onClick={onToggleProvisional} aria-pressed={includeProvisional}><span className={`landing-toggle-track ${includeProvisional ? 'is-on' : ''}`} aria-hidden="true"><span /></span>Include provisional alerts</button>
        <span>{reviewCount} held outside confirmed totals</span>
      </div>
      <div className="landing-mini-chart" role="img" aria-label={`${selectedWindow.label} spending rhythm in CAD and CNY`}>
        <div className="landing-mini-chart-labels"><span>spending rhythm</span><span>{selectedWindow.label.toUpperCase()}</span></div>
        <div className="landing-mini-bars">{chartData.map((entry) => <span key={entry.day} className="landing-mini-column"><i className="landing-mini-bar cny" style={{ height: `${Math.max(3, (entry.CNY / chartMax) * 100)}%` }} /><i className="landing-mini-bar cad" style={{ height: `${Math.max(3, (entry.CAD / chartMax) * 100)}%` }} /></span>)}</div>
      </div>
      <div className="landing-activity">
        <div className="landing-activity-heading"><span>Recent ledger entries</span><span>{windowTransactions.length} records</span></div>
        {activity.map((transaction) => <div className="landing-activity-row" key={transaction.id}><span className={`landing-activity-mark ${transaction.currency.toLowerCase()}`} /><strong>{transaction.merchant}</strong><span>{formatMoney(Math.abs(transaction.amountMinor), transaction.currency, { signDisplay: 'never' })}</span><small className={`landing-activity-state ${transaction.status}`}>{transaction.status === 'needs_review' ? 'Review' : transaction.status === 'provisional' ? 'Provisional' : 'Confirmed'}</small></div>)}
      </div>
    </section>
  );
}

function WorkspaceStatePanel({ status, error, onRetry }: { status: 'loading' | 'error' | 'empty'; error: string | null; onRetry: () => void }) {
  if (status === 'loading') {
    return <section className="panel workspace-state-panel" role="status" aria-live="polite"><div className="workspace-state-mark"><RefreshCw size={19} className="is-spinning" /></div><p className="eyebrow">PRIVATE WORKSPACE</p><h1>Loading your private ledger</h1><p>Reading the latest accounts and confirmed activity from the protected workspace.</p></section>;
  }
  if (status === 'error') {
    return <section className="panel workspace-state-panel is-error" role="alert"><div className="workspace-state-mark"><CircleAlert size={19} /></div><p className="eyebrow">PRIVATE WORKSPACE</p><h1>Could not load your private ledger</h1><p>{error ?? 'The protected workspace did not return a usable response.'}</p><button type="button" className="outline-button" onClick={onRetry}>Retry loading data <RefreshCw size={15} /></button></section>;
  }
  return <section className="panel workspace-state-panel" role="status"><div className="workspace-state-mark"><Database size={19} /></div><p className="eyebrow">PRIVATE WORKSPACE</p><h1>No confirmed activity yet</h1><p>Your private workspace is connected, but there are no ledger records to summarize. Connect a source or import a statement to begin.</p></section>;
}

function OverviewPeriodHeading({window, timeZone}: {window: ReportWindow; timeZone: ReportingTimezone}) {
  const dates = window.start === window.end
    ? formatReportingDay(window.end, timeZone)
    : `${formatDate(window.start, { year: window.start.slice(0, 4) !== window.end.slice(0, 4) ? 'numeric' : undefined })} – ${formatDate(window.end, { year: 'numeric' })}`;
  return <div><h1>Spending</h1><p className="reporting-period">{dates}</p></div>;
}

function Overview({
  selectedWindow,
  report,
  monthReport,
  preferredCurrency,
  includeProvisional,
  setIncludeProvisional,
  transactions,
  onNavigate,
}: {
  selectedWindow: ReportWindow;
  report: OverviewReport;
  monthReport: OverviewReport;
  preferredCurrency: CurrencyCode | null;
  includeProvisional: boolean;
  setIncludeProvisional: (value: boolean) => void;
  transactions: Transaction[];
  onNavigate: (view: View) => void;
}) {
  const latest = [...transactions].sort((left, right) => right.date.localeCompare(left.date)).filter((transaction) => transaction.kind === 'expense' || transaction.kind === 'refund').slice(0, 5);
  const reviewTransactions = transactions.filter((transaction) => transaction.status === 'needs_review'
    && transaction.date >= selectedWindow.start && transaction.date <= selectedWindow.end).slice(0, 3);
  const reviewCount = report.reviewCount;

  return (
    <>
      <OverviewSpendingTotals report={report} monthReport={monthReport} selectedWindow={selectedWindow} preferredCurrency={preferredCurrency} includeProvisional={includeProvisional} />

      {report.fx.chineseBankBand ? <ChineseBankBandView band={report.fx.chineseBankBand} /> : null}

      <div className="summary-toolbar">
        <label className="switch-label"><input type="checkbox" checked={includeProvisional} onChange={(event) => setIncludeProvisional(event.target.checked)} /><span>Include provisional alerts</span></label>
      </div>

      <section className="overview-grid">
        <div className="review-panel">
          <div className="section-heading"><h2>Review</h2></div>
          <div className="review-callout"><strong>{reviewCount} {reviewCount === 1 ? 'record needs review' : 'records need review'}</strong></div>
          <div className="review-list">
            {reviewTransactions.map((transaction) => <ReviewRow key={transaction.id} label={transaction.merchant} detail={`${formatMoney(Math.abs(transaction.amountMinor), transaction.currency, { signDisplay: 'never' })} · ${formatDate(transaction.date)}`} />)}
          </div>
          <button className="outline-button" onClick={() => onNavigate('imports')}>Open review desk <ArrowUpRight size={15} aria-hidden="true" /></button>
        </div>
        <OverviewTrend report={report} includeProvisional={includeProvisional} selectedWindow={selectedWindow} preferredCurrency={preferredCurrency} />
      </section>

      <section className="table-panel overview-ledger">
        <div className="section-heading table-heading"><h2>Latest ledger entries</h2><button className="text-button" onClick={() => onNavigate('transactions')}>View all <ArrowUpRight size={14} /></button></div>
        <TransactionTable transactions={latest} compact />
      </section>

      <div className="wealth-overview-actions">
        <button type="button" className="text-button" onClick={() => onNavigate('wealth')}>Open Wealth <BarChart3 size={14} /></button>
        <button type="button" className="text-button" onClick={() => onNavigate('accounts')}>Set reporting rules <Settings2 size={14} /></button>
      </div>
    </>
  );
}

function OverviewSpendingTotals({ report, monthReport, selectedWindow, preferredCurrency, includeProvisional }: {
  report: OverviewReport;
  monthReport: OverviewReport;
  selectedWindow: ReportWindow;
  preferredCurrency: CurrencyCode | null;
  includeProvisional: boolean;
}) {
  const summary = reportTotals(report, includeProvisional);
  const reportingCurrency = report.reportingCurrency;
  const conversion = reportConversionState(report, includeProvisional);
  const convertedTotal = convertedReportTotal(report, includeProvisional);
  const currencies = orderedCurrencies(Object.keys(summary), preferredCurrency);
  const primaryCurrency = reportingCurrency ?? currencies[0];
  return (
    <section className="spending-summary" aria-label="Spending summary">
      {reportingCurrency && <p className="spending-format">Converted spending</p>}
      {reportingCurrency
        ? <SpendingAmounts currencies={[reportingCurrency]} totals={{ [reportingCurrency]: convertedTotal }} />
        : <SpendingAmounts currencies={currencies} totals={summary} />}
      {conversion && <ConversionStatus conversion={conversion} unavailable={report.fx.unavailableSourceCurrencies} />}
      <p className="spending-basis"><strong>{includeProvisional ? 'Confirmed + provisional' : 'Confirmed only'}</strong><span>Transfers excluded, refunds netted</span></p>
      {reportingCurrency && <div className="spending-source">
        {currencies.length > 0 && <><h2>Source amounts</h2><SpendingAmounts currencies={currencies} totals={summary} /></>}
        <details><summary>Rate coverage</summary><SourceConversionNote report={report} includeProvisional={includeProvisional} /></details>
      </div>}
      {selectedWindow.key !== 'month' && primaryCurrency && <MonthSpending report={monthReport} currency={primaryCurrency} includeProvisional={includeProvisional} />}
    </section>
  );
}

function MonthSpending({ report, currency, includeProvisional }: { report: OverviewReport; currency: CurrencyCode; includeProvisional: boolean }) {
  const amount = report.reportingCurrency ? convertedReportTotal(report, includeProvisional) : reportTotals(report, includeProvisional)[currency];
  if (amount === undefined) return null;
  if (amount === null) return <p className="summary-month">This month: unavailable</p>;
  const partial = reportConversionState(report, includeProvisional) === 'partial';
  return <p className="summary-month">This month: {formatMoney(amount, currency, { style: 'decimal' })} {currency}{partial ? ' (partial conversion)' : ''}</p>;
}

function SpendingAmounts({ currencies, totals }: { currencies: string[]; totals: Record<string, number | null> }) {
  if (currencies.length === 0) return <p className="spending-empty">No spending in this period</p>;
  return <dl className="spending-amounts">{currencies.map((currency) => {
    const amount = totals[currency];
    return <div key={currency} className="spending-amount-row">
      <dt>{currency}</dt><dd>{amount === null ? 'Unavailable' : formatMoney(amount, currency, { style: 'decimal' })}</dd>
    </div>;
  })}</dl>;
}

function ConversionStatus({ conversion, unavailable }: { conversion: 'complete' | 'partial' | 'unavailable'; unavailable: string[] }) {
  if (conversion === 'complete') return <p className="spending-format"><strong>Complete conversion</strong> · Frankfurter daily rates locked to purchase dates.</p>;
  return <div className="fx-report-status" role="alert">
    <CircleAlert size={18} aria-hidden="true" />
    <div><strong>{conversion === 'partial' ? 'Partial conversion' : 'Converted total unavailable'}</strong>
      <p>{unavailable.length > 0 ? `Unavailable source currencies: ${unavailable.join(', ')}.` : 'Some source rates were unavailable.'} {conversion === 'partial' ? 'Covered amounts use Frankfurter rates locked to purchase dates.' : 'Source totals remain usable.'}</p>
    </div>
  </div>;
}

function ChineseBankBandView({ band }: { band: ChineseBankBand }) {
  const lower = formatMoney(band.lowerMinorUnits, band.currency, { signDisplay: 'never' });
  const upper = formatMoney(band.upperMinorUnits, band.currency, { signDisplay: 'never' });
  const base = formatMoney(band.baseMinorUnits, band.currency, { signDisplay: 'never' });
  const description = `${lower} to ${upper} ${band.currency}; ±1.5% Chinese bank settlement estimate; CNY spending excluded.`;
  return <aside className="fx-band" role="note" aria-label={description}><div className="fx-band-heading"><span>CHINESE BANK SETTLEMENT RANGE</span><span>SERVER ESTIMATE</span></div><strong>{lower} – {upper} {band.currency}</strong><p>±1.5% Chinese bank settlement estimate; CNY spending excluded.</p><small>Based on {base} of eligible non-CNY Bank of China spending.</small></aside>;
}


type OverviewTrendProps = { report: OverviewReport; includeProvisional: boolean; selectedWindow: ReportWindow; preferredCurrency: CurrencyCode | null };

function OverviewTrend({ report, includeProvisional, selectedWindow, preferredCurrency }: OverviewTrendProps) {
  const [range, setRange] = useState<ChartRange>('daily');
  const [chosenCurrency, setChosenCurrency] = useState<CurrencyCode | null>(null);
  const currencies = chartCurrenciesForReport(report, preferredCurrency);
  const currency = chosenCurrency && currencies.includes(chosenCurrency) ? chosenCurrency : currencies[0];
  const unavailable = reportConversionState(report, includeProvisional) === 'unavailable';
  return <div className="chart-panel">
    <div className="section-heading"><h2>Spending trend</h2>{currency && !unavailable && <ChartRangePicker range={range} onChange={setRange} />}</div>
    {currency && !unavailable && <div className="chart-legend">
      {currencies.length > 1 ? <label>Trend currency <select value={currency} onChange={(event) => setChosenCurrency(event.target.value)}>
        {currencies.map((code) => <option key={code} value={code}>{code}</option>)}
      </select></label> : <span>{currency}</span>}
      <span className="chart-period">{chartPeriodLabel(range, selectedWindow)}</span>
    </div>}
    <SpendingChart range={range} report={report} includeProvisional={includeProvisional} selectedWindow={selectedWindow} currency={currency} />
  </div>;
}

function SpendingChart({ range, report, includeProvisional, selectedWindow, currency }: Omit<OverviewTrendProps, 'preferredCurrency'> & { range: ChartRange; currency: CurrencyCode | undefined }) {
  if (reportConversionState(report, includeProvisional) === 'unavailable') {
    return <p className="chart-message">Chart unavailable because no dated rates were available.</p>;
  }
  if (!currency) return <p className="chart-message">No spending to chart for this period.</p>;
  const entries = chartDataForRange(range, report, includeProvisional, selectedWindow);
  const max = Math.max(...entries.map((entry) => Math.abs(entry.totals[currency] ?? 0)), 1);
  const chartLabel = `Bar chart showing ${chartRangeLabels[range].toLowerCase()} spending in ${currency}`;
  return <>
    <div className={`spending-chart${selectedWindow.key === 'custom' && range === 'daily' ? ' custom-daily-chart' : ''}`} role="img" aria-label={chartLabel}>
      <div className="chart-bars">{entries.map((entry) => {
        const amount = entry.totals[currency] ?? 0;
        const direction = amount < 0 ? 'refund' : 'spending';
        return <div className="chart-column" key={entry.day}>
          <div className="bar-track"><span className={`bar${amount < 0 ? ' refund-bar' : ''}`} data-direction={direction} title={`${formatMoney(amount, currency)} ${direction}`} style={{ height: `${(Math.abs(amount) / max) * 100}%` }} /></div>
          <span className="bar-label" title={entry.day}>{selectedWindow.key === 'custom' && range === 'daily' ? entry.day.slice(5).replace('-', '/') : entry.day}</span>
        </div>;
      })}</div>
    </div>
    <CustomChartNote window={selectedWindow} range={range} />
    <details className="chart-data-details">
      <summary>View spending data table</summary>
      <div className="chart-data-scroll"><table className="chart-data-table">
        <caption>{chartLabel}; signed refunds are shown as negative amounts.</caption>
        <thead><tr><th scope="col">Date</th><th scope="col">Currency</th><th scope="col">Amount</th><th scope="col">Type</th></tr></thead>
        <tbody>{entries.map((entry) => {
          const amount = entry.totals[currency] ?? 0;
          return <tr key={entry.day}><th scope="row">{entry.day}</th><td>{currency}</td><td>{formatMoney(amount, currency)}</td><td>{amount < 0 ? 'Refund' : 'Spending'}</td></tr>;
        })}</tbody>
      </table></div>
    </details>
  </>;
}

function ReviewRow({ label, detail }: { label: string; detail: string }) {
  return <div className="review-row"><strong>{label}</strong><small>{detail}</small></div>;
}

function TransactionsView({ accounts, transactions, onExport, api, onChanged }: { accounts: AppAccount[]; transactions: Transaction[]; onExport: () => void; api: LedgerApi; onChanged(): Promise<void> }) {
  const [selectedTransaction, setSelectedTransaction] = useState<Transaction | null>(null);
  const [query, setQuery] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode | 'all'>('all');
  const [category, setCategory] = useState('all');
  const [status, setStatus] = useState<Transaction['status'] | 'all'>('all');
  const [source, setSource] = useState<Transaction['source'] | 'all'>('all');
  const categories = Array.from(new Set(transactions.map((transaction) => transaction.category))).sort();
  const currencies = orderedCurrencies(transactions.map((transaction) => transaction.currency));
  const filtered = filterTransactions(transactions, { query, currency, category, status, source });
  const filterCount = [currency, category, status, source].filter((value) => value !== 'all').length;
  const search = <div className="filter-search">
    <Search size={16} aria-hidden="true" />
    <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search transactions" aria-label="Search transactions" />
    {query ? <button type="button" className="clear-search" onClick={() => setQuery('')} aria-label="Clear search"><X size={15} /></button> : null}
  </div>;

  return <div className="transactions-page">
    <h1 className="compact-page-title">Transactions</h1>
    <ManualTransactions accounts={accounts} api={api} onChanged={onChanged} toolbar={search}>
      <details className="transaction-tools">
        <summary>Filters and export{filterCount ? ` (${filterCount} active)` : ''}</summary>
        <div className="filter-selects">
          <label><span>Currency</span><select value={currency} onChange={(event) => setCurrency(event.target.value as CurrencyCode | 'all')}>
            <option value="all">All currencies</option>{currencies.map((item) => <option key={item} value={item}>{item}</option>)}
          </select></label>
          <label><span>Category</span><select value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="all">All categories</option>{categories.map((item) => <option key={item} value={item}>{item}</option>)}
          </select></label>
          <label><span>State</span><select value={status} onChange={(event) => setStatus(event.target.value as Transaction['status'] | 'all')}>
            <option value="all">All states</option><option value="confirmed">Confirmed</option><option value="provisional">Provisional</option><option value="needs_review">Needs review</option>
          </select></label>
          <label><span>Source</span><select value={source} onChange={(event) => setSource(event.target.value as Transaction['source'] | 'all')} aria-label="Source">
            <option value="all">All sources</option><option value="plaid">Plaid</option><option value="statement">Statement</option><option value="alert">BOC alert</option><option value="manual">Manual</option><option value="lunchflow">Lunch Flow</option>
          </select></label>
          <button type="button" className="outline-button" onClick={onExport}><FileCheck2 size={16} /> Export ledger</button>
        </div>
      </details>
      <ActivityRecords transactions={filtered} onOpen={setSelectedTransaction} />
    </ManualTransactions>
    {selectedTransaction ? <TransactionDetail transaction={selectedTransaction} api={api} onChanged={onChanged} onClose={() => setSelectedTransaction(null)} /> : null}
  </div>;
}

async function sha256File(file: File) {
  if (!crypto.subtle) throw new Error('The statement could not be identified safely.');
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('');
}

type ImportPreview = ReturnType<typeof parseStatementCsv> & { filename: string; fileSha256: string | null };

function ImportPreviewPanel({ preview, saving, onClear, onCommit }: { preview: ImportPreview; saving: boolean; onClear: () => void; onCommit: () => void }) {
  const rowCount = preview.transactions.length;
  const issueCount = preview.errors.length;
  const rowLabel = rowCount === 1 ? 'row' : 'rows';
  return <section className="panel table-panel statement-preview" aria-labelledby="statement-preview-title">
    <div className="table-heading">
      <div className="section-heading">
        <h2 id="statement-preview-title">Statement preview</h2>
        <button type="button" className="quiet-button" disabled={saving} onClick={onClear}>Clear preview <X size={14} /></button>
      </div>
      <p className="statement-filename">{preview.filename}</p>
      <p role="status">
        {issueCount ? `${rowCount} valid ${rowLabel} · ${issueCount} ${issueCount === 1 ? 'issue' : 'issues'} to fix` : `${rowCount} ${rowLabel} ready`}
      </p>
      {issueCount ? <div className="statement-issues">
        <p>Correct the CSV and choose it again.</p>
        <ul>{preview.errors.map((error) => <li key={error}>{error}</li>)}</ul>
      </div> : rowCount ? <button type="button" className="primary-button" onClick={onCommit} disabled={saving}>
        {saving ? 'Saving…' : `Commit ${rowCount} ${rowLabel}`} <ArrowUpRight size={15} />
      </button> : <p>The CSV has no transactions. Choose a statement with data rows.</p>}
    </div>
    {rowCount ? <TransactionTable transactions={preview.transactions} compact /> : null}
  </section>;
}

function ImportsView({ accounts, reviewTransactions, api, notice, onChanged, onImport, onClearNotice }: {
  accounts: AppAccount[];
  reviewTransactions: Transaction[];
  api: LedgerApi;
  notice: string | null;
  onChanged(): Promise<void>;
  onImport(transactions: Transaction[], errors: string[], fileSha256: string | null, filename: string): Promise<boolean>;
  onClearNotice(): void;
}) {
  const [selectedTransaction, setSelectedTransaction] = useState<Transaction | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [selectedAccount, setSelectedAccount] = useState('');
  const [phase, setPhase] = useState<'reading' | 'saving' | null>(null);
  const account = accounts.find((item) => item.id === selectedAccount) ?? accounts[0];
  const fileInputDisabled = !account || phase !== null;

  const loadFile = async (file: File) => {
    if (!account || phase) return;
    const filename = file.name || 'statement.csv';
    onClearNotice();
    setPreview(null);
    setPhase('reading');
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('Statement files are limited to 10 MiB.');
      const fileSha256 = await sha256File(file);
      const result = parseStatementCsv(await file.text(), { accountId: account.id, source: 'statement', defaultCurrency: account.currency, fileSha256 });
      setPreview({ ...result, fileSha256, filename });
    } catch (error) {
      setPreview({ transactions: [], errors: [error instanceof Error ? error.message : 'Could not read the statement.'], filename, fileSha256: null });
    } finally {
      setPhase(null);
    }
  };

  const commitPreview = async () => {
    if (!preview || phase) return;
    setPhase('saving');
    try {
      if (await onImport(preview.transactions, preview.errors, preview.fileSha256, preview.filename)) setPreview(null);
    } finally {
      setPhase(null);
    }
  };

  return <>
    <h1 className="compact-page-title">Import &amp; review</h1>
    {notice ? <div className="notice-banner statement-notice" role="status"><span>{notice}</span><button type="button" className="icon-button" onClick={onClearNotice} aria-label="Dismiss import notice"><X size={16} /></button></div> : null}
    <div className="review-desk">
      <LedgerReview transactions={reviewTransactions} onOpen={setSelectedTransaction} />
      <section className="import-panel" id="statement-import" tabIndex={-1}>
        <h2>Import a statement</h2>
        <label className="account-select">
          <span>Import into</span>
          <select value={account?.id ?? ''} disabled={fileInputDisabled} onChange={(event) => { setSelectedAccount(event.target.value); setPreview(null); onClearNotice(); }}>
            {!account ? <option value="">No accounts available</option> : null}
            {accounts.map((item) => <option key={item.id} value={item.id}>{item.institution} · {item.name} · {item.currency}</option>)}
          </select>
        </label>
        <label className={`dropzone${dragActive ? ' is-dragging' : ''}`}
          onDragOver={(event) => { event.preventDefault(); if (!fileInputDisabled) setDragActive(true); }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(event) => { event.preventDefault(); setDragActive(false); const file = event.dataTransfer.files[0]; if (file) void loadFile(file); }}
        >
          <input type="file" accept=".csv,text/csv" aria-label="Statement CSV" aria-describedby="statement-format" disabled={fileInputDisabled}
            onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void loadFile(file); }} />
          <UploadCloud size={20} aria-hidden="true" />
          <strong>Choose a statement CSV</strong>
          <span>or drop it here</span>
        </label>
        <p id="statement-format" className="import-format">UTF-8 CSV up to 10 MiB. Include Date, Description and Amount. Currency defaults to the selected account when the column is omitted.</p>
        {phase === 'reading' ? <p role="status">Reading statement…</p> : null}
      </section>
    </div>
    {preview ? <ImportPreviewPanel preview={preview} saving={phase === 'saving'} onClear={() => { setPreview(null); onClearNotice(); }} onCommit={() => { void commitPreview(); }} /> : null}
    {selectedTransaction ? <TransactionDetail transaction={selectedTransaction} api={api} onChanged={onChanged} onClose={() => setSelectedTransaction(null)} /> : null}
  </>;
}

function PlaidAccountSelectionDialog({
  connection,
  busy,
  onConfirm,
  onCancel,
}: {
  connection: PendingPlaidConnection;
  busy: boolean;
  onConfirm: (accountIds: string[]) => void;
  onCancel: () => void;
}) {
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>(() => connection.accounts.map((account) => account.id));

  return <section className="plaid-selection-dialog" aria-labelledby="plaid-account-selection-title">
    <div className="section-heading"><div><p className="eyebrow">PLAID ACCOUNT ACCESS</p><h2 id="plaid-account-selection-title">Choose which accounts to connect</h2></div><ShieldCheck size={20} className="section-icon" /></div>
    <p className="plaid-selection-copy"><strong>{connection.institutionName}</strong> returned these accounts. Only the ones you choose will be stored and synced.</p>
    <div className="plaid-account-list">
      {connection.accounts.map((account) => {
        const checked = selectedAccountIds.includes(account.id);
        return <label key={account.id} className={`plaid-account-option ${checked ? 'is-selected' : ''}`}>
          <input type="checkbox" checked={checked} onChange={() => setSelectedAccountIds((current) => checked ? current.filter((id) => id !== account.id) : [...current, account.id])} />
          <span><strong>{account.name}</strong><small>{account.type}{account.subtype ? ` · ${account.subtype}` : ''}{account.mask ? ` ·••${account.mask}` : ''}</small></span>
        </label>;
      })}
    </div>
    <div className="plaid-selection-actions"><button type="button" className="quiet-button" onClick={onCancel} disabled={busy}>Cancel</button><button type="button" className="primary-button" onClick={() => onConfirm(selectedAccountIds)} disabled={busy || selectedAccountIds.length === 0}>{busy ? 'Saving secure connection…' : `Connect ${selectedAccountIds.length} account${selectedAccountIds.length === 1 ? '' : 's'}`} <ArrowUpRight size={15} /></button></div>
  </section>;
}

function AccountsView({
  api,
  accounts,
  connectionBusy,
  connectionNotice,
  connectionNoticeError,
  pendingConnection,
  reportingTimezone,
  weekStartsOn,
  preferredCurrency,
  preferencesBusy,
  onReportingPreferencesChange,
  onConnect,
  onConfirmConnection,
  onCancelConnection,
  onSync,
  onDisconnect,
  onNavigate,
  onWorkspaceRefresh,
}: {
   api: LedgerApi;
  accounts: AppAccount[];
  connectionBusy: boolean;
  connectionNotice: string | null;
  connectionNoticeError: boolean;
  pendingConnection: PendingPlaidConnection | null;
  reportingTimezone: ReportingTimezone;
  weekStartsOn: WeekStartsOn;
  preferredCurrency: CurrencyCode | null;
  preferencesBusy: boolean;
  onReportingPreferencesChange: (next: { reportingTimezone: ReportingTimezone; weekStartsOn: WeekStartsOn; preferredCurrency: CurrencyCode | null }) => void;
  onConnect: () => void;
  onConfirmConnection: (accountIds: string[]) => void;
  onCancelConnection: () => void;
  onSync: () => void;
  onDisconnect: (itemId: string, institution: string) => void;
  onNavigate: (view: View) => void;
  onWorkspaceRefresh: () => Promise<void>;
}) {
  const [policyOpen, setPolicyOpen] = useState(false);

  return <>
    <h1 className="compact-page-title">Accounts &amp; settings</h1>
    <nav className="account-settings-links" aria-label="Account settings">
      <a className="text-button" href="#reporting-settings">Reporting</a>
      <a className="text-button" href="#category-settings">Categories</a>
      <a className="text-button" href="#data-policy">Data policy</a>
    </nav>
    {accounts.length ? <section className="account-grid" aria-label="Accounts">
      {accounts.map((account) => <AccountCard key={account.id} account={account} connectionBusy={connectionBusy} onSync={onSync} onDisconnect={onDisconnect} onNavigate={onNavigate} />)}
    </section> : null}
    {pendingConnection ? <PlaidAccountSelectionDialog connection={pendingConnection} busy={connectionBusy} onConfirm={onConfirmConnection} onCancel={onCancelConnection} /> : null}
    <section className="panel add-account-card">
      <h2>Plaid bank connection</h2>
      <p>Connect a supported bank through Plaid. Bank credentials stay with your bank or Plaid.</p>
      {connectionNotice ? <div className={`connection-notice ${connectionNoticeError ? 'is-error' : ''}`} role="status">{connectionNotice}</div> : null}
      <div className="account-connection-actions">
        <button type="button" className="outline-button" onClick={onConnect} disabled={connectionBusy}><Landmark size={16} />{connectionBusy ? 'Opening secure link…' : 'Start bank connection'}</button>
        <button type="button" className="quiet-button" onClick={onSync} disabled={connectionBusy}><RefreshCw size={16} className={connectionBusy ? 'is-spinning' : undefined} /> Refresh Plaid bank data</button>
      </div>
    </section>
    <LunchFlowSection onWorkspaceRefresh={onWorkspaceRefresh} />
    <section className="settings-layout">
      <section id="reporting-settings" className="panel settings-panel" tabIndex={-1}>
        <h2>Reporting settings</h2>
        <div className="settings-row">
          <div><strong>Total spending currency</strong><span>Used by Overview and AI analysis. Original amounts and missing rates stay visible.</span></div>
          <select value={preferredCurrency ?? ''} disabled={preferencesBusy} onChange={(event) => onReportingPreferencesChange({ reportingTimezone, weekStartsOn, preferredCurrency: event.target.value ? event.target.value as CurrencyCode : null })} aria-label="Preferred reporting currency">
            <option value="">Source currencies (no conversion)</option>{supportedCurrencyCodes.map((code) => <option key={code} value={code}>{code} — reporting target</option>)}
          </select>
        </div>
        <div className="settings-row">
          <div><strong>Reporting timezone</strong><span>Sets the reporting window. Original dates are preserved.</span></div>
          <select value={reportingTimezone} disabled={preferencesBusy} onChange={(event) => onReportingPreferencesChange({ reportingTimezone: event.target.value as ReportingTimezone, weekStartsOn, preferredCurrency })} aria-label="Reporting timezone">
            <option value="America/Toronto">America/Toronto</option><option value="Asia/Shanghai">Asia/Shanghai</option>
          </select>
        </div>
        <div className="settings-row">
          <div><strong>Week starts on</strong><span>Used by the “This week” window.</span></div>
          <select value={weekStartsOn} disabled={preferencesBusy} onChange={(event) => onReportingPreferencesChange({ reportingTimezone, weekStartsOn: event.target.value as WeekStartsOn, preferredCurrency })} aria-label="Week start">
            <option value="monday">Monday</option><option value="sunday">Sunday</option>
          </select>
        </div>
      </section>
      <section id="data-policy" className="panel privacy-panel" tabIndex={-1}>
        <h2>Data policy</h2>
        <button type="button" className="text-button" onClick={() => setPolicyOpen((open) => !open)} aria-expanded={policyOpen} aria-controls="data-policy-details">
          {policyOpen ? 'Hide the data policy' : 'Read the data policy'} <ArrowUpRight size={14} />
        </button>
        {policyOpen ? <div id="data-policy-details" className="policy-details" role="region" aria-label="Data policy">
          <strong>This browser never receives bank passwords.</strong>
          <span>Statements are parsed locally before review. Cloudflare Access protects the private workspace.</span>
        </div> : null}
      </section>
      <div id="category-settings" className="panel category-settings-panel" tabIndex={-1}><CategoryManager api={api} onChanged={() => { void onWorkspaceRefresh(); }} /></div>
    </section>
  </>;
}

function AccountCard({ account, connectionBusy, onSync, onDisconnect, onNavigate }: { account: AppAccount; connectionBusy: boolean; onSync: () => void; onDisconnect: (itemId: string, institution: string) => void; onNavigate: (view: View) => void }) {
  const isConnected = account.status === 'connected';
  const isLunchFlow = account.provider === 'lunchflow';
  const isPlaid = account.provider === 'plaid' || (account.provider === null && Boolean(account.plaidItemId));
  const providerSuffix = isLunchFlow ? ' · Lunch Flow' : isPlaid ? ' · Plaid' : '';
  const [optionsOpen, setOptionsOpen] = useState(false);
  const {container:optionsRef,dismiss:dismissOptions}=useDismissible(optionsOpen,()=>setOptionsOpen(false));
  const optionsId = useId();
  const optionsPanelId = `${optionsId}-panel`;
  const optionsTitleId = `${optionsId}-title`;

  return (
    <div className={`panel account-card ${account.currency.toLowerCase()}`} ref={optionsRef}>
      <div className="account-card-top"><div className="institution-mark">{isLunchFlow ? 'LF' : account.institution === 'RBC Royal Bank' ? 'RBC' : 'BOC'}</div><StateBadge status={isConnected ? 'confirmed' : 'provisional'} /></div>
      <p className="account-institution">{account.institution}{providerSuffix}</p>
      <h2>{account.name}</h2>
      <div className="account-currency"><span>{account.currency}</span><span>{account.kind}</span></div>
      <div className="account-card-foot"><span>{isConnected ? <><span className="live-dot" /> Last synced {syncTimestampLabel(account.lastSyncedAt)}</> : <><CircleAlert size={14} /> Import only · connection needed</>}</span><button type="button" className={`icon-button ${optionsOpen ? 'is-active' : ''}`} aria-label={`${optionsOpen ? 'Close' : 'Open'} ${account.name} options`} aria-expanded={optionsOpen} aria-controls={optionsPanelId} onClick={() => setOptionsOpen((open) => !open)}><MoreHorizontal size={17} /></button></div>
      {optionsOpen ? <AccountOptions account={account} connectionBusy={connectionBusy} isConnected={isConnected} isLunchFlow={isLunchFlow} isPlaid={isPlaid} optionsPanelId={optionsPanelId} optionsTitleId={optionsTitleId} onClose={dismissOptions} onSync={onSync} onDisconnect={onDisconnect} onNavigate={onNavigate} /> : null}
    </div>
  );
}

function AccountOptionsActions({ account, connectionBusy, isConnected, isLunchFlow, isPlaid, onSync, onDisconnect, onNavigate }: { account: AppAccount; connectionBusy: boolean; isConnected: boolean; isLunchFlow: boolean; isPlaid: boolean; onSync: () => void; onDisconnect: (itemId: string, institution: string) => void; onNavigate: (view: View) => void }) {
  if (isConnected && isPlaid) return <><button type="button" className="outline-button" onClick={onSync} disabled={connectionBusy}><RefreshCw size={15} className={connectionBusy ? 'is-spinning' : undefined} />{connectionBusy ? 'Refreshing Plaid…' : 'Refresh Plaid bank data'}</button>{account.plaidItemId ? <button type="button" className="quiet-button disconnect-button" onClick={() => onDisconnect(account.plaidItemId!, account.institution)} disabled={connectionBusy}>Disconnect Plaid connection</button> : null}</>;
  if (isLunchFlow) return <p className="account-options-copy">Use the Lunch Flow controls below to refresh this account.</p>;
  if (!isConnected) return <button type="button" className="outline-button" onClick={() => onNavigate('imports')}><FileUp size={15} />Open import &amp; review <ArrowUpRight size={15} /></button>;
  return null;
}

function AccountOptions({ account, connectionBusy, isConnected, isLunchFlow, isPlaid, optionsPanelId, optionsTitleId, onClose, onSync, onDisconnect, onNavigate }: { account: AppAccount; connectionBusy: boolean; isConnected: boolean; isLunchFlow: boolean; isPlaid: boolean; optionsPanelId: string; optionsTitleId: string; onClose: () => void; onSync: () => void; onDisconnect: (itemId: string, institution: string) => void; onNavigate: (view: View) => void }) {
  return <section id={optionsPanelId} className="account-options" role="region" aria-labelledby={optionsTitleId}>
    <div className="account-options-heading">
      <h3 id={optionsTitleId}>Account options</h3>
      <button type="button" className="icon-button" aria-label="Close account options" onClick={onClose}><X size={16} /></button>
    </div>
    <AccountOptionsActions account={account} connectionBusy={connectionBusy} isConnected={isConnected} isLunchFlow={isLunchFlow} isPlaid={isPlaid} onSync={onSync} onDisconnect={onDisconnect} onNavigate={onNavigate} />
  </section>;
}

export default App;
