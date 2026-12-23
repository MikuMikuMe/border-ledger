import { compareCharges } from '../domain/recurring-evidence';
import { systemMessage } from '../../shared/i18n';
import { useRecurringFormats } from './RecurringFormats';
import { useWebLanguage } from '../i18n/web-language';
import './recurring.css';
import { useRef, useState } from 'react';
import { CalendarClock, ChevronRight, Filter, RefreshCw, Repeat2, Tag } from 'lucide-react';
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

function StreamRow({ stream, onOpen }: { stream: RecurringStream; onOpen: (id: string) => void }) {
  const { formatDate, displayAmount, t, frequency, sourceStatus } = useRecurringFormats();
  return <button type="button" className="recurring-stream-row" onClick={() => onOpen(stream.id)}><span className="recurring-stream-next">{stream.predictedNextDate ? <><b>{formatDate(stream.predictedNextDate)}</b><small>{t("Expected date")}</small></> : <span>{t("No predicted date")}</span>}</span><span className="recurring-stream-main"><strong>{stream.merchantName ?? t('Unnamed recurring stream')}</strong><small>{frequency(stream)} · {stream.classification==='excluded'?t('Excluded'):sourceStatus(stream)}</small></span><span className="recurring-stream-amount"><b>{displayAmount(stream.lastAmountMinor ?? stream.averageAmountMinor, stream.currency)}</b><small>{stream.currency} · {stream.lastAmountMinor===null?t('Average'):t('Last detected')}</small></span><span className="recurring-stream-arrow" aria-hidden="true"><ChevronRight size={20}/></span></button>;
}

function recurringSnapshot(page: RecurringPage | null) {
  const checkedAt = page?.checkedAt;
  const state = page?.state;
  return {
    available: Boolean(checkedAt) && state !== 'unavailable' && state !== 'waiting',
    date: checkedAt?.slice(0, 10) ?? null,
    partial: state === 'incomplete',
  };
}

export function RecurringView({ today, startDate, endDate, accounts, onOpenConnections }: RecurringViewProps) {
  const { t } = useWebLanguage();
  const ledgerApi = useLedgerApi();
  const feed = useRecurringFeed({ today, startDate, endDate });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { summary, status, error, currency, load } = feed;
  const page = feed.page;
  const snapshot = recurringSnapshot(page);
  const availableSummary = snapshot.available ? summary : null;
  const opener = useRef<HTMLElement | null>(null);
  function open(id: string) {
    opener.current = document.activeElement as HTMLElement;
    setSelectedId(id);
  }
  function close() {
    setSelectedId(null);
    opener.current?.focus();
  }
  return <div className="pulse-recurring">
    <h1 className="compact-page-title">{t('Recurring payments')}</h1>
    {availableSummary && <RecurringActivity summary={availableSummary} onOpen={open} />}
    {selectedId && <RecurringDetails key={selectedId} streamId={selectedId} onClose={close} onSaved={load} />}
    <RecurringPlans api={ledgerApi} accounts={accounts} today={today} />
    <RecurringFeedHeader status={status} page={page} error={error} hasSnapshot={snapshot.available} load={load} onOpenConnections={onOpenConnections} />
    {page && (snapshot.available || page.streams.length > 0) && <RecurringStreams page={page} feed={feed} showFilters={snapshot.available} onOpen={open} />}
    <RecurringSummaryPanel summary={availableSummary} page={page} currency={currency} snapshot={snapshot} />
  </div>;
}

function RecurringStreams({ page, feed, showFilters, onOpen }: {
  page: RecurringPage;
  feed: ReturnType<typeof useRecurringFeed>;
  showFilters: boolean;
  onOpen: (id: string) => void;
}) {
  const { t } = useWebLanguage();
  const { currency, setCurrency, classification, setClassification, loadMore, loadingMore, loadMoreError } = feed;
  return <>
      {showFilters && <div className="recurring-toolbar">
        <div className="toolbar-title"><Filter size={17} /><strong>{t("Filter detected payments")}</strong></div>
        <div className="recurring-filters">
          <label><span>{t("Currency")}</span><select aria-label={t("Recurring currency")} value={currency} onChange={(event) => setCurrency(event.target.value as Currency | 'all')}><option value="all">{t("All currencies")}</option>{supportedCurrencyCodes.map((code) => <option key={code} value={code}>{code}</option>)}</select></label>
          <label><span>{t("Classification")}</span><select aria-label={t("Recurring classification")} value={classification} onChange={(event) => setClassification(event.target.value as RecurringClassification | 'all')}><option value="all">{t("All classifications")}</option><option value="unclassified">{t("Unclassified")}</option><option value="subscription">{t("Subscription")}</option><option value="bill">{t("Bill")}</option><option value="other">{t("Other")}</option><option value="excluded">{t("Excluded")}</option></select></label>
        </div>
      </div>}
      <section className="panel recurring-stream-panel" aria-label={t("Recurring streams")}>
        {page.streams.length
          ? <div className="recurring-stream-list">{page.streams.map((stream) => <StreamRow key={stream.id} stream={stream} onOpen={onOpen} />)}</div>
          : <div className="recurring-empty-state"><Tag size={20} aria-hidden="true" /><strong>{t("No recurring payments to show")}</strong></div>}
        {page.nextCursor && <div className="recurring-load-more">
          <button type="button" className="outline-button" onClick={() => void loadMore()} disabled={loadingMore}>
            {loadingMore && <RefreshCw size={15} className="is-spinning" />}{loadingMore ? t('Loading streams…') : t('Load more streams')}
          </button>
          {loadMoreError && <span role="alert">{systemMessage(t, loadMoreError)}</span>}
        </div>}
      </section>
  </>;
}

function ChangeRow({ row, onOpen }: { row: RecurringStream; onOpen: (id: string) => void }) {
  const { formatOriginalAmount, t } = useRecurringFormats();
  const comparison = compareCharges(row.memberships);
  return <button type="button" onClick={() => onOpen(row.id)}>
    <Repeat2 aria-hidden size={22}/>
    <span><strong>{row.merchantName ?? t('Unnamed stream')}</strong><small>{t('Compare charges')}</small></span>
    {comparison?.difference != null && <b>
      {formatOriginalAmount(Number(comparison.difference), comparison.current.currency)}
    </b>}
    <ChevronRight aria-hidden size={20}/>
  </button>;
}

function RecurringActivity({ summary, onOpen }: { summary: RecurringSummary; onOpen: (id: string) => void }) {
  const { formatDate, formatMoney, formatOriginalAmount, t } = useRecurringFormats();
  const [next, ...upcoming] = summary.upcoming;
  const amount = (minor: number | null, currency: string) =>
    minor === null ? t('Unavailable') : formatMoney(minor, currency, { style: 'decimal' });
  return <section className="recurring-lead">
    <div>
      {next ? <button type="button" className="recurring-next" onClick={() => onOpen(next.id)}>
        <span><CalendarClock size={22} aria-hidden />{t('Next expected')} · {next.predictedNextDate && formatDate(next.predictedNextDate, { year: 'numeric' })}</span>
        <strong>{next.merchantName ?? t('Unnamed stream')}</strong>
        <b>{amount(next.nextExpectedAmountMinor, next.currency)} <small>{next.currency}</small></b>
        <span>{t('Payment history')} <ChevronRight size={20} aria-hidden /></span>
      </button> : <p>{t('No payments predicted in the next 30 days.')}</p>}
      {upcoming.length > 0 && <details>
        <summary>{t('Upcoming · next 30 days')} · {upcoming.length}</summary>
        {upcoming.map(row => <button type="button" className="recurring-next-row" key={row.id} onClick={() => onOpen(row.id)}>
          <span>{row.predictedNextDate && formatDate(row.predictedNextDate)} · {row.merchantName ?? t('Unnamed stream')}</span>
          <b>{row.nextExpectedAmountMinor === null ? t('Unavailable') : formatOriginalAmount(row.nextExpectedAmountMinor, row.currency)}</b>
        </button>)}
      </details>}
    </div>
    <div className="recurring-changes">
      <h2>{t('Latest payment changes')}</h2>
      {summary.latestPaymentChanges.length ? summary.latestPaymentChanges.map(row => <ChangeRow key={row.id} row={row} onOpen={onOpen} />) : <p>{t('No changes in posted amounts.')}</p>}
    </div>
  </section>;
}

export default RecurringView;
