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
function offset(date:string, days:number) { const value=new Date(`${date}T12:00:00Z`); value.setUTCDate(value.getUTCDate()+days); return value.toISOString().slice(0,10); }
function emptyDraft(accounts:AccountOption[],today:string):Draft { return {accountId:accounts[0]?.id ?? '', currency:accounts[0]?.currency ?? 'CAD', merchant:'',direction:'expense',amount:'',frequency:'monthly',startDate:today,endDate:''}; }
function editDraft(plan:RecurringPlan):Draft { const digits=getCurrencyMeta(plan.currency)?.minorUnitDigits ?? 2, minor=BigInt(plan.amountMinor), scale=10n**BigInt(digits); const amount=digits ? `${minor/scale}.${(minor%scale).toString().padStart(digits,'0')}` : minor.toString(); return { ...plan, amount, endDate:plan.endDate ?? '' }; }
function planBody(draft:Draft) {
  return {accountId:draft.accountId,currency:draft.currency,merchant:draft.merchant,direction:draft.direction,amountMinor:parseMoneyMinor(draft.amount,draft.currency),frequency:draft.frequency,startDate:draft.startDate,endDate:draft.endDate || null};
}
async function persistDraft({api,draft,editing,operationId}:{api:LedgerApi;draft:Draft;editing:RecurringPlan|null;operationId:{current:string|null}}) {
  const plan=planBody(draft);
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

type PlanEditorArgs={api:LedgerApi;accounts:AccountOption[];today:string;load:()=>Promise<void>;setError:(message:string|null)=>void};
function usePlanEditor({api,accounts,today,load,setError}:PlanEditorArgs){
  const operationId=useRef<string|null>(null);
  const [draft,setDraft]=useState<Draft|null>(null),[editing,setEditing]=useState<RecurringPlan|null>(null),[busy,setBusy]=useState(false);
  function begin(plan:RecurringPlan|null) {
    operationId.current=null;
    setEditing(plan);
    setDraft(draftFor(plan,accounts,today));
  }
  function finish() {
    operationId.current=null;
    setDraft(null);
    setEditing(null);
    setError(null);
  }
  async function submit(event:FormEvent) {
    event.preventDefault();if(!draft || busy)return;setBusy(true);setError(null);
    try {await persistDraft({api,draft,editing,operationId});finish();await load();}
    catch(e) {setError(e instanceof Error ? e.message : errors.save);}
    finally {setBusy(false);}
  }
  async function toggle(plan:RecurringPlan) {
    setBusy(true);setError(null);
    try {await api(`/api/recurring-plans/${plan.id}`,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({expectedRevision:plan.revision,plan:{...plan,enabled:!plan.enabled}})});await load();}
    catch {setError(errors.update);}
    finally {setBusy(false);}
  }
  return {draft,setDraft,editing,busy,busyNow:busy,begin,finish,submit,toggle};
}

type PlansViewArgs={schedule:ReturnType<typeof usePlanSchedule>;editor:ReturnType<typeof usePlanEditor>};
function PlansError({schedule,editor}:Pick<PlansViewArgs,'schedule'|'editor'>){
  const {t}=useWebLanguage();
  if(editor.draft || !schedule.error) return null;
  return <p role="alert">{systemMessage(t, schedule.error)}</p>;
}
function PlanFormSheet({schedule,editor,accounts,today}:{schedule:PlansViewArgs['schedule'];editor:PlansViewArgs['editor'];accounts:AccountOption[];today:string}){
  if(!editor.draft) return null;
  return <RecurringPlanForm onCancel={editor.finish} draft={editor.draft} setDraft={editor.setDraft} accounts={accounts} accountCurrencies={schedule.accountCurrencies}
    busy={editor.busy} editing={editor.editing} error={schedule.error} today={today} onSubmit={event=>void editor.submit(event)}/>;
}

export function RecurringPlans({api,accounts,today}:{api:LedgerApi;accounts:AccountOption[];today:string}) {
  const { t } = useWebLanguage();
  const schedule=usePlanSchedule(api,today);
  const editor=usePlanEditor({api,accounts,today,load:schedule.load,setError:schedule.setError});
  const locked=editor.busy||!!editor.draft;
  const rememberFocus=usePlanFocus(locked);
  const start=(plan:RecurringPlan|null)=>{rememberFocus();schedule.setError(null);editor.begin(plan);};
  const canAdd=accounts.length>0&&!locked;
  return <section className="panel recurring-stream-panel" aria-labelledby="plans-title">
    <div className="section-heading recurring-plan-heading"><h2 id="plans-title">{t("Your recurring plans")}</h2><button className="quiet-button" disabled={editor.busy} onClick={()=>void schedule.load().catch(()=>schedule.setError(errors.refresh))}>{t("Refresh plans")}</button><button type="button" className="outline-button" onClick={()=>start(null)} disabled={!canAdd}>{t("Add plan")}</button></div>
    <PlansError schedule={schedule} editor={editor}/>
    <PlanFormSheet schedule={schedule} editor={editor} accounts={accounts} today={today}/>
    <RecurringPlanRows plans={schedule.plans} occurrences={schedule.occurrences} today={today} busy={locked} onEdit={start} onToggle={plan=>void editor.toggle(plan)}/>
  </section>;
}
