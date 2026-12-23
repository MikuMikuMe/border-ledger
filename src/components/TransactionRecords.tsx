import {memo, useLayoutEffect, useRef, type ReactNode} from 'react';
import {activityCopy} from '../../shared/activity-copy';
import type {LedgerApi} from '../domain/api';
import {reviewCopy} from '../../shared/i18n/pulse-review';
import {Housekeeping} from './Housekeeping';
import {ReviewAlerts,useReviewAlerts} from './ReviewAlerts';
import { translatePlural, type Locale } from '../../shared/i18n';
import { useWebFormats } from '../i18n/web-formats';
import { useWebLanguage } from '../i18n/web-language';
import { ArrowUpRight, ChevronRight } from 'lucide-react';

import type { Transaction } from '../domain/types';
import { CategoryTile } from './CategoryIcon';
import type {IconCategory} from '../../shared/category-symbols';
import { StateBadge, transactionKinds } from './TransactionTable';
import './transaction-records.css';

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
  return <tr className="activity-record" onClick={(event) => {
    event.currentTarget.querySelector('button')?.focus({ preventScroll: true });
    onOpen(transaction);
  }}>
    <td>
      <button type="button" className="transaction-open" data-focus={'payment:'+transaction.id}>
        <CategoryTile category={category} parent={parent}/>
        <span className="activity-identity"><bdi>{transaction.merchant}</bdi>
          <ActivityMeta transaction={transaction} t={t} />
        </span>
      </button>
    </td>
    <td className="record-amount"><bdi>{formatOriginalAmount(transaction.amountMinor, transaction.currency)}</bdi></td>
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

function RecordCount({count, hasMore}: {count: number; hasMore?: boolean}) {
  const {t, language} = useWebLanguage();
  const label = !count && hasMore ? activityCopy(language)('noLoadedMatches')
    : translatePlural(language, {one: '{count} record', other: '{count} records'}, count);
  return <>
    <p className="activity-record-count" role="status" tabIndex={-1}>{label}</p>
    {!count && !hasMore && <div className="activity-record-empty"><strong>{t("No records match that filter.")}</strong><p>{t("Try a wider search or clear a filter.")}</p></div>}
  </>;
}

export function ActivityRecords({ transactions, onOpen, icons, rows, hasMore }: Props & {rows?: RowWindow; hasMore?: boolean}) {
  const table = useRef<HTMLTableElement>(null);
  const focus = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (focus.current === null) return;
    table.current?.querySelectorAll('button')[focus.current]?.focus();
    focus.current = null;
  });
  const { formatDate } = useWebFormats();
  const { t, language } = useWebLanguage();
  return <section className="activity-records" aria-label={t("Ledger transactions")}>
    <RecordCount count={transactions.length} hasMore={hasMore} />
    {transactions.length > 0 && (
      <table ref={table} className="activity-record-table">
        <thead><tr><th scope="col">{t("Merchant")}</th><th scope="col">{t("Amount")}</th></tr></thead>
        {groupByDate(transactions, rows?.limit ?? transactions.length).map(([date, records]) => <tbody key={date}>
          <tr className="activity-date"><th scope="rowgroup" colSpan={2}><time dateTime={date}>{formatDate(date, { year: 'numeric', weekday: 'short' })}</time></th></tr>
          {records.map((transaction) => <ActivityRow icons={icons} key={transaction.id} transaction={transaction} onOpen={onOpen} />)}
        </tbody>)}
      </table>
    )}
    {rows && <button ref={button => observeMore(button, rows)} type="button" className="text-button"
      onClick={() => {focus.current = rows.limit; rows.reveal();}}>{activityCopy(language)('more')}</button>}
  </section>;
}

export function reviewCountLabel(count: number, language: Locale = 'en') {
  return translatePlural(language, { one: '{count} transaction needs review', other: '{count} transactions need review' }, count);
}

export function LedgerReview({ transactions, onOpen, api, onChanged, housekeeping }: Props & {
  api:LedgerApi;onChanged():Promise<void>;housekeeping?:ReactNode;
}) {
  const feed=useReviewAlerts(api,transactions);
  const represented=new Set(feed.data?.items.map(item=>item.transactionId));
  const remaining=transactions.filter(row=>!represented.has(row.id));
  const { formatOriginalAmount } = useWebFormats();
  const { t, language } = useWebLanguage();
  return <section className="ledger-review" aria-labelledby="ledger-review-title">
    <div className="ledger-review-heading">
      <h2 id="ledger-review-title" tabIndex={-1}>{t("Ledger review")}</h2>
      <a className="text-button" href="#statement-import">{t("Import a statement")} <ArrowUpRight aria-hidden="true" size={15} /></a>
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
      {housekeeping??<Housekeeping api={api} onChanged={onChanged}/>}
    </section>
  </section>;
}
