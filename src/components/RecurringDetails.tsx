import { systemMessage } from '../../shared/i18n';
import { useRecurringFormats } from './RecurringFormats';
import { useLedgerApi } from './PrivateSession';
import { useEffect, useRef, useState } from 'react';
import { compareCharges } from '../domain/recurring-evidence';
import { ArrowDownLeft, ArrowUpRight, CircleAlert, CircleCheck, Clock3, RefreshCw, X } from 'lucide-react';
import { LedgerApiError } from '../domain/api';
import type { RecurringClassification, RecurringDetailPage } from '../domain/recurring';

interface RecurringDetailsProps {
  streamId: string;
  onClose: () => void;
  onSaved: () => void;
}

const classifications = [
  { value: 'unclassified', key: 'Unclassified' },
  { value: 'subscription', key: 'Subscription' },
  { value: 'bill', key: 'Bill' },
  { value: 'other', key: 'Other' },
  { value: 'excluded', key: 'Exclude from totals' },
] as const;

function detailError(error: unknown) {
  if (error instanceof LedgerApiError && error.status === 404) return 'This recurring stream is no longer in the latest source snapshot.';
  if (error instanceof Error) return error.message;
  return 'The recurring detail could not be loaded.';
}

function useRecurringDetails({ streamId, onSaved }: Omit<RecurringDetailsProps, 'onClose'>) {
  const ledgerApi = useLedgerApi();
  const [detail, setDetail] = useState<RecurringDetailPage | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [paging, setPaging] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);
    void ledgerApi<RecurringDetailPage>(`/api/recurring/${encodeURIComponent(streamId)}`)
      .then((value) => {
        if (cancelled) return;
        setDetail(value);
        setStatus('ready');
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setStatus('error');
        setError(detailError(reason));
      });
    return () => { cancelled = true; };
  }, [ledgerApi, streamId, reload]);

  async function loadMore() {
    if (!detail?.nextCursor || paging) return;
    setPaging(true);
    setSaveError(null);
    try {
      const params = new URLSearchParams({ cursor: detail.nextCursor });
      const page = await ledgerApi<RecurringDetailPage>(`/api/recurring/${encodeURIComponent(streamId)}?${params}`);
      const known = new Set(detail.history.map(row => row.providerTransactionId));
      const extra = page.history.filter(row => !known.has(row.providerTransactionId));
      setDetail(current => current && ({ ...current, history: [...current.history, ...extra], nextCursor: page.nextCursor }));
    } catch (reason) {
      setSaveError(detailError(reason));
    } finally {
      setPaging(false);
    }
  }

  const saveClassification = async (classification: RecurringClassification) => {
    setSaving(true);
    setSaveError(null);
    try {
      await ledgerApi(`/api/recurring/${encodeURIComponent(streamId)}/classification`, {
        method: 'PATCH',
        body: JSON.stringify({ classification }),
      });
      setDetail((current) => current ? { ...current, classification, stream: { ...current.stream, classification } } : current);
      onSaved();
    } catch (reason) {
      setSaveError(detailError(reason));
    } finally {
      setSaving(false);
    }
  };

  return { detail, status, error, saving, saveError, saveClassification, paging, loadMore, retry: () => setReload(value => value + 1) };
}

function DetailContent({status,error,detail,saving,saveError,saveClassification,paging,loadMore,retry}:ReturnType<typeof useRecurringDetails>) {
  const { t, sourceStatus } = useRecurringFormats();
  if (status === 'loading') return <div className="recurring-detail-state" role="status">
    <RefreshCw size={17} className="is-spinning" /><span>{t('Reading payment history…')}</span>
  </div>;
  if (!detail) return <div className="recurring-detail-state is-error" role="alert">
    <CircleAlert size={17} /><span>{error && systemMessage(t, error)}</span>
    <button className="quiet-button" onClick={retry}>{t('Try again')}</button>
  </div>;
  return <>
    {detail.stream.isOutflow && <ChargeComparison history={detail.history} />}
    <RecurringSummary stream={detail.stream} />
    <div className="recurring-detail-controls">
      <label><span>{t("Classification")}</span><select aria-label={detail.stream.merchantName == null ? t('Classification for recurring payment') : t('Classification for {merchant}', { merchant: detail.stream.merchantName })} value={detail.classification} disabled={saving} onChange={(event) => void saveClassification(event.target.value as RecurringClassification)}>{classifications.map((item) => <option key={item.value} value={item.value}>{t(item.key)}</option>)}</select></label>
      <span className={`recurring-source-status ${detail.stream.sourceStatus.toLowerCase()}`}><CircleCheck size={13} /> {sourceStatus(detail.stream)}</span>
    </div>
    {saveError ? <p className="recurring-inline-error" role="alert">{systemMessage(t, saveError)}</p> : null}
    <PaymentHistory history={detail.history} />
    {detail.nextCursor && <button className="quiet-button" disabled={paging} onClick={loadMore}>{t("Load more history")}</button>}
  </>;
}

export function RecurringDetails({ streamId, onClose, onSaved }: RecurringDetailsProps) {
  const { t } = useRecurringFormats();
  const state = useRecurringDetails({ streamId, onSaved });
  const { detail, saving } = state;
  const panel = useRef<HTMLElement>(null);
  useEffect(() => { panel.current?.focus(); }, [streamId]);
  return (
    <aside ref={panel} tabIndex={-1} onKeyDown={event => { if (event.key === 'Escape' && !saving) onClose(); }} className="panel recurring-details-panel" aria-label={t("Recurring payment details")}>
      <div className="section-heading">
        <h2>{detail?.stream.merchantName ?? t('Recurring payment')}</h2>
        <button type="button" className="icon-button" aria-label={t("Close recurring details")} onClick={onClose} disabled={saving}><X size={17} /></button>
      </div>
      <DetailContent {...state} />
    </aside>
  );
}

function RecurringSummary({ stream }: { stream: RecurringDetailPage['stream'] }) {
  const { formatDate, displayAmount, t, frequency } = useRecurringFormats();
  return (
    <div className="recurring-detail-summary">
      <div><span>{t("Typical amount")}</span><strong>{displayAmount(stream.lastAmountMinor ?? stream.averageAmountMinor, stream.currency)}</strong><small>{t('Source estimate · {currency}', { currency: stream.currency })}</small></div>
      <div><span>{t("Frequency")}</span><strong>{frequency(stream)}</strong></div>
      <div><span>{t("Next expected")}</span><strong>{stream.predictedNextDate ? formatDate(stream.predictedNextDate) : t('Not predicted')}</strong></div>
    </div>
  );
}

function ChargeComparison({ history }: {history: RecurringDetailPage['history']}) {
  const { formatDate, formatMoney, t } = useRecurringFormats();
  const comparison = compareCharges(history);
  if (!comparison) return null;
  const { previous, current, difference } = comparison;
  return <section className="recurring-comparison">
    <h3>{t('Last two charges')}</h3>
    {difference !== null && <strong>{formatMoney(Number(difference), current.currency, { style:'decimal', signDisplay:'always' })} {current.currency}</strong>}
    {[previous, current].map(row => <div key={row.providerTransactionId}>
      <time dateTime={row.date}>{formatDate(row.date, {year:'numeric'})}</time>
      <b>{formatMoney(row.amountMinor, row.currency, {style:'decimal'})} {row.currency}</b>
    </div>)}
    <p>{difference === null ? t('Different currencies. No exchange rate or tax breakdown is available.') : t('Tax details are unavailable. Amounts are in the original currency.')}</p>
  </section>;
}

function PaymentHistory({ history }: { history: RecurringDetailPage['history'] }) {
  const { formatDate, formatMoney, t } = useRecurringFormats();
  return <>
    <div className="recurring-history-heading"><h3>{t("Payment history")}</h3><span>{t('{count} shown', { count: history.length })}</span></div>
    {history.length > 0 ? <div className="recurring-history-list">{history.map((payment) => <div className="recurring-history-row" key={`${payment.providerTransactionId}-${payment.date}`}><span className={`recurring-history-icon ${payment.status === 'pending' ? 'is-pending' : ''}`}>{payment.status === 'pending' ? <Clock3 size={13} /> : payment.amountMinor < 0 ? <ArrowUpRight size={13} /> : <ArrowDownLeft size={13} />}</span><span><strong>{formatDate(payment.date, {year:'numeric'})}</strong><small>{payment.status === 'pending' ? t('Pending source member') : t('Posted source member')}</small></span><b className={payment.amountMinor > 0 ? 'is-credit' : undefined}>{formatMoney(payment.amountMinor, payment.currency, {style:'decimal'})} {payment.currency}</b></div>)}</div> : <div className="recurring-empty-history"><Clock3 size={17} /><strong>{t("No linked posted members yet.")}</strong><span>{t("The provider has identified the stream, but the ledger has not linked a confirmed payment.")}</span></div>}
  </>;
}

export default RecurringDetails;
