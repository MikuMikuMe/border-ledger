import {wealthLabel} from '../../../shared/i18n/wealth-pulse';
import { translatePlural } from '../../../shared/i18n';
import { localizedWealthMessage, type WealthTranslate } from './wealth-messages';
import { useWebFormats, type WebFormats } from '../../i18n/web-formats';
import { useWebLanguage } from '../../i18n/web-language';
import { useCallback, useEffect, useState } from 'react';
import { DateField } from '../DateField';
import {useRouteRevision,useRouteSnapshot,type RouteSnapshot} from '../../workspace-refresh';
import { ArrowUpRight, BarChart3, CalendarDays, CircleAlert, Coins, Download, Landmark, RefreshCw, Scale, ShieldCheck, UploadCloud, WalletCards, X } from 'lucide-react';
import type { LedgerApi } from '../../domain/api';
import type { CanonicalInstrument } from '../../domain/wealth-types';
import { WealthAccountHistory } from './WealthAccountHistory';
import { WealthCashFlowDetails } from './WealthCashFlowDetails';
import { WealthHistoryChart } from './WealthHistoryChart';
import { WealthAccountForm, WealthEventForm, WealthImportPanel, WealthQuoteSettings, WealthValuationForm, type WealthQuoteInstrumentOption, type WealthValuationInstrumentOption } from './WealthForms';
import { isRecord, normalizeReport, normalizeSnapshot, type WealthCashFlowView, type WealthPayload, type WealthReportPayload } from './wealth-utils';

type WealthSubview = 'overview' | 'investments' | 'cashflow';
type LoadStatus = 'loading' | 'ready' | 'error';

function reportRange(): { from: string; to: string } {
  const now = new Date(); const to = now.toISOString().slice(0, 10); const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10); return { from, to };
}

function reportPath(range: { from: string; to: string }): string { return `/api/wealth/report?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}&asOf=${encodeURIComponent(range.to)}&reportingCurrency=CAD`; }

function errorMessage(error: unknown): string { return error instanceof Error ? error.message : 'The wealth service could not be reached. Try again.'; }

function validReportRange(range: { from: string; to: string }): boolean {
  return Boolean(range.from && range.to && range.from <= range.to);
}

async function loadWealthData(api: LedgerApi, range: { from: string; to: string }): Promise<{ snapshot: WealthPayload; report: WealthReportPayload }> {
  const snapshotPath = `/api/wealth/snapshot?asOf=${encodeURIComponent(range.to)}&reportingCurrency=CAD`;
  const [snapshotValue, reportValue] = await Promise.all([api(snapshotPath), api(reportPath(range))]);
  const snapshot = normalizeSnapshot(snapshotValue);
  if (!snapshot) throw new Error('The wealth snapshot response was incomplete.');
  const report = normalizeReport(reportValue, snapshot);
  if (!report) throw new Error('The wealth report response was incomplete.');
  if (report.revision !== snapshot.revision) throw new Error('Wealth data changed while loading. Refresh and try again.');
  return { snapshot, report };
}

const lastWealth:RouteSnapshot<Awaited<ReturnType<typeof loadWealthData>>>=new WeakMap();
function useWealthData(api: LedgerApi, range: { from: string; to: string }) {
  const [status, setStatus] = useState<LoadStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const [result,publish,last]=useRouteSnapshot(lastWealth,api,reportPath(range));
  const [reloadKey, setReloadKey] = useState(0);
  const reload = useCallback(async () => { setReloadKey((key) => key + 1); }, []);
  const revision=useRouteRevision(status==='loading');
  useEffect(() => {
    let cancelled = false;
    if (!validReportRange(range)) {
      setStatus('error');
      setError('Choose a start date on or before the end date.');
      return;
    }
    setStatus('loading');
    setError(null);
    void loadWealthData(api, range).then(next => {
      if (cancelled) return;
      publish(next);
      setStatus('ready');
    }).catch(cause => {
      if (cancelled) return;
      setStatus('error');
      setError(errorMessage(cause));
    });
    return () => { cancelled = true; };
  }, [api, range.from, range.to, reloadKey, revision, publish]);
  return { status, error, snapshot:last?.snapshot, report:result?.report, reload };
}

export function WealthView({ api, linkedAccounts = [] }: { api: LedgerApi; linkedAccounts?: readonly { id: string; name: string; currency?: string }[] }) {
  const formats = useWebFormats();
  const { t } = useWebLanguage();
  const [range, setRange] = useState(reportRange); const state = useWealthData(api, range); const [subview, setSubview] = useState<WealthSubview>('overview'); const [showCadEstimate, setShowCadEstimate] = useState(false); const [accountFormOpen, setAccountFormOpen] = useState(false); const [eventFormOpen, setEventFormOpen] = useState(false); const [valuationFormOpen, setValuationFormOpen] = useState(false); const [accountManagementOpen, setAccountManagementOpen] = useState(false); const [editingAccount, setEditingAccount] = useState<WealthPayload['accounts'][number] | null>(null); const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null); const [selectedInstrument, setSelectedInstrument] = useState<{ accountId: string; instrument: CanonicalInstrument } | null>(null); const [notice, setNotice] = useState<string | null>(null); const [showTools, setShowTools] = useState(false);
  const accounts = state.snapshot?.accounts ?? []; const openAccountForm = (account: WealthPayload['accounts'][number] | null = null) => { setEditingAccount(account); setAccountManagementOpen(true); setAccountFormOpen(true); }; const onSaved = async () => { setAccountFormOpen(false); setEditingAccount(null); setEventFormOpen(false); setValuationFormOpen(false); await state.reload(); };
  if (!state.snapshot) return <WealthState status={state.status === 'loading' ? 'loading' : 'error'} message={state.error} onRetry={state.reload} />;
  if (accounts.length === 0 && !accountFormOpen && !accountManagementOpen) return <>
    {state.status==='error'&&<WealthState status="error" message={state.error} onRetry={state.reload}/>}
    <WealthEmpty onAdd={() => openAccountForm()} onImport={() => setAccountManagementOpen(true)} />
  </>;
  const { snapshot, report } = state;
  const openSubview = (next: WealthSubview) => { setAccountManagementOpen(false); setSubview(next); setSelectedInstrument(null); };
  const exportWealth = async () => { try { const response = await api('/api/wealth/export?format=json'); const csv = isRecord(response) && typeof response.csv === 'string' ? response.csv : null; if (!csv) throw new Error('The canonical wealth export was not available.'); downloadText('border-ledger-wealth.csv', csv); setNotice('Canonical wealth CSV exported.'); } catch (cause) { setNotice(errorMessage(cause)); } };
  const forms = <>
      {accountFormOpen ? <WealthAccountForm key={editingAccount?.id ?? 'new'} api={api} revision={state.snapshot.revision} account={editingAccount ?? undefined} hasHoldingsData={editingAccount ? state.snapshot.positions.some((position) => position.accountId === editingAccount.id) || state.snapshot.cash.some((cash) => cash.accountId === editingAccount.id) : false} linkedAccounts={linkedAccounts} onSaved={onSaved} onCancel={() => { setAccountFormOpen(false); setEditingAccount(null); }} /> : null}
      {eventFormOpen ? <WealthEventForm api={api} revision={state.snapshot.revision} accounts={accounts} linkedAccounts={linkedAccounts} onSaved={onSaved} onCancel={() => setEventFormOpen(false)} /> : null}
      {valuationFormOpen ? <WealthValuationForm api={api} revision={state.snapshot.revision} accounts={accounts} positions={valuationInstruments(t, state.snapshot)} onSaved={onSaved} onCancel={() => setValuationFormOpen(false)} /> : null}
  </>;
  const tools = <>
      <div className="wealth-toolbar-actions"><button type="button" className="quiet-button wealth-export" aria-label={t("Export")} onClick={() => { void exportWealth(); }}><Download size={20} aria-hidden="true"/> <span>{t("Export")}</span></button><button type="button" className="quiet-button" onClick={() => { setShowTools(false); setAccountManagementOpen(true); }}>{t("Manage accounts")}</button><button type="button" className="primary-button" onClick={() => setShowTools((open) => !open)} aria-expanded={showTools} aria-controls="wealth-tools"><Coins size={15} /> {t("Add data")}</button></div>
    {showTools && <div id="wealth-tools" className="wealth-tools" role="region" aria-label={t("Add wealth data")}>
      <button type="button" onClick={() => { openAccountForm(); setShowTools(false); }}>{t("Add account")}</button>
      <button type="button" onClick={() => { setEventFormOpen(true); setShowTools(false); }}>{t("Record event")}</button>
      <button type="button" onClick={() => { setValuationFormOpen(true); setShowTools(false); }}>{t("Add dated value")}</button>
    </div>}
  </>;
  const panels = accountManagementOpen || !report ? null : subview === 'overview'
    ? overviewPanels({ t, api, snapshot, report, selectedAccountId, onSelectAccount: setSelectedAccountId, showCadEstimate, setShowCadEstimate })
    : subview === 'investments'
      ? investmentPanels({ api, snapshot, report, selectedAccountId, selectedInstrument, setSelectedInstrument, setSelectedAccountId })
      : cashFlowPanels({ formats, t, api, linkedAccounts, report, snapshot });

  return <div className="wealth-page">
    <header className="wealth-page-intro">
      <h1>{t("Wealth")}</h1>
      <div className="wealth-page-actions">
        <details className="wealth-period">
          <summary><CalendarDays size={20} aria-hidden="true"/> <span><span>{range.from || t('From')}</span> – <span>{range.to || t('To')}</span></span></summary>
          <div className="wealth-period-fields">
        <DateField className="wealth-date-field" label={t("From")} value={range.from} max={range.to} onValueChange={(from) => setRange((current) => ({ ...current, from }))} aria-label={t("Report start date")} />
        <DateField className="wealth-date-field" label={t("To")} value={range.to} min={range.from} onValueChange={(to) => setRange((current) => ({ ...current, to }))} aria-label={t("Report end date")} />
          </div>
        </details>
        <button type="button" className="quiet-button wealth-refresh" aria-label={t("Refresh")} onClick={() => { void state.reload(); }}><RefreshCw size={20} aria-hidden="true"/> <span>{t("Refresh")}</span></button>
      </div>
    </header>
    {state.status === 'loading' ? <div className="wealth-notice" role="status"><RefreshCw size={16} className="is-spinning" /><span>{t("Refreshing the selected dated period…")}</span></div> : null}{state.status === 'error' ? <div className="wealth-coverage is-incomplete" role="alert"><CircleAlert size={15} /><span>{localizedWealthMessage(t, state.error)}</span></div> : null}
    {notice ? <div className="wealth-notice" role="status"><ShieldCheck size={16} /><span>{localizedWealthMessage(t, notice)}</span><button type="button" className="icon-button" onClick={() => setNotice(null)} aria-label={t("Dismiss wealth notice")}><X size={15} /></button></div> : null}
    <div className="wealth-navigation">
    <nav className="wealth-subnav" aria-label={t("Wealth sections")}>{([['overview', 'Overview'], ['investments', 'Investments'], ['cashflow', 'Cash flow']] as const).map(([id, label]) => {
      const active = !accountManagementOpen && subview === id;
      return <button type="button" key={id} aria-pressed={active} className={active ? 'is-active' : ''} onClick={() => openSubview(id)}>{t(label)}</button>;
    })}</nav>
    {!accountManagementOpen && tools}
    </div>
    <section className={accountManagementOpen ? 'wealth-management-view' : 'wealth-page'} aria-labelledby={accountManagementOpen ? 'wealth-management-title' : undefined}>
      {accountManagementOpen ? <div className="wealth-management-heading">
        <button type="button" className="quiet-button" onClick={() => openSubview('overview')}>{t("← Back to Overview")}</button>
        <h2 id="wealth-management-title">{t("Manage wealth accounts")}</h2>
      </div> : panels?.metrics}
      {forms}
      {accountManagementOpen ? <WealthAccounts api={api} snapshot={snapshot} onSaved={onSaved} onNotice={setNotice} onAddAccount={() => openAccountForm()} onEditAccount={openAccountForm} onAddEvent={() => setEventFormOpen(true)} onAddValue={() => setValuationFormOpen(true)} selectedAccountId={selectedAccountId} setSelectedAccountId={setSelectedAccountId} />
        : report&&<><CoverageNotice coverage={report.coverage} />{panels?.details}</>}
    </section>
  </div>;
}

function WealthState({ status, message, onRetry }: { status: 'loading' | 'error'; message?: string | null; onRetry: () => Promise<void> }) {
  const { t } = useWebLanguage();
  return <section className={`wealth-state ${status === 'error' ? 'is-error' : ''}`} role={status === 'error' ? 'alert' : 'status'} aria-live="polite"><div className="wealth-state-mark">{status === 'loading' ? <RefreshCw size={19} className="is-spinning" /> : <CircleAlert size={19} />}</div><h1>{status === 'loading' ? t("Reading your wealth ledger") : t("Wealth is not available yet")}</h1><p>{status === 'loading' ? t("Loading dated balances, holdings, and source coverage.") : message ? localizedWealthMessage(t, message) : t("The private wealth route returned an error.")}</p>{status === 'error' ? <button type="button" className="outline-button" onClick={() => { void onRetry(); }}>{t("Try again")} <RefreshCw size={15} /></button> : null}</section>;
}

function WealthEmpty({ onAdd, onImport }: { onAdd: () => void; onImport: () => void }) {
  const { t } = useWebLanguage(); return <section className="wealth-state" role="status"><div className="wealth-state-mark"><Scale size={19} /></div><h1>{t("Start your wealth ledger")}</h1><p>{t("Add a manual asset, debt, linked bank balance, or brokerage account. Unknown history stays unavailable until you record a dated observation.")}</p><div className="wealth-state-actions"><button type="button" className="primary-button" onClick={onAdd}>{t("Add your first account")} <ArrowUpRight size={15} /></button><button type="button" className="outline-button" onClick={onImport}>{t("Import a portfolio CSV")} <UploadCloud size={15} /></button></div></section>; }

function CoverageNotice({ coverage }: { coverage: WealthPayload['coverage'] }) {
  const { t } = useWebLanguage(); if (coverage.status === 'complete') return null; return <div className={`wealth-coverage is-${coverage.status}`} role={coverage.status === 'unavailable' ? 'status' : 'alert'}><CircleAlert size={15} /><span><strong>{coverage.status === 'stale' ? t("Some prices are stale.") : coverage.status === 'incomplete' ? t("History is incomplete.") : t("Dated coverage is unavailable.")}</strong> {localizedWealthMessage(t, coverage.message)}</span></div>; }

function addCurrencyAmount(target: Record<string, number>, currency: string, amount: number | null | undefined): void { if (amount === null || amount === undefined) return; target[currency] = (target[currency] ?? 0) + amount; }

function formatCurrencyLanes(formats: WebFormats, values: Readonly<Record<string, number | null>>, incomplete = false, includeCodes = false): string {
  if (incomplete) return formats.unavailable;
  const entries = Object.entries(values).filter(([, amount]) => amount === null || Number.isSafeInteger(amount));
  return entries.length ? entries.sort(([left], [right]) => left.localeCompare(right)).map(([currency, amount]) => includeCodes ? `${formats.formatWealthMoney(amount, currency)} ${currency}` : formats.formatWealthMoney(amount, currency)).join(' · ') : formats.unavailable;
}

function formatSourceTotal(formats: WebFormats, snapshot: WealthPayload, currency: string): string { return snapshot.totalStatusByCurrency[currency] === 'incomplete' ? formats.unavailable : formats.formatWealthMoney(snapshot.totalByCurrency[currency], currency); }

function accountKindLabel(t: WealthTranslate, kind: WealthPayload['accounts'][number]['kind']): string {
  return { manual_asset: t("Manual asset"), debt: t("Debt"), brokerage: t("Brokerage"), linked_bank: t("Linked bank") }[kind];
}

interface WealthBreakdown {
  values: Record<string, number>;
  incomplete: boolean;
  hasAccounts: boolean;
}

function accountAggregateAmount(account: WealthPayload['accounts'][number]): number | null {
  const value = account.valueState === 'missing' ? null : account.valueMinor ?? account.amountMinor ?? null;
  if (value === null) return null;
  return account.kind === 'debt' ? -Math.abs(value) : value;
}

function holdingsBreakdown(snapshot: WealthPayload, account: WealthPayload['accounts'][number]): WealthBreakdown {
  const values: Record<string, number> = {};
  let incomplete = false;
  const positions = snapshot.positions.filter((position) => position.accountId === account.id);
  const cash = snapshot.cash.filter((balance) => balance.accountId === account.id);
  for (const position of positions) {
    if (position.marketValueMinor === null) incomplete = true;
    else addCurrencyAmount(values, position.instrument.currency, position.marketValueMinor);
  }
  for (const balance of cash) addCurrencyAmount(values, balance.currency, balance.amountMinor);
  return { values, incomplete, hasAccounts: true };
}

function accountBreakdown(snapshot: WealthPayload, account: WealthPayload['accounts'][number]): WealthBreakdown {
  if (account.mode === 'aggregate') {
    const values: Record<string, number> = {};
    const amount = accountAggregateAmount(account);
    const incomplete = amount === null || !account.currency;
    if (!incomplete) addCurrencyAmount(values, account.currency, amount);
    return { values, incomplete, hasAccounts: true };
  }
  return holdingsBreakdown(snapshot, account);
}

function wealthBreakdown(snapshot: WealthPayload, includeDebt: boolean): WealthBreakdown {
  const values: Record<string, number> = {};
  let incomplete = false;
  const matchingAccounts = snapshot.accounts.filter((account) => (account.kind === 'debt') === includeDebt);
  for (const account of matchingAccounts) {
    const result = accountBreakdown(snapshot, account);
    incomplete ||= result.incomplete;
    Object.entries(result.values).forEach(([currency, amount]) => addCurrencyAmount(values, currency, amount));
  }
  return { values, incomplete, hasAccounts: matchingAccounts.length > 0 };
}

function breakdownMetric(t: WealthTranslate, formats: WebFormats, breakdown: WealthBreakdown, emptyLabel: string): string {
  if (breakdown.incomplete) return formats.unavailable;
  return Object.keys(breakdown.values).length ? formatCurrencyLanes(formats, breakdown.values) : breakdown.hasAccounts ? t("No dated values") : emptyLabel;
}

function fxProvenanceText(t: WealthTranslate, fx: WealthReportPayload['fx']): string | null {
  if (!fx.provider || !fx.effectiveDate || !fx.baseCurrency) return null;
  const provider = fx.provider === 'frankfurter' ? 'Frankfurter' : fx.provider;
  const quotes = Object.entries(fx.rates)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([currency, rate]) => `1 ${fx.baseCurrency} = ${rate} ${currency}`)
    .join(' · ');
  return [t("Rate source: {provider}", {provider}), t("Effective {date}", {date: fx.effectiveDate}), quotes].filter(Boolean).join(' · ');
}

function fxEstimateStatus(t: WealthTranslate, fx: WealthReportPayload['fx'], showCadEstimate: boolean): string {
  if (!showCadEstimate) return fx.unavailable.length ? t("CAD conversion unavailable for {currencies}.", {currencies: fx.unavailable.join(", ")}) : t("Original currencies stay separate.");
  if (fx.complete && fx.convertedCadMinor !== null) {
    const provider = fx.provider === 'frankfurter' ? 'Frankfurter' : fx.provider;
    return fx.effectiveDate && provider ? t("CAD conversion is dated {date} by {provider}.", {date: fx.effectiveDate, provider}) : t("CAD conversion is complete for the server report.");
  }
  return fx.unavailable.length ? t("CAD conversion unavailable for {currencies}.", {currencies: fx.unavailable.join(", ")}) : t("CAD estimate unavailable · conversion coverage incomplete");
}

function WealthOverviewMetrics({ snapshot, assets, debts, currencies, firstCurrency, cadEstimate, showCadEstimate }: { snapshot: WealthPayload; assets: WealthBreakdown; debts: WealthBreakdown; currencies: readonly string[]; firstCurrency: string; cadEstimate: number | null; showCadEstimate: boolean }) {
  const formats = useWebFormats();
  const { t } = useWebLanguage();
  const sourceLaneCurrencies = showCadEstimate ? currencies : currencies.slice(1);
  const leadCurrency = showCadEstimate ? 'CAD' : firstCurrency;
  const leadValue = showCadEstimate ? formats.formatWealthMoney(cadEstimate, leadCurrency) : formatSourceTotal(formats, snapshot, leadCurrency);
  const leadNote = showCadEstimate ? (cadEstimate === null ? t("CAD estimate unavailable · conversion coverage incomplete") : t("CAD estimate · server conversion complete")) : t("{currency} total", { currency: firstCurrency });
  return <div className="wealth-position">
    <section className="wealth-net-worth" aria-label={t("Net worth summary")}>
      <header><h2>{t("Net worth")}</h2><span>{t("As of")} <time dateTime={snapshot.asOf}>{snapshot.asOf}</time></span></header>
      <dl className="wealth-net-worth-amounts">
        <div><dt>{leadNote}</dt><dd>{leadValue} <span className="pulse-unit">{leadCurrency}</span></dd>{!showCadEstimate && <ValuationGap snapshot={snapshot} currency={firstCurrency} />}</div>
        {sourceLaneCurrencies.map((currency) => <div className="wealth-source-metric" key={currency}><dt>{t("{currency} total", { currency })}</dt><dd>{formatSourceTotal(formats, snapshot, currency)}</dd><ValuationGap snapshot={snapshot} currency={currency} /></div>)}
      </dl>
    </section>
    <section className="wealth-metric-grid wealth-overview-subtotals" aria-label={t("Assets and debts")}><div className="wealth-source-metric"><span>{t("Assets")}</span><strong>{breakdownMetric(t, formats, assets, t("No assets recorded"))}</strong></div><div className="wealth-source-metric"><span>{t("Debts")}</span><strong>{breakdownMetric(t, formats, debts, t("No debts recorded"))}</strong></div></section>
  </div>;
}

function ValuationGap({ snapshot, currency }: { snapshot: WealthPayload; currency: string }) {
  const { t } = useWebLanguage();
  return snapshot.totalStatusByCurrency[currency] === 'incomplete' ? <dd className="wealth-valuation-gap">{t("Incomplete valuation · no complete total shown")}</dd> : null;
}

function WealthOverviewFxOptions({ fx, showCadEstimate, setShowCadEstimate }: { fx: WealthReportPayload['fx']; showCadEstimate: boolean; setShowCadEstimate: (value: boolean) => void }) {
  const { t } = useWebLanguage();
  const provenance = fxProvenanceText(t, fx);
  return <div className="wealth-view-options"><label className="wealth-switch"><input type="checkbox" checked={showCadEstimate} onChange={(event) => setShowCadEstimate(event.target.checked)} /><span aria-hidden="true" />{t("Show dated CAD estimate")}</label><div className="wealth-fx-context"><span>{fxEstimateStatus(t, fx, showCadEstimate)}</span>{provenance ? <span className="wealth-fx-provenance">{provenance}</span> : null}</div></div>;
}

function overviewPanels({ t, api, snapshot, report, showCadEstimate, setShowCadEstimate, selectedAccountId, onSelectAccount }: { t: ReturnType<typeof useWebLanguage>["t"]; api: LedgerApi; snapshot: WealthPayload; report: WealthReportPayload; showCadEstimate: boolean; setShowCadEstimate: (value: boolean) => void; selectedAccountId: string | null; onSelectAccount: (id: string | null) => void }) {
  const assets = wealthBreakdown(snapshot, false);
  const debts = wealthBreakdown(snapshot, true);
  const currencies = [...new Set([...Object.keys(snapshot.totalStatusByCurrency), ...Object.keys(snapshot.totalByCurrency), ...Object.keys(assets.values), ...Object.keys(debts.values)])].sort((left, right) => left === 'CAD' ? -1 : right === 'CAD' ? 1 : left.localeCompare(right));
  const firstCurrency = currencies[0] ?? 'CAD';
  const cadEstimate = report.fx.complete ? report.fx.convertedCadMinor : null;
  return {
    metrics: <WealthOverviewMetrics snapshot={snapshot} assets={assets} debts={debts} currencies={currencies} firstCurrency={firstCurrency} cadEstimate={cadEstimate} showCadEstimate={showCadEstimate} />,
    details: <>
      <section className="wealth-overview-grid"><div className="wealth-panel wealth-history-panel"><div className="wealth-section-heading"><div><h2>{t("Net worth history")}</h2><p>{t("Only observations that exist in the ledger are plotted.")}</p></div><BarChart3 size={18} aria-hidden="true" /></div><WealthHistoryChart history={report.history} showCadEstimate={showCadEstimate} preferredCurrency={firstCurrency} />
      <WealthOverviewFxOptions fx={report.fx} showCadEstimate={showCadEstimate} setShowCadEstimate={setShowCadEstimate} />
      </div><WealthAccountBreakdown snapshot={snapshot} onSelectAccount={onSelectAccount} /></section>
      {selectedAccountId ? <WealthAccountHistory api={api} snapshot={snapshot} accountId={selectedAccountId} onClose={() => onSelectAccount(null)} /> : null}
    </>,
  };
}

function accountHasExplicitZeroHoldings(account: WealthPayload['accounts'][number], positions: WealthPayload['positions'], cash: WealthPayload['cash']): boolean {
  if (account.mode !== 'holdings') return false;
  if (account.amountMinor !== 0) return false;
  if (!account.currency) return false;
  return positions.length === 0 && cash.length === 0;
}

function WealthAccountBreakdown({ snapshot, onSelectAccount }: { snapshot: WealthPayload; onSelectAccount?: (id: string) => void }) {
  const formats = useWebFormats();
  const { t, language } = useWebLanguage(); return <section className="wealth-panel wealth-account-breakdown" aria-labelledby="wealth-account-breakdown-title"><div className="wealth-section-heading"><div><h2 id="wealth-account-breakdown-title">{t("Account breakdown")}</h2><p>{t("Aggregate accounts are counted once; holdings accounts show cash and positions separately.")}</p></div><Landmark size={18} aria-hidden="true" /></div><div className="wealth-account-list">{snapshot.accounts.map((account) => { const accountPositions = snapshot.positions.filter((position) => position.accountId === account.id); const accountCash = snapshot.cash.filter((cash) => cash.accountId === account.id); const lanes: Record<string, number> = {}; accountPositions.forEach((position) => addCurrencyAmount(lanes, position.instrument.currency, position.marketValueMinor)); accountCash.forEach((cash) => addCurrencyAmount(lanes, cash.currency, cash.amountMinor)); const incomplete = account.mode === 'holdings' && accountPositions.some((position) => position.marketValueMinor === null); const explicitZero = accountHasExplicitZeroHoldings(account, accountPositions, accountCash); const aggregateValue = account.valueState === 'missing' ? null : account.valueMinor ?? account.amountMinor ?? null; const aggregateUnavailable = account.mode === 'aggregate' && (!account.currency || aggregateValue === null); const value = account.mode === 'aggregate' ? aggregateUnavailable ? formats.unavailable : formats.formatWealthMoney(aggregateValue, account.currency!) : explicitZero ? formats.formatWealthMoney(0, account.currency!) : formatCurrencyLanes(formats, lanes, incomplete); const state = account.mode === 'aggregate' ? aggregateUnavailable ? t("Missing dated value or currency") : account.valueState === 'stale' ? t("Stale dated value") : account.valueObservedAt ? t("Observed {date}", {date: account.valueObservedAt}) : t("Aggregate value") : explicitZero ? t("Observed zero balance") : incomplete ? t("Incomplete valuation") : Object.keys(lanes).length ? t("Original currency values") : t("No holdings"); return <button type="button" className="wealth-account-row" key={account.id} onClick={() => onSelectAccount?.(account.id)}><span className="wealth-account-row-main"><strong>{account.name}</strong><small>{accountKindLabel(t, account.kind)} · {account.mode === 'aggregate' ? t("Aggregate value") : t("Holdings + cash")}</small></span><span className="wealth-account-row-value"><strong>{value}</strong><small>{state} · {accountPositions.length ? translatePlural(language, {one: "{count} holding", other: "{count} holdings"}, accountPositions.length) : t("No holdings")}</small></span><ArrowUpRight size={15} aria-hidden="true" /></button>; })}</div></section>; }

interface InvestmentSummary {
  positions: WealthPayload['positions'];
  allocations: WealthPayload['allocations'];
  holdingsByCurrency: Record<string, number | null>;
  cashByCurrency: Record<string, number>;
  gainsByCurrency: Record<string, number | null>;
}

function investmentAmounts(positions: WealthPayload['positions'], amountOf: (position: WealthPayload['positions'][number]) => number | null): Record<string, number | null> {
  const values: Record<string, number | null> = {};
  for (const position of positions) {
    const currency = position.instrument.currency;
    const amount = amountOf(position);
    values[currency] = amount === null || values[currency] === null ? null : (values[currency] ?? 0) + amount;
  }
  return values;
}

function cashByCurrency(items: readonly WealthPayload['cash'][number][]): Record<string, number> {
  const values: Record<string, number> = {};
  for (const item of items) addCurrencyAmount(values, item.currency, item.amountMinor);
  return values;
}

function investmentSummary(snapshot: WealthPayload, allocations: WealthPayload['allocations'], selectedAccountId: string | null): InvestmentSummary {
  const positions = selectedAccountId ? snapshot.positions.filter((position) => position.accountId === selectedAccountId) : snapshot.positions;
  const cash = selectedAccountId ? snapshot.cash.filter((item) => item.accountId === selectedAccountId) : snapshot.cash;
  const selectedAllocations = selectedAccountId ? allocations.filter((row) => row.accountId === selectedAccountId) : allocations;
  const holdingsByCurrency = investmentAmounts(positions, (position) => position.marketValueMinor);
  const gainsByCurrency = investmentAmounts(positions, ({ realizedGainMinor, unrealizedGainMinor }) =>
    realizedGainMinor === null || unrealizedGainMinor === null ? null : realizedGainMinor + unrealizedGainMinor);
  return { positions, allocations: selectedAllocations, holdingsByCurrency, cashByCurrency: cashByCurrency(cash), gainsByCurrency };
}

function WealthInvestmentMetrics({ summary, asOf }: { summary: InvestmentSummary; asOf: string }) {
  const formats = useWebFormats();
  const { t } = useWebLanguage();
  return <section className="wealth-metric-grid wealth-investment-metrics" aria-label={t("Investment values")}>
    <div className="wealth-lead-metric"><span>{t("Holdings value")}</span><strong>{formatCurrencyLanes(formats, summary.holdingsByCurrency, false, true)}</strong><small>{t("As of")} {asOf} {t("· Values by original currency")}</small></div>
    <div className="wealth-source-metric"><span>{t("Cash balances")}</span><strong>{formatCurrencyLanes(formats, summary.cashByCurrency, false, true)}</strong></div>
    <div className="wealth-source-metric"><span>{t("Gains")}</span><strong>{formatCurrencyLanes(formats, summary.gainsByCurrency, false, true)}</strong><small>{t("Realized and unrealized")}</small></div>
  </section>;
}

function WealthHoldingsPanel({ snapshot, summary, onSelectHolding }: { snapshot: WealthPayload; summary: InvestmentSummary; onSelectHolding: (position: WealthPayload['positions'][number]) => void }) {
  const { t } = useWebLanguage();
  return <div className="wealth-panel"><div className="wealth-section-heading"><h2>{t("Holdings")}</h2><WalletCards size={18} aria-hidden="true" /></div><div className="wealth-holdings-list">{summary.positions.length ? summary.positions.map((position) => <HoldingRow key={`${position.accountId}-${position.instrument.exchange}-${position.instrument.ticker}`} position={position} accountName={snapshot.accounts.find((account) => account.id === position.accountId)?.name ?? t("Unknown account")} onClick={() => onSelectHolding(position)} />) : <p className="wealth-empty-copy">{t("No holdings in this representation yet.")}</p>}</div></div>;
}

function allocationShare(formats: WebFormats, row: WealthPayload['allocations'][number]): string {
  return row.available && row.share !== null ? `${formats.formatWealthPercent(row.share)} ${row.currency}` : formats.unavailable;
}

function allocationName(t: WealthTranslate, row: WealthPayload['allocations'][number]): string {
  if (row.kind === 'aggregate') return t("Account total");
  return row.instrument ? row.instrument.ticker : t("Cash");
}

function allocationKindLabel(t: WealthTranslate, row: WealthPayload['allocations'][number]): string {
  if (row.kind === 'aggregate') return t("Account total");
  return row.kind === 'holding' ? `${row.instrument?.exchange ?? t("Unknown exchange")} · ${row.instrument?.type.toUpperCase() ?? t("Holding")}` : t("Cash");
}

function WealthAllocationPanel({ allocations, accounts, hasInvestmentData }: { allocations: WealthPayload['allocations']; accounts: WealthPayload['accounts']; hasInvestmentData: boolean }) {
  const formats = useWebFormats();
  const { t } = useWebLanguage();
  const rows = allocations.length ? allocations : [];
  return <div className="wealth-allocation"><h3>{t("Allocation by original currency")}</h3>{rows.length ? <div role="table" aria-label={t("Allocation by original currency")}>{rows.map((row) => <div className="wealth-allocation-row" role="row" key={`${row.accountId}-${row.kind}-${row.currency}-${row.instrument ? `${row.instrument.exchange}-${row.instrument.ticker}` : 'account'}`}><span role="cell">{allocationName(t, row)}<small>{accounts.find((account) => account.id === row.accountId)?.name ?? t("Unknown account")} · {allocationKindLabel(t, row)} · {row.currency}</small></span><strong role="cell">{allocationShare(formats, row)}<small>{row.available ? formats.formatWealthMoney(row.valueMinor, row.currency) : t("Coverage incomplete")}</small></strong></div>)}</div> : <p className="wealth-empty-copy">{hasInvestmentData ? t("Allocation is unavailable until the server provides complete coverage.") : t("Add a holding to see allocation.")}</p>}</div>;
}

const performanceReasons = { missing_start_valuation: 'Missing start valuation', missing_end_valuation: 'Missing end valuation', incomplete_flows: 'Missing incomplete flows', invalid_period: 'Invalid period' } as const;

function WealthPerformancePanel({ report, summary, accounts }: { report: WealthReportPayload; summary: InvestmentSummary; accounts: WealthPayload['accounts'] }) {
  const formats = useWebFormats();
  const { t } = useWebLanguage();
  const rows = performanceRows(t, report);
  return <div className="wealth-panel wealth-performance-panel"><div className="wealth-section-heading"><div><h2>{t("Performance")}</h2><p>{t("Modified Dietz requires complete dated start/end values and external flows.")}</p></div><Scale size={18} aria-hidden="true" /></div>{rows.map(({ label, result }) => <div className="wealth-performance-result" key={label}><span>{label}</span><strong>{result.available ? formats.formatWealthPercent(result.value) : t("Unavailable")}</strong><small>{result.available ? t("Complete period inputs") : result.reason ? t(performanceReasons[result.reason]) : t("Add dated valuations and external flows")}</small></div>)}<WealthAllocationPanel allocations={summary.allocations} accounts={accounts} hasInvestmentData={summary.positions.length > 0 || Object.keys(summary.cashByCurrency).length > 0} /></div>;
}

function investmentPanels({ api, snapshot, report, selectedAccountId, selectedInstrument, setSelectedInstrument, setSelectedAccountId }: { api: LedgerApi; snapshot: WealthPayload; report: WealthReportPayload; selectedAccountId: string | null; selectedInstrument: { accountId: string; instrument: CanonicalInstrument } | null; setSelectedInstrument: (value: { accountId: string; instrument: CanonicalInstrument } | null) => void; setSelectedAccountId: (id: string | null) => void }) {
  const summary = investmentSummary(snapshot, report.allocations, selectedAccountId);
  const openHolding = (position: WealthPayload['positions'][number]) => { setSelectedAccountId(position.accountId); setSelectedInstrument({ accountId: position.accountId, instrument: position.instrument }); };
  return {
    metrics: <WealthInvestmentMetrics summary={summary} asOf={snapshot.asOf} />,
    details: <><section className="wealth-investment-grid"><WealthHoldingsPanel snapshot={snapshot} summary={summary} onSelectHolding={openHolding} /><WealthPerformancePanel report={report} summary={summary} accounts={snapshot.accounts} /></section>{selectedAccountId ? <WealthAccountHistory api={api} snapshot={snapshot} accountId={selectedAccountId} instrument={selectedInstrument?.accountId === selectedAccountId ? selectedInstrument.instrument : undefined} onClose={() => { setSelectedAccountId(null); setSelectedInstrument(null); }} /> : null}</>,
  };
}

function performanceRows(t: WealthTranslate, report: WealthReportPayload): Array<{ label: string; result: WealthReportPayload['modifiedDietz'] }> {
  const byCurrency = Object.entries(report.modifiedDietzByCurrency);
  return byCurrency.length ? byCurrency.map(([currency, result]) => ({ label: t("Modified Dietz") + " · " + currency, result })) : [{ label: t("Modified Dietz"), result: report.modifiedDietz }];
}

function HoldingRow({ position, accountName, onClick }: { position: WealthPayload['positions'][number]; accountName: string; onClick: () => void }) {
  const formats = useWebFormats();
  const { t, language } = useWebLanguage();
  const currency = position.instrument.currency;
  return <button type="button" className="wealth-holding-row" onClick={onClick}>
    <span><strong>{position.instrument.exchange}:{position.instrument.ticker}</strong><small>{accountName} · {position.instrument.type.toUpperCase()} · {formats.formatQuantity(position.quantity)} {t("shares ·")} {currency}</small></span>
    <span>
      <strong>{formats.formatWealthMoney(position.marketValueMinor, currency)}</strong>
      {position.marketValueMinor === null ? <small>{t("Add a dated price")}</small> : position.valuation && <small>{t("Price as of")} {position.valuation.asOf}</small>}
      {!position.basisKnown && <small>{wealthLabel(language,'basis')}</small>}
      <small>{t("Basis")} {position.basisKnown ? formats.formatWealthMoney(position.costBasisMinor, currency) : t("Unknown")} {t("· Gain")} {formats.formatWealthMoney(position.unrealizedGainMinor, currency)}</small>
    </span>
    <ArrowUpRight size={15} aria-hidden="true" />
  </button>;
}

function isInvestmentIncomeExpense(row: WealthCashFlowView): boolean {
  return row.eventKind === 'dividend' || row.eventKind === 'withholding' || row.eventKind === 'fee';
}

function flowIdentity(row: WealthCashFlowView): string {
  if (row.linkedWealthSourceId) return `wealth:${row.linkedWealthSourceId}`;
  if (row.transactionId) return `transaction:${row.transactionId}`;
  return `source:${row.sourceId}`;
}

function mergeFlowDetails(existing: WealthCashFlowView, investment: WealthCashFlowView): WealthCashFlowView {
  return { ...existing, ...investment, accountName: investment.accountName ?? existing.accountName, merchant: investment.merchant ?? existing.merchant, category: investment.category ?? existing.category, source: investment.source ?? existing.source, status: investment.status ?? existing.status, transactionId: investment.transactionId ?? existing.transactionId };
}

function displayedCashFlowRows(report: WealthReportPayload): WealthCashFlowView[] {
  const householdRows = report.householdCashFlows.length ? report.householdCashFlows : report.cashFlows;
  const rows = new Map<string, WealthCashFlowView>(householdRows.map((row) => [flowIdentity(row), row]));
  report.investmentCashFlows.filter(isInvestmentIncomeExpense).forEach((row) => {
    const key = flowIdentity(row);
    const existing = rows.get(key);
    rows.set(key, existing ? mergeFlowDetails(existing, row) : row);
  });
  return [...rows.values()].sort((left, right) => left.date.localeCompare(right.date) || left.sourceId.localeCompare(right.sourceId));
}

function cashFlowTotals(rows: readonly WealthCashFlowView[], matches: (row: WealthCashFlowView) => boolean): Record<string, number> {
  const totals: Record<string, number> = {};
  rows.filter(matches).forEach((row) => addCurrencyAmount(totals, row.money.currency, row.money.amountMinor));
  return totals;
}

function isHouseholdFlow(row: WealthCashFlowView): boolean {
  return row.classification !== 'internal_transfer' && row.kind !== 'internal_transfer';
}

function investmentFlowCategory(row: WealthCashFlowView): 'income' | 'expense' | null {
  if (row.eventKind === 'dividend') return 'income';
  if (row.eventKind === 'withholding' || row.eventKind === 'fee') return 'expense';
  return null;
}

function isHouseholdIncome(row: WealthCashFlowView): boolean {
  return isHouseholdFlow(row) && (row.bankKind === 'income' || row.bankKind === 'refund' || investmentFlowCategory(row) === 'income');
}

function isHouseholdExpense(row: WealthCashFlowView): boolean {
  return isHouseholdFlow(row) && (row.bankKind === 'expense' || row.bankKind === 'fee' || investmentFlowCategory(row) === 'expense');
}

function isInvestmentTransfer(row: WealthCashFlowView): boolean {
  return isHouseholdFlow(row) && (row.eventKind === 'contribution' || row.eventKind === 'withdrawal' || row.classification === 'external_contribution' || row.classification === 'external_withdrawal');
}

function investmentTransferRows(report: WealthReportPayload, householdRows: readonly WealthCashFlowView[]): WealthCashFlowView[] {
  const lane = report.investmentCashFlows.filter(isInvestmentTransfer);
  return lane.length ? lane : householdRows.filter(isInvestmentTransfer);
}

function cashFlowLabel(t: WealthTranslate, row: WealthCashFlowView): string {
  if (row.category?.trim()) return row.category.trim();
  if (row.merchant?.trim()) return row.merchant.trim();
  if (row.eventKind) return { dividend: t("Dividend"), withholding: t("Withholding"), fee: t("Investment fee"), contribution: t("Contribution"), withdrawal: t("Withdrawal") }[row.eventKind];
  return row.bankKind || row.classification.replaceAll('_', ' ');
}

function cashFlowDirection(row: WealthCashFlowView): 'inflow' | 'outflow' | null {
  if (row.direction === 'inflow' || row.direction === 'outflow') return row.direction;
  if (['dividend', 'contribution'].includes(row.eventKind ?? '') || ['income', 'refund'].includes(row.bankKind ?? '')) return 'inflow';
  if (['withholding', 'fee', 'withdrawal'].includes(row.eventKind ?? '') || ['expense', 'fee'].includes(row.bankKind ?? '')) return 'outflow';
  return null;
}

function cashFlowTypeLabel(t: WealthTranslate, row: WealthCashFlowView): string {
  const eventLabel = row.eventKind ? { dividend: t("Income"), withholding: t("Withholding"), fee: t("Fee"), contribution: t("Contribution"), withdrawal: t("Withdrawal") }[row.eventKind] : null;
  if (eventLabel) return eventLabel;
  const bankLabel = row.bankKind ? { income: t("Income"), refund: t("Refund"), expense: t("Expense"), fee: t("Fee") }[row.bankKind] : null;
  if (bankLabel) return bankLabel;
  if (row.kind === 'internal_transfer' || row.classification === 'internal_transfer') return t("Internal transfer");
  const direction = cashFlowDirection(row);
  return direction === 'inflow' ? t("Inflow") : direction === 'outflow' ? t("Outflow") : t("Unclassified");
}

function cashFlowAmountLabel(formats: WebFormats, row: WealthCashFlowView): string {
  const amount = formats.formatWealthMoney(Math.abs(row.money.amountMinor), row.money.currency);
  const direction = cashFlowDirection(row);
  const sign = direction === 'inflow' ? '+' : direction === 'outflow' ? '−' : '';
  if (!sign) return `${amount} ${row.money.currency}`;
  // The same minor-unit scale as the other Wealth amounts, in the agreed sign, currency, amount order.
  return `${sign}${row.money.currency}\u00a0${formats.formatWealthMoney(Math.abs(row.money.amountMinor), row.money.currency, { style: 'decimal', minimumFractionDigits: 2 })}`;
}

function cashFlowAccountLabel(t: WealthTranslate, row: WealthCashFlowView, snapshot: WealthPayload, linkedAccounts: readonly { id: string; name: string }[]): string {
  return row.accountName?.trim() || snapshot.accounts.find((account) => account.id === row.accountId)?.name || linkedAccounts.find((account) => account.id === row.accountId)?.name || t("Unknown account");
}

function netCashFlowTotals(income: Readonly<Record<string, number>>, expenses: Readonly<Record<string, number>>): Record<string, number> {
  const currencies = new Set([...Object.keys(income), ...Object.keys(expenses)]);
  return Object.fromEntries([...currencies].map((currency) => [currency, (income[currency] ?? 0) - (expenses[currency] ?? 0)]));
}

function flowMetric(formats: WebFormats, values: Readonly<Record<string, number>>, emptyLabel: string): string {
  return Object.keys(values).length ? formatCurrencyLanes(formats, values, false, true) : emptyLabel;
}

function cashFlowPanels({ formats, t, api, linkedAccounts, report, snapshot }: { formats: WebFormats; t: ReturnType<typeof useWebLanguage>['t']; api: LedgerApi; linkedAccounts: readonly { id: string; name: string }[]; report: WealthReportPayload; snapshot: WealthPayload }) {
  const rows = displayedCashFlowRows(report);
  const transferRows = investmentTransferRows(report, rows);
  const income = cashFlowTotals(rows, isHouseholdIncome);
  const expenses = cashFlowTotals(rows, isHouseholdExpense);
  const contributions = cashFlowTotals(transferRows, (row) => row.eventKind === 'contribution' || row.classification === 'external_contribution');
  const withdrawals = cashFlowTotals(transferRows, (row) => row.eventKind === 'withdrawal' || row.classification === 'external_withdrawal');
  const net = netCashFlowTotals(income, expenses);
  return {
    metrics: <section className="wealth-metric-grid wealth-cashflow-metrics"><div className="wealth-lead-metric"><span>{t("Money in")}</span><strong>{flowMetric(formats, income, t("No household income"))}</strong><small>{t("Confirmed income and refunds")}</small></div><div className="wealth-source-metric"><span>{t("Money out")}</span><strong>{flowMetric(formats, expenses, t("No household expenses"))}</strong><small>{t("Confirmed expenses and fees")}</small></div><div className="wealth-source-metric"><span>{t("Net cash flow")}</span><strong>{flowMetric(formats, net, t("No household movement"))}</strong></div><div className="wealth-source-metric"><span>{t("External investment flows")}</span><strong>{Object.keys(contributions).length || Object.keys(withdrawals).length ? t("{incoming} in · {outgoing} out", {incoming: flowMetric(formats, contributions, "—"), outgoing: flowMetric(formats, withdrawals, "—")}) : t("None this period")}</strong><small>{t("Explicit wealth links only")}</small></div></section>,
    details: <section className="wealth-panel wealth-cashflow-panel"><div className="wealth-section-heading"><div><h2>{t("Household cash flow")}</h2><p>{t("Bank categories explain household movement; only explicit wealth links affect investment performance.")}</p></div><CalendarDays size={18} aria-hidden="true" /></div>{rows.length ? <div className="wealth-table-wrap"><table><caption>{t("Household cash flows from {date} report", {date: formats.formatDate(snapshot.asOf)})}</caption><thead><tr><th scope="col">{t("Date")}</th><th scope="col">{t("Account")}</th><th scope="col">{t("Category")}</th><th scope="col">{t("Type")}</th><th scope="col">{t("Amount")}</th><th scope="col">{t("Wealth link")}</th><th scope="col">{t("Record")}</th></tr></thead><tbody>{rows.map((row) => <tr key={row.sourceId}><th scope="row">{row.date}</th><td>{cashFlowAccountLabel(t, row, snapshot, linkedAccounts)}</td><td><span className={`wealth-status-mark is-${row.classification}`}>{cashFlowLabel(t, row)}</span>{row.linkConflict ? <small>{t("Link needs review")}</small> : null}</td><td>{cashFlowTypeLabel(t, row)}</td><td>{cashFlowAmountLabel(formats, row)}</td><td>{row.includedInPerformance ? t("Included in performance") : t("Household only")}</td><td><WealthCashFlowDetails api={api} row={row} /></td></tr>)}</tbody></table></div> : <div className="wealth-empty-copy"><strong>{t("No household cash flows in this period.")}</strong><span>{t("Confirmed income, expenses, refunds, and fees will appear here.")}</span></div>}</section>,
  };
}

function uniqueInstruments(t: WealthTranslate, snapshot: WealthPayload): WealthQuoteInstrumentOption[] {
  const instruments = new Map<string, WealthQuoteInstrumentOption>();
  for (const position of snapshot.positions) {
    const account = snapshot.accounts.find((item) => item.id === position.accountId);
    const key = `${position.accountId}:${position.instrument.exchange}:${position.instrument.ticker}:${position.instrument.type}:${position.instrument.currency}`;
    instruments.set(key, { accountId: position.accountId, accountName: account?.name ?? t("Unknown account"), instrument: position.instrument });
  }
  return [...instruments.values()];
}

function valuationInstruments(t: WealthTranslate, snapshot: WealthPayload): WealthValuationInstrumentOption[] {
  const instruments = new Map<string, WealthValuationInstrumentOption>();
  for (const position of snapshot.positions) {
    const account = snapshot.accounts.find((item) => item.id === position.accountId);
    const option: WealthValuationInstrumentOption = { accountId: position.accountId, accountName: account?.name ?? t("Unknown account"), exchange: position.instrument.exchange, ticker: position.instrument.ticker, type: position.instrument.type, currency: position.instrument.currency };
    instruments.set(`${option.accountId}:${option.exchange}:${option.ticker}:${option.type}:${option.currency}`, option);
  }
  return [...instruments.values()];
}

function WealthAccounts({ api, snapshot, onSaved, onNotice, onAddAccount, onEditAccount, onAddEvent, onAddValue, selectedAccountId, setSelectedAccountId }: { api: LedgerApi; snapshot: WealthPayload; onSaved: () => Promise<void>; onNotice: (message: string) => void; onAddAccount: () => void; onEditAccount: (account: WealthPayload['accounts'][number]) => void; onAddEvent: () => void; onAddValue: () => void; selectedAccountId: string | null; setSelectedAccountId: (id: string | null) => void }) {
  const { t, language } = useWebLanguage(); return <><section className="wealth-panel wealth-source-panel"><div className="wealth-section-heading"><div><h2>{t("Wealth accounts")}</h2><p>{t("Aggregate accounts use one dated value. Holdings accounts use cash and events; switching modes opens a guided opening setup.")}</p></div><div className="wealth-form-actions"><button type="button" className="outline-button" onClick={onAddAccount}>{t("Add account")}</button><button type="button" className="quiet-button" onClick={onAddEvent}>{t("Record event")}</button><button type="button" className="quiet-button" onClick={onAddValue}>{t("Add dated value")}</button></div></div><div className="wealth-account-list">{snapshot.accounts.map((account) => <div className="wealth-account-management-row" key={account.id}><button type="button" className={`wealth-account-row ${selectedAccountId === account.id ? 'is-selected' : ''}`} onClick={() => setSelectedAccountId(account.id)}><span className="wealth-account-row-main"><strong>{account.name}</strong><small>{accountKindLabel(t, account.kind)} · {account.mode === 'aggregate' ? t("Aggregate value") : t("Holdings + cash")} · {account.currency ?? t("mixed currency")}</small></span><span className="wealth-account-row-value"><small>{account.active === false ? t("Inactive") : t("Active")}</small></span><ArrowUpRight size={15} aria-hidden="true" /></button><button type="button" className="quiet-button wealth-account-edit" onClick={() => onEditAccount(account)}>{t("Edit account")}</button></div>)}</div></section>
    <details className="wealth-files" open={!snapshot.accounts.length}>
      <summary>{wealthLabel(language,'files')}</summary>
      <WealthImportPanel api={api} accounts={snapshot.accounts} revision={snapshot.revision} onSaved={onSaved} onNotice={onNotice} />
    </details>
    <details className="wealth-prices">
      <summary>{wealthLabel(language,'quotes')}</summary>
      <WealthQuoteSettings api={api} instruments={uniqueInstruments(t, snapshot)} onNotice={onNotice} onRefresh={onSaved} />
    </details>
    <p className="wealth-boundary-note"><ShieldCheck size={14} /> {t("Wealth values never fund Budget automatically and investment data is never sent to AI requests.")}</p></>; }

function downloadText(filename: string, content: string) { if (typeof URL.createObjectURL !== 'function') return; const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' })); const link = document.createElement('a'); link.href = url; link.download = filename; link.click(); URL.revokeObjectURL(url); }
