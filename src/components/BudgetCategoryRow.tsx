import { useWebFormats } from '../i18n/web-formats';
import { useWebLanguage } from '../i18n/web-language';
import {BudgetEvidence,BudgetName} from './BudgetProgress';
import {useState,type ReactNode} from 'react';
import {budgetCopy} from '../../shared/budget-pulse-copy';
import type {BudgetViewData,SuggestedCategory} from './BudgetTypes';
import { decimalAmount } from './budget-display';
import {BudgetRollover,rolloverLabel} from './BudgetRollover';
import type {useBudget} from './useBudget';
type Props={row:SuggestedCategory;currency:string;onAllocate(category:string,amount:string):void;onTarget(category:string,amount:string):void;busy:boolean;data:BudgetViewData;state:ReturnType<typeof useBudget>};
function rolloverPolicy(data:BudgetViewData,category:string) {
 const policies=data.rolloverPolicies??[];
 return policies.filter(p=>p.category===category && p.effectiveMonth<=data.summary.month).sort((a,b)=>b.effectiveMonth.localeCompare(a.effectiveMonth))[0]?.policy??'carry_all';
}
function CategorySuggestion({row,currency,busy,onUse}:{row:SuggestedCategory;currency:string;busy:boolean;onUse(value:string):void}) {
  const { t } = useWebLanguage();
 if(row.suggestedMinor===null)return null;
 const assignedMinor=row.assignedMinor+row.suggestedMinor;
 return <button className="budget-suggestion" type="button" disabled={busy||!Number.isSafeInteger(assignedMinor)} onClick={()=>onUse(decimalAmount(assignedMinor,currency))}>{row.suggestionBasis==='history'?t('Use spending suggestion'):t('Use target suggestion')}</button>;
}
function CategoryAmounts({row,currency,onAllocate,onTarget,busy,children}:Omit<Props,'data'|'state'>&{children:ReactNode}) {
  const { t,language } = useWebLanguage();
 const [allocation,setAllocation]=useState(''),[target,setTarget]=useState('');
 return <><div className="budget-actions">
  <CategorySuggestion row={row} currency={currency} busy={busy} onUse={setAllocation}/>
  <label>{t("Set this month’s assignment")}<input aria-label={t('Assignment for {value1}', {value1:row.category})} inputMode="decimal" value={allocation} onChange={e=>setAllocation(e.target.value)}/></label>
  <button type="button" disabled={busy} onClick={()=>onAllocate(row.category,allocation)}>{t("Save assignment")}</button>
 </div>
 <details className="budget-rules"><summary>{budgetCopy(language).text('rules')}</summary>
  <div className="budget-actions">
  <label>{t("Monthly target")}<input aria-label={t('Target for {value1}', {value1:row.category})} inputMode="decimal" value={target} onChange={e=>setTarget(e.target.value)}/></label>
  <button type="button" disabled={busy} onClick={()=>onTarget(row.category,target)}>{t("Save target")}</button>
  </div>
  {children}
 </details></>;
}
function CategoryContext({row,currency}:{row:SuggestedCategory;currency:string}) {
  const { t } = useWebLanguage();
  const { money } = useWebFormats();
 return <><p>{t("Carried")} {money(row.openingMinor,currency)} · {t("Target")} {row.targetMinor===null?t("Not set"):money(row.targetMinor,currency)}</p>{row.suggestedMinor!==null?<p>{t("Suggested")} {money(row.suggestedMinor,currency)}</p>:null}</>;
}
export function BudgetCategoryRow(props:Props) {
  const { money } = useWebFormats();
  const { t } = useWebLanguage();
 const {row,currency,data,state}=props,policy=rolloverPolicy(data,row.category);
 return <details className="budget-ledger-row">
  <summary aria-describedby={row.missingTransactionIds.length?'budget-category-fx':undefined}><BudgetName name={row.category}><small>{t(rolloverLabel[policy])}</small></BudgetName><span><span className="budget-cell-label">{t("Assigned")} </span>{money(row.assignedMinor,currency)}</span><span><span className="budget-cell-label">{t("Activity")} </span>{money(row.activityMinor,currency)}</span><strong><span className="budget-cell-label">{t("Available")} </span>{money(row.availableMinor,currency)}</strong></summary>
  <div className="budget-row-editor"><BudgetEvidence row={row} busy={props.busy}/><CategoryContext row={row} currency={currency}/><CategoryAmounts {...props}><BudgetRollover category={row.category} month={data.summary.month} currency={currency} currentPolicy={policy} state={state}/></CategoryAmounts></div>
 </details>;
}
