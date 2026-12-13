import { useWebFormats } from '../i18n/web-formats';
import { useWebLanguage } from '../i18n/web-language';
import {useEffect,useRef,useState} from 'react';
import type {RolloverPolicy,RolloverPreview} from './BudgetTypes';
import type {useBudget} from './useBudget';
import {useBudgetDraft} from './useBudgetDraft';

type State=ReturnType<typeof useBudget>;
export const rolloverLabel={carry_all:'Carry all balances',carry_positive:'Carry positive balances',reset:'Reset to zero'} as const satisfies Record<RolloverPolicy,string>;
function RolloverCell({label,value,currency}:{label:string;value:number|null;currency:string}) {
  const { money } = useWebFormats();
 return <td role="cell"><span className="budget-rollover-cell-label" aria-hidden="true">{label}</span><span>{money(value,currency)}</span></td>;
}
function RolloverChanges({preview,currency}:{preview:RolloverPreview;currency:string}) {
  const { t } = useWebLanguage();
 if(!preview.changes.length)return <p>{t("No projected category balances change.")}</p>;
 return <div className="budget-rollover-changes" role="region" aria-label={t("Projected rollover changes")}><table className="budget-totals-table budget-rollover-table" role="table"><caption>{t("Before and after projected balances")}</caption><thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">{t("Month")}</th><th role="columnheader" scope="col">{t("Before opening")}</th><th role="columnheader" scope="col">{t("After opening")}</th><th role="columnheader" scope="col">{t("Before closing")}</th><th role="columnheader" scope="col">{t("After closing")}</th></tr></thead><tbody role="rowgroup">{preview.changes.map(row=><tr role="row" key={row.month}><th role="rowheader" scope="row">{row.month}</th><RolloverCell label={t("Before opening")} value={row.beforeOpeningMinor} currency={currency}/><RolloverCell label={t("After opening")} value={row.afterOpeningMinor} currency={currency}/><RolloverCell label={t("Before closing")} value={row.beforeClosingMinor} currency={currency}/><RolloverCell label={t("After closing")} value={row.afterClosingMinor} currency={currency}/></tr>)}</tbody></table></div>;
}
export function BudgetRollover({category,month,currency,currentPolicy,state}:{category:string;month:string;currency:string;currentPolicy:RolloverPolicy;state:State}) {
  const { t } = useWebLanguage();
 const selectedPolicy=useRef(currentPolicy);
 const [policy,setPolicy]=useBudgetDraft(currentPolicy);
 selectedPolicy.current=policy;
 const [preview,setPreview]=useState<RolloverPreview|null>(null),[loading,setLoading]=useState(false),[previewFailed,setPreviewFailed]=useState(false);
 useEffect(()=>{setPreview(null);},[policy]);
 async function load(){
  setLoading(true);setPreviewFailed(false);
  try{const result=await state.preview<RolloverPreview>(`rollover-preview?category=${encodeURIComponent(category)}&effectiveMonth=${month}&policy=${policy}`);if(policy===selectedPolicy.current)setPreview(result);}
  catch{setPreview(null);setPreviewFailed(true);}
  finally{setLoading(false);}
 }
 async function confirm(){if(!preview)return;try{await state.guardedSave('rollover',{category,effectiveMonth:preview.effectiveMonth,policy:preview.policy},preview.revision);setPreview(null);}catch{setPreview(null);}}
 return <div className="budget-rollover"><form className="budget-inline-form" onSubmit={e=>{e.preventDefault();void load();}}><label>{t("Rollover")}<select aria-label={t('Rollover for {category}', {category})} value={policy} onChange={e=>{selectedPolicy.current=e.target.value as RolloverPolicy;setPolicy(selectedPolicy.current);setPreview(null);}}>{Object.entries(rolloverLabel).map(([value,label])=><option key={value} value={value}>{t(label)}</option>)}</select></label><button className="budget-secondary" disabled={loading||state.busy}>{loading?t('Loading preview…'):t('Preview rollover')}</button></form><p>{t('Applies when {month} closes.', {month})}</p>{previewFailed?<p role="alert">{t("Could not preview rollover. Check your connection and try again.")}</p>:null}{preview?<section className="budget-preview" aria-label={t('Rollover preview for {category}', {category})}><h4>{category}: {t(rolloverLabel[preview.policy])}</h4><RolloverChanges preview={preview} currency={currency}/><p>{t('This policy will apply when {month} closes and to following months until changed.', {month:preview.effectiveMonth})}</p><div className="budget-confirm-actions"><button type="button" disabled={state.busy} onClick={()=>void confirm()}>{t("Save rollover policy")}</button><button type="button" className="budget-secondary" disabled={state.busy} onClick={()=>setPreview(null)}>{t("Cancel")}</button></div></section>:null}</div>;
}
