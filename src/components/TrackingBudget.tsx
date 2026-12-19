import { useWebFormats } from '../i18n/web-formats';
import { useWebLanguage } from '../i18n/web-language';
import {BudgetEvidence,BudgetName} from './BudgetProgress';
import {useState} from 'react';
import {useBudgetDraft} from './useBudgetDraft';
import {BudgetTransactions} from './BudgetTransactions';
import {parseMoneyMinor} from '../domain/currencies';
import { decimalAmount } from './budget-display';
import type {CopyPreview,TrackingCategory,TrackingViewData} from './BudgetTypes';
import type {useBudget} from './useBudget';
type State=ReturnType<typeof useBudget>;
function TrackingTotals({data}:{data:TrackingViewData}) {
  const { money } = useWebFormats();
  const { t } = useWebLanguage();
  const s=data.summary,c=data.settings.currency;
  const values=[
    {label:t('Income'),planned:s.plannedIncomeMinor,actual:s.actualIncomeMinor},
    {label:t('Expenses'),planned:s.plannedExpenseMinor,actual:s.actualExpenseMinor},
    {label:t('Savings'),planned:s.plannedSavingsMinor,actual:s.actualSavingsMinor,savings:true},
  ];
  return <section className="budget-section" aria-label={t('Tracking totals')}>
    <table className="budget-totals-table budget-tracking-summary">
      <thead><tr><th scope="col">{t('This month')}</th><th scope="col">{t('Planned')}</th><th scope="col">{t('Actual')}</th></tr></thead>
      <tbody>{values.map(row=><tr key={row.label} className={row.savings?'budget-savings':undefined}>
        <th scope="row">{row.label}</th>
        <td><span aria-hidden="true">{t('Planned')}</span>{row.savings&&<span className="sr-only">{t('Planned savings')} </span>}<strong>{money(row.planned,c)}</strong></td>
        <td><span aria-hidden="true">{t('Actual')}</span>{row.savings&&<span className="sr-only">{t('Actual savings')} </span>}<strong>{money(row.actual,c)}</strong></td>
      </tr>)}</tbody>
    </table>
    {s.actualSavingsMinor===null?<p id="budget-tracking-fx">{t('Actual amounts and differences are unavailable where a dated exchange rate is missing.')}</p>:null}
  </section>;
}
function TrackingRow({row,currency,busy,onSave}:{row:TrackingCategory;currency:string;busy:boolean;onSave(direction:'income'|'expense',category:string,amount:string):void}) {
  const { money } = useWebFormats();
  const { t } = useWebLanguage();
 const [amount,setAmount]=useBudgetDraft(decimalAmount(row.plannedMinor,currency));
 return <details className="budget-ledger-row"><summary aria-describedby={row.missingTransactionIds.length?'budget-tracking-fx':undefined}><BudgetName name={row.category}/><span><span className="budget-cell-label">{t("Planned")} </span>{money(row.plannedMinor,currency)}</span><span><span className="budget-cell-label">{t("Actual")} </span>{money(row.actualMinor,currency)}</span><span><span className="budget-cell-label">{row.direction==='income'?t('Difference'):t('Remaining')} </span>{money(row.varianceMinor,currency)}</span></summary><div className="budget-row-editor"><BudgetEvidence row={row} busy={busy}/><form className="budget-inline-form" onSubmit={e=>{e.preventDefault();onSave(row.direction,row.category,amount);}}><label>{row.direction==='income'?t('Planned income'):t('Planned expense')}<input aria-label={t(row.direction==='income'?'Planned income for {category}':'Planned expense for {category}',{category:row.category})} inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></label><button disabled={busy}>{t('Save {category} plan',{category:row.category})}</button></form></div></details>;
}
function TrackingAdd({busy,onSave}:{busy:boolean;onSave(direction:'income'|'expense',category:string,amount:string):void}) {
  const { t } = useWebLanguage();
 const [direction,setDirection]=useState<'income'|'expense'>('expense'),[category,setCategory]=useState(''),[amount,setAmount]=useState('');
 return <details className="budget-add"><summary>{t("Add a tracking plan")}</summary><form className="budget-form" onSubmit={e=>{e.preventDefault();onSave(direction,category,amount);}}><label>{t("Type")}<select value={direction} onChange={e=>setDirection(e.target.value as typeof direction)}><option value="expense">{t("Expense")}</option><option value="income">{t("Income")}</option></select></label><label>{t("Category")}<input value={category} maxLength={120} onChange={e=>setCategory(e.target.value)}/></label><label>{t("Planned amount")}<input value={amount} inputMode="decimal" onChange={e=>setAmount(e.target.value)}/></label><button disabled={busy}>{t("Save tracking plan")}</button></form></details>;
}
function CopyTracking({state,currency}:{state:State;currency:string}) {
  const { money } = useWebFormats();
  const { t } = useWebLanguage();
 const [preview,setPreview]=useState<CopyPreview|null>(null),[loading,setLoading]=useState(false),[previewFailed,setPreviewFailed]=useState(false);
 async function load(){setLoading(true);setPreviewFailed(false);try{setPreview(await state.preview<CopyPreview>(`tracking-copy?month=${state.month}`));}catch{setPreviewFailed(true);}finally{setLoading(false);}}
 async function confirm(){if(!preview)return;try{await state.guardedSave('tracking-copy',{month:preview.month,sourceMonth:preview.sourceMonth,expectedSourceRevision:preview.sourceRevision},preview.revision);setPreview(null);}catch{setPreview(null);}}
 return <div className="budget-copy"><button type="button" className="budget-secondary" disabled={loading||state.busy} onClick={()=>void load()}>{loading?t('Loading previous month…'):t("Copy previous month")}</button>{previewFailed?<p role="alert">{t("Could not load the previous month. Try again.")}</p>:null}{preview?<section className="budget-preview" aria-label={t("Copy tracking plans preview")}><h3>{t('Copy from {month}',{month:preview.sourceMonth})}</h3>{preview.plans.length?<ul>{preview.plans.map(p=><li key={p.direction+p.category}>{p.direction==='income'?t("Income"):t("Expense")} · {p.category} <strong>{money(p.plannedMinor,currency)}</strong></li>)}</ul>:null}<p>{preview.plans.length?t('This replaces all tracking plans for {month}.',{month:preview.month}):t('No previous plans. This clears all tracking plans for {month}.',{month:preview.month})}</p><div className="budget-confirm-actions"><button type="button" disabled={state.busy} onClick={()=>void confirm()}>{t("Replace tracking plans")}</button><button type="button" className="budget-secondary" disabled={state.busy} onClick={()=>setPreview(null)}>{t("Cancel")}</button></div></section>:null}</div>;
}
export function TrackingBudget({data,state}:{data:TrackingViewData;state:State}) {
  const { t } = useWebLanguage();
 function save(direction:'income'|'expense',category:string,amount:string){
  try{const plannedMinor=parseMoneyMinor(amount.trim(),data.settings.currency);if(plannedMinor<0||!category.trim())throw new Error('invalid');void state.guardedSave('tracking-plans',{month:state.month,direction,category:category.trim(),plannedMinor}).catch(()=>undefined);}
  catch{state.setErrorKey('Enter a category and a nonnegative planned amount.');}
 }
 return <><TrackingTotals data={data}/><section className="budget-section"><div className="budget-section-heading"><h2>{t("Tracking plans")}</h2><CopyTracking state={state} currency={data.settings.currency}/></div>{(['income','expense'] as const).map(direction=><section className="budget-tracking-group" key={direction}><h3>{direction==='income'?t("Income"):t("Expenses")}</h3><div className="budget-ledger-heading" aria-hidden="true"><span>{t("Category")}</span><span>{t("Planned")}</span><span>{t("Actual")}</span><span>{direction==='income'?t("Difference"):t("Remaining")}</span></div>{data.summary.categories.filter(row=>row.direction===direction).map(row=><TrackingRow key={row.category} row={row} currency={data.settings.currency} busy={state.busy} onSave={save}/>)}{!data.summary.categories.some(row=>row.direction===direction)?<p>{direction==='income'?t('No income plans or confirmed activity yet.'):t('No expense plans or confirmed activity yet.')}</p>:null}</section>)}<TrackingAdd busy={state.busy} onSave={save}/></section><BudgetTransactions activity={data.activity} currency={data.settings.currency} tracking/></>;
}
