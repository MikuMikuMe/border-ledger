import { useWebFormats } from '../i18n/web-formats';
import { useWebLanguage } from '../i18n/web-language';
import {Filter} from 'lucide-react';

import type {Transaction} from '../domain/types';

export const transactionKinds = { expense: 'Expense', income: 'Income', transfer: 'Transfer', refund: 'Refund', fee: 'Fee' } as const;

export function transactionSourceLabel(source:Transaction['source'],t:ReturnType<typeof useWebLanguage>['t']){
  if(source==='plaid')return 'Plaid';
  if(source==='alert')return t('BOC alert');
  if(source==='manual')return t('Manual');
  if(String(source)==='lunchflow')return 'Lunch Flow';
  return t('Statement');
}

export function StateBadge({status}:{status:Transaction['status']}){
  const { t } = useWebLanguage();
  const label=status==='needs_review'?'Needs review':status==='provisional'?'Provisional':'Confirmed';
  return <span className={`state-badge ${status}`}><span className="state-dot"/>{t(label)}</span>;
}

export function TransactionTable({transactions,compact=false,onOpen}:{transactions:Transaction[];compact?:boolean;onOpen?(transaction:Transaction):void}){
  const { formatDate, formatOriginalAmount } = useWebFormats();
  const { t } = useWebLanguage();
  return <div className={`transaction-table-wrap ${compact?'is-compact':''}`}><table className="transaction-table"><thead><tr><th scope="col">{t("Date")}</th><th scope="col">{t("Merchant")}</th><th scope="col">{t("Category")}</th><th scope="col">{t("Source")}</th><th scope="col">{t("State")}</th><th scope="col" className="amount-cell">{t("Amount")}</th></tr></thead><tbody>{transactions.map(transaction=><tr key={transaction.id} className={onOpen?'transaction-row-open':undefined} onClick={onOpen?event=>{event.currentTarget.querySelector('button')?.focus();onOpen(transaction);}:undefined}><td className="date-cell">{formatDate(transaction.date)}</td><td>{onOpen?<button type="button" className="merchant-name transaction-open" data-focus={'payment:'+transaction.id}>{transaction.merchant}</button>:<strong className="merchant-name">{transaction.merchant}</strong>}{transaction.note?<small className="note-line">{transaction.note}</small>:null}</td><td><span className={`category-mark ${transaction.currency.toLowerCase()}`}/>{transaction.category}</td><td><span className="source-name">{transactionSourceLabel(transaction.source,t)}</span></td><td>{transaction.status!=='confirmed'?<StateBadge status={transaction.status}/>:transaction.kind==='refund'||transaction.kind==='transfer'?t(transactionKinds[transaction.kind]):null}</td><td className={`amount-cell ${transaction.kind==='refund'||transaction.kind==='income'?'is-credit':''}`}>{transaction.kind==='transfer'?'↔ ':null}<bdi>{formatOriginalAmount(transaction.amountMinor,transaction.currency)}</bdi></td></tr>)}</tbody></table>{transactions.length===0?<div className="empty-state"><Filter size={22}/><strong>{t("No records match that filter.")}</strong><span>{t("Try a wider search or clear one of the filters.")}</span></div>:null}</div>;
}
