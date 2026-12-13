import { systemMessage, translatePlural, type Locale } from '../shared/i18n';
import { useWebFormats } from './i18n/web-formats';
import { LanguagePicker } from './i18n/LanguagePicker';
import { useWebLanguage } from './i18n/web-language';
import {CategorySpending} from './components/CategorySpending';
import {useDismissible} from './components/useDismissible';
import { TransactionDetail } from './components/TransactionDetail';
import { ActivityRecords, reviewCountLabel } from './components/TransactionRecords';
import { ImportsView } from './components/ImportsView';
import {ChartRangePicker,type ChartRange} from './components/ChartRangePicker';
import {TransactionTable} from './components/TransactionTable';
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
  WalletCards,
  X,
} from 'lucide-react';
import { calculateSpending, filterTransactions } from './domain/ledger';
import { demoAccounts, demoTransactions } from './domain/demo-data';

import { LedgerApiError } from './domain/api';
import { serializeTransactionsCsv } from './domain/export';
import { openPlaidLink, type PlaidAccountMetadata, type PlaidInstitutionMetadata } from './plaid-link';
import { getReportWindows, reportConversionState, type ReportingTimezone, type WeekStartsOn } from './domain/reporting';
import type { ReportWindow, Transaction } from './domain/types';
import { CustomWindowPicker, CustomChartNote } from './components/CustomWindowPicker';
import { supportedCurrencyCodes, type CurrencyCode } from './domain/currencies';
import RecurringView from './components/RecurringView';
import { WealthView } from './components/wealth/WealthView';
import './wealth.css';
import './overview-conversion.css';
import MobileAuthorizationPage from './MobileAuthorizationPage';
import { LunchFlowSection } from './lunchflow';
import { ManualTransactions } from './components/ManualTransactions';
import { CategoryManager } from './components/CategoryManager';
import { SourceConversionNote } from './components/SourceConversionNote';
import { readTheme, setTheme, type Theme } from './theme';
import { mapApiAccount, mapApiPreferences, mapApiTransaction, type AppAccount, type ReportingPreferences } from './workspace-records';
import { mapApiReport, reportRequestPath, type ChineseBankBand, type OverviewReport } from './workspace-report';

import { orderedCurrencies, reportTotals, convertedReportTotal, chartCurrenciesForReport, chartDataForRange, chartEntryLabel, chartPeriodLabel, type CurrencyTotals } from './workspace-report-chart';

export { TransactionTable } from './components/TransactionTable';
export { mapApiReport, reportRequestPath } from './workspace-report';

type View = 'analysis' | 'overview' | 'budget' | 'recurring' | 'wealth' | 'transactions' | 'imports' | 'accounts';
type UtilityPanel = 'notifications' | 'profile' | null;
type AppRoute = 'landing' | 'workspace' | 'mobile-authorization';
const landingWindows: ReportWindow[] = [
  { key: 'today', label: 'Today', start: '2026-10-12', end: '2026-10-12' },
  { key: 'week', label: 'This week', start: '2026-10-06', end: '2026-10-12' },
  { key: 'month', label: 'This month', start: '2026-10-01', end: '2026-10-12' },
];

const navItems = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'analysis', label: 'AI analysis', icon: BarChart3 },
  { id: 'budget', label: 'Budget', icon: WalletCards },
  { id: 'recurring', label: 'Recurring payments', icon: Repeat2 },
  { id: 'wealth', label: 'Wealth', icon: BarChart3 },
  { id: 'transactions', label: 'Transactions', icon: ListFilter },
  { id: 'imports', label: 'Import & review', icon: FileUp },
  { id: 'accounts', label: 'Accounts & settings', icon: Landmark },
] as const satisfies ReadonlyArray<{id: View; label: string; icon: typeof LayoutDashboard}>;

type WebTranslator = ReturnType<typeof useWebLanguage>['t'];

type Notice = string | { render: (t: WebTranslator, language: Locale) => string };

function noticeText(notice: Notice | null, t: WebTranslator, language: Locale) {
  return typeof notice === 'string' ? systemMessage(t, notice) : notice?.render(t, language) ?? null;
}

function syncLabel(accounts: AppAccount[], t: WebTranslator) {
  const latest = accounts
    .map((account) => account.lastSyncedAt ? new Date(account.lastSyncedAt).valueOf() : 0)
    .filter((value) => value > 0)
    .sort((left, right) => right - left)[0];
  if (!latest) return t('Not synced yet');
  const minutes = Math.max(0, Math.floor((Date.now() - latest) / 60000));
  if (minutes < 1) return t('Updated just now');
  if (minutes === 1) return t('Updated 1 min ago');
  if (minutes < 60) return t('Updated {count} min ago', {count: minutes});
  const hours = Math.floor(minutes / 60);
  return t(hours === 1 ? 'Updated {count} hour ago' : 'Updated {count} hours ago', {count: hours});
}

function syncTimestampLabel(value: string | null, locale: string, empty: string) {
  if (!value) return empty;
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return empty;
  return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(date);
}

function connectionErrorMessage(error: unknown) {
  if (error instanceof LedgerApiError) {
    if (error.status === 401) return 'This private connection needs Cloudflare Access before it can open.';
    if (error.status === 404) return 'The local Worker API is not serving this preview yet.';
  }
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
  institutionName: string | null;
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
  const { t, language } = useWebLanguage();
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
  const [actionNotice, setActionNotice] = useState<Notice | null>(null);
  const [importNotice, setImportNotice] = useState<Notice | null>(null);
  const [plaidBusy, setPlaidBusy] = useState(false);
  const [plaidNotice, setPlaidNotice] = useState<Notice | null>(null);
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

  const applyReportingPreferences = (preferences: ReportingPreferences) => {
    setReportingTimezone(preferences.reportingTimezone);
    setWeekStartsOn(preferences.weekStart === 0 ? 'sunday' : 'monday');
    setPreferredCurrency(preferences.preferredCurrency);
    setPreferencesRevision(preferences.revision);
  };

  useEffect(() => {
    let cancelled = false;
    const loadPreferences = async () => {
      try {
        const preferences = mapApiPreferences(await ledgerApi<unknown>('/api/preferences'));
        if (!preferences || cancelled) return;
        applyReportingPreferences(preferences);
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
      applyReportingPreferences(saved);
    } catch (error) {
      setActionNotice(connectionErrorMessage(error));
      try {
        const refreshed = mapApiPreferences(await ledgerApi<unknown>('/api/preferences'));
        if (refreshed) {
          applyReportingPreferences(refreshed);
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
            institutionName: metadata.institution?.name ?? null,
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
      const institution = response.institution ?? pendingPlaidConnection.institutionName;
      setPlaidNotice({ render: t => t(response.queued
        ? '{institution} connected. The first transaction sync is queued.'
        : '{institution} connected. The connection is saved; refresh is not queued yet.', {institution: institution ?? t('Bank')}) });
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
    if (!window.confirm(t('Disconnect {institution} from Plaid? Existing ledger history will stay here, but new bank syncs will stop.', {institution}))) return;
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
    const message: Notice = { render: t => t('CSV export prepared for {count} ledger records.', {count: transactions.length}) };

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
      setImportNotice({ render: (_, language) => [
        translatePlural(language, {one: '{count} row ready', other: '{count} rows ready'}, imported.length),
        translatePlural(language, {one: '{count} row need attention.', other: '{count} rows need attention.'}, errors.length),
      ].join('; ') });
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
      setImportNotice({ render: (t, language) => [
        translatePlural(language, {one: '{count} row saved', other: '{count} rows saved'}, result.accepted),
        translatePlural(language, {one: '{count} replay skipped', other: '{count} replays skipped'}, result.duplicates),
        result.needsReview > 0 ? t('{count} need review', {count: result.needsReview}) : null,
      ].filter(Boolean).join('; ') + '.' });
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
            <p className="brand-name">{t("Border Ledger")}</p>
            <p className="brand-caption">{t("private spending desk")}</p>
          </div>
          <button type="button" className="icon-button nav-close" onClick={closeMobileNav} aria-label={t("Close navigation")}><X size={18} /></button>
        </div>

        <div className="nav-section-label">{t("Workspace")}</div>
        <nav aria-label={t("Main navigation")}>
          {navItems.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              className={`nav-item ${activeView === id ? 'is-active' : ''}`}
              onClick={() => { setActiveView(id); if (mobileNavOpen) closeMobileNav(); }}
              aria-current={activeView === id ? 'page' : undefined}
            >
              <Icon size={17} strokeWidth={1.8} />
              <span>{t(label)}</span>
              {id === 'imports' && reviewCount > 0 ? <span className="nav-count">{reviewCount}</span> : null}
            </button>
          ))}
        </nav>
      </aside>

      {mobileNavOpen ? (
        <button type="button" className="nav-backdrop" onClick={closeMobileNav} aria-label={t("Close navigation menu")} />
      ) : null}

      <main className="main-column">
        <div ref={utilityRef}><header className="topbar">
          <button type="button" className="icon-button mobile-menu" ref={mobileNavTrigger} onClick={() => setMobileNavOpen(true)} aria-label={t("Open navigation")} aria-expanded={mobileNavOpen} aria-controls="mobile-navigation"><Menu size={21} /></button>
          <div className="breadcrumb"><span>{t("Personal")}</span><span className="breadcrumb-slash">/</span><strong>{t(navItems.find((item) => item.id === activeView)?.label ?? 'Overview')}</strong></div>
          <div className="topbar-actions">
            <span className="sync-label"><span className="live-dot" /> {syncLabel(accounts, t)}</span>
            <button type="button" className="icon-button" onClick={() => setUtilityPanel((current) => current === 'notifications' ? null : 'notifications')} aria-label={t("Notifications")} aria-expanded={utilityPanel === 'notifications'} aria-controls="notifications-panel"><Bell size={18} />{reviewCount > 0 ? <span className="notification-dot" /> : null}</button>
            <button type="button" className="avatar" onClick={() => setUtilityPanel((current) => current === 'profile' ? null : 'profile')} aria-label={t("Open profile menu")} aria-expanded={utilityPanel === 'profile'} aria-controls="profile-panel">LM</button>
          </div>
        </header>

        {utilityPanel === 'notifications' ? (
          <section id="notifications-panel" className="utility-panel" role="region" aria-label={t("Notifications")}>
            <div className="utility-panel-heading"><h2>{t("Ledger review")}</h2><button type="button" className="icon-button" onClick={dismissUtility} aria-label={t("Close notifications")}><X size={16} /></button></div>
            <p>{reviewCountLabel(reviewCount, language)}</p>
            <button type="button" className="text-button" onClick={() => { setActiveView('imports'); setUtilityPanel(null); }}>{t("Open review desk")} <ArrowUpRight size={14} /></button>
          </section>
        ) : null}
        {utilityPanel === 'profile' ? (
          <section id="profile-panel" className="utility-panel" role="region" aria-label={t("Profile")}>
            <div className="utility-panel-heading"><div><p className="eyebrow">{t("PRIVATE SESSION")}</p><h2>{t("Profile")}</h2></div><button type="button" className="icon-button" onClick={dismissUtility} aria-label={t("Close profile menu")}><X size={16} /></button></div>
            <p>{t("GitHub sign-in through Cloudflare Access")}</p>
            <span className="utility-panel-note">{t("This personal ledger is protected before it reaches the Worker.")}</span>
            <LanguagePicker setting />
            <label className="theme-control">{t("Appearance")} <select value={theme} onChange={(event) => {
              const next = event.target.value as Theme;
              setTheme(next);
              setThemePreference(next);
            }}><option value="system">{t("System")}</option><option value="light">{t("Light")}</option><option value="dark">{t("Dark")}</option></select></label>
          </section>
        ) : null}

        </div>
        {actionNotice ? <div className="notice-banner app-notice" role="status"><CircleHelp size={17} /><span>{noticeText(actionNotice, t, language)}</span><button type="button" className="icon-button" onClick={() => setActionNotice(null)} aria-label={t("Dismiss action notice")}><X size={16} /></button></div> : null}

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
            /><CategorySpending api={ledgerApi} accounts={accounts} from={selectedWindow.start} to={selectedWindow.end} timeZone={reportingTimezone} includeProvisional={includeProvisional} reportingCurrency={preferredCurrency} onChanged={()=>refreshWorkspace(true)}/></>
          ) : null}
          {activeView === 'analysis' ? <div className="budget-page"><header className="page-intro"><h1>{t("AI analysis")}</h1></header><AnalysisPanel api={ledgerApi} month={monthWindow.end.slice(0,7)} through={monthWindow.end}/></div> : null}
          {activeView === 'budget' ? <BudgetView api={ledgerApi} initialMonth={monthWindow.end.slice(0,7)} accounts={accounts.filter(account=>account.kind==='chequing'||account.kind==='savings').map(account=>({id:account.id,name:account.name,currency:account.currency}))} /> : null}
          {activeView === 'recurring' ? <RecurringView today={monthWindow.end} startDate={monthWindow.start} endDate={monthWindow.end} accounts={accounts} onOpenConnections={() => setActiveView('accounts')} /> : null}
          {activeView === 'wealth' ? <WealthView api={ledgerApi} linkedAccounts={accounts} /> : null}
          {activeView === 'transactions' ? <TransactionsView accounts={accounts} transactions={transactions} onExport={exportLedger} api={ledgerApi} onChanged={() => refreshWorkspace(true)} /> : null}
          {activeView === 'imports' ? (
            <ImportsView
              accounts={accounts}
              reviewTransactions={reviewTransactions}
              api={ledgerApi}
              notice={noticeText(importNotice, t, language)}
              onChanged={() => refreshWorkspace(true)}
              onImport={handleImport}
              onClearNotice={() => setImportNotice(null)}
            />
          ) : null}
          {activeView === 'accounts' ? <AccountsView api={ledgerApi} accounts={accounts} connectionBusy={plaidBusy} connectionNotice={noticeText(plaidNotice, t, language)} connectionNoticeError={plaidNoticeError} pendingConnection={pendingPlaidConnection} reportingTimezone={reportingTimezone} weekStartsOn={weekStartsOn} preferredCurrency={preferredCurrency} preferencesBusy={preferencesBusy} onReportingPreferencesChange={(next) => { void updateReportingPreferences(next); }} onConnect={connectPlaid} onConfirmConnection={confirmPlaidConnection} onCancelConnection={cancelPlaidConnection} onSync={syncPlaid} onDisconnect={disconnectPlaid} onNavigate={setActiveView} onWorkspaceRefresh={refreshWorkspace} /> : null}
        </div>
      </main>
    </div>
  );
}

function landingTransactionsForWindow(window: ReportWindow) {
  return demoTransactions.filter((transaction) => transaction.date >= window.start && transaction.date <= window.end);
}

function LandingPage() {
  const { t } = useWebLanguage();
  const [selectedWindow, setSelectedWindow] = useState<ReportWindow>(landingWindows[2]);
  const [includeProvisional, setIncludeProvisional] = useState(false);
  const windowTransactions = useMemo(() => landingTransactionsForWindow(selectedWindow), [selectedWindow]);
  const summary = useMemo(
    () => calculateSpending(windowTransactions, { includeProvisional }),
    [includeProvisional, windowTransactions],
  );
  const reviewCount = windowTransactions.filter((transaction) => transaction.status !== 'confirmed').length;

  return (
    <main className="landing-page">
      <header className="landing-header">
        <a className="landing-brand" href="/" aria-label={t("Border Ledger home")}>
          <span className="brand-mark" aria-hidden="true"><span>↗</span><span>↙</span></span>
          <span><strong>{t("Border Ledger")}</strong><small>{t("private spending desk")}</small></span>
        </a>
        <LanguagePicker />
        <nav className="landing-nav" aria-label={t("Landing page navigation")}>
          <a href="#how-it-works">{t("How it works")}</a>
          <a href="#boundaries">{t("Boundaries")}</a>
        </nav>
      </header>

      <div className="landing-body">
        <section className="landing-hero" aria-labelledby="landing-title">
          <div className="landing-hero-copy">
            <h1 id="landing-title">{t("Your spending, across currencies.")}</h1>
            <p className="landing-lede">{t("Track spending in CAD and CNY. See which transactions are confirmed and which still need review.")}</p>
            <div className="landing-actions">
              <a className="primary-button landing-primary-action" href="/app">{t("Enter private ledger")} <ArrowUpRight size={16} /></a>
            </div>
            <div className="landing-trust-note"><ShieldCheck size={16} /><span>{t("Bank passwords never enter the ledger.")}</span></div>
          </div>

          <LandingLedgerSnapshot
            selectedWindow={selectedWindow}
            setSelectedWindow={setSelectedWindow}
            includeProvisional={includeProvisional}
            onToggleProvisional={() => setIncludeProvisional((current) => !current)}
            windowTransactions={windowTransactions}
            summary={summary}
            reviewCount={reviewCount}
          />
        </section>

        <section id="how-it-works" className="landing-story" aria-labelledby="story-title">
          <div className="landing-story-intro">
            <h2 id="story-title">{t("Make the uncertain parts legible.")}</h2>
            <p>{t("Border Ledger is built for the quiet work after a payment happens: bringing sources together, checking what belongs, and knowing why a total moved.")}</p>
          </div>
          <div className="landing-sequence">
            <article className="landing-sequence-row">
              <div className="landing-sequence-icon"><CloudUpload size={19} /></div>
              <div><h3>{t("Bring in the source")}</h3><p>{t("Connect a supported bank feed or import a statement locally. Every entry keeps its original currency and date.")}</p></div>
            </article>
            <article className="landing-sequence-row">
              <div className="landing-sequence-icon"><BadgeCheck size={19} /></div>
              <div><h3>{t("Check before it counts")}</h3><p>{t("Transfers, refunds, and provisional alerts stay distinct so a tidy total never hides a messy source.")}</p></div>
            </article>
            <article className="landing-sequence-row">
              <div className="landing-sequence-icon"><ShieldCheck size={19} /></div>
              <div><h3>{t("Trust the shape of it")}</h3><p>{t("Read CAD and CNY side by side, then choose when a converted view is useful—and see the rate date with it.")}</p></div>
            </article>
          </div>
        </section>

        <section id="boundaries" className="landing-boundaries" aria-labelledby="boundaries-title">
          <div className="landing-boundaries-copy">
            <h2 id="boundaries-title">{t("The ledger keeps its boundaries.")}</h2>
            <p>{t("Personal finance should feel clear without asking you to trade away control. The private workspace is designed around explicit inputs, visible states, and small decisions you can undo.")}</p>
          </div>
          <div className="landing-boundary-table">
            <div><span>{t("Source of truth")}</span><strong>{t("Statements stay reviewable")}</strong></div>
            <div><span>{t("Currency policy")}</span><strong>{t("CAD and CNY stay separate")}</strong></div>
            <div><span>{t("Access boundary")}</span><strong>{t("Private workspace via Cloudflare Access")}</strong></div>
          </div>
        </section>

        <section className="landing-cta-band" aria-labelledby="cta-title">
          <div><h2 id="cta-title">{t("Start with a clearer view.")}</h2><p>{t("Your workspace is ready when you are.")}</p></div>
          <a className="primary-button landing-band-action" href="/app">{t("Enter private ledger")} <ArrowUpRight size={16} /></a>
        </section>
      </div>

      <footer className="landing-footer">
        <span>{t("Border Ledger · private spending desk")}</span>
        <span>{t("Public page values are representative. Your ledger stays private.")}</span>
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
}: {
  selectedWindow: ReportWindow;
  setSelectedWindow: (window: ReportWindow) => void;
  includeProvisional: boolean;
  onToggleProvisional: () => void;
  windowTransactions: Transaction[];
  summary: CurrencyTotals;
  reviewCount: number;
}) {
  const { formatMoney } = useWebFormats();
  const { t } = useWebLanguage();
  const statusLabel = includeProvisional ? 'Provisional included' : 'Confirmed only';
  const activity = windowTransactions.slice(0, 3);

  return (
    <section className="landing-snapshot" aria-label={t("Interactive ledger snapshot")}>
      <h2>{t("Sample spending")}</h2>
      <div className="landing-window-picker" role="group" aria-label={t("Snapshot reporting window")}>
        {landingWindows.map((window) => (
          <button key={window.key} type="button" className={selectedWindow.key === window.key ? 'is-selected' : ''} onClick={() => setSelectedWindow(window)} aria-pressed={selectedWindow.key === window.key}>
            {t(window.key === 'today' ? 'Today' : window.key === 'week' ? 'This week' : 'This month')}
          </button>
        ))}
      </div>
      <div className="landing-currency-grid">
        <div className="landing-currency-cell"><span>CAD</span><strong>{formatMoney(summary.CAD, 'CAD', { style: 'decimal' })}</strong></div>
        <div className="landing-currency-cell"><span>CNY</span><strong>{formatMoney(summary.CNY, 'CNY', { style: 'decimal' })}</strong></div>
      </div>
      <p className="landing-snapshot-basis">{t(statusLabel)} · {t('Transfers excluded, refunds netted')}</p>
      <div className="landing-snapshot-controls">
        <button type="button" className="landing-toggle" onClick={onToggleProvisional} aria-pressed={includeProvisional}><span className={`landing-toggle-track ${includeProvisional ? 'is-on' : ''}`} aria-hidden="true"><span /></span>{t("Include provisional alerts")}</button>
        <span>{t('{count} held outside confirmed totals', {count: reviewCount})}</span>
      </div>
      <div className="landing-activity">
        <div className="landing-activity-heading"><span>{t("Recent ledger entries")}</span><span>{t('{count} records', {count: windowTransactions.length})}</span></div>
        {activity.map((transaction) => <div className="landing-activity-row" key={transaction.id}><span className={`landing-activity-mark ${transaction.currency.toLowerCase()}`} /><strong>{transaction.merchant}</strong><span>{formatMoney(Math.abs(transaction.amountMinor), transaction.currency, { signDisplay: 'never' })}</span><small className={`landing-activity-state ${transaction.status}`}>{transaction.status === 'needs_review' ? t("Review") : transaction.status === 'provisional' ? t("Provisional") : t("Confirmed")}</small></div>)}
      </div>
    </section>
  );
}

function WorkspaceStatePanel({ status, error, onRetry }: { status: 'loading' | 'error' | 'empty'; error: string | null; onRetry: () => void }) {
  const { t } = useWebLanguage();
  if (status === 'loading') {
    return <section className="panel workspace-state-panel" role="status" aria-live="polite"><div className="workspace-state-mark"><RefreshCw size={19} className="is-spinning" /></div><p className="eyebrow">{t("PRIVATE WORKSPACE")}</p><h1>{t("Loading your private ledger")}</h1><p>{t("Reading the latest accounts and confirmed activity from the protected workspace.")}</p></section>;
  }
  if (status === 'error') {
    return <section className="panel workspace-state-panel is-error" role="alert"><div className="workspace-state-mark"><CircleAlert size={19} /></div><p className="eyebrow">{t("PRIVATE WORKSPACE")}</p><h1>{t("Could not load your private ledger")}</h1><p>{error ? systemMessage(t, error) : t('The protected workspace did not return a usable response.')}</p><button type="button" className="outline-button" onClick={onRetry}>{t("Retry loading data")} <RefreshCw size={15} /></button></section>;
  }
  return <section className="panel workspace-state-panel" role="status"><div className="workspace-state-mark"><Database size={19} /></div><p className="eyebrow">{t("PRIVATE WORKSPACE")}</p><h1>{t("No confirmed activity yet")}</h1><p>{t("Your private workspace is connected, but there are no ledger records to summarize. Connect a source or import a statement to begin.")}</p></section>;
}

function OverviewPeriodHeading({window, timeZone}: {window: ReportWindow; timeZone: ReportingTimezone}) {
  const { formatReportingDay, formatDate } = useWebFormats();
  const { t } = useWebLanguage();
  const dates = window.start === window.end
    ? formatReportingDay(window.end, timeZone)
    : `${formatDate(window.start, { year: window.start.slice(0, 4) !== window.end.slice(0, 4) ? 'numeric' : undefined })} – ${formatDate(window.end, { year: 'numeric' })}`;
  return <div><h1>{t("Spending")}</h1><p className="reporting-period">{dates}</p></div>;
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
  const { formatMoney, formatDate } = useWebFormats();
  const { t } = useWebLanguage();
  const latest = [...transactions].sort((left, right) => right.date.localeCompare(left.date)).filter((transaction) => transaction.kind === 'expense' || transaction.kind === 'refund').slice(0, 5);
  const reviewTransactions = transactions.filter((transaction) => transaction.status === 'needs_review'
    && transaction.date >= selectedWindow.start && transaction.date <= selectedWindow.end).slice(0, 3);
  const reviewCount = report.reviewCount;

  return (
    <>
      <OverviewSpendingTotals report={report} monthReport={monthReport} selectedWindow={selectedWindow} preferredCurrency={preferredCurrency} includeProvisional={includeProvisional} />

      {report.fx.chineseBankBand ? <ChineseBankBandView band={report.fx.chineseBankBand} /> : null}

      <div className="summary-toolbar">
        <label className="switch-label"><input type="checkbox" checked={includeProvisional} onChange={(event) => setIncludeProvisional(event.target.checked)} /><span>{t("Include provisional alerts")}</span></label>
      </div>

      <section className="overview-grid">
        <div className="review-panel">
          <div className="section-heading"><h2>{t("Review")}</h2></div>
          <div className="review-callout"><strong>{t(reviewCount === 1 ? '{count} record needs review' : '{count} records need review', {count: reviewCount})}</strong></div>
          <div className="review-list">
            {reviewTransactions.map((transaction) => <ReviewRow key={transaction.id} label={transaction.merchant} detail={`${formatMoney(Math.abs(transaction.amountMinor), transaction.currency, { signDisplay: 'never' })} · ${formatDate(transaction.date)}`} />)}
          </div>
          <button className="outline-button" onClick={() => onNavigate('imports')}>{t("Open review desk")} <ArrowUpRight size={15} aria-hidden="true" /></button>
        </div>
        <OverviewTrend report={report} includeProvisional={includeProvisional} selectedWindow={selectedWindow} preferredCurrency={preferredCurrency} />
      </section>

      <section className="table-panel overview-ledger">
        <div className="section-heading table-heading"><h2>{t("Latest ledger entries")}</h2><button className="text-button" onClick={() => onNavigate('transactions')}>{t("View all")} <ArrowUpRight size={14} /></button></div>
        <TransactionTable transactions={latest} compact />
      </section>

      <div className="wealth-overview-actions">
        <button type="button" className="text-button" onClick={() => onNavigate('wealth')}>{t("Open Wealth")} <BarChart3 size={14} /></button>
        <button type="button" className="text-button" onClick={() => onNavigate('accounts')}>{t("Set reporting rules")} <Settings2 size={14} /></button>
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
  const { t } = useWebLanguage();
  const summary = reportTotals(report, includeProvisional);
  const reportingCurrency = report.reportingCurrency;
  const conversion = reportConversionState(report, includeProvisional);
  const convertedTotal = convertedReportTotal(report, includeProvisional);
  const currencies = orderedCurrencies(Object.keys(summary), preferredCurrency);
  const primaryCurrency = reportingCurrency ?? currencies[0];
  return (
    <section className="spending-summary" aria-label={t("Spending summary")}>
      {reportingCurrency && <p className="spending-format">{t("Converted spending")}</p>}
      {reportingCurrency
        ? <SpendingAmounts currencies={[reportingCurrency]} totals={{ [reportingCurrency]: convertedTotal }} />
        : <SpendingAmounts currencies={currencies} totals={summary} />}
      {conversion && <ConversionStatus conversion={conversion} unavailable={report.fx.unavailableSourceCurrencies} />}
      <p className="spending-basis"><strong>{includeProvisional ? t("Confirmed + provisional") : t("Confirmed only")}</strong><span>{t("Transfers excluded, refunds netted")}</span></p>
      {reportingCurrency && <div className="spending-source">
        {currencies.length > 0 && <><h2>{t("Source amounts")}</h2><SpendingAmounts currencies={currencies} totals={summary} /></>}
        <details><summary>{t("Rate coverage")}</summary><SourceConversionNote report={report} includeProvisional={includeProvisional} /></details>
      </div>}
      {selectedWindow.key !== 'month' && primaryCurrency && <MonthSpending report={monthReport} currency={primaryCurrency} includeProvisional={includeProvisional} />}
    </section>
  );
}

function MonthSpending({ report, currency, includeProvisional }: { report: OverviewReport; currency: CurrencyCode; includeProvisional: boolean }) {
  const { formatMoney } = useWebFormats();
  const { t } = useWebLanguage();
  const amount = report.reportingCurrency ? convertedReportTotal(report, includeProvisional) : reportTotals(report, includeProvisional)[currency];
  if (amount === undefined) return null;
  if (amount === null) return <p className="summary-month">{t("This month: unavailable")}</p>;
  const partial = reportConversionState(report, includeProvisional) === 'partial';
  return <p className="summary-month">{t(partial ? 'This month: {amount} (partial conversion)' : 'This month: {amount}', {amount: formatMoney(amount, currency, { style: 'decimal' }) + ' ' + currency})}</p>;
}

function SpendingAmounts({ currencies, totals }: { currencies: string[]; totals: Record<string, number | null> }) {
  const { formatMoney } = useWebFormats();
  const { t } = useWebLanguage();
  if (currencies.length === 0) return <p className="spending-empty">{t("No spending in this period")}</p>;
  return <dl className="spending-amounts">{currencies.map((currency) => {
    const amount = totals[currency];
    return <div key={currency} className="spending-amount-row">
      <dt>{currency}</dt><dd>{amount === null ? t("Unavailable") : formatMoney(amount, currency, { style: 'decimal' })}</dd>
    </div>;
  })}</dl>;
}

function ConversionStatus({ conversion, unavailable }: { conversion: 'complete' | 'partial' | 'unavailable'; unavailable: string[] }) {
  const { t } = useWebLanguage();
  if (conversion === 'complete') return <p className="spending-format"><strong>{t("Complete conversion")}</strong> · {t('Frankfurter daily rates locked to purchase dates.')}</p>;
  return <div className="fx-report-status" role="alert">
    <CircleAlert size={18} aria-hidden="true" />
    <div><strong>{conversion === 'partial' ? t("Partial conversion") : t("Converted total unavailable")}</strong>
      <p>{unavailable.length > 0 ? t('Unavailable source currencies: {currencies}.', {currencies: unavailable.join(', ')}) : t('Some source rates were unavailable.')} {conversion === 'partial' ? t("Covered amounts use Frankfurter rates locked to purchase dates.") : t("Source totals remain usable.")}</p>
    </div>
  </div>;
}

function ChineseBankBandView({ band }: { band: ChineseBankBand }) {
  const { formatMoney } = useWebFormats();
  const lower = formatMoney(band.lowerMinorUnits, band.currency, { signDisplay: 'never' });
  const upper = formatMoney(band.upperMinorUnits, band.currency, { signDisplay: 'never' });
  const base = formatMoney(band.baseMinorUnits, band.currency, { signDisplay: 'never' });
  const { t } = useWebLanguage();
  const estimate = t('±1.5% Chinese bank settlement estimate; CNY spending excluded.');
  return <aside className="fx-band" role="note" aria-label={t('{lower} to {upper} {currency}; {estimate}', {lower, upper, currency: band.currency, estimate})}>
    <div className="fx-band-heading"><span>{t('CHINESE BANK SETTLEMENT RANGE')}</span><span>{t('SERVER ESTIMATE')}</span></div>
    <strong>{lower} – {upper} {band.currency}</strong><p>{estimate}</p><small>{t('Based on {base} of eligible non-CNY Bank of China spending.', {base})}</small>
  </aside>;
}


type OverviewTrendProps = { report: OverviewReport; includeProvisional: boolean; selectedWindow: ReportWindow; preferredCurrency: CurrencyCode | null };

function OverviewTrend({ report, includeProvisional, selectedWindow, preferredCurrency }: OverviewTrendProps) {
  const { t, language } = useWebLanguage();
  const [range, setRange] = useState<ChartRange>('daily');
  const [chosenCurrency, setChosenCurrency] = useState<CurrencyCode | null>(null);
  const currencies = chartCurrenciesForReport(report, preferredCurrency);
  const currency = chosenCurrency && currencies.includes(chosenCurrency) ? chosenCurrency : currencies[0];
  const unavailable = reportConversionState(report, includeProvisional) === 'unavailable';
  return <div className="chart-panel">
    <div className="section-heading"><h2>{t("Spending trend")}</h2>{currency && !unavailable && <ChartRangePicker range={range} onChange={setRange} />}</div>
    {currency && !unavailable && <div className="chart-legend">
      {currencies.length > 1 ? <label>{t("Trend currency")} <select value={currency} onChange={(event) => setChosenCurrency(event.target.value)}>
        {currencies.map((code) => <option key={code} value={code}>{code}</option>)}
      </select></label> : <span>{currency}</span>}
      <span className="chart-period">{chartPeriodLabel(range, selectedWindow, language)}</span>
    </div>}
    <SpendingChart range={range} report={report} includeProvisional={includeProvisional} selectedWindow={selectedWindow} currency={currency} />
  </div>;
}

function SpendingChart({ range, report, includeProvisional, selectedWindow, currency }: Omit<OverviewTrendProps, 'preferredCurrency'> & { range: ChartRange; currency: CurrencyCode | undefined }) {
  const { formatMoney } = useWebFormats();
  const { t, language } = useWebLanguage();
  if (reportConversionState(report, includeProvisional) === 'unavailable') {
    return <p className="chart-message">{t("Chart unavailable because no dated rates were available.")}</p>;
  }
  if (!currency) return <p className="chart-message">{t("No spending to chart for this period.")}</p>;
  const entries = chartDataForRange(range, report, includeProvisional, selectedWindow);
  const max = Math.max(...entries.map((entry) => Math.abs(entry.totals[currency] ?? 0)), 1);
  const captions = { daily: 'Bar chart showing daily spending in {currency}', weekly: 'Bar chart showing weekly spending in {currency}', monthly: 'Bar chart showing monthly spending in {currency}' } as const;
  const chartLabel = t(captions[range], { currency });
  return <>
    <div className={`spending-chart${selectedWindow.key === 'custom' && range === 'daily' ? ' custom-daily-chart' : ''}`} role="img" aria-label={chartLabel}>
      <div className="chart-bars">{entries.map((entry) => {
        const amount = entry.totals[currency] ?? 0;
        const direction = amount < 0 ? 'refund' : 'spending';
        return <div className="chart-column" key={entry.day}>
          <div className="bar-track"><span className={`bar${amount < 0 ? ' refund-bar' : ''}`} data-direction={direction} title={`${formatMoney(amount, currency)} ${t(amount < 0 ? 'Refund' : 'Spending')}`} style={{ height: `${(Math.abs(amount) / max) * 100}%` }} /></div>
          <span className="bar-label" title={chartEntryLabel(entry.day, range, language)}>{chartEntryLabel(entry.day, range, language)}</span>
        </div>;
      })}</div>
    </div>
    <CustomChartNote window={selectedWindow} range={range} />
    <details className="chart-data-details">
      <summary>{t("View spending data table")}</summary>
      <div className="chart-data-scroll"><table className="chart-data-table">
        <caption>{chartLabel}; {t('signed refunds are shown as negative amounts.')}</caption>
        <thead><tr><th scope="col">{t("Date")}</th><th scope="col">{t("Currency")}</th><th scope="col">{t("Amount")}</th><th scope="col">{t("Type")}</th></tr></thead>
        <tbody>{entries.map((entry) => {
          const amount = entry.totals[currency] ?? 0;
          return <tr key={entry.day}><th scope="row">{range === 'daily' && entry.day.length === 10
            ? <time dateTime={entry.day}>{new Intl.DateTimeFormat(language === 'en' ? 'en-CA' : language, {year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'UTC'}).format(new Date(entry.day + 'T12:00:00Z'))}</time>
            : chartEntryLabel(entry.day, range, language)}</th><td>{currency}</td><td>{formatMoney(amount, currency)}</td><td>{amount < 0 ? t("Refund") : t("Spending")}</td></tr>;
        })}</tbody>
      </table></div>
    </details>
  </>;
}

function ReviewRow({ label, detail }: { label: string; detail: string }) {
  return <div className="review-row"><strong>{label}</strong><small>{detail}</small></div>;
}

function TransactionsView({ accounts, transactions, onExport, api, onChanged }: { accounts: AppAccount[]; transactions: Transaction[]; onExport: () => void; api: LedgerApi; onChanged(): Promise<void> }) {
  const { t } = useWebLanguage();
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
    <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("Search transactions")} aria-label={t("Search transactions")} />
    {query ? <button type="button" className="clear-search" onClick={() => setQuery('')} aria-label={t("Clear search")}><X size={15} /></button> : null}
  </div>;

  return <div className="transactions-page">
    <h1 className="compact-page-title">{t("Transactions")}</h1>
    <ManualTransactions accounts={accounts} api={api} onChanged={onChanged} toolbar={search}>
      <details className="transaction-tools">
        <summary>{t("Filters and export")}{filterCount ? ` (${t('{value1} active', {value1: filterCount})})` : ''}</summary>
        <div className="filter-selects">
          <label><span>{t("Currency")}</span><select value={currency} onChange={(event) => setCurrency(event.target.value as CurrencyCode | 'all')}>
            <option value="all">{t("All currencies")}</option>{currencies.map((item) => <option key={item} value={item}>{item}</option>)}
          </select></label>
          <label><span>{t("Category")}</span><select value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="all">{t("All categories")}</option>{categories.map((item) => <option key={item} value={item}>{item}</option>)}
          </select></label>
          <label><span>{t("State")}</span><select value={status} onChange={(event) => setStatus(event.target.value as Transaction['status'] | 'all')}>
            <option value="all">{t("All states")}</option><option value="confirmed">{t("Confirmed")}</option><option value="provisional">{t("Provisional")}</option><option value="needs_review">{t("Needs review")}</option>
          </select></label>
          <label><span>{t("Source")}</span><select value={source} onChange={(event) => setSource(event.target.value as Transaction['source'] | 'all')} aria-label={t("Source")}>
            <option value="all">{t("All sources")}</option><option value="plaid">Plaid</option><option value="statement">{t("Statement")}</option><option value="alert">{t("BOC alert")}</option><option value="manual">{t("Manual")}</option><option value="lunchflow">Lunch Flow</option>
          </select></label>
          <button type="button" className="outline-button" onClick={onExport}><FileCheck2 size={16} /> {t("Export ledger")}</button>
        </div>
      </details>
      <ActivityRecords transactions={filtered} onOpen={setSelectedTransaction} />
    </ManualTransactions>
    {selectedTransaction ? <TransactionDetail transaction={selectedTransaction} account={accounts.find(item => item.id === selectedTransaction.accountId)} api={api} onChanged={onChanged} onClose={() => setSelectedTransaction(null)} /> : null}
  </div>;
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
  const { t } = useWebLanguage();
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>(() => connection.accounts.map((account) => account.id));

  return <section className="plaid-selection-dialog" aria-labelledby="plaid-account-selection-title">
    <div className="section-heading"><div><p className="eyebrow">{t("PLAID ACCOUNT ACCESS")}</p><h2 id="plaid-account-selection-title">{t("Choose which accounts to connect")}</h2></div><ShieldCheck size={20} className="section-icon" /></div>
    <p className="plaid-selection-copy">{t('{institution} returned these accounts. Only the ones you choose will be stored and synced.', {institution: connection.institutionName ?? t('Bank')})}</p>
    <div className="plaid-account-list">
      {connection.accounts.map((account) => {
        const checked = selectedAccountIds.includes(account.id);
        return <label key={account.id} className={`plaid-account-option ${checked ? 'is-selected' : ''}`}>
          <input type="checkbox" checked={checked} onChange={() => setSelectedAccountIds((current) => checked ? current.filter((id) => id !== account.id) : [...current, account.id])} />
          <span><strong>{account.name}</strong><small>{account.type}{account.subtype ? ` · ${account.subtype}` : ''}{account.mask ? ` ·••${account.mask}` : ''}</small></span>
        </label>;
      })}
    </div>
    <div className="plaid-selection-actions"><button type="button" className="quiet-button" onClick={onCancel} disabled={busy}>{t("Cancel")}</button><button type="button" className="primary-button" onClick={() => onConfirm(selectedAccountIds)} disabled={busy || selectedAccountIds.length === 0}>{busy ? t("Saving secure connection…") : t(selectedAccountIds.length === 1 ? 'Connect {count} account' : 'Connect {count} accounts', {count: selectedAccountIds.length})} <ArrowUpRight size={15} /></button></div>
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
  const { t } = useWebLanguage();
  const [policyOpen, setPolicyOpen] = useState(false);

  return <>
    <h1 className="compact-page-title">{t("Accounts & settings")}</h1>
    {accounts.length ? <section className="account-grid" aria-label={t("Accounts")}>
      {accounts.map((account) => <AccountCard key={account.id} account={account} connectionBusy={connectionBusy} onSync={onSync} onDisconnect={onDisconnect} onNavigate={onNavigate} />)}
    </section> : null}
    <LanguagePicker setting />
    <nav className="account-settings-links" aria-label={t("Account settings")}>
      <a className="text-button" href="#reporting-settings">{t("Reporting")}</a>
      <a className="text-button" href="#category-settings">{t("Categories")}</a>
      <a className="text-button" href="#data-policy">{t("Data policy")}</a>
    </nav>
    {pendingConnection ? <PlaidAccountSelectionDialog connection={pendingConnection} busy={connectionBusy} onConfirm={onConfirmConnection} onCancel={onCancelConnection} /> : null}
    <section className="panel add-account-card">
      <h2>{t("Plaid bank connection")}</h2>
      <p>{t("Connect a supported bank through Plaid. Bank credentials stay with your bank or Plaid.")}</p>
      {connectionNotice ? <div className={`connection-notice ${connectionNoticeError ? 'is-error' : ''}`} role="status">{connectionNotice}</div> : null}
      <div className="account-connection-actions">
        <button type="button" className="outline-button" onClick={onConnect} disabled={connectionBusy}><Landmark size={16} />{connectionBusy ? t("Opening secure link…") : t("Start bank connection")}</button>
        <button type="button" className="quiet-button" onClick={onSync} disabled={connectionBusy}><RefreshCw size={16} className={connectionBusy ? 'is-spinning' : undefined} /> {t("Refresh Plaid bank data")}</button>
      </div>
    </section>
    <LunchFlowSection onWorkspaceRefresh={onWorkspaceRefresh} />
    <section className="settings-layout">
      <section id="reporting-settings" className="panel settings-panel" tabIndex={-1}>
        <h2>{t("Reporting settings")}</h2>
        <div className="settings-row">
          <div><strong>{t("Total spending currency")}</strong><span>{t("Used by Overview and AI analysis. Original amounts and missing rates stay visible.")}</span></div>
          <select value={preferredCurrency ?? ''} disabled={preferencesBusy} onChange={(event) => onReportingPreferencesChange({ reportingTimezone, weekStartsOn, preferredCurrency: event.target.value ? event.target.value as CurrencyCode : null })} aria-label={t("Preferred reporting currency")}>
            <option value="">{t("Source currencies (no conversion)")}</option>{supportedCurrencyCodes.map((code) => <option key={code} value={code}>{t('{currency} · reporting target', {currency: code})}</option>)}
          </select>
        </div>
        <div className="settings-row">
          <div><strong>{t("Reporting timezone")}</strong><span>{t("Sets the reporting window. Original dates are preserved.")}</span></div>
          <select value={reportingTimezone} disabled={preferencesBusy} onChange={(event) => onReportingPreferencesChange({ reportingTimezone: event.target.value as ReportingTimezone, weekStartsOn, preferredCurrency })} aria-label={t("Reporting timezone")}>
            <option value="America/Toronto">America/Toronto</option><option value="Asia/Shanghai">Asia/Shanghai</option>
          </select>
        </div>
        <div className="settings-row">
          <div><strong>{t("Week starts on")}</strong><span>{t("Used by the “This week” window.")}</span></div>
          <select value={weekStartsOn} disabled={preferencesBusy} onChange={(event) => onReportingPreferencesChange({ reportingTimezone, weekStartsOn: event.target.value as WeekStartsOn, preferredCurrency })} aria-label={t("Week start")}>
            <option value="monday">{t("Monday")}</option><option value="sunday">{t("Sunday")}</option>
          </select>
        </div>
      </section>
      <section id="data-policy" className="panel privacy-panel" tabIndex={-1}>
        <h2>{t("Data policy")}</h2>
        <button type="button" className="text-button" onClick={() => setPolicyOpen((open) => !open)} aria-expanded={policyOpen} aria-controls="data-policy-details">
          {policyOpen ? t("Hide the data policy") : t("Read the data policy")} <ArrowUpRight size={14} />
        </button>
        {policyOpen ? <div id="data-policy-details" className="policy-details" role="region" aria-label={t("Data policy")}>
          <strong>{t("This browser never receives bank passwords.")}</strong>
          <span>{t("Statements are parsed locally before review. Cloudflare Access protects the private workspace.")}</span>
        </div> : null}
      </section>
      <div id="category-settings" className="panel category-settings-panel" tabIndex={-1}><CategoryManager api={api} onChanged={() => { void onWorkspaceRefresh(); }} /></div>
    </section>
  </>;
}

const accountConnectionLabels = {
  connected: 'Connected', import_only: 'Statement imports', needs_attention: 'Connection needs attention',
} as const satisfies Record<AppAccount['status'], string>;

function AccountCard({ account, connectionBusy, onSync, onDisconnect, onNavigate }: { account: AppAccount; connectionBusy: boolean; onSync: () => void; onDisconnect: (itemId: string, institution: string) => void; onNavigate: (view: View) => void }) {
  const { t } = useWebLanguage();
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
    <div className="account-card" ref={optionsRef}>
      <div className="account-card-top">
        <div><h2>{account.name}</h2><p className="account-institution">{account.institution}{providerSuffix} · {account.currency} {systemMessage(t, account.kind)}</p></div>
        <div className="account-card-foot"><span className={`account-connection-status ${account.status}`}>{t(accountConnectionLabels[account.status])}</span><button type="button" className={`icon-button ${optionsOpen ? 'is-active' : ''}`} aria-label={t(optionsOpen ? 'Close {account} options' : 'Open {account} options', {account: account.name})} aria-expanded={optionsOpen} aria-controls={optionsPanelId} onClick={() => setOptionsOpen((open) => !open)}><MoreHorizontal size={17} aria-hidden="true" /></button></div>
      </div>
      {optionsOpen ? <AccountOptions account={account} connectionBusy={connectionBusy} isConnected={isConnected} isLunchFlow={isLunchFlow} isPlaid={isPlaid} optionsPanelId={optionsPanelId} optionsTitleId={optionsTitleId} onClose={dismissOptions} onSync={onSync} onDisconnect={onDisconnect} onNavigate={onNavigate} /> : null}
    </div>
  );
}

function AccountOptionsActions({ account, connectionBusy, isConnected, isLunchFlow, isPlaid, onSync, onDisconnect, onNavigate }: { account: AppAccount; connectionBusy: boolean; isConnected: boolean; isLunchFlow: boolean; isPlaid: boolean; onSync: () => void; onDisconnect: (itemId: string, institution: string) => void; onNavigate: (view: View) => void }) {
  const { t } = useWebLanguage();
  if (isConnected && isPlaid) return <><button type="button" className="outline-button" onClick={onSync} disabled={connectionBusy}><RefreshCw size={15} className={connectionBusy ? 'is-spinning' : undefined} />{connectionBusy ? t("Refreshing Plaid…") : t("Refresh Plaid bank data")}</button>{account.plaidItemId ? <button type="button" className="quiet-button disconnect-button" onClick={() => onDisconnect(account.plaidItemId!, account.institution)} disabled={connectionBusy}>{t("Disconnect Plaid connection")}</button> : null}</>;
  if (isLunchFlow) return <p className="account-options-copy">{t("Use the Lunch Flow controls below to refresh this account.")}</p>;
  if (!isConnected) return <button type="button" className="outline-button" onClick={() => onNavigate('imports')}><FileUp size={15} />{t("Open import & review")} <ArrowUpRight size={15} /></button>;
  return null;
}

function AccountOptions({ account, connectionBusy, isConnected, isLunchFlow, isPlaid, optionsPanelId, optionsTitleId, onClose, onSync, onDisconnect, onNavigate }: { account: AppAccount; connectionBusy: boolean; isConnected: boolean; isLunchFlow: boolean; isPlaid: boolean; optionsPanelId: string; optionsTitleId: string; onClose: () => void; onSync: () => void; onDisconnect: (itemId: string, institution: string) => void; onNavigate: (view: View) => void }) {
  const { t, language } = useWebLanguage();
  return <section id={optionsPanelId} className="account-options" role="region" aria-labelledby={optionsTitleId}>
    <div className="account-options-heading">
      <h3 id={optionsTitleId}>{t("Account options")}</h3>
      <button type="button" className="icon-button" aria-label={t("Close account options")} onClick={onClose}><X size={16} /></button>
    </div>
    {account.lastSyncedAt && <p className="account-options-copy">{t('Last synced {date}', { date: syncTimestampLabel(account.lastSyncedAt, language, t('not yet')) })}</p>}
    <AccountOptionsActions account={account} connectionBusy={connectionBusy} isConnected={isConnected} isLunchFlow={isLunchFlow} isPlaid={isPlaid} onSync={onSync} onDisconnect={onDisconnect} onNavigate={onNavigate} />
  </section>;
}

export default App;
