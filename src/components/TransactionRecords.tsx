import { translatePlural, type Locale } from '../../shared/i18n';
import { useWebFormats } from '../i18n/web-formats';
import { useWebLanguage } from '../i18n/web-language';
import { ArrowUpRight, ChevronRight } from 'lucide-react';

import type { Transaction } from '../domain/types';
import { StateBadge, transactionSourceLabel } from './TransactionTable';
import './transaction-records.css';

type Props = { transactions: Transaction[]; onOpen(transaction: Transaction): void };

function groupByDate(transactions: Transaction[]) {
  const groups = new Map<string, Transaction[]>();
  for (const transaction of transactions) {
    const group = groups.get(transaction.date);
    if (group) group.push(transaction);
    else groups.set(transaction.date, [transaction]);
  }
  return [...groups.entries()].sort(([left], [right]) => right.localeCompare(left));
}

function ActivityRow({ transaction, onOpen }: { transaction: Transaction; onOpen: Props['onOpen'] }) {
  const { formatOriginalAmount } = useWebFormats();
  const { t } = useWebLanguage();
  return <tr className="activity-record" onClick={(event) => {
    event.currentTarget.querySelector('button')?.focus({ preventScroll: true });
    onOpen(transaction);
  }}>
    <td>
      <button type="button" className="transaction-open">{transaction.merchant}</button>
      <div className="activity-record-meta">
        <span>{transaction.category} · {transactionSourceLabel(transaction.source,t)}</span>
        {transaction.status !== 'confirmed' ? <StateBadge status={transaction.status} /> : null}
      </div>
    </td>
    <td className="record-amount"><bdi>{formatOriginalAmount(transaction.amountMinor, transaction.currency)}</bdi></td>
  </tr>;
}

export function ActivityRecords({ transactions, onOpen }: Props) {
  const { formatDate } = useWebFormats();
  const { t, language } = useWebLanguage();
  return <section className="activity-records" aria-label={t("Ledger transactions")}>
    <p className="activity-record-count" role="status">{translatePlural(language, { one: '{count} record', other: '{count} records' }, transactions.length)}</p>
    {transactions.length === 0 ? <div className="activity-record-empty"><strong>{t("No records match that filter.")}</strong><p>{t("Try a wider search or clear a filter.")}</p></div> : (
      <table className="activity-record-table">
        <thead><tr><th scope="col">{t("Merchant")}</th><th scope="col">{t("Amount")}</th></tr></thead>
        {groupByDate(transactions).map(([date, records]) => <tbody key={date}>
          <tr className="activity-date"><th scope="rowgroup" colSpan={2}><time dateTime={date}>{formatDate(date, { year: 'numeric', weekday: 'short' })}</time></th></tr>
          {records.map((transaction) => <ActivityRow key={transaction.id} transaction={transaction} onOpen={onOpen} />)}
        </tbody>)}
      </table>
    )}
  </section>;
}

export function reviewCountLabel(count: number, language: Locale = 'en') {
  return translatePlural(language, { one: '{count} transaction needs review', other: '{count} transactions need review' }, count);
}

export function LedgerReview({ transactions, onOpen }: Props) {
  const { formatOriginalAmount } = useWebFormats();
  const { t, language } = useWebLanguage();
  return <section className="ledger-review" aria-labelledby="ledger-review-title">
    <div className="ledger-review-heading">
      <h2 id="ledger-review-title">{t("Ledger review")}</h2>
      <a className="text-button" href="#statement-import">{t("Import a statement")} <ArrowUpRight aria-hidden="true" size={15} /></a>
    </div>
    <p className="ledger-review-count">{reviewCountLabel(transactions.length, language)}</p>
    {transactions.length > 0 ? <ul className="ledger-review-list">
      {transactions.map((transaction) => <li key={transaction.id}>
        <button type="button" className="ledger-review-record" onClick={() => onOpen(transaction)}>
          <span className="ledger-review-merchant">{transaction.merchant}</span>
          <bdi className="record-amount">{formatOriginalAmount(transaction.amountMinor, transaction.currency)}</bdi>
          <span className="ledger-review-reason">{transaction.note || t('This record needs to be checked.')}</span>
          <ChevronRight size={17} aria-hidden="true" />
        </button>
      </li>)}
    </ul> : null}
  </section>;
}
