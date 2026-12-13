import { systemMessage } from '../../shared/i18n';
import { transactionKinds } from './TransactionTable';
import { useWebFormats } from '../i18n/web-formats';
import { useWebLanguage } from '../i18n/web-language';
import {CategoryPicker} from './CategoryPicker';
import { DateField } from './DateField';
import {ReceiptScan} from './ReceiptScan';
import {beginReceiptScan,markReceiptEdits,mergeReceiptScan,type ReceiptEditField,type ReceiptSuggestion} from '../domain/receipt';
import { useEffect, useId, useRef, useState, type Dispatch, type SetStateAction, type FormEvent, type ReactNode } from 'react';
import type { LedgerApi } from '../domain/api';
import { LedgerApiError, ledgerSession } from '../domain/api';

import { getCurrencyMeta, parseMoneyMinor } from '../domain/currencies';

type Account = {id:string;name:string;institution:string;currency:string;currencies?:string[]};
type Match = {manualId:string;bankId:string;accountId:string;manualDate:string;bankDate:string;manualMerchant:string;bankMerchant:string;amountMinor:number;currency:string;bankAmountMinor?:number;bankCurrency?:string;category:string;note:string|null;decision:'open'|'confirmed'|'dismissed'|'stale';revision:number};
const amountErrorText='Enter a positive amount with the correct decimal places for the currency.';
const matchStatus={open:'Needs review',confirmed:'Duplicate confirmed',dismissed:'Not a duplicate',stale:'Bank entry changed; both records count'} as const;

type Entry = {requestId:string;accountId:string;date:string;merchant:string;amount:string;currency:string;kind:string;direction:string;category:string;note:string};

export function parseAccountCurrencies(value: unknown, fallback: string): string[] {
  try {
    const parsed: unknown = typeof value === 'string' ? JSON.parse(value) : value;
    return Array.isArray(parsed) && parsed.length ? parsed.filter((code): code is string => typeof code === 'string' && !!getCurrencyMeta(code)) : [fallback];
  } catch { return [fallback]; }
}

function today() { const now = new Date(); return new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10); }
function newEntry(accounts:Account[]):Entry { return {requestId:crypto.randomUUID(),accountId:accounts[0]?.id??'',date:today(),merchant:'',amount:'',currency:accounts[0]?.currency??'',kind:'expense',direction:'out',category:'',note:''}; }
async function readMatches(api:LedgerApi) {
  const all:Match[]=[];let page:Match[];
  do {const data=await api<{matches:Match[]}>(`/api/transactions/manual-matches?offset=${all.length}`);if(!Array.isArray(data.matches))throw new Error('Invalid match response');page=data.matches;all.push(...page);} while(page.length===200);
  return all;
}

function accountName(accounts:Account[],id:string) { const account=accounts.find(item=>item.id===id); return account?`${account.institution} · ${account.name}`:null; }

function MatchList({accounts,matches,busy,onDecide}:{accounts:Account[];matches:Match[];busy:boolean;onDecide(match:Match,decision:'confirmed'|'dismissed'):void}) {
  const { formatDate, formatOriginalAmount } = useWebFormats();
  const { t } = useWebLanguage();
  if(!matches.length)return null;
  return <details className="manual-match-list">
    <summary>{t("Manual transaction matches")}</summary>
    <p>{t("Both entries count until you confirm a duplicate. The bank entry is kept in totals.")}</p>
    {matches.map(match=><div className="manual-match" key={`${match.manualId}:${match.bankId}`}>
      <strong>{t(matchStatus[match.decision])}</strong>
      <p>{accountName(accounts,match.accountId) ?? t('Account unavailable')} · {match.category}{match.note?` · ${match.note}`:''}</p>
      <dl className="manual-match-evidence">
        <div><dt>{t("Manual")}</dt><dd>{match.manualMerchant} <time dateTime={match.manualDate}>{formatDate(match.manualDate,{year:"numeric"})}</time></dd><dd className="record-amount"><bdi>{formatOriginalAmount(match.amountMinor,match.currency)}</bdi></dd></div>
        <div><dt>{t("Bank")}</dt><dd>{match.bankMerchant} <time dateTime={match.bankDate}>{formatDate(match.bankDate,{year:"numeric"})}</time></dd><dd className="record-amount"><bdi>{match.bankAmountMinor!==undefined && match.bankCurrency?formatOriginalAmount(match.bankAmountMinor,match.bankCurrency):t('Amount unavailable')}</bdi></dd></div>
      </dl>
      <div className="manual-actions">
        {match.decision!=='confirmed'&&match.decision!=='stale'?<button type="button" className="primary-button" disabled={busy} onClick={()=>onDecide(match,'confirmed')}>{t("Confirm duplicate")}</button>:null}
        {match.decision!=='dismissed'?<button type="button" className="outline-button" disabled={busy} onClick={()=>onDecide(match,'dismissed')}>{match.decision==='confirmed'?t("Undo confirmation"):t("Not a duplicate")}</button>:null}
      </div>
    </div>)}
  </details>;
}

function AmountField({entry,update,error}:{entry:Entry;update(name:keyof Entry,value:string):void;error:boolean}) {
  const { t } = useWebLanguage();
  const id=useId();
  return <label>{t("Amount")}<input autoFocus required inputMode="decimal" aria-invalid={error || undefined} aria-describedby={error ? id : undefined} value={entry.amount} onChange={event=>update('amount',event.target.value)}/>{error?<span id={id} className="manual-field-error" role="alert">{t(amountErrorText)}</span>:null}</label>;
}

function CurrencyField({selected,value,onChange}:{selected:Account|undefined;value:string;onChange(value:string):void}) {
  const { t } = useWebLanguage();
  const currencies=selected?.currencies?.length?selected.currencies:[selected?.currency??''];
  return <label>{t("Currency")}<select value={value} onChange={event=>onChange(event.target.value)}>{currencies.map(code=><option key={code}>{code}</option>)}</select></label>;
}

function EntryForm({api,accounts,entry,setEntry,busy,scanBusy,uncertain,message,onSubmit,onCancel,onCategoryCleanup,needsCurrencyConfirmation,onConfirmCurrency,children}:{api:LedgerApi;accounts:Account[];entry:Entry;setEntry:Dispatch<SetStateAction<Entry>>;busy:boolean;scanBusy:boolean;uncertain:boolean;message:string;onSubmit(event:FormEvent):Promise<void>;onCancel():void;onCategoryCleanup():void;needsCurrencyConfirmation:boolean;onConfirmCurrency():void;children:ReactNode}) {
  const { t } = useWebLanguage();
  const amountError=message===amountErrorText;
  const selected=accounts.find(account=>account.id===entry.accountId);
  const update=(name:keyof Entry,value:string)=>setEntry(current=>({...current,[name]:value}));
  return <form onSubmit={event=>{void onSubmit(event);}} className="manual-form"><fieldset disabled={busy||uncertain}><legend>{t("Transaction details")}</legend>
      <AmountField entry={entry} update={update} error={amountError}/>
      <CurrencyField selected={selected} value={entry.currency} onChange={value=>update('currency',value)}/>{needsCurrencyConfirmation?<label><input type="checkbox" checked={false} onChange={onConfirmCurrency}/> {t("I confirm the selected currency for this receipt.")}</label>:null}
      <label>{t("Description")}<input required maxLength={160} value={entry.merchant} onChange={event=>update('merchant',event.target.value)}/></label>
      <DateField label={t("Date")} required value={entry.date} onValueChange={value=>update('date',value)}/>
      <div className="manual-receipt-action">{children}</div>
      <label>{t("Account")}<select required value={entry.accountId} onChange={event=>{const account=accounts.find(item=>item.id===event.target.value);setEntry(current=>({...current,accountId:event.target.value,currency:account?.currency??''}));}}>{accounts.map(account=><option key={account.id} value={account.id}>{account.institution} · {account.name}</option>)}</select></label>
      <label>{t("Type")}<select value={entry.kind} onChange={event=>update('kind',event.target.value)}>{Object.entries(transactionKinds).map(([kind,label])=><option key={kind} value={kind}>{t(label)}</option>)}</select></label>
      {entry.kind==='transfer'?<label>{t("Direction")}<select value={entry.direction} onChange={event=>update('direction',event.target.value)}><option value="out">{t("Out of account")}</option><option value="in">{t("Into account")}</option></select></label>:null}
      <CategoryPicker api={api} value={entry.category} disabled={busy||uncertain} onChange={value=>update('category',value)} onCleanup={onCategoryCleanup}/>
      <label>{t("Note (optional)")}<input maxLength={1000} value={entry.note} onChange={event=>update('note',event.target.value)}/></label>
    </fieldset><div className="manual-actions"><button type="submit" className="primary-button" disabled={busy||scanBusy}>{busy?t("Saving…"):uncertain?t('Retry same entry'):t("Save transaction")}</button>{!uncertain?<button type="button" className="quiet-button" disabled={busy} onClick={onCancel}>{t("Cancel")}</button>:null}</div></form>;
}

type EntryActions = {entry:Entry;pendingKey:string|null;api:LedgerApi;onChanged:()=>Promise<void>;loadMatches:()=>Promise<void>;setBusy:Dispatch<SetStateAction<boolean>>;setMessage:Dispatch<SetStateAction<string>>;setOpen:Dispatch<SetStateAction<boolean>>;setUncertain:Dispatch<SetStateAction<boolean>>};
function validEntryAmount(entry:Entry) {
  try { return parseMoneyMinor(entry.amount.trim(),entry.currency)>0; }
  catch { return false; }
}
function saveRejected(error:unknown): error is LedgerApiError {
  return error instanceof LedgerApiError && error.status>=400 && error.status<500 && error.code!=='session_changed';
}
function storePendingEntry(pendingKey:string|null,entry:Entry) {
  if(pendingKey)sessionStorage.setItem(pendingKey,JSON.stringify(entry));
}
function clearPendingEntry(pendingKey:string|null) {
  if(pendingKey)sessionStorage.removeItem(pendingKey);
}
function refreshAfterCategoryCleanup(onChanged:()=>Promise<void>,setMessage:Dispatch<SetStateAction<string>>) {
  void onChanged().catch(()=>setMessage('Category updated, but Activity could not be refreshed. Refresh before editing an affected transaction.'));
}
async function submitEntry(event:FormEvent,{entry,pendingKey,api,onChanged,loadMatches,setBusy,setMessage,setOpen,setUncertain}:EntryActions) {
    event.preventDefault();
    if(!validEntryAmount(entry)){setMessage(amountErrorText);return;}
    setBusy(true);setMessage('');
    try {
      storePendingEntry(pendingKey,entry);
      await api('/api/transactions',{method:'POST',body:JSON.stringify({...entry,note:entry.note.trim()||null})});
      clearPendingEntry(pendingKey);
      setOpen(false);setUncertain(false);setMessage('Transaction saved.');
      await Promise.all([onChanged(),loadMatches()]).catch(()=>setMessage('Transaction saved, but refresh failed. Refresh to see the latest activity.'));
    } catch(error) {
      const rejected=saveRejected(error);
      if(rejected)clearPendingEntry(pendingKey);
      setUncertain(!rejected);setMessage(rejected ? error.message : 'Save status is unknown. Retry this same entry to check safely.');
    } finally {setBusy(false);}
}
async function decideMatch(match:Match,decision:'confirmed'|'dismissed',{api,onChanged,loadMatches,setBusy,setMessage}:EntryActions) {
    setBusy(true);setMessage('');try {
      await api('/api/transactions/manual-matches',{method:'POST',body:JSON.stringify({manualId:match.manualId,bankId:match.bankId,decision,expectedRevision:match.revision})});
      await Promise.all([onChanged(),loadMatches()]);setMessage(decision==='confirmed'?'Duplicate confirmed.':'Match dismissed.');
    } catch {setMessage('Could not update the match. Refresh and try again.');await loadMatches();} finally {setBusy(false);}
}

function restorePendingEntry(pendingKey:string|null,{setEntry,setOpen,setUncertain,setMessage}:{setEntry:Dispatch<SetStateAction<Entry>>;setOpen:Dispatch<SetStateAction<boolean>>;setUncertain:Dispatch<SetStateAction<boolean>>;setMessage:Dispatch<SetStateAction<string>>}) {
  if(!pendingKey)return;
  try{const saved=sessionStorage.getItem(pendingKey);if(saved){setEntry(JSON.parse(saved) as Entry);setOpen(true);setUncertain(true);setMessage('A previous save is unresolved. Retry this same entry to check safely.');}}catch{setMessage('Could not restore the previous manual entry.');}
}

function currencyNeedsConfirmation(confirmed:string|null|undefined,currency:string) {return confirmed!==undefined && confirmed!==currency;}
function submitReceiptEntry(event:FormEvent,actions:EntryActions,scanBusy:boolean,confirmedCurrency:string|null|undefined) {
  if(scanBusy){event.preventDefault();return Promise.resolve();}
  if(confirmedCurrency!==undefined && confirmedCurrency!==actions.entry.currency){event.preventDefault();actions.setMessage('Confirm the receipt currency before saving.');return Promise.resolve();}
  return submitEntry(event,actions);
}

function trackEntryEdit(current:Entry,update:SetStateAction<Entry>,edits:Set<ReceiptEditField>) {
  const next=typeof update==='function'?update(current):update;
  markReceiptEdits(current,next,edits);
  return next;
}
function mergeEntryScan(current:Entry,suggestion:ReceiptSuggestion,edits:Set<ReceiptEditField>,options:{accounts:Account[];clearMissingDate:boolean;clearMissingAmount:boolean}) {
  const account=options.accounts.find(item=>item.id===current.accountId);
  const allowed=account?.currencies?.length?account.currencies:[account?.currency??''];
  return mergeReceiptScan(current,suggestion,edits,{allowed,clearMissingDate:options.clearMissingDate,clearMissingAmount:options.clearMissingAmount});
}
function ManualMessage({message}:{message:string}) {const { t } = useWebLanguage();return message && message!==amountErrorText?<p role="status">{systemMessage(t,message)}</p>:null;}
export function ManualTransactions({accounts,api,onChanged,toolbar,children}:{accounts:Account[];api:LedgerApi;onChanged:()=>Promise<void>;toolbar?:ReactNode;children?:ReactNode}) {
  const { t } = useWebLanguage();
  const [entry,setEntry]=useState(()=>newEntry(accounts));
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false);
  const [message,setMessage]=useState('');
  const [scanBusy,setScanBusy]=useState(false);
  const [confirmedCurrency,setConfirmedCurrency]=useState<string|null|undefined>(undefined);
  const scanEdits=useRef(new Set<ReceiptEditField>());
  const [matches,setMatches]=useState<Match[]>([]);
  const addButton=useRef<HTMLButtonElement>(null),wasOpen=useRef(false);
  useEffect(()=>{if(!open && wasOpen.current)addButton.current?.focus();wasOpen.current=open;},[open]);
  const ledgerId=ledgerSession.snapshot().identity?.ledgerId;
  const pendingKey=ledgerId?`manual-pending:${ledgerId}`:null;
  const loadMatches=async()=>{try {setMatches(await readMatches(api));}catch {setMessage('Could not load possible duplicates.');}};
  useEffect(()=>{void loadMatches();},[]);
  useEffect(()=>{restorePendingEntry(pendingKey,{setEntry,setOpen,setUncertain,setMessage});},[pendingKey]);
  const start=()=>{scanEdits.current.clear();setEntry(newEntry(accounts));setMessage('');setUncertain(false);setConfirmedCurrency(undefined);setOpen(true);};
  const actions={entry,pendingKey,api,onChanged,loadMatches,setBusy,setMessage,setOpen,setUncertain};
  const submit=(event:FormEvent)=>submitReceiptEntry(event,actions,scanBusy,confirmedCurrency);
  const editEntry:Dispatch<SetStateAction<Entry>>=update=>setEntry(current=>trackEntryEdit(current,update,scanEdits.current));
  const receipt=(suggestion:ReceiptSuggestion,clearMissingDate=true,clearMissingAmount=true)=>{
    setEntry(current=>mergeEntryScan(current,suggestion,scanEdits.current,{accounts,clearMissingDate,clearMissingAmount}));setConfirmedCurrency(null);
  };
  const decide=(match:Match,decision:'confirmed'|'dismissed')=>decideMatch(match,decision,actions);
  const cleanup=()=>refreshAfterCategoryCleanup(onChanged,setMessage);
  const section = toolbar
    ? {className:'transaction-entry','aria-label':t('Transaction records')}
    : {className:'panel manual-transactions','aria-label':t('Manual transactions')};
  return <section {...section}>
    <div className="section-heading">{toolbar ?? <div><h2>{t("Manual transactions")}</h2><p>{t("Add one transaction or review possible duplicates.")}</p></div>}{!open?<button ref={addButton} type="button" className="outline-button" disabled={!accounts.length} onClick={start}>{t("Add transaction")}</button>:null}</div>
    {!accounts.length?<p>{t("Add an account before recording a transaction.")}</p>:null}
    <ManualMessage message={message}/>
    {open?<EntryForm api={api} accounts={accounts} entry={entry} setEntry={editEntry} busy={busy} scanBusy={scanBusy} uncertain={uncertain} message={message} onSubmit={submit} onCancel={()=>setOpen(false)} onCategoryCleanup={cleanup} needsCurrencyConfirmation={currencyNeedsConfirmation(confirmedCurrency,entry.currency)} onConfirmCurrency={()=>setConfirmedCurrency(entry.currency)}>
      <ReceiptScan api={api} disabled={busy||uncertain} onBusy={setScanBusy} onBegin={()=>beginReceiptScan(scanEdits.current)} onResult={receipt}/>
    </EntryForm>:null}
    <MatchList accounts={accounts} matches={matches} busy={busy} onDecide={(match,decision)=>{void decide(match,decision);}}/>
    {children}
  </section>;
}
