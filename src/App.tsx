import {accountCopy} from '../shared/i18n/pulse-accounts';
import {PulseMark} from './PulseMark';
import { systemMessage, translatePlural, type Locale } from '../shared/i18n';
import { useWebFormats } from './i18n/web-formats';
import { LanguagePicker } from './i18n/LanguagePicker';
import { useWebLanguage } from './i18n/web-language';
import {useDismissible} from './components/useDismissible';
import { ActivityRecords, reviewCountLabel } from './components/TransactionRecords';
// Lazy screens keep their styles here so the cascade order does not depend on load order.
import './components/statement-import.css';
import './components/ask-ledger.css';
import './components/budget-progress.css';
import { PrivateSession, useLedgerApi } from './components/PrivateSession';
import { PageBoundary } from './components/PageBoundary';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  ArrowUpRight,
  BadgeCheck,
  BarChart3,
  Bell,
  CircleHelp,
  CloudUpload,
  FileUp,
  Landmark,
  LayoutDashboard,
  UserRound,
  ListFilter,
  Menu,
  MessageCircle,
  ChevronDown,
  Repeat2,
  RefreshCw,
  ShieldCheck,
  WalletCards,
  X,
} from 'lucide-react';
import { calculateSpending } from './domain/ledger';
import { demoAccounts, demoTransactions } from './domain/demo-data';

import { LedgerApiError } from './domain/api';
import { fileCopy } from '../shared/i18n/pulse-files';
import { useLedgerExport } from './ledger-export';
import { useStatementDraft,type StatementPreview } from './components/useStatementDraft';
import type { PlaidInstitutionMetadata } from './plaid-link';
import { getReportWindows, type ReportingTimezone, type WeekStartsOn } from './domain/reporting';
import type { ReportWindow, Transaction } from './domain/types';
import { type CurrencyCode } from './domain/currencies';
import './components/recurring.css';
import './wealth.css';
import './overview-conversion.css';
import './accounts.css';
import './components/pulse-preferences.css';
import { ManualTransactions } from './components/ManualTransactions';
import { readTheme, setTheme, type Theme } from './theme';
import { mapApiPreferences, type AppAccount, type ReportingPreferences } from './workspace-records';
import {focusPage, RouteRefresh, usePullToRefresh, useWorkspaceData} from './workspace-refresh';

import type {CurrencyTotals} from './workspace-report-chart';
import type {PendingPlaidConnection,ReportingField} from './AccountsView';
import {lazyView} from './lazy-view';
import {createLandingRatesWarm} from './public-fx';
import {HomeOutlet} from './HomeOutlet';
import {ActivityOutlet} from './ActivityOutlet';
import {restoreWorkspace,useWorkspaceNavigation,type View} from './workspace-navigation';
import {ledgerSession} from './domain/api';
import type {HomeNavigation} from '../shared/pulse-navigation';
import {activityCopy} from '../shared/activity-copy';
import {PulseSheet} from './components/PulseControls';
import {TransactionFacts} from './components/TransactionDetail';
import './shell.css';

export { TransactionTable } from './components/TransactionTable';
export { mapApiReport, reportRequestPath } from './workspace-report';


const ImportsView=lazyView(async()=>(await import('./components/ImportsView')).ImportsView);
const AnalysisPanel=lazyView(async()=>(await import('./components/AnalysisPanel')).AnalysisPanel);
const BudgetView=lazyView(async()=>(await import('./components/BudgetView')).BudgetView);
const RecurringView=lazyView(async()=>(await import('./components/RecurringView')).default);
const WealthView=lazyView(async()=>(await import('./components/wealth/WealthView')).WealthView);
const AccountsView=lazyView(async()=>(await import('./AccountsView')).AccountsView);
const MobileAuthorizationPage=lazyView(async()=>(await import('./MobileAuthorizationPage')).default);
// The public landing page loads this below the fold; keep it out of the workspace first load.
const LandingCurrencyExplorer=lazyView(async()=>(await import('./CurrencyExplorer')).LandingCurrencyExplorer);
// Below-the-fold landing chunk: fetch it as soon as the landing entry runs so the
// explorer is mounted in the same commit as the landing page whenever possible.
if(typeof window!=='undefined'&&window.location.pathname!=='/app')void LandingCurrencyExplorer.preload();
// Only used when a person starts a bank connection; start the import now so the
// click path never waits on a module transform at that moment.
const plaidLinkModule=import('./plaid-link');
const workspaceViews=[BudgetView,RecurringView,AccountsView,ImportsView,AnalysisPanel,WealthView];

export function preloadViews(){
  return Promise.all(workspaceViews.map(view=>view.preload()));
}

function usePreloadedViews(ready:boolean){
  useEffect(()=>{
    if(!ready)return;
    // Safari has no requestIdleCallback.
    const idle=window.requestIdleCallback??((run:()=>void)=>window.setTimeout(run,200));
    const cancel=window.cancelIdleCallback??window.clearTimeout;
    const id=idle(()=>{void preloadViews().catch(()=>{});});
    return ()=>cancel(id);
  },[ready]);
}

type UtilityPanel = 'notifications' | 'profile' | null;
type AppRoute = 'landing' | 'workspace' | 'mobile-authorization';
const landingWindows = [
  { key: 'today', label: 'Today', start: '2026-10-12', end: '2026-10-12' },
  { key: 'week', label: 'This week', start: '2026-10-06', end: '2026-10-12' },
  { key: 'month', label: 'This month', start: '2026-10-01', end: '2026-10-12' },
] as const satisfies ReportWindow[];

const navItems = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'analysis', label: 'Ask your ledger', icon: MessageCircle },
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
  if (!latest) return t('Bank not synced yet');
  const minutes = Math.max(0, Math.floor((Date.now() - latest) / 60000));
  if (minutes < 1) return t('Bank synced just now');
  if (minutes === 1) return t('Bank synced 1 min ago');
  if (minutes < 60) return t('Bank synced {count} min ago', {count: minutes});
  const hours = Math.floor(minutes / 60);
  return t(hours === 1 ? 'Bank synced {count} hour ago' : 'Bank synced {count} hours ago', {count: hours});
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

type ImportResult = { accepted: number; duplicates: number; needsReview: number };

function checkImportResult({accepted,duplicates,needsReview}: ImportResult, sent: number) {
  if (![accepted,duplicates,needsReview].every(count=>Number.isSafeInteger(count)&&count>=0)) throw new Error();
  if (accepted+duplicates!==sent) throw new Error();
}

function importedNotice(result: ImportResult): Notice {
  return { render: (t, language) => [
    translatePlural(language, {one: '{count} row saved', other: '{count} rows saved'}, result.accepted),
    translatePlural(language, {one: '{count} replay skipped', other: '{count} replays skipped'}, result.duplicates),
    result.needsReview > 0 ? t('{count} need review', {count: result.needsReview}) : null,
  ].filter(Boolean).join('; ') + '.' };
}

// Only a lost or failed reply leaves the outcome unknown. A refusal says what to change.
function importFailureNotice(error: unknown): Notice {
  const refused = error instanceof LedgerApiError && error.status >= 400 && error.status < 500;
  return refused ? connectionErrorMessage(error) : {render:(_,locale)=>fileCopy(locale,'unconfirmed')};
}

function App({ initialRoute = 'workspace', authorizationRequestId = null, authorizationState = null }: AppProps) {
  if (initialRoute === 'landing') return <LandingPage />;
  if (initialRoute === 'mobile-authorization') {
    return <MobileAuthorizationPage requestId={authorizationRequestId} state={authorizationState} />;
  }
  return <PrivateSession><WorkspaceApp /></PrivateSession>;
}

type RefreshProps = Pick<ReturnType<typeof useWorkspaceData>, 'busy'|'subscribe'>;
function WorkspaceRefresh({busy,subscribe,command}:RefreshProps & {command?:{label:string;title:string;run:()=>void}}) {
  const pending=useSyncExternalStore(subscribe,busy,busy);
  const icon=<RefreshCw size={20} aria-hidden="true" className={pending?'is-spinning':undefined}/>;
  if(!command)return icon;
  return <button type="button" className="icon-button workspace-refresh" aria-label={command.label} title={command.title}
    aria-busy={pending} aria-disabled={pending} onClick={command.run}>{icon}</button>;
}

function WorkspaceApp() {
  const { t, language } = useWebLanguage();
  const ledgerApi = useLedgerApi();
  const [theme, setThemePreference] = useState(readTheme);
  const {entry, navigate:setActiveView, updateHome, closePayment} = useWorkspaceNavigation();
  const activeView = entry.view;
  const [addSlot, setAddSlot] = useState<HTMLDivElement | null>(null);
  const home: HomeNavigation = {
    identity: ledgerSession.snapshot().identity, visible: activeView === 'overview', state:entry.home,
    update:updateHome, openActivity: scope=>setActiveView('transactions',scope),
    ask: (selection,evidence)=>setActiveView('analysis',{...evidence,selection}), review:()=>setActiveView('imports'),
    add:()=>addSlot?.querySelector('button')?.click(),
  };
  const [reportingNow, setReportingNow] = useState(() => new Date());
  const [reportingTimezone, setReportingTimezone] = useState<ReportingTimezone>('America/Toronto');
  const [weekStartsOn, setWeekStartsOn] = useState<WeekStartsOn>('monday');
  const [preferredCurrency, setPreferredCurrency] = useState<CurrencyCode | null>(null);
  const [preferencesRevision, setPreferencesRevision] = useState(0);
  const [preferencesBusy, setPreferencesBusy] = useState(false);
  const [reportingFailure, setReportingFailure] = useState<{field: ReportingField; detail: string | null} | null>(null);
  const {accounts,transactions,noticeCount,workspaceStatus,refreshWorkspace,route,busy,subscribe,failed,failure}=useWorkspaceData(ledgerApi);
  const pageContentRef=useRef<HTMLDivElement>(null);
  usePreloadedViews(workspaceStatus==='ready');
  const onViewLoaded=()=>{
    const focused=document.activeElement;
    if(focused===document.body||focused===pageContentRef.current)restoreWorkspace(entry);
  };
  const pullDistance=usePullToRefresh(pageContentRef,()=>refreshWorkspace(false,true),busy);
  const statement=useStatementDraft(accounts,home.identity);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const mobileNavTrigger=useRef<HTMLButtonElement>(null);
  const restoreTrigger=useRef(false);
  const closeMobileNav=()=>{restoreTrigger.current=true;setMobileNavOpen(false);};
  const [utilityPanel, setUtilityPanel] = useState<UtilityPanel>(null);
  const {container:utilityRef,dismiss:dismissUtility} = useDismissible(utilityPanel,()=>setUtilityPanel(null));
  useEffect(() => {
    if (utilityPanel && document.activeElement === mobileNavTrigger.current) {
      utilityRef.current?.querySelector<HTMLButtonElement>('.utility-panel button')?.focus();
    }
  }, [utilityPanel, utilityRef]);
  useLayoutEffect(() => {
    setMobileNavOpen(false);
    setUtilityPanel(null);
  }, [entry.key]);
  useLayoutEffect(() => {
    if (!mobileNavOpen) {
      if(restoreTrigger.current)mobileNavTrigger.current?.focus({preventScroll:true});
      restoreTrigger.current=false;
      return;
    }
    document.querySelector<HTMLButtonElement>('.nav-item[aria-current]')?.focus();
    const wide = window.matchMedia?.('(min-width: 761px)');
    const resize = () => {if (wide?.matches) setMobileNavOpen(false);};
    wide?.addEventListener('change', resize);
    return () => wide?.removeEventListener('change', resize);
  }, [mobileNavOpen]);
  const [actionNotice, setActionNotice] = useState<Notice | null>(null);
  const [importNotice, setImportNotice] = useState<Notice | null>(null);
  const [plaidBusy, setPlaidBusy] = useState(false);
  const [plaidNotice, setPlaidNotice] = useState<Notice | null>(null);
  const [plaidNoticeError, setPlaidNoticeError] = useState(false);
  const [pendingPlaidConnection, setPendingPlaidConnection] = useState<PendingPlaidConnection | null>(null);

  const reportingWindows = useMemo(() => getReportWindows(reportingNow, reportingTimezone, weekStartsOn), [reportingNow, reportingTimezone, weekStartsOn]);
  const monthWindow = reportingWindows.find((window) => window.key === 'month') ?? reportingWindows[2];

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
    field: ReportingField;
    reportingTimezone: ReportingTimezone;
    weekStartsOn: WeekStartsOn;
    preferredCurrency: CurrencyCode | null;
  }) => {
    setPreferencesBusy(true);
    setReportingFailure(null);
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
      setReportingFailure({field: next.field, detail: error instanceof LedgerApiError ? connectionErrorMessage(error) : null});
      try {
        const refreshed = mapApiPreferences(await ledgerApi<unknown>('/api/preferences'));
        if (refreshed) {
          applyReportingPreferences(refreshed);
        }
      } catch {
        // Keep the last acknowledged preferences while the route is unavailable.
      }
    } finally {
      setPreferencesBusy(false);
    }
  };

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

  const plaidHandoff=useRef<AbortController|null>(null);
  useEffect(()=>{
    if(activeView!=='accounts'){
      setPendingPlaidConnection(null);
      setPlaidBusy(false);
    }
    return ()=>plaidHandoff.current?.abort();
  },[activeView]);

  const connectPlaid = async () => {
    if(plaidBusy||pendingPlaidConnection)return;
    const handoff=new AbortController();
    plaidHandoff.current=handoff;
    setPlaidBusy(true);
    setPlaidNotice(null);
    setPlaidNoticeError(false);
    try {
      const { link_token: linkToken } = await ledgerApi<{ link_token: string }>('/api/plaid/link-token', { method: 'POST' });
      const { openPlaidLink } = await plaidLinkModule;
      await openPlaidLink({
        token: linkToken, signal:handoff.signal,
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
    if (!pendingPlaidConnection||plaidBusy) return;
    if(!accountIds.length)return;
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

  const syncPlaid = async (itemId?:string) => {
    setPlaidBusy(true);
    setPlaidNotice(null);
    setPlaidNoticeError(false);
    try {
      const response = await ledgerApi<{ queued: string[]; recurringQueued?: string[] }>('/api/plaid/sync', { method: 'POST', body: JSON.stringify({itemId}) });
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
      const result=await ledgerApi<{disconnected:boolean;itemId:string}>('/api/plaid/disconnect', {
        method: 'POST',
        body: JSON.stringify({ itemId }),
      });
      await refreshWorkspace();
      if(result?.disconnected!==true||result.itemId!==itemId){
        setPlaidNoticeError(true);
        setPlaidNotice({render:(_,locale)=>accountCopy(locale,'pending')});
        return;
      }
      setPlaidNotice('The Plaid connection was revoked. Existing ledger history was preserved.');
    } catch {
      setPlaidNoticeError(true);
      setPlaidNotice({render:(_,locale)=>accountCopy(locale,'pending')});
      await refreshWorkspace();
    } finally {
      setPlaidBusy(false);
    }
  };

  const ledgerExport=useLedgerExport(ledgerApi,count=>{
    setActionNotice({render:(_,locale)=>count===null?fileCopy(locale,'exportError'):translatePlural(locale, {one:'CSV export prepared for {count} ledger record.', other:'CSV export prepared for {count} ledger records.'},count)});
  });

  const reviewTransactions = transactions.filter((transaction) => transaction.status === 'needs_review');
  const reviewCount = noticeCount??reviewTransactions.length;

  const handleImport = async ({transactions:imported,destination,filename,fileSha256,operationId}:StatementPreview):Promise<boolean> => {
    try {
      const result = await ledgerApi<ImportResult>('/api/imports/commit', {
        method: 'POST',
        body: JSON.stringify({
          accountId: destination.id,
          filename,
          fileSha256,
          operationId,
          transactions: imported,
        }),
      });
      checkImportResult(result, imported.length);
      await refreshWorkspace();
      setImportNotice(importedNotice(result));
      return true;
    } catch (error) {
      setImportNotice(importFailureNotice(error));
      return false;
    }
  };

  const pulse = activeView === 'overview';
  const inDrawer = pulse && mobileNavOpen;
  function toggleUtility(panel: NonNullable<UtilityPanel>) {
    if (inDrawer) closeMobileNav();
    setUtilityPanel(current => current === panel ? null : panel);
  }
  const utilities = (
    <div className="shell-utilities">
      <WorkspaceRefresh busy={busy} subscribe={subscribe} command={{
        label:t('Refresh')+' · '+t(navItems.find(item=>item.id===activeView)?.label??'Overview'),
        title:t('Refresh'),run:()=>{if(inDrawer)closeMobileNav();void refreshWorkspace(false,true);},
      }}/>
      <button type="button" className="icon-button" onClick={() => toggleUtility("notifications")} aria-label={t("Notifications")} aria-expanded={utilityPanel === 'notifications'} aria-controls="notifications-panel"><Bell size={18} />{reviewCount > 0 ? <span className="notification-dot" /> : null}</button>
      <button type="button" className="avatar" onClick={() => toggleUtility("profile")} aria-label={t("Open profile menu")} aria-expanded={utilityPanel === 'profile'} aria-controls="profile-panel"><UserRound size={20} aria-hidden="true"/></button>
    </div>
  );

  return (
    <div className="app-shell">
      <a className="shell-skip" href="#workspace" onClick={event=>{event.preventDefault();document.getElementById('workspace')?.focus();}}>{t('Skip to content')}</a>
      <aside id="mobile-navigation" className={`app-nav ${mobileNavOpen ? 'is-open' : ''}`}>
        <div className="brand-lockup">
          <PulseMark/>
          <div>
            <p className="brand-name">{t("Border Ledger")}</p>
          </div>
          <button type="button" className="icon-button nav-close" onClick={closeMobileNav} aria-label={t("Close navigation")}><X size={18} /></button>
        </div>

        <div className="nav-section-label">{t("Workspace")}</div>
        <nav aria-label={t("Main navigation")}>
          {navItems.map(({ id, label, icon: Icon }) => (
            <button
              key={id} data-focus={id}
              className={`nav-item ${activeView === id ? 'is-active' : ''}`}
              onClick={() => { if (mobileNavOpen && id === activeView) closeMobileNav(); else setMobileNavOpen(false); setActiveView(id); }}
              aria-current={activeView === id ? 'page' : undefined}
            >
              <Icon size={21} strokeWidth={1.85} aria-hidden="true" />
              <span>{t(label)}</span>
              {id === 'imports' && reviewCount > 0 ? <span className="nav-count">{reviewCount}</span> : null}
            </button>
          ))}
        </nav>
        {inDrawer && utilities}
      </aside>

      {mobileNavOpen ? (
        <button type="button" className="nav-backdrop" onClick={closeMobileNav} aria-label={t("Close navigation menu")} />
      ) : null}

      <main className="main-column" inert={mobileNavOpen}>
        <div ref={utilityRef}><header className={pulse ? "topbar pulse-topbar" : "topbar"}>
          <button type="button" className="icon-button mobile-menu" ref={mobileNavTrigger} onClick={() => setMobileNavOpen(true)} aria-label={t("Open navigation")} aria-expanded={mobileNavOpen} aria-controls="mobile-navigation">
            {pulse ? <><PulseMark/><span className="brand-name">{t("Border Ledger")}</span><ChevronDown size={16} aria-hidden="true"/>{reviewCount > 0 && <span className="notification-dot"/>}</> : <Menu size={21} />}
          </button>
          <div className="breadcrumb"><PulseMark/><strong>{t(navItems.find((item) => item.id === activeView)?.label ?? 'Overview')}</strong></div>
          <div className="topbar-actions">
            <span className="sync-label"><span className="live-dot" /> {syncLabel(accounts, t)}</span>
            {!inDrawer && utilities}
            {(activeView === 'overview' || activeView === 'transactions') &&
              <div className="transaction-entry"><div className="section-heading" ref={setAddSlot}/></div>}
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
            <button type="button" className="text-button" onClick={()=>setActiveView('accounts')}>{t('Accounts & settings')}</button>
            <a className="text-button shell-sign-out" href="/cdn-cgi/access/logout" onClick={()=>ledgerSession.invalidate()}>{t('Sign out')}</a>
          </section>
        ) : null}

        </div>
        {actionNotice ? <div className="notice-banner app-notice" role="status"><CircleHelp size={17} /><span>{noticeText(actionNotice, t, language)}</span><button type="button" className="icon-button" onClick={() => {setActionNotice(null);pageContentRef.current?.focus({preventScroll:true});}} aria-label={t("Dismiss action notice")}><X size={16} /></button></div> : null}

        {failed && (workspaceStatus==='ready'||activeView!=='overview') && <div className="notice-banner workspace-refresh-error" role="alert">
          {t('Refresh failed. Try again.')} <button type="button" className="text-button" onClick={()=>{focusPage();void refreshWorkspace(false,true);}}>{t('Retry')}</button>
        </div>}
        <RouteRefresh.Provider value={route}>
        <div className={`page-content ${pullDistance>0?'is-pulling':''}`} id="workspace" tabIndex={-1} ref={pageContentRef}
          style={pullDistance>0?{transform:`translateY(${pullDistance}px)`}:undefined}
          aria-busy={pullDistance>0?true:undefined}>
          {pullDistance>0 ? <div className="pull-to-refresh-indicator" aria-hidden="true" style={{height:pullDistance}}><WorkspaceRefresh busy={busy} subscribe={subscribe}/></div> : null}
          <ManualTransactions loaded={workspaceStatus==='ready'} accounts={accounts} history={transactions} timeZone={reportingTimezone} api={ledgerApi} onChanged={()=>refreshWorkspace(true)} header={addSlot} activity={activeView === 'transactions'}/>
          <PageBoundary resetKey={entry.key}>
            <HomeOutlet home={home} ledgerApi={ledgerApi} reportingWindows={reportingWindows} monthWindow={monthWindow}
              preferredCurrency={preferredCurrency} reportingTimezone={reportingTimezone} transactions={transactions}
              accounts={accounts} workspaceStatus={workspaceStatus} workspaceError={failure instanceof LedgerApiError ? connectionErrorMessage(failure) : null}
              refreshWorkspace={refreshWorkspace} onNavigate={setActiveView}/>
          </PageBoundary>
          {activeView === 'analysis' ? <PageBoundary resetKey={entry.key}><div className="budget-page"><header className="page-intro"><h1>{t("Ask your ledger")}</h1></header><AnalysisPanel onLoaded={onViewLoaded} api={ledgerApi} identity={home.identity} evidence={entry.evidence} visit={entry.visit} onEvidence={(scope,visit)=>{entry.visit=visit;home.openActivity(scope);}} reportingTimezone={reportingTimezone} preferredCurrency={preferredCurrency} accountIds={accounts.map(a=>a.id).sort()} period={entry.evidence?.selection} month={monthWindow.end.slice(0,7)} through={monthWindow.end}/></div></PageBoundary> : null}
          {activeView === 'budget' ? <PageBoundary resetKey={entry.key}><BudgetView onLoaded={onViewLoaded} api={ledgerApi} entry={entry} home={{...home,visible:true}} accountIds={accounts.map(a=>a.id)} reportingTimezone={reportingTimezone} through={monthWindow.end} initialMonth={monthWindow.end.slice(0,7)} accounts={accounts.filter(account=>account.kind==='chequing'||account.kind==='savings').map(account=>({id:account.id,name:account.name,currency:account.currency}))} /></PageBoundary> : null}
          {activeView === 'recurring' ? <PageBoundary resetKey={entry.key}><RecurringView onLoaded={onViewLoaded} today={monthWindow.end} startDate={monthWindow.start} endDate={monthWindow.end} accounts={accounts} onOpenConnections={() => setActiveView('accounts')} /></PageBoundary> : null}
          {activeView === 'wealth' ? <PageBoundary resetKey={entry.key}><WealthView onLoaded={onViewLoaded} api={ledgerApi} linkedAccounts={accounts} /></PageBoundary> : null}
          {activeView === 'transactions' ? <PageBoundary resetKey={entry.key}><ActivityOutlet status={workspaceStatus} onAsk={home.ask} key={entry.key} entry={entry}
            openPayment={paymentId=>setActiveView('transactions',{...entry.evidence,paymentId})}
            closePayment={closePayment} accounts={accounts} transactions={transactions} onExport={ledgerExport.save} cancelExport={ledgerExport.busy?ledgerExport.cancel:undefined} api={ledgerApi} onChanged={() => refreshWorkspace(true)} /></PageBoundary> : null}
          {activeView === 'imports' ? (
            <PageBoundary resetKey={entry.key}>
              <ImportsView
                onLoaded={onViewLoaded}
                statement={statement}
                accounts={accounts}
                reviewTransactions={reviewTransactions}
                api={ledgerApi}
                notice={noticeText(importNotice, t, language)}
                onChanged={() => refreshWorkspace(true)}
                onImport={handleImport}
                onClearNotice={() => setImportNotice(null)}
              />
            </PageBoundary>
          ) : null}
          {activeView === 'accounts' ? <PageBoundary resetKey={entry.key}><AccountsView onLoaded={onViewLoaded} identity={home.identity} api={ledgerApi} accounts={accounts} connectionBusy={plaidBusy} connectionNotice={noticeText(plaidNotice, t, language)} connectionNoticeError={plaidNoticeError} pendingConnection={pendingPlaidConnection} reportingTimezone={reportingTimezone} weekStartsOn={weekStartsOn} preferredCurrency={preferredCurrency} preferencesBusy={preferencesBusy} reportingFailure={reportingFailure} onReportingPreferencesChange={(next) => { void updateReportingPreferences(next); }} onConnect={connectPlaid} onConfirmConnection={confirmPlaidConnection} onCancelConnection={cancelPlaidConnection} onSync={syncPlaid} onDisconnect={disconnectPlaid} onNavigate={setActiveView} onWorkspaceRefresh={refreshWorkspace} /></PageBoundary> : null}
        </div>
        </RouteRefresh.Provider>
      </main>
    </div>
  );
}

function landingTransactionsForWindow(window: ReportWindow) {
  return demoTransactions.filter((transaction) => transaction.date >= window.start && transaction.date <= window.end);
}

function LandingPage() {
  // Per-mount warm handle: created once for this mount, disposed on unmount.
  // The mount effect starts the single rates request from first-load code so
  // it runs in parallel with the lazy explorer chunk instead of behind it.
  // The explorer takes this same handle instead of fetching again, so the
  // landing mount issues exactly one request and a retry always fetches
  // directly; both loads are fire-and-forget, so the landing paint never
  // waits on either. Nothing survives this mount.
  const [warm] = useState(createLandingRatesWarm);
  useEffect(() => {
    void warm.start();
    void LandingCurrencyExplorer.preload();
    return () => warm.dispose();
  }, [warm]);
  const { t } = useWebLanguage();
  const [selectedWindow, setSelectedWindow] = useState<ReportWindow>(landingWindows[2]);
  const [includeProvisional, setIncludeProvisional] = useState(false);
  const [selectedTransaction, setSelectedTransaction] = useState<Transaction | null>(null);
  const windowTransactions = useMemo(() => landingTransactionsForWindow(selectedWindow), [selectedWindow]);
  const summary = useMemo(
    () => calculateSpending(windowTransactions, { includeProvisional }),
    [includeProvisional, windowTransactions],
  );
  const reviewCount = windowTransactions.filter((transaction) => transaction.status === 'needs_review').length;

  return (
    <main className="landing-page">
      <header className="landing-header">
        <a className="landing-brand" href="/" aria-label={t("Border Ledger home")} aria-current="page">
          <PulseMark/>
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
            <p className="landing-lede">{t("Track spending across many currencies. See which transactions are confirmed and which still need review.")}</p>
            <div className="landing-actions">
              <a className="primary-button landing-primary-action" href="/app">{t("Enter private ledger")} <ArrowUpRight size={16} /></a>
              <a className="text-button landing-fx-link" href="#currency-explorer">{t("Try the currency explorer")}</a>
            </div>
          </div>

          <LandingLedgerSnapshot
            selectedWindow={selectedWindow}
            setSelectedWindow={(window) => { setSelectedTransaction(null); setSelectedWindow(window); }}
            includeProvisional={includeProvisional}
            onToggleProvisional={() => setIncludeProvisional((current) => !current)}
            windowTransactions={windowTransactions}
            summary={summary}
            reviewCount={reviewCount}
            onOpen={setSelectedTransaction}
          />
        </section>

        <div id="currency-explorer" className="landing-fx-anchor">
          <LandingCurrencyExplorer sampleTotals={summary} sampleFrom="CAD" sampleTo="CNY" warm={warm} />
        </div>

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
              <div><h3>{t("Trust the shape of it")}</h3><p>{t("Keep every currency side by side, then choose when a converted view is useful—and see the rate date with it.")}</p></div>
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
            <div><span>{t("Currency policy")}</span><strong>{t("Currencies stay separate")}</strong></div>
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
      {selectedTransaction ? <SampleTransactionSheet transaction={selectedTransaction} onClose={() => setSelectedTransaction(null)} /> : null}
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
  onOpen,
}: {
  selectedWindow: ReportWindow;
  setSelectedWindow: (window: ReportWindow) => void;
  includeProvisional: boolean;
  onToggleProvisional: () => void;
  windowTransactions: Transaction[];
  summary: CurrencyTotals;
  reviewCount: number;
  onOpen: (transaction: Transaction) => void;
}) {
  const { formatMoney, formatDate } = useWebFormats();
  const { t, language } = useWebLanguage();
  const [expanded, setExpanded] = useState(false);
  const statusLabel = includeProvisional ? 'Provisional included' : 'Confirmed only';
  const visible = expanded ? windowTransactions : windowTransactions.slice(0, 3);
  const hasMore = windowTransactions.length > 3;
  // The sample is fixed, so "Today" needs its date beside it.
  const { start, end } = selectedWindow;
  const dates = [...new Set([start, end])].map(date => formatDate(date, { year: 'numeric' })).join(' – ');

  return (
    <section className="landing-snapshot" aria-label={t("Interactive ledger snapshot")}>
      <h2>{t("Sample spending")}</h2>
      <div className="landing-window-picker" role="group" aria-label={t("Snapshot reporting window")}>
        {landingWindows.map((window) => (
          <button key={window.key} type="button" className={selectedWindow.key === window.key ? 'is-selected' : ''} onClick={() => { setExpanded(false); setSelectedWindow(window); }} aria-pressed={selectedWindow.key === window.key}>
            {t(window.label)}
          </button>
        ))}
      </div>
      <div className="landing-currency-grid">
        <div className="landing-currency-cell"><span>CAD</span><strong>{formatMoney(summary.CAD, 'CAD', { style: 'decimal' })}</strong></div>
        <div className="landing-currency-cell"><span>CNY</span><strong>{formatMoney(summary.CNY, 'CNY', { style: 'decimal' })}</strong></div>
      </div>
      <p className="landing-snapshot-basis">{dates} · {t(statusLabel)} · {t('Transfers excluded, refunds netted')}</p>
      <div className="landing-snapshot-controls">
        <button type="button" className="landing-toggle" onClick={onToggleProvisional} aria-pressed={includeProvisional}><span className={`landing-toggle-track ${includeProvisional ? 'is-on' : ''}`} aria-hidden="true"><span /></span>{t("Include provisional alerts")}</button>
        <span>{reviewCountLabel(reviewCount, language)}</span>
      </div>
      <div className="landing-activity">
        <div className="landing-activity-heading">
          <span>{t("Recent ledger entries")}</span>
          {hasMore ? (
            <button type="button" className="landing-expand text-button" onClick={() => setExpanded((current) => !current)} aria-expanded={expanded}>
              {expanded ? activityCopy(language)('fewer') : activityCopy(language)('more')}{' '}
              <ChevronDown size={15} aria-hidden="true" className={expanded ? 'landing-expand-icon is-collapsed' : 'landing-expand-icon'} />
            </button>
          ) : null}
        </div>
        <ActivityRecords transactions={visible} onOpen={onOpen} />
        <p className="landing-activity-summary" role="status">{t('Showing {shown} of {total}', { shown: visible.length, total: windowTransactions.length })}</p>
      </div>
    </section>
  );
}

function SampleTransactionSheet({ transaction, onClose }: { transaction: Transaction; onClose: () => void }) {
  const { formatOriginalAmount } = useWebFormats();
  const { t } = useWebLanguage();
  const account = demoAccounts.find((item) => item.id === transaction.accountId);
  return (
    <PulseSheet label={transaction.merchant} onClose={onClose}>
      <div className="activity-payment landing-sample-detail">
        <bdi className="record-amount">{formatOriginalAmount(transaction.amountMinor, transaction.currency)}</bdi>
        <TransactionFacts transaction={transaction} account={account} />
        <p>{transaction.category}{transaction.note ? ' · ' + transaction.note : ''}</p>
        <p className="landing-sample-note">{t("Public sample — not your ledger.")}</p>
        <button type="button" className="text-button" onClick={onClose}>{t('Close')}</button>
      </div>
    </PulseSheet>
  );
}

export default App;
