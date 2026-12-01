import { useEffect, useMemo, useState } from 'react';
import { CalendarClock, CircleAlert, Filter, RefreshCw, ShieldCheck, Tag } from 'lucide-react';
import { formatDate, formatMoney } from '../domain/format';
import { LedgerApiError } from '../domain/api';
import type { RecurringClassification, RecurringPage, RecurringStream, RecurringSummary } from '../domain/recurring';
import type { Currency } from '../domain/types';
import { supportedCurrencyCodes } from '../domain/currencies';
import RecurringDetails from './RecurringDetails';
import { RecurringPlans } from './RecurringPlans';
import { useLedgerApi } from './PrivateSession';
import type { Account } from '../domain/types';

interface RecurringViewProps {
  today: string;
  startDate: string;
  endDate: string;
  accounts: Account[];
  onOpenConnections?: () => void;
}

type FeedStatus = 'loading' | 'ready' | 'error';

function displayAmount(amountMinor: number | null, currency: Currency) {
  return amountMinor === null ? '—' : formatMoney(Math.abs(amountMinor), currency, { signDisplay: 'never' });
}

function errorMessage(error: unknown) {
  if (error instanceof LedgerApiError && error.status === 401) return 'This private recurring feed needs Cloudflare Access before it can open.';
  if (error instanceof Error) return error.message;
  return 'The recurring feed could not be loaded.';
}

const sourceNotices: Partial<Record<RecurringPage['state'], { title: string; body: string }>> = {
  waiting: { title: 'Waiting for the first recurring snapshot', body: 'Check again after your linked account finishes syncing.' },
  empty: { title: 'No recurring payments found', body: 'The latest snapshot has no recurring streams for this view.' },
  stale: { title: 'Showing the last good snapshot', body: 'The source was last checked more than a day ago.' },
  incomplete: { title: 'Recurring history is incomplete', body: 'The provider has only reported part of the history.' },
  unavailable: { title: 'Connect a source to see recurring payments', body: 'Link a supported account in Accounts & settings and let its first sync finish.' },
};

function providerMessage(status: FeedStatus, state: RecurringPage['state'], hasSnapshot: boolean): { title: string; body?: string } | undefined {
  if (status === 'loading') return { title: 'Loading recurring payments' };
  if (status === 'error') return { title: 'Could not load recurring payments' };
  if (state === 'error') return {
    title: 'The recurring refresh needs attention',
    body: hasSnapshot ? 'Amounts use the last successful snapshot.' : 'Run-rate will be available after a successful source sync.',
  };
  return sourceNotices[state];
}

function summaryAmount(value: number | null | undefined, currency: Currency) {
  return value == null ? 'Unavailable' : displayAmount(value, currency);
}

function snapshotCurrencies(summary: RecurringSummary | null, streams: RecurringStream[], currency: Currency | 'all') {
  if (currency !== 'all') return [currency];
  const observed = new Set(summary?.missingMonthlyEstimateCurrencies);
  summary?.observedMonthlyEstimateCurrencies?.forEach((code) => observed.add(code));
  for (const stream of streams) observed.add(stream.currency);
  const currencies = supportedCurrencyCodes.filter((code) => observed.has(code) ||
    (summary?.monthlyByCurrency[code] ?? 0) !== 0 || (summary?.actualCostByCurrency[code] ?? 0) !== 0);
  return currencies.length ? currencies : ['CAD', 'CNY'] as const;
}

function monthlyEstimate(summary: RecurringSummary, currency: Currency) {
  const amount = summary.monthlyByCurrency[currency];
  const missing = summary.missingMonthlyEstimateCurrencies?.includes(currency) ?? (amount === 0 && summary.streamCount > 0);
  if (!missing) return { amount, label: 'source estimate' };
  const observed = summary.observedMonthlyEstimateCurrencies?.includes(currency) ?? Boolean(amount);
  return observed ? { amount, label: 'partial estimate' } : { amount: undefined, label: 'estimate unavailable' };
}

function ProviderNotice({ message, loading, failed, details, action }: {
  message: ReturnType<typeof providerMessage>;
  loading: boolean;
  failed: boolean;
  details: string;
  action: { label: string; onClick: () => void };
}) {
  if (!message && !details) return null;

  return <div className={failed ? 'recurring-state-panel is-error' : 'recurring-state-panel'} role={failed ? 'alert' : 'status'}>
    {loading ? <RefreshCw size={18} className="is-spinning" aria-hidden="true" /> : <CircleAlert size={18} aria-hidden="true" />}
    <div>
      {message && <strong>{message.title}</strong>}
      {message?.body && <p>{message.body}</p>}
      {details && <p>{details}</p>}
    </div>
    {!loading && <button type="button" className="quiet-button" onClick={action.onClick}>{action.label}</button>}
  </div>;
}

function StreamRow({ stream, onOpen }: { stream: RecurringStream; onOpen: (id: string) => void }) {
  const frequency = stream.frequency === 'UNKNOWN' ? stream.sourceFrequency : stream.frequency.replace('_', ' ');
  return <button type="button" className="recurring-stream-row" onClick={() => onOpen(stream.id)}><span className={`recurring-stream-mark ${stream.currency.toLowerCase()}`} aria-hidden="true" /><span className="recurring-stream-main"><strong>{stream.merchantName ?? 'Unnamed recurring stream'}</strong><small>{frequency} · {stream.sourceStatus.replace('_', ' ')}</small></span><span className="recurring-stream-next">{stream.predictedNextDate ? <><b>{formatDate(stream.predictedNextDate)}</b><small>next expected</small></> : <><b>—</b><small>no prediction</small></>}</span><span className="recurring-stream-amount"><b>{displayAmount(stream.lastAmountMinor ?? stream.averageAmountMinor, stream.currency)}</b><small>{stream.currency}</small></span><span className="recurring-stream-arrow" aria-hidden="true">→</span></button>;
}

function SummaryCell({ currency, value, label, actual = false }: { currency: Currency; value: number | undefined; label: string; actual?: boolean }) {
  return <div className={'recurring-summary-cell ' + currency.toLowerCase() + (actual ? ' actual' : '')}>
    <span>{currency} · {label}</span>
    <strong>{actual && value !== undefined ? formatMoney(value, currency) : summaryAmount(value, currency)}</strong>
  </div>;
}

function RecurringSummaryPanel({ summary, currencies, snapshotDate, partial }: {
  summary: RecurringSummary | null;
  currencies: readonly Currency[];
  snapshotDate: string | null;
  partial: boolean;
}) {
  const currency = currencies[0] ?? 'CAD';
  const primaryEstimate = summary ? monthlyEstimate(summary, currency) : null;
  return <section className="recurring-summary-grid" aria-label="Recurring payment summary">
    <div className="panel recurring-summary-lead">
      <div className="section-heading"><h2>Monthly run-rate</h2></div>
      <div className="recurring-summary-total">
        <strong>{summaryAmount(primaryEstimate?.amount, currency)}</strong>
        {primaryEstimate && <span>{currency} {primaryEstimate.label}</span>}
      </div>
      {snapshotDate && <div className="recurring-summary-meta"><span>Last good snapshot {snapshotDate}</span>{partial && <span>Partial history</span>}</div>}
    </div>
    {summary && <div className="panel recurring-summary-cells">
      {currencies.map((code) => {
        const estimate = monthlyEstimate(summary, code);
        return <SummaryCell key={code + '-monthly'} currency={code} value={estimate.amount} label={estimate.label} />;
      })}
      {currencies.map((code) => <SummaryCell key={code + '-actual'} currency={code} value={summary.actualCostByCurrency[code]} label="Confirmed cost" actual />)}
    </div>}
  </section>;
}

function recurringQuery(values: Record<string, string>, currency: Currency | 'all', classification: RecurringClassification | 'all') {
  const query = new URLSearchParams(values);
  if (currency !== 'all') query.set('currency', currency);
  if (classification !== 'all') query.set('classification', classification);
  return query;
}

function useRecurringFeed(today: string, startDate: string, endDate: string) {
  const ledgerApi = useLedgerApi();
  const [page, setPage] = useState<RecurringPage | null>(null);
  const [summary, setSummary] = useState<RecurringSummary | null>(null);
  const [status, setStatus] = useState<FeedStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const [currency, setCurrency] = useState<Currency | 'all'>('all');
  const [classification, setClassification] = useState<RecurringClassification | 'all'>('all');
  const [reloadToken, setReloadToken] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);

  const load = () => setReloadToken((value) => value + 1);

  const loadMore = async () => {
    if (!page?.nextCursor || loadingMore) return;
    setLoadingMore(true);
    setLoadMoreError(null);
    const params = recurringQuery({ limit: '50', today, cursor: page.nextCursor }, currency, classification);
    try {
      const nextPage = await ledgerApi<RecurringPage>(`/api/recurring?${params.toString()}`);
      setPage((current) => current ? {
        ...current,
        streams: [...current.streams, ...nextPage.streams],
        nextCursor: nextPage.nextCursor,
        coverageWarnings: [...new Set([...current.coverageWarnings, ...nextPage.coverageWarnings])],
      } : nextPage);
    } catch (reason: unknown) {
      setLoadMoreError(errorMessage(reason));
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);
    const params = recurringQuery({ limit: '50', today }, currency, classification);
    const summaryParams = recurringQuery({ start: startDate, end: endDate, today }, currency, classification);
    void Promise.all([
      ledgerApi<RecurringPage>(`/api/recurring?${params.toString()}`),
      ledgerApi<RecurringSummary>(`/api/recurring/summary?${summaryParams.toString()}`),
    ]).then(([nextPage, nextSummary]) => {
      if (cancelled) return;
      setPage(nextPage);
      setSummary(nextSummary);
      setStatus('ready');
    }).catch((reason: unknown) => {
      if (cancelled) return;
      setStatus('error');
      setError(errorMessage(reason));
    });
    return () => { cancelled = true; };
  }, [classification, currency, endDate, reloadToken, startDate, today]);

  return { page, summary, status, error, currency, setCurrency, classification, setClassification, load, loadMore, loadingMore, loadMoreError };
}

export function RecurringView({ today, startDate, endDate, accounts, onOpenConnections }: RecurringViewProps) {
  const ledgerApi = useLedgerApi();
  const feed = useRecurringFeed(today, startDate, endDate);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { summary, status, error, currency, load } = feed;
  const page = status === 'ready' ? feed.page : null;
  const state = page?.state ?? 'unavailable';
  const checkedAt = page?.checkedAt;
  const hasSnapshot = Boolean(checkedAt) && state !== 'unavailable' && state !== 'waiting';
  const snapshotDate = checkedAt ? formatDate(checkedAt.slice(0, 10), { year: 'numeric' }) : null;
  const details = [page?.lastError ?? error, ...(page?.coverageWarnings ?? [])].filter(Boolean).join(' · ');
  const message = providerMessage(status, state, hasSnapshot);
  const openConnections = status === 'ready' && state === 'unavailable' ? onOpenConnections : undefined;
  const recovery = openConnections ? { label: 'Review connections', onClick: openConnections }
    : { label: status === 'error' ? 'Try again' : 'Refresh recurring feed', onClick: load };
  const availableSummary = hasSnapshot ? summary : null;
  const currencies = snapshotCurrencies(availableSummary, page?.streams ?? [], currency);
  const selectedStream = useMemo(() => feed.page?.streams.find((stream) => stream.id === selectedId) ?? null, [feed.page, selectedId]);

  return <>
    <h1 style={{ position: 'absolute', clipPath: 'inset(50%)' }}>Recurring payments</h1>
    <RecurringPlans api={ledgerApi} accounts={accounts} today={today} />
    <section className="panel recurring-stream-panel" aria-labelledby="recurring-streams-title">
      <div className="section-heading recurring-list-heading">
        <h2 id="recurring-streams-title">Detected recurring payments</h2>
        {!message && !details &&
          <button type="button" className="quiet-button" onClick={load}>Refresh recurring feed <RefreshCw size={14} /></button>}
      </div>
      <ProviderNotice message={message} loading={status === 'loading'} failed={status === 'error' || state === 'error'} details={details} action={recovery} />
    </section>

    <RecurringSummaryPanel summary={availableSummary} currencies={currencies} snapshotDate={snapshotDate} partial={state === 'incomplete'} />

    {page && <RecurringStreams page={page} feed={feed} showFilters={hasSnapshot} onOpen={setSelectedId} />}
    {availableSummary && <RecurringActivity summary={availableSummary} onOpen={setSelectedId} />}
    {selectedStream && <RecurringDetails streamId={selectedStream.id} onClose={() => setSelectedId(null)} onSaved={load} />}
  </>;
}

function RecurringStreams({ page, feed, showFilters, onOpen }: {
  page: RecurringPage;
  feed: ReturnType<typeof useRecurringFeed>;
  showFilters: boolean;
  onOpen: (id: string) => void;
}) {
  const { currency, setCurrency, classification, setClassification, loadMore, loadingMore, loadMoreError } = feed;
  return <>
      {showFilters && <div className="recurring-toolbar">
        <div className="toolbar-title"><Filter size={17} /><strong>Filter detected payments</strong></div>
        <div className="recurring-filters">
          <label><span>Currency</span><select aria-label="Recurring currency" value={currency} onChange={(event) => setCurrency(event.target.value as Currency | 'all')}><option value="all">All currencies</option>{supportedCurrencyCodes.map((code) => <option key={code} value={code}>{code}</option>)}</select></label>
          <label><span>Classification</span><select aria-label="Recurring classification" value={classification} onChange={(event) => setClassification(event.target.value as RecurringClassification | 'all')}><option value="all">All classifications</option><option value="unclassified">Unclassified</option><option value="subscription">Subscription</option><option value="bill">Bill</option><option value="other">Other</option><option value="excluded">Excluded</option></select></label>
        </div>
      </div>}
      <section className="panel recurring-stream-panel" aria-label="Recurring streams">
        {page.streams.length
          ? <div className="recurring-stream-list">{page.streams.map((stream) => <StreamRow key={stream.id} stream={stream} onOpen={onOpen} />)}</div>
          : <div className="recurring-empty-state"><Tag size={20} aria-hidden="true" /><strong>No recurring payments to show</strong></div>}
        {page.nextCursor && <div className="recurring-load-more">
          <button type="button" className="outline-button" onClick={() => void loadMore()} disabled={loadingMore}>
            {loadingMore && <RefreshCw size={15} className="is-spinning" />}{loadingMore ? 'Loading streams…' : 'Load more streams'}
          </button>
          {loadMoreError && <span role="alert">{loadMoreError}</span>}
        </div>}
      </section>
  </>;
}

function RecurringActivity({ summary, onOpen }: { summary: RecurringSummary; onOpen: (id: string) => void }) {
  return <>
    <section className="recurring-lower-grid">
      <div className="panel recurring-upcoming-panel">
        <div className="section-heading"><h2>Upcoming payments</h2><CalendarClock size={18} className="section-icon" /></div>
        {summary.upcoming.length ? <div className="recurring-small-list">{summary.upcoming.slice(0, 5).map((stream) => <div key={stream.id}>
          <span className={'recurring-stream-mark ' + stream.currency.toLowerCase()} />
          <span><strong>{stream.merchantName ?? 'Unnamed stream'}</strong><small>{stream.predictedNextDate ? formatDate(stream.predictedNextDate) : 'No date'} · {stream.currency}</small></span>
          <b>{displayAmount(stream.nextExpectedAmountMinor, stream.currency)}</b>
        </div>)}</div> : <p className="recurring-muted-copy">No payments predicted in the next 30 days.</p>}
      </div>
      <div className="panel recurring-changes-panel">
        <div className="section-heading"><h2>Latest payment changes</h2></div>
        {summary.latestPaymentChanges.length ? <div className="recurring-small-list">{summary.latestPaymentChanges.slice(0, 5).map((stream) => <button type="button" key={stream.id} onClick={() => onOpen(stream.id)}>
          <span className={'recurring-stream-mark ' + stream.currency.toLowerCase()} />
          <span><strong>{stream.merchantName ?? 'Unnamed stream'}</strong><small>Two posted amounts differ</small></span>
          <b>{displayAmount(stream.lastAmountMinor, stream.currency)}</b>
        </button>)}</div> : <p className="recurring-muted-copy">No changes in posted amounts.</p>}
      </div>
    </section>
    <p className="recurring-boundary-note"><ShieldCheck size={14} /> Confirmed cost includes linked expenses, fees and refunds.</p>
  </>;
}

export default RecurringView;
