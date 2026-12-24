import { systemMessage } from '../../shared/i18n';
import { useWebLanguage } from '../i18n/web-language';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { LedgerApi } from '../domain/api';
import type { RecurringPlan, PlanOccurrence } from '../domain/recurring-plans';
import { getCurrencyMeta, parseMoneyMinor } from '../domain/currencies';
import { RecurringPlanRows } from './RecurringPlanRows';
import { RecurringPlanForm } from './RecurringPlanForm';
import {useRouteRevision} from '../workspace-refresh';

const errors = {
  load: 'Could not load recurring plans. Try refreshing.',
  save: 'Could not save this plan.',
  update: 'Could not update the plan. Refresh and try again.',
  refresh: 'Could not refresh plans.',
} as const;

export type AccountOption = {id:string;name:string;currency:string};
export type Draft = {accountId:string;currency:string;merchant:string;direction:'expense'|'income';amount:string;frequency:'weekly'|'biweekly'|'monthly'|'yearly';startDate:string;endDate:string};
function offset(date:string, days:number) { const value = new Date(`${date}T12:00:00Z`); value.setUTCDate(value.getUTCDate()+days); return value.toISOString().slice(0,10); }
function emptyDraft(accounts:AccountOption[],today:string):Draft { return {accountId:accounts[0]?.id ?? '', currency:accounts[0]?.currency ?? 'CAD', merchant:'',direction:'expense',amount:'',frequency:'monthly',startDate:today,endDate:''}; }
function editDraft(plan:RecurringPlan):Draft { const digits=getCurrencyMeta(plan.currency)?.minorUnitDigits ?? 2, minor=BigInt(plan.amountMinor), scale=10n**BigInt(digits); const amount=digits ? `${minor/scale}.${(minor%scale).toString().padStart(digits,'0')}` : minor.toString(); return { ...plan, amount, endDate:plan.endDate ?? '' }; }
async function persistDraft({api,draft,editing,operationId}:{api:LedgerApi;draft:Draft;editing:RecurringPlan|null;operationId:{current:string|null}}) {
  const plan={accountId:draft.accountId,currency:draft.currency,merchant:draft.merchant,direction:draft.direction,amountMinor:parseMoneyMinor(draft.amount,draft.currency),frequency:draft.frequency,startDate:draft.startDate,endDate:draft.endDate || null};
  if(plan.amountMinor<=0)throw new Error('Enter an amount greater than zero.');
  if(editing) return api(`/api/recurring-plans/${editing.id}`,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({expectedRevision:editing.revision,plan:{...plan,enabled:editing.enabled}})});
  operationId.current ??= crypto.randomUUID();
  return api('/api/recurring-plans',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({operationId:operationId.current,plan})});
}
function readSchedule(api:LedgerApi,today:string) {
  return Promise.all([api<{plans:RecurringPlan[];accountCurrencies?:{accountId:string;currency:string}[]}>('/api/recurring-plans'),api<{occurrences:PlanOccurrence[]}>(`/api/recurring-plans/occurrences?from=${offset(today,-30)}&to=${offset(today,30)}`)]);
}
function usePlanSchedule(api:LedgerApi,today:string) {
  const [plans,setPlans]=useState<RecurringPlan[]>([]),[occurrences,setOccurrences]=useState<PlanOccurrence[]>([]);
  const [accountCurrencies,setAccountCurrencies]=useState<{accountId:string;currency:string}[]>([]);
  const [error,setError]=useState<string|null>(null);
  const generation=useRef(0);
  const [reading,setReading]=useState(true);
  const revision=useRouteRevision(reading);
  const load=useCallback(async()=>{
    const request=++generation.current;
    const isCurrent=()=>generation.current===request;
    setReading(true);
    try{
      const [p,o]=await readSchedule(api,today);
      if(!isCurrent())return;
      setError(current => current === errors.load || current === errors.refresh ? null : current);
      setPlans(p.plans);setAccountCurrencies(p.accountCurrencies??[]);setOccurrences(o.occurrences);
    }catch(error){
      if(isCurrent())throw error;
    }finally{if(isCurrent())setReading(false);}
  },[api,today]);
  useEffect(()=>{
    void load().catch(()=>setError(errors.load));
    return()=>{generation.current++;};
  },[load,revision]);
  return {plans,occurrences,accountCurrencies,error,setError,load};
}

function usePlanFocus(locked:boolean) {
  const origin=useRef<HTMLElement|null>(null);
  useEffect(()=>{
    if (locked) return;
    origin.current?.focus();
    origin.current=null;
  },[locked]);
  return ()=>{ origin.current=document.activeElement as HTMLElement; };
}

function draftFor(plan:RecurringPlan|null,accounts:AccountOption[],today:string):Draft {
  return plan?editDraft(plan):emptyDraft(accounts,today);
}

type PlanEditorState={draft:Draft|null;editing:RecurringPlan|null;busy:boolean;persist:()=>Promise<void>;reset:()=>void};
function usePlanEditor({api,accounts,today}:{api:LedgerApi;accounts:AccountOption[];today:string}){
  const operationId=useRef<string|null>(null);
  const [draft,setDraft]=useState<Draft|null>(null),[editing,setEditing]=useState<RecurringPlan|null>(null),[busy,setBusy]=useState(false);
  function reset() {
    operationId.current=null;
    setDraft(null);
    setEditing(null);
  }
  function begin(plan:RecurringPlan|null) {
    operationId.current=null;
    setEditing(plan);
    setDraft(draftFor(plan,accounts,today));
  }
  async function persist() {
    if(!draft || busy)return;
    await persistDraft({api,draft,editing,operationId});
    reset();
  }
  return {draft,setDraft,editing,busy,setBusy,begin,reset,persist};
}

export function RecurringPlans({api,accounts,today}:{api:LedgerApi;accounts:AccountOption[];today:string}) {
  const { t } = useWebLanguage();
  const schedule=usePlanSchedule(api,today);
  const {plans,occurrences,accountCurrencies,error,setError,load}=schedule;
  const editor=usePlanEditor({api,accounts,today});
  const {draft,editing,busy,setBusy,reset}=editor;
  const locked=busy||!!draft;
  const rememberFocus=usePlanFocus(locked);
  function start(plan:RecurringPlan|null) {rememberFocus();setError(null);editor.begin(plan);}
  function finish() {reset();setError(null);}
  async function submit(event:FormEvent) {
    event.preventDefault();if(!draft || busy)return;setBusy(true);setError(null);
    try {await editor.persist();await load();}
    catch(e) {setError(e instanceof Error ? e.message : errors.save);}
    finally {setBusy(false);}
  }
  async function toggle(plan:RecurringPlan) {setBusy(true);setError(null);try {await api(`/api/recurring-plans/${plan.id}`,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({expectedRevision:plan.revision,plan:{...plan,enabled:!plan.enabled}})});await load();}catch{setError(errors.update);}finally{setBusy(false);}}
  return <section className="panel recurring-stream-panel" aria-labelledby="plans-title">
    <div className="section-heading recurring-plan-heading"><h2 id="plans-title">{t("Your recurring plans")}</h2><button className="quiet-button" disabled={busy} onClick={()=>void load().catch(()=>setError(errors.refresh))}>{t("Refresh plans")}</button><button type="button" className="outline-button" onClick={()=>start(null)} disabled={!accounts.length || locked}>{t("Add plan")}</button></div>
    {!draft && error?<p role="alert">{systemMessage(t, error)}</p>:null}
    {draft?<RecurringPlanForm onCancel={finish} draft={draft} setDraft={editor.setDraft} accounts={accounts} accountCurrencies={accountCurrencies} busy={busy} editing={editing} error={error} today={today} onSubmit={event=>void submit(event)}/>:null}
    <RecurringPlanRows plans={plans} occurrences={occurrences} today={today} busy={locked} onEdit={start} onToggle={plan=>void toggle(plan)}/>
  </section>;
}
