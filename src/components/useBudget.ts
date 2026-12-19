import type { MessageKey } from '../../shared/i18n';
import { useWebLanguage } from '../i18n/web-language';
import {useCallback,useEffect,useRef,useState} from 'react';
import {LedgerApiError,type LedgerApi} from '../domain/api';
import {useRouteRevision,useRouteSnapshot,type RouteSnapshot} from '../workspace-refresh';
import type {BudgetMode,BudgetSnapshot,BudgetViewData,TrackingViewData} from './BudgetTypes';

type BudgetError = Exclude<MessageKey, `${string}{${string}`>;

async function readBudget(api:LedgerApi,month:string) {
 const snapshot=await api<BudgetSnapshot>('/api/budget');
 const mode=snapshot.settings?.preferredMode??'envelope';
 const data=snapshot.settings?await api<BudgetViewData|TrackingViewData>(`/api/budget/view?month=${encodeURIComponent(month)}&mode=${mode}`):null;
 return {snapshot,data};
}
function useBudgetWrites(api:LedgerApi,load:()=>Promise<void>,revision:number,setErrorKey:(error:BudgetError|null)=>void) {
 const [busy,setBusy]=useState(false),operations=useRef(new Map<string,string>()),latestLoad=useRef(load);
 latestLoad.current=load;
 async function mutate(path:string,init:RequestInit) {
  setBusy(true);setErrorKey(null);
  try{await api(`/api/budget/${path}`,init);await latestLoad.current();}
  catch(cause){
   if(cause instanceof LedgerApiError && cause.status===409){
    await latestLoad.current();setErrorKey('The budget changed elsewhere. Your draft is kept. Review the refreshed values and preview again before saving.');
   }else setErrorKey('Could not save. Your draft is kept. Check your connection and details, then try again.');
   throw cause;
  }finally{setBusy(false);}
 }
 const save=(path:string,value:unknown)=>mutate(path,{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify(value)});
 async function guardedSave(path:string,value:Record<string,unknown>,expectedRevision=revision) {
  const payload={...value,expectedRevision},key=JSON.stringify({path,payload});
  const operationId=operations.current.get(key)??crypto.randomUUID();operations.current.set(key,operationId);
  await save(path,{...payload,operationId});operations.current.delete(key);
 }
 const changeMode=(mode:BudgetMode)=>guardedSave('mode',{mode});
 const preview=<T,>(path:string)=>api<T>(`/api/budget/${path}`);
 const remove=(id:string)=>mutate(`cash/${encodeURIComponent(id)}`,{method:'DELETE'}).catch(()=>undefined);
 return {busy,save,guardedSave,changeMode,preview,remove};
}
type BudgetRead=Awaited<ReturnType<typeof readBudget>>;
const lastBudget:RouteSnapshot<BudgetRead>=new WeakMap();
function budgetState(plan:BudgetRead|null,setupCurrency:string){
 const {snapshot,data}=plan??{snapshot:null,data:null};
 const currency=snapshot?.settings?.currency??setupCurrency;
 const revision=data?.settings.revision??snapshot?.settings?.revision??0;
 return {snapshot,data,currency,revision,mode:snapshot?.settings?.preferredMode??'envelope'};
}

export function useBudget(api:LedgerApi,initialMonth:string) {
 const { t } = useWebLanguage();
 const [month,setMonth]=useState(initialMonth),[setupCurrency,setCurrency]=useState('CAD');
 const [plan,publish]=useRouteSnapshot(lastBudget,api,month);
 const state=budgetState(plan,setupCurrency);
 const [errorKey,setErrorKey]=useState<BudgetError|null>(null),[loading,setLoading]=useState(true),sequence=useRef(0);
 const refresh=useRouteRevision(loading);
 const load=useCallback(async()=>{
  const current=++sequence.current;setLoading(true);
  try {
   const result=await readBudget(api,month);
   if(current!==sequence.current)return;
   publish(result);setErrorKey(null);
  }catch{if(current===sequence.current)setErrorKey('Could not load the budget. Check your connection and try again.');}
  finally{if(current===sequence.current)setLoading(false);}
 },[api,month,publish]);
 useEffect(()=>{void load();return ()=>{sequence.current++;};},[load,refresh]);
 const writes=useBudgetWrites(api,load,state.revision,setErrorKey);
 return {month,setMonth,setCurrency,...state,error:errorKey?t(errorKey):null,setErrorKey,loading,...writes};
}
