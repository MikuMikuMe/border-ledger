import {createElement, memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {activityCopy} from '../../shared/activity-copy';
import type {LedgerApi} from '../domain/api';
import {reviewCopy} from '../../shared/i18n/pulse-review';
import {local as housekeepingLocal} from '../../shared/i18n/housekeeping';
import {lazyView} from '../lazy-view';
import {ReviewAlerts,useReviewAlerts} from './ReviewAlerts';
import { translatePlural, type Locale } from '../../shared/i18n';
import { useWebFormats } from '../i18n/web-formats';
import { useWebLanguage } from '../i18n/web-language';
import { ChevronRight } from 'lucide-react';

import type { Transaction } from '../domain/types';
import { CategoryTile } from './CategoryIcon';
import type {IconCategory} from '../../shared/category-symbols';
import { StateBadge, transactionKinds } from './TransactionTable';
import {ArrivalAnnouncement, useRowArrivals} from './RowArrivals';
import type {ArrivalReason} from '../../shared/arrivals';
import './transaction-records.css';

function HousekeepingPlaceholder({api,onChanged}:{api:LedgerApi;onChanged():Promise<void>}){
  const {language}=useWebLanguage();
  return <button type="button" className="review-alert"><strong>{housekeepingLocal(language,'list')}</strong><ChevronRight size={20} aria-hidden="true"/></button>;
}

const Housekeeping=lazyView(async()=>(await import('./Housekeeping')).Housekeeping,HousekeepingPlaceholder);

type Props = { icons?:Map<string,IconCategory>; transactions: Transaction[]; onOpen(transaction: Transaction): void };

function groupByDate(transactions: Transaction[], limit: number) {
  const groups = new Map<string, Transaction[]>();
  const ordered = [...transactions].sort((a, b) => b.date.localeCompare(a.date));
  for (const transaction of ordered.slice(0, limit)) {
    const group = groups.get(transaction.date);
    if (group) group.push(transaction);
    else groups.set(transaction.date, [transaction]);
  }
  return [...groups.entries()];
}

function categoryIcon(transaction: Transaction, icons: Props['icons']) {
  const category: IconCategory = icons?.get(transaction.category) ?? {name: transaction.category};
  const parent = category.parent ? icons?.get(category.parent) : undefined;
  return {category, parent};
}

function ActivityMeta({transaction, t}: {transaction: Transaction; t: ReturnType<typeof useWebLanguage>['t']}) {
  const showKind = transaction.kind === 'refund' || transaction.kind === 'transfer';
  return <span className="activity-record-meta">{transaction.category}
    {showKind ? <span> · {t(transactionKinds[transaction.kind])}</span> : null}
    {transaction.status !== 'confirmed' ? <StateBadge status={transaction.status} /> : null}
  </span>;
}

const ActivityRow = memo(function ActivityRow({ transaction, onOpen, icons }: Pick<Props,'onOpen'|'icons'>&{transaction:Transaction}) {
  const {category, parent} = categoryIcon(transaction, icons);
  const { formatOriginalAmount } = useWebFormats();
  const { t } = useWebLanguage();
  return <tr className="activity-record" data-row-id={transaction.id} onClick={(event) => {
    event.currentTarget.querySelector('button')?.focus({ preventScroll: true });
    onOpen(transaction);
  }}>
    <td>
      <div className="activity-cell-fit" data-row-fit="">
        <button type="button" className="transaction-open" data-focus={'payment:'+transaction.id}>
          <CategoryTile category={category} parent={parent}/>
          <span className="activity-identity"><bdi>{transaction.merchant}</bdi>
            <ActivityMeta transaction={transaction} t={t} />
          </span>
        </button>
      </div>
    </td>
    <td className="record-amount">
      <div className="activity-cell-fit" data-row-fit=""><bdi>{formatOriginalAmount(transaction.amountMinor, transaction.currency)}</bdi></div>
    </td>
  </tr>;
});

type RowWindow = {limit: number; reveal(): void};

function observeMore(button: HTMLButtonElement | null, rows: RowWindow) {
  if (!button || typeof IntersectionObserver === 'undefined') return;
  const observer = new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting && document.activeElement !== button) rows.reveal();
  }, {rootMargin: '600px 0px'});
  observer.observe(button);
  return () => observer.disconnect();
}

function recordCountLabel(count: number, hasMore: boolean | undefined, language: Locale) {
  if (!count && hasMore) return activityCopy(language)('noLoadedMatches');
  return translatePlural(language, {one: '{count} record', other: '{count} records'}, count);
}

function shownLabel(count: number, language: Locale) {
  const template = activityCopy(language)(count === 1 ? 'shownOne' : 'shown');
  return template.replace('{count}', new Intl.NumberFormat(language).format(count));
}

function completeness(count: number, hasMore: boolean | undefined) {
  return hasMore ? 'incomplete' as const : 'exhausted' as const;
}

function completenessLabel(count: number, hasMore: boolean | undefined, language: Locale) {
  const text = activityCopy(language);
  const ending = hasMore ? text('moreExist') : count ? text('allShown') : '';
  return ending ? `${shownLabel(count, language)} · ${ending}` : shownLabel(count, language);
}

function RecordCount({count, hasMore, failedText, extra}: {
  count: number; hasMore?: boolean; failedText?: string; extra?: ReactNode;
}) {
  const {t, language} = useWebLanguage();
  const state = completeness(count, hasMore);
  return <>
    <p className="activity-record-count" role="status" tabIndex={-1}>{recordCountLabel(count, hasMore, language)}</p>
    <p className="activity-record-completeness" data-completeness={state}>
      {completenessLabel(count, hasMore, language)}
    </p>
    {failedText && <p role="alert">{failedText}</p>}
    {extra}
    {!count && !hasMore && <div className="activity-record-empty"><strong>{t("No records match that filter.")}</strong><p>{t("Try a wider search or clear a filter.")}</p></div>}
  </>;
}

function sameTransaction(a:Transaction,b:Transaction){
  return a.amountMinor===b.amountMinor&&a.merchant===b.merchant&&a.category===b.category&&a.date===b.date&&a.status===b.status;
}
function orderedTransactions(transactions:Transaction[],limit:number|undefined){
  return [...transactions].sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit ?? transactions.length);
}
function useRestoredFocus(table:React.RefObject<HTMLTableElement|null>){
  const focus = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (focus.current === null) return;
    table.current?.querySelectorAll('button')[focus.current]?.focus();
    focus.current = null;
  });
  return focus;
}
type ActivityTableProps={transactions:Transaction[];icons:Props['icons'];onOpen(transaction:Transaction):void;table:React.RefObject<HTMLTableElement|null>};
function ActivityTable({transactions,icons,onOpen,table}:ActivityTableProps){
  const { formatDate } = useWebFormats();
  const { t } = useWebLanguage();
  if(!transactions.length)return null;
  return <table ref={table} className="activity-record-table">
    <thead><tr><th scope="col">{t("Merchant")}</th><th scope="col">{t("Amount")}</th></tr></thead>
    {groupByDate(transactions, transactions.length).map(([date, records]) => <tbody key={date}>
      <tr className="activity-date" data-row-heading={date}><th scope="rowgroup" colSpan={2}><div className="activity-cell-fit" data-row-fit=""><time dateTime={date}>{formatDate(date, { year: 'numeric', weekday: 'short' })}</time></div></th></tr>
      {records.map((transaction) => <ActivityRow icons={icons} key={transaction.id} transaction={transaction} onOpen={onOpen} />)}
    </tbody>)}
  </table>;
}
type MoreRowsButtonProps={rows:RowWindow;language:Locale;focus:React.MutableRefObject<number|null>};
function MoreRowsButton({rows,language,focus}:MoreRowsButtonProps){
  return <button ref={button => observeMore(button, rows)} type="button" className="text-button"
    onClick={() => {focus.current = rows.limit; rows.reveal();}}>{activityCopy(language)('more')}</button>;
}
export function ActivityRecords({ transactions, onOpen, icons, rows, hasMore, failedText, reason = 'refresh', viewKey = 'activity' }: Props & {rows?: RowWindow; hasMore?: boolean; failedText?: string; reason?: ArrivalReason; viewKey?: string}) {
  const table = useRef<HTMLTableElement>(null);
  const focus = useRestoredFocus(table);
  const { t, language } = useWebLanguage();
  const ordered = useMemo(() => orderedTransactions(transactions,rows?.limit), [transactions, rows?.limit]);
  const dateOf = (row: Transaction) => row.date;
  // The visible table is the one scrolled list; opening rows use its own dates.
  const arrivals = useRowArrivals({rows: ordered, viewKey, reason, heading: dateOf, locale: language, same: sameTransaction});
  return <section ref={arrivals.hostRef} className="activity-records" aria-label={t("Ledger transactions")}>
    <RecordCount count={transactions.length} hasMore={hasMore} failedText={failedText} extra={<ArrivalAnnouncement announcement={arrivals.announcement}/>} />
    <ActivityTable transactions={arrivals.rows} icons={icons} onOpen={onOpen} table={table}/>
    {rows && <MoreRowsButton rows={rows} language={language} focus={focus}/>}
  </section>;
}

export function reviewCountLabel(count: number, language: Locale = 'en') {
  return translatePlural(language, { one: '{count} transaction needs review', other: '{count} transactions need review' }, count);
}

export function LedgerReview({ transactions, onOpen, api, onChanged, housekeeping }: Props & {
  api:LedgerApi;onChanged():Promise<void>;housekeeping?:ReactNode;
}) {
  const [openSignal,setOpenSignal]=useState(0);
  useEffect(()=>{void Housekeeping.preload().catch(()=>{});},[]);
  const feed=useReviewAlerts(api,transactions);
  const represented=new Set(feed.data?.items.map(item=>item.transactionId));
  const remaining=transactions.filter(row=>!represented.has(row.id));
  const { formatOriginalAmount } = useWebFormats();
  const { t, language } = useWebLanguage();
  return <section className="ledger-review" aria-labelledby="ledger-review-title">
    <div className="ledger-review-heading">
      <h2 id="ledger-review-title" tabIndex={-1}>{t("Ledger review")}</h2>
    </div>
    <p className="ledger-review-count">{reviewCountLabel(feed.data?.reviewCount??transactions.length, language)}</p>
    {remaining.length > 0 ? <ul className="ledger-review-list">
      {remaining.map((transaction) => <li key={transaction.id}>
        <button type="button" className="ledger-review-record" onClick={() => onOpen(transaction)}>
          <span className="ledger-review-merchant">{transaction.merchant}</span>
          <bdi className="record-amount">{formatOriginalAmount(transaction.amountMinor, transaction.currency)}</bdi>
          <span className="ledger-review-reason">{transaction.note || t('This record needs to be checked.')}</span>
          <ChevronRight size={17} aria-hidden="true" />
        </button>
      </li>)}
    </ul> : null}
    <ReviewAlerts api={api} feed={feed} onChanged={onChanged} transactions={transactions} onOpen={onOpen}/>
    <section className="review-optional" aria-labelledby="review-optional-title">
      <h3 id="review-optional-title">{reviewCopy(language,'optional')}</h3>
      {housekeeping??createElement(Housekeeping,{api,onChanged,openSignal})}
    </section>
  </section>;
}

