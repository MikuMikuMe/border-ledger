import { useMemo, useState } from 'react';
import { CalendarClock, Filter, RefreshCw, ShieldCheck, Tag } from 'lucide-react';
import { formatDate, formatMoney } from '../domain/format';
import type { RecurringClassification, RecurringPage, RecurringStream, RecurringSummary } from '../domain/recurring';
import type { Currency } from '../domain/types';
import { supportedCurrencyCodes } from '../domain/currencies';
import RecurringDetails from './RecurringDetails';
import { RecurringFeedHeader } from './RecurringFeedHeader';
import { RecurringPlans } from './RecurringPlans';
import { RecurringSummaryPanel } from './RecurringSummaryPanel';
import { useLedgerApi } from './PrivateSession';
import { useRecurringFeed } from './useRecurringFeed';
import type { Account } from '../domain/types';

interface RecurringViewProps {
  today: string;
  startDate: string;
  endDate: string;
  accounts: Account[];
  onOpenConnections?: () => void;
}

function displayAmount(amountMinor: number | null, currency: Currency) {
  return amountMinor === null ? '—' : formatMoney(Math.abs(amountMinor), currency, { signDisplay: 'never' });
}

function StreamRow({ stream, onOpen }: { stream: RecurringStream; onOpen: (id: string) => void }) {
  const frequency = stream.frequency === 'UNKNOWN' ? stream.sourceFrequency : stream.frequency.replace('_', ' ');
  return <button type="button" className="recurring-stream-row" onClick={() => onOpen(stream.id)}><span className={`recurring-stream-mark ${stream.currency.toLowerCase()}`} aria-hidden="true" /><span className="recurring-stream-main"><strong>{stream.merchantName ?? 'Unnamed recurring stream'}</strong><small>{frequency} · {stream.sourceStatus.replace('_', ' ')}</small></span><span className="recurring-stream-next">{stream.predictedNextDate ? <><b>{formatDate(stream.predictedNextDate)}</b><small>next expected</small></> : <><b>—</b><small>no prediction</small></>}</span><span className="recurring-stream-amount"><b>{displayAmount(stream.lastAmountMinor ?? stream.averageAmountMinor, stream.currency)}</b><small>{stream.currency}</small></span><span className="recurring-stream-arrow" aria-hidden="true">→</span></button>;
}

function recurringSnapshot(page: RecurringPage | null) {
  const checkedAt = page?.checkedAt;
  const state = page?.state;
  return {
    available: Boolean(checkedAt) && state !== 'unavailable' && state !== 'waiting',
    date: checkedAt ? formatDate(checkedAt.slice(0, 10), { year: 'numeric' }) : null,
    partial: state === 'incomplete',
  };
}

export function RecurringView({ today, startDate, endDate, accounts, onOpenConnections }: RecurringViewProps) {
  const ledgerApi = useLedgerApi();
  const feed = useRecurringFeed({ today, startDate, endDate });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { summary, status, error, currency, load } = feed;
  const page = status === 'ready' ? feed.page : null;
  const snapshot = recurringSnapshot(page);
  const availableSummary = snapshot.available ? summary : null;
  const selectedStream = useMemo(() => feed.page?.streams.find((stream) => stream.id === selectedId), [feed.page, selectedId]);

  return <>
    <h1 style={{ position: 'absolute', clipPath: 'inset(50%)' }}>Recurring payments</h1>
    <RecurringPlans api={ledgerApi} accounts={accounts} today={today} />
    <RecurringFeedHeader status={status} page={page} error={error} hasSnapshot={snapshot.available} load={load} onOpenConnections={onOpenConnections} />

    <RecurringSummaryPanel summary={availableSummary} page={page} currency={currency} snapshot={snapshot} />

    {page && <RecurringStreams page={page} feed={feed} showFilters={snapshot.available} onOpen={setSelectedId} />}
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
