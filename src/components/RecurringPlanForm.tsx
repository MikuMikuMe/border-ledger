import { useWebLanguage } from '../i18n/web-language';
import type { Dispatch, FormEventHandler, SetStateAction } from 'react';
import { DateField } from './DateField';
import type { AccountOption, Draft } from './RecurringPlans';

export function RecurringPlanForm({draft,setDraft,accounts,accountCurrencies,busy,onSubmit,onCancel}:{onCancel():void;draft:Draft;setDraft:Dispatch<SetStateAction<Draft|null>>;accounts:AccountOption[];accountCurrencies:{accountId:string;currency:string}[];busy:boolean;onSubmit:FormEventHandler<HTMLFormElement>}) {
  const { t } = useWebLanguage();
  return <form onKeyDown={event=>{if(event.key==='Escape'&&!event.defaultPrevented&&!busy)onCancel();}} onSubmit={onSubmit} className="recurring-plan-form">
      <label>{t("Account")}<select required value={draft.accountId} onChange={e=>{const account=accounts.find(item=>item.id===e.target.value);setDraft({...draft,accountId:e.target.value,currency:account?.currency ?? draft.currency});}}>{accounts.map(account=><option key={account.id} value={account.id}>{account.name} · {account.currency}</option>)}</select></label>
      <label>{t("Payee")}<input autoFocus required maxLength={120} value={draft.merchant} onChange={e=>setDraft({...draft,merchant:e.target.value})}/></label>
      <label>{t("Amount")}<input required inputMode="decimal" value={draft.amount} onChange={e=>setDraft({...draft,amount:e.target.value})}/></label>
      <label>{t("Currency")}<select value={draft.currency} onChange={e=>setDraft({...draft,currency:e.target.value})}>{[...new Set([draft.currency,...accountCurrencies.filter(item=>item.accountId===draft.accountId).map(item=>item.currency)])].map(code=><option key={code}>{code}</option>)}</select></label>
      <label>{t("Direction")}<select value={draft.direction} onChange={e=>setDraft({...draft,direction:e.target.value as Draft['direction']})}><option value="expense">{t("Expense")}</option><option value="income">{t("Income")}</option></select></label>
      <label>{t("Repeats")}<select value={draft.frequency} onChange={e=>setDraft({...draft,frequency:e.target.value as Draft['frequency']})}><option value="weekly">{t("Weekly")}</option><option value="biweekly">{t("Every two weeks")}</option><option value="monthly">{t("Monthly")}</option><option value="yearly">{t("Yearly")}</option></select></label>
      <DateField label={t('First date')} required value={draft.startDate} onValueChange={value=>setDraft({...draft,startDate:value})}/><DateField label={t('End date (optional)')} value={draft.endDate} onValueChange={value=>setDraft({...draft,endDate:value})}/>
      <p>{t("Dates are estimates. A transaction matches the same account, currency, payee and amount within seven days.")}</p>
      <div><button className="primary-button" disabled={busy} type="submit">{t("Save plan")}</button> <button className="quiet-button" type="button" disabled={busy} onClick={onCancel}>{t("Cancel")}</button></div>
    </form>;
}
