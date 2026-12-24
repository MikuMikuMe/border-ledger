import { useWebFormats } from '../i18n/web-formats';
import { useWebLanguage } from '../i18n/web-language';
import {useRef,useState} from 'react';
import { DateField } from './DateField';
import {useBudget} from './useBudget';
import {BudgetPlan,type BudgetScopeProps} from './BudgetProgress';
import {budgetReturn} from '../../shared/budget-pulse';
import type {LedgerApi} from '../domain/api';
import {getCurrencyMeta,parseMoneyMinor,supportedCurrencyCodes} from '../domain/currencies';
import type {BudgetCategorySummary} from '../domain/budget-summary';

import type {Account,BudgetSnapshot,BudgetViewData} from './BudgetTypes';

import {TrackingBudget} from './TrackingBudget';
import {BudgetCategoryRow} from './BudgetCategoryRow';
import {BudgetTransactions} from './BudgetTransactions';
export type {BudgetSnapshot,BudgetViewData} from './BudgetTypes';

function CurrencySelect({value,onChange,label}:{value:string;onChange(value:string):void;label:string}) {
  return <label>{label}<select value={value} onChange={e=>onChange(e.target.value)}>{supportedCurrencyCodes.map(code=><option key={code} value={code}>{code}</option>)}</select></label>;
}
function CategoryEditor({busy,onSave}:{busy:boolean;onSave(category:string,amount:string):void}) {
  const { t } = useWebLanguage();
  const [category,setCategory]=useState(''),[amount,setAmount]=useState('');
  return <form className="budget-form" onSubmit={e=>{e.preventDefault();onSave(category,amount);}}><h3>{t("Add a category assignment")}</h3><label>{t("Category")}<input value={category} maxLength={120} onChange={e=>setCategory(e.target.value)}/></label><label>{t("Amount")}<input value={amount} inputMode="decimal" onChange={e=>setAmount(e.target.value)}/></label><button disabled={busy}>{t("Assign money")}</button></form>;
}
function TransferEditor({categories,busy,onTransfer}:{categories:BudgetCategorySummary[];busy:boolean;onTransfer(from:string,to:string,amount:string):void}) {
  const { t } = useWebLanguage();
  const [from,setFrom]=useState(''),[to,setTo]=useState(''),[amount,setAmount]=useState('');
  return <form className="budget-form" onSubmit={e=>{e.preventDefault();onTransfer(from,to,amount);}}><h3>{t("Move money")}</h3><label>{t("From")}<select value={from} onChange={e=>setFrom(e.target.value)}><option value="">{t("Choose category")}</option>{categories.map(x=><option key={x.category}>{x.category}</option>)}</select></label><label>{t("To")}<select value={to} onChange={e=>setTo(e.target.value)}><option value="">{t("Choose category")}</option>{categories.map(x=><option key={x.category}>{x.category}</option>)}</select></label><label>{t("Amount")}<input value={amount} inputMode="decimal" onChange={e=>setAmount(e.target.value)}/></label><button disabled={busy}>{t("Move money")}</button></form>;
}
function CashEditor({accounts,busy,onSave}:{accounts:Account[];busy:boolean;onSave(value:{name:string;currency:string;amount:string;accountId:string}):void}) {
  const { t } = useWebLanguage();
  const [name,setName]=useState(''),[currency,setCurrency]=useState('CAD'),[amount,setAmount]=useState(''),[accountId,setAccount]=useState('');
  return <form className="budget-form" onSubmit={e=>{e.preventDefault();onSave({name,currency,amount,accountId});}}><label>{t("Account")}<select value={accountId} onChange={e=>{setAccount(e.target.value);const account=accounts.find(a=>a.id===e.target.value);if(account){setCurrency(account.currency);setName(account.name);}}}><option value="">{t("Cash or an unlinked account")}</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label><label>{t("Name")}<input value={name} maxLength={120} onChange={e=>setName(e.target.value)}/></label><CurrencySelect label={t("Currency")} value={currency} onChange={setCurrency}/><label>{t("Balance")}<input value={amount} inputMode="decimal" onChange={e=>setAmount(e.target.value)}/></label><button disabled={busy}>{t("Save balance")}</button></form>;
}
function BudgetDetails({data,snapshot,accounts,busy,save,remove,onInvalid,state}:{data:BudgetViewData;snapshot:BudgetSnapshot;accounts:Account[];busy:boolean;save(path:string,value:unknown):Promise<void>;remove(id:string):Promise<void>;onInvalid():void;state:ReturnType<typeof useBudget>}) {
  const currency=data.settings.currency,transferId=useRef<string|null>(null),cashId=useRef<string|null>(null);
  const amount=(value:string)=>parseMoneyMinor(value.trim(),currency);
  const run=async(path:string,build:()=>unknown,onSuccess?:()=>void)=>{let value:unknown;try{value=build();}catch{onInvalid();return;}try{await save(path,value);onSuccess?.();}catch{/* The hook keeps the save error and the draft. */}};
  const assign=(category:string,value:string)=>void run('allocations',()=>({month:data.summary.month,category:category.trim(),assignedMinor:amount(value)}));
  const target=(category:string,value:string)=>void run('targets',()=>({category:category.trim(),targetMinor:amount(value)}));
  const transfer=(from:string,to:string,value:string)=>{transferId.current??=crypto.randomUUID();void run('transfers',()=>({id:transferId.current,month:data.summary.month,from,to,amountMinor:amount(value)}),()=>{transferId.current=null;});};
  const cash=(value:{name:string;currency:string;amount:string;accountId:string})=>{cashId.current??=crypto.randomUUID();const existing=snapshot.cash.find(item=>item.accountId && item.accountId===value.accountId);void run('cash',()=>({id:existing?.id??cashId.current,name:value.name.trim(),currency:value.currency,amountMinor:parseMoneyMinor(value.amount.trim(),value.currency),...(value.accountId?{accountId:value.accountId}:{})}),()=>{cashId.current=null;});};
  return <BudgetDetailsContent data={data} state={state} accounts={accounts} busy={busy} remove={remove} assign={assign} target={target} transfer={transfer} cash={cash}/>;
}
function BudgetDetailsContent({data,accounts,busy,remove,assign,target,transfer,cash,state}:{data:BudgetViewData;state:ReturnType<typeof useBudget>;accounts:Account[];busy:boolean;remove(id:string):Promise<void>;assign(category:string,value:string):void;target(category:string,value:string):void;transfer(from:string,to:string,value:string):void;cash(value:{name:string;currency:string;amount:string;accountId:string}):void}) {
  const { money, formatTimestamp } = useWebFormats();
  const { t } = useWebLanguage();
  const currency=data.settings.currency;
  const hasMissingCategoryRates=data.summary.categories.some(row=>row.missingTransactionIds.length>0);
  const {cashMinor,unassignedMinor,futureReservedMinor:reservedMinor=null}=data.summary;
  const heldByCategories=cashMinor===null||unassignedMinor===null||reservedMinor===null?null:Number(BigInt(cashMinor)-BigInt(unassignedMinor)-BigInt(reservedMinor));
  return <>
    <table className="budget-totals-table budget-funding-summary" aria-label={t("Budget totals")}><tbody>
      <tr><th scope="row">{t("Available to assign")}</th><td><strong>{money(data.summary.unassignedMinor,currency)}</strong>{data.summary.month!==data.currentMonth&&<><br/><small>{t("Current month only")}</small></>}{heldByCategories!==null&&Number.isSafeInteger(heldByCategories)&&<><br/><small>{t("Held in categories {amount}",{amount:money(heldByCategories,currency)})}</small></>}{reservedMinor!==null&&reservedMinor>0&&<><br/><small>{t("Reserved for future months: {amount}",{amount:money(reservedMinor,currency)})}</small></>}</td></tr>
      <tr><th scope="row">{t("Current cash")}</th><td><strong>{money(data.summary.cashMinor,currency)}</strong><br/><small>{data.summary.cashMinor===null?t('Balance missing or stale'):t('As of {date}', { date: formatTimestamp(data.asOf) })}</small></td></tr>
    </tbody></table>
    <section className="budget-section">
      <h2>{t("Categories")}</h2>
      <div className="budget-ledger-heading" aria-hidden="true"><span>{t("Category")}</span><span>{t("Assigned")}</span><span>{t("Activity")}</span><span>{t("Available")}</span></div>
      {data.summary.categories.length?data.summary.categories.map(row=><BudgetCategoryRow key={row.category} row={row} data={data} state={state} currency={currency} onAllocate={assign} onTarget={target} busy={busy}/>):<p>{t("No categories yet. Add an assignment to get started.")}</p>}
      {hasMissingCategoryRates&&<p id="budget-category-fx">{t("Category amounts can be unavailable when a dated exchange rate is missing.")}</p>}
      <details className="budget-add"><summary>{t("Assign or move money")}</summary><CategoryEditor busy={busy} onSave={assign}/>
        {data.summary.categories.length>1?<TransferEditor categories={data.summary.categories} busy={busy} onTransfer={transfer}/>:null}
      </details>
    </section>
    <BudgetTransactions activity={data.activity} currency={currency}/>
    <section className="budget-section"><h2>{t("Funding balances")}</h2><p>{t("Custom account balances replace the linked balance for that account. Unavailable or stale balances make the total unavailable.")}</p>{data.balances.map(item=><div className="budget-balance" key={`${item.source}:${item.id}`}><div><strong>{item.name}</strong><p>{item.source==='excluded'?t("Account is no longer eligible for funding"):item.source==='unavailable'?t("Balance unavailable or stale"):item.source==='manual'?t("Custom balance"):t("Lunch Flow balance")}{item.observedAt?` · ${formatTimestamp(item.observedAt)}`:''}</p>{item.sourceMinor!==null && item.sourceCurrency!==currency?<p>{t("Original")} {money(item.sourceMinor,item.sourceCurrency)} {t("· Approx. rate")} {item.rate??t('unavailable')} · {t("Rate date")} {item.rateDate??t('unavailable')}</p>:null}</div><strong>{money(item.amountMinor,currency)}</strong>{(item.source==='manual'||item.source==='excluded')?<button type="button" disabled={busy} onClick={()=>void remove(item.id)}>{t("Remove")}</button>:null}</div>)}<details className="budget-rules"><summary>{t("Add a custom balance")}</summary><CashEditor accounts={accounts} busy={busy} onSave={cash}/></details></section>
  </>;
}
function BudgetSetup({state}:{state:ReturnType<typeof useBudget>}) {
  const { t } = useWebLanguage();
 return <form className="budget-form" onSubmit={event=>{event.preventDefault();void state.save('settings',{currency:state.currency,startMonth:state.month}).catch(()=>undefined);}}><h2>{t("Choose your budget currency")}</h2><p>{t("Transactions retain their original currency and use their dated exchange rates.")}</p><CurrencySelect label={t("Budget currency")} value={state.currency} onChange={state.setCurrency}/><button disabled={state.busy || !getCurrencyMeta(state.currency)}>{t("Create budget")}</button></form>;
}
function BudgetBody({state,accounts}:{state:ReturnType<typeof useBudget>;accounts:Account[]}) {
  if(!state.snapshot)return null;
  if(!state.snapshot.settings)return <BudgetSetup state={state}/>;
  if(!state.data || state.data.summary.month!==state.month)return null;
  if(state.data.mode==='tracking')return <TrackingBudget key={state.month+'tracking'} data={state.data} state={state}/>;
  return <BudgetDetails key={state.month+'envelope'} state={state} data={state.data} snapshot={state.snapshot} accounts={accounts} busy={state.busy} save={state.save} remove={state.remove} onInvalid={()=>state.setErrorKey('Check the amount and details, then try again.')}/>;
}
function BudgetToolbar({state}:{state:ReturnType<typeof useBudget>}) {
  const { t } = useWebLanguage();
  if(!state.snapshot?.settings)return null;
  const switchMode=(mode:'envelope'|'tracking')=>{
    if(mode!==state.mode)void state.changeMode(mode).catch(()=>undefined);
  };
  return <div className="budget-toolbar">
    <div className="budget-mode" role="group" aria-label={t("Budget mode")}>
      {(['envelope','tracking'] as const).map(mode=><button key={mode} type="button" aria-pressed={state.mode===mode} disabled={state.busy||state.loading} onClick={()=>switchMode(mode)}>{mode==='envelope'?t("Envelope"):t("Tracking")}</button>)}
    </div>
    <p>{t("Budget currency")} <strong>{state.currency}</strong> · {state.mode==='tracking'?t('Forecasts only'):t('Actual cash funding')}</p>
  </div>;
}

function BudgetStatus({state}:{state:ReturnType<typeof useBudget>}) {
  const { t } = useWebLanguage();
  // A reload with data already on screen shows no loading line; a failed reload reports in place above it.
  const reloading=state.loading&&state.data!==null;
  return <>
    {state.error?<p role="alert" className="budget-error">{state.error}</p>:null}
    {state.busy?<p role="status">{t("Saving budget…")}</p>:state.loading&&!reloading?<p role="status">{t("Loading budget…")}</p>:null}
  </>;
}

type BudgetPageProps=BudgetScopeProps&{api:LedgerApi;initialMonth:string;accounts:Account[]};
export function BudgetView({api,initialMonth,accounts,...scope}:BudgetPageProps) {
  const { t } = useWebLanguage();
  const state=useBudget(api,budgetReturn(scope.entry,scope.home)?.month??initialMonth);
  const body=<BudgetBody state={state} accounts={accounts}/>;
  return <div className="budget-page budget-pulse"><header className="page-intro"><h1>{t("Budget")}</h1><DateField label={t("Budget month")} type="month" disabled={state.busy} value={state.month} onValueChange={state.setMonth}/></header>
    <BudgetToolbar state={state}/>
    <BudgetStatus state={state}/>
    {state.data?.summary.month===state.month?<BudgetPlan api={api} view={state.data} {...scope}>{body}</BudgetPlan>:body}
  </div>;
}
