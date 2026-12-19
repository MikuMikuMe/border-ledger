import {PurchaseDescription} from './PurchaseDescription';
import {duplicateReview,type Purchase} from '../../shared/purchase-description';
import {purchaseCopy} from '../../shared/i18n/purchase';
import {createPortal} from 'react-dom';
import {ChevronDown,Plus} from 'lucide-react';
import {draftCopy,merchantMatches,merchantCategory,newManualDraft,type EntryHistory,type PostingChoice} from '../../shared/manual-draft';
import './manual-entry.css';
import { systemMessage, type MessageKey } from '../../shared/i18n';
import { transactionKinds } from './TransactionTable';
import { useWebFormats } from '../i18n/web-formats';
import { useWebLanguage } from '../i18n/web-language';
import {amountPreview} from '../../shared/icon-chooser';
import {useCategoryPicker} from './useCategoryPicker';
import {DraftCategory} from './DraftCategory';
import {CategoryPicker} from './CategoryPicker';
import { DateField } from './DateField';
import {ReceiptScan} from './ReceiptScan';
import {markReceiptEdits,mergeReceiptScan,type ReceiptEditField,type ReceiptSuggestion} from '../domain/receipt';
import { useEffect, useId, useRef, useState, type Dispatch, type SetStateAction, type FormEvent, type ReactNode } from 'react';
import type { LedgerApi } from '../domain/api';
import { LedgerApiError, ledgerSession } from '../domain/api';

import { getCurrencyMeta, parseMoneyMinor } from '../domain/currencies';

type Account = {id:string;name:string;institution:string;currency:string;currencies?:string[]};
type Match = {manualId:string;bankId:string;accountId:string;manualDate:string;bankDate:string;manualMerchant:string;bankMerchant:string;amountMinor:number;currency:string;bankAmountMinor?:number;bankCurrency?:string;category:string;note:string|null;decision:'open'|'confirmed'|'dismissed'|'stale';revision:number};
const accountUnavailable='Account unavailable' satisfies MessageKey;
const amountErrorText='Enter a positive amount with the correct decimal places for the currency.';
const matchStatus={open:'Needs review',confirmed:'Duplicate confirmed',dismissed:'Not a duplicate',stale:'Bank entry changed; both records count'} as const;

type Entry = {requestId:string;accountId:string;date:string;merchant:string;amount:string;currency:string;kind:string;direction:string;category:string;note:string};

export function parseAccountCurrencies(value: unknown, fallback: string): string[] {
  try {
    const parsed: unknown = typeof value === 'string' ? JSON.parse(value) : value;
    return Array.isArray(parsed) && parsed.length ? parsed.filter((code): code is string => typeof code === 'string' && !!getCurrencyMeta(code)) : [fallback];
  } catch { return [fallback]; }
}

function newEntry(accounts:Account[],last?:PostingChoice,timeZone?:string):Entry {
  return {requestId:crypto.randomUUID(),...newManualDraft(accounts,last,timeZone)};
}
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
  const id=useId(),input=useRef<HTMLInputElement>(null);
  useEffect(()=>{if(error)input.current?.focus();},[error]);
  const scale=getCurrencyMeta(entry.currency)?.minorUnitDigits;
  return <label className="draft-amount">{t("Amount")}<input autoFocus ref={input} placeholder={Number(0).toFixed(scale)} required inputMode="decimal" aria-invalid={error || undefined} aria-describedby={error ? id : undefined} value={entry.amount} onChange={event=>update('amount',event.target.value)}/>{error?<span id={id} className="manual-field-error" role="alert">{t(amountErrorText)}</span>:null}</label>;
}

function CurrencyField({selected,value,onChange}:{selected:Account|undefined;value:string;onChange(value:string):void}) {
  const { t } = useWebLanguage();
  const currencies=new Set([value,...(selected?.currencies??[]),selected?.currency].filter(Boolean));
  return <label>{t("Currency")}<select value={value} onChange={event=>onChange(event.target.value)}>{[...currencies].map(code=><option key={code}>{code}</option>)}</select></label>;
}

type FieldProps={entry:Entry;update(name:keyof Entry,value:string):void};

function MerchantField({entry,update,history=[]}:FieldProps&{history?:EntryHistory[]}){
  const {t}=useWebLanguage();
  const names=merchantMatches(history,entry.merchant);
  return <div>
    <label>{t("Description")}<input required maxLength={160} value={entry.merchant} onChange={event=>update('merchant',event.target.value)}/></label>
    {names.map(name=><button type="button" key={name} className="text-button" onClick={()=>update('merchant',name)}>{name}</button>)}
  </div>;
}

function EntryDetails({entry,update,editing}:FieldProps&{editing:boolean}){
  const {t}=useWebLanguage();
  const kind=transactionKinds[entry.kind as keyof typeof transactionKinds];
  return <details className="draft-details" open={editing||!entry.date||undefined}>
    <summary>{t('Transaction details')} <span>{entry.date} · {t(kind)}</span></summary>
    <div>
      <DateField label={t("Date")} required value={entry.date} onValueChange={value=>update('date',value)}/>
      <label>{t("Type")}<select value={entry.kind} onChange={event=>update('kind',event.target.value)}>{Object.entries(transactionKinds).map(([kind,label])=><option key={kind} value={kind}>{t(label)}</option>)}</select></label>
      {entry.kind==='transfer'?<label>{t("Direction")}<select value={entry.direction} onChange={event=>update('direction',event.target.value)}><option value="out">{t("Out of account")}</option><option value="in">{t("Into account")}</option></select></label>:null}
      <label>{t("Note (optional)")}<input maxLength={1000} value={entry.note} onChange={event=>update('note',event.target.value)}/></label>
    </div>
  </details>;
}

function AccountField({accounts,selected,setEntry}:{accounts:Account[];selected?:Account;setEntry:Dispatch<SetStateAction<Entry>>}){
  const {t}=useWebLanguage();
  const selectAccount=(id:string)=>{
    const account=accounts.find(item=>item.id===id);
    if(account)setEntry(current=>({...current,accountId:id,currency:account.currencies?.includes(current.currency)?current.currency:account.currency}));
  };
  return <label>{t("Account")}<span className="posting-account">
    <span aria-hidden="true">{accountName(accounts,selected?.id??'')??t('Account unavailable')}<ChevronDown size={20}/></span>
    <select aria-label={t('Account')} required value={selected?.id??''} onChange={event=>selectAccount(event.target.value)}>
        {!selected&&<option value="">{t('Account unavailable')}</option>}
        {accounts.map(account=><option key={account.id} value={account.id}>{account.institution} · {account.name}</option>)}
    </select>
  </span></label>;
}

type Description=ReturnType<typeof useDescription>;
type CategoryFields=FieldProps&HistoryProps&{api:LedgerApi;disabled:boolean;onCleanup():void;description:Description;account:string};

function AddCategory({entry,api,update,history=[],disabled,description,timeZone,account}:CategoryFields){
  const picker=useCategoryPicker(api,entry.category,name=>update('category',name));
  const owner=ledgerSession.snapshot().identity;
  return <>
    {description.open&&<PurchaseDescription key={JSON.stringify([owner?.userId,owner?.ledgerId,timeZone])}
      {...{api,owner,timeZone,history,account}} accountId={entry.accountId} currentCategory={entry.category}
      categories={picker.snapshot?.categories??[]} onUse={description.use} onClose={description.close}/>}
    <DraftCategory {...{api,picker,disabled}} value={entry.category} merchant={entry.merchant} amountLabel={amountPreview(entry)}
      suggested={merchantCategory(history,entry.merchant)}/>
  </>;
}

function EntryCategory(props:CategoryFields){
  const {entry,api,disabled,onCleanup,update}=props;
  if(props.history)return <AddCategory {...props}/>;
  return <CategoryPicker {...{api,disabled,onCleanup}} merchant={entry.merchant} amountLabel={amountPreview(entry)}
    value={entry.category} onChange={name=>update('category',name)}/>;
}

function EntryButtons({busy,retry,disabled,onCancel}:{busy:boolean;retry:boolean;disabled:boolean;onCancel():void}){
  const {t}=useWebLanguage();
  return <div className="manual-actions">
    <button type="submit" className="primary-button" disabled={busy||disabled}>{busy?t("Saving…"):retry?t('Retry same entry'):t("Save transaction")}</button>
    {!retry&&<button type="button" className="quiet-button" disabled={busy} onClick={onCancel}>{t("Cancel")}</button>}
  </div>;
}

function useDescription(entry:Entry,history:EntryHistory[],setEntry:Dispatch<SetStateAction<Entry>>,available:boolean){
  const [started,start]=useState<Entry>(),[applied,mark]=useState(false),[acknowledged,acknowledge]=useState('');
  const trigger=useRef<HTMLButtonElement>(null);
  const match=applied?duplicateReview(history,entry,500):undefined;
  const pending=match&&match.key!==acknowledged?match:undefined;
  const close=()=>{start(undefined);trigger.current?.focus();};
  const use=(purchase:Purchase)=>{
    setEntry(current=>current===entry?{...current,...purchase}:current);
    mark(true);acknowledge('');close();
  };
  return {open:available&&started===entry,available,start:()=>start(entry),trigger,close,use,pending,match,acknowledge};
}

function DescribeButton({description}:{description:Description}){
  const copy=purchaseCopy(useWebLanguage().language);
  return <button type="button" className="text-button" aria-expanded={description.open} ref={description.trigger}
    disabled={!description.available} onClick={description.open?description.close:description.start}>{copy('open')}</button>;
}

function DuplicateReview({description}:{description:Description}){
  const copy=purchaseCopy(useWebLanguage().language),{pending,match}=description;
  if(!match)return null;
  return <label className="purchase-match">
    {match.text&&<span>{copy('duplicate')} · {match.text}</span>}
    {match.limited&&<span>{copy('limited')}</span>}
    <span><input type="checkbox" checked={!pending} onChange={event=>description.acknowledge(event.target.checked?match.key:'')}/> {copy(match.text?'keep':'checked')}</span>
  </label>;
}

function entryPosting(accounts:Account[],entry:Entry,scanBusy:boolean,uncertain:boolean){
  const selected=accounts.find(account=>account.id===entry.accountId);
  return {selected,account:accountName(accounts,entry.accountId)??'',available:!!selected&&!scanBusy,disabled:scanBusy||!(selected||uncertain)};
}

function entryBlocked(description:Description,uncertain:boolean){
  return Boolean(description.pending)&&!uncertain;
}

function submitReviewed(event:FormEvent,description:Description,blocked:boolean,onSubmit:(event:FormEvent)=>Promise<void>){
  if(description.open||blocked){event.preventDefault();return;}
  void onSubmit(event);
}

export function EntryForm({api,accounts,history,timeZone,entry,setEntry,busy,scanBusy,uncertain,message,onSubmit,onCancel,onCategoryCleanup,needsCurrencyConfirmation,onConfirmCurrency,children}:HistoryProps&{api:LedgerApi;accounts:Account[];entry:Entry;setEntry:Dispatch<SetStateAction<Entry>>;busy:boolean;scanBusy:boolean;uncertain:boolean;message:string;onSubmit(event:FormEvent):Promise<void>;onCancel():void;onCategoryCleanup():void;needsCurrencyConfirmation:boolean;onConfirmCurrency():void;children:ReactNode}) {
  const {t}=useWebLanguage();
  const posting=entryPosting(accounts,entry,scanBusy,uncertain);
  const {selected}=posting;
  const description=useDescription(entry,history??[],setEntry,posting.available);
  const reviewing=description.open;
  const blocked=entryBlocked(description,uncertain);
  const locked=busy||uncertain;
  const update=(name:keyof Entry,value:string)=>setEntry(current=>({...current,[name]:value}));
  return <form onSubmit={event=>submitReviewed(event,description,blocked,onSubmit)} className="manual-form">
    <fieldset disabled={locked}>
      <legend>{t(history?'Add transaction':'Transaction details')}</legend>
      <div className="draft-money">
        <AmountField entry={entry} update={update} error={message===amountErrorText}/>
        <CurrencyField selected={selected} value={entry.currency} onChange={value=>update('currency',value)}/>
      </div>
      <div><MerchantField {...{entry,update,history}}/>
        {history&&<DescribeButton description={description}/>}
      </div>
      <EntryCategory {...{api,entry,update,history,description,timeZone}} account={posting.account}
        disabled={locked} onCleanup={onCategoryCleanup}/>
      <AccountField accounts={accounts} selected={selected} setEntry={setEntry}/>
      <EntryDetails entry={entry} update={update} editing={!history}/>
      {needsCurrencyConfirmation?<label className="receipt-currency"><input type="checkbox" checked={false} onChange={onConfirmCurrency}/> {t("I confirm the selected currency for this receipt.")}</label>:null}
    </fieldset>
    {!uncertain&&<DuplicateReview description={description}/>}
    {!reviewing&&<EntryButtons busy={busy} retry={uncertain} disabled={posting.disabled||blocked} onCancel={onCancel}/>}
    {children&&<div hidden={reviewing} className="manual-receipt-action">{children}</div>}
  </form>;
}

type EntryActions = {saved(id:string):void;entry:Entry;pendingKey:string|null;api:LedgerApi;onChanged:()=>Promise<void>;loadMatches:()=>Promise<void>;setBusy:Dispatch<SetStateAction<boolean>>;setMessage:Dispatch<SetStateAction<string>>;setOpen:Dispatch<SetStateAction<boolean>>;setUncertain:Dispatch<SetStateAction<boolean>>};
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
async function saveEntry(api:LedgerApi,entry:Entry){
  const result=await api<{id:string}>('/api/transactions',{method:'POST',body:JSON.stringify({...entry,note:entry.note.trim()||null})});
  if(typeof result?.id!=='string'||!result.id.trim())throw Error();
  return result.id;
}
async function submitEntry(event:FormEvent,{saved,entry,pendingKey,api,onChanged,loadMatches,setBusy,setMessage,setOpen,setUncertain}:EntryActions) {
    event.preventDefault();
    if(!validEntryAmount(entry)){setMessage(amountErrorText);return;}
    setBusy(true);setMessage('');
    try {
      storePendingEntry(pendingKey,entry);
      const id=await saveEntry(api,entry);
      clearPendingEntry(pendingKey);saved(id);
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

function hasEntryFields(entry:Entry){
  const fields:(keyof Entry)[]=['requestId','accountId','date','merchant','amount','currency','kind','direction','category','note'];
  return Object.keys(entry).length===fields.length&&fields.every(field=>typeof entry[field]==='string');
}
function parsePendingEntry(saved:string):Entry{
  const entry=JSON.parse(saved) as Entry;
  if(!hasEntryFields(entry))throw Error();
  if(!Object.hasOwn(transactionKinds,entry.kind)||!validEntryAmount(entry))throw Error();
  if(!entry.requestId||!entry.accountId)throw Error();
  return entry;
}

function restorePendingEntry(pendingKey:string|null,{setEntry,setOpen,setUncertain,setMessage}:{setEntry:Dispatch<SetStateAction<Entry>>;setOpen:Dispatch<SetStateAction<boolean>>;setUncertain:Dispatch<SetStateAction<boolean>>;setMessage:Dispatch<SetStateAction<string>>}) {
  if(!pendingKey)return;
  try{
    const saved=sessionStorage.getItem(pendingKey);
    if(!saved)return;
    setEntry(parsePendingEntry(saved));setOpen(true);setUncertain(true);
    setMessage('A previous save is unresolved. Retry this same entry to check safely.');
  }catch{setMessage('Could not restore the previous manual entry.');}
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
function useEntryTrigger(open:boolean,disabled:boolean) {
  const addButton=useRef<HTMLButtonElement>(null),wasOpen=useRef(false);
  useEffect(()=>{if(disabled)return;if(!open && wasOpen.current)addButton.current?.focus();wasOpen.current=open;},[open,disabled]);
  return addButton;
}

function EntryActionsView({header,toolbar,disabled,open,start}:{
  header?:HTMLDivElement;toolbar?:ReactNode;disabled:boolean;open:boolean;start():void;
}) {
  const {t}=useWebLanguage();
  const addButton=useEntryTrigger(open,disabled);
  return <>
    {header ? createPortal(<button ref={addButton} type="button" className="shell-add" aria-label={t('Add transaction')}
      disabled={disabled} title={disabled?t('Add an account before recording a transaction.'):undefined}
      aria-expanded={open} onClick={open ? ()=>document.querySelector<HTMLInputElement>('.manual-form input')?.focus() : start}>
      <Plus size={22} aria-hidden="true"/><span className="shell-sr">{t('Add transaction')}</span>
    </button>,header) : <div className="section-heading">{toolbar ?? <div><h2>{t("Manual transactions")}</h2><p>{t("Add one transaction or review possible duplicates.")}</p></div>}{!open?<button ref={addButton} type="button" className="outline-button" disabled={disabled} onClick={start}>{t("Add transaction")}</button>:null}</div>}
    {disabled && !header?<p>{t("Add an account before recording a transaction.")}</p>:null}
  </>;
}

type HistoryProps={history?:EntryHistory[];timeZone?:string};
export function ManualTransactions({accounts,history=[],timeZone,api,onChanged,toolbar,children,header,activity}:HistoryProps&{header?:HTMLDivElement|null;activity?:boolean;accounts:Account[];api:LedgerApi;onChanged:()=>Promise<void>;toolbar?:ReactNode;children?:ReactNode}) {
  const {t,language}=useWebLanguage();
  const [last,setLast]=useState<PostingChoice>();
  const [undo,setUndo]=useState<{transactionId:string;requestId:string}>();
  const writing=useRef(false);
  const [entry,setEntry]=useState(()=>newEntry(accounts));
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false);
  const [message,setMessage]=useState('');
  const [scanBusy,setScanBusy]=useState(false);
  const [confirmedCurrency,setConfirmedCurrency]=useState<string|null|undefined>(undefined);
  const scanEdits=useRef(new Set<ReceiptEditField>());
  const [matches,setMatches]=useState<Match[]>([]);
  const identity=ledgerSession.snapshot().identity;
  const pendingKey=identity?'manual-pending:'+JSON.stringify([identity.userId,identity.ledgerId]):null;
  const loadMatches=async()=>{try {setMatches(await readMatches(api));}catch {setMessage('Could not load possible duplicates.');}};
  useEffect(()=>{if(activity!==false)void loadMatches();},[activity]);
  useEffect(()=>{restorePendingEntry(pendingKey,{setEntry,setOpen,setUncertain,setMessage});},[pendingKey]);
  const start=()=>{setUndo(undefined);scanEdits.current.clear();setEntry(newEntry(accounts,last,timeZone));setMessage('');setUncertain(false);setConfirmedCurrency(undefined);setOpen(true);};
  const saved=(transactionId:string)=>{
    setLast({accountId:entry.accountId,currency:entry.currency});
    setUndo({transactionId,requestId:crypto.randomUUID()});
  };
  const actions={saved,entry,pendingKey,api,onChanged,loadMatches,setBusy,setMessage,setOpen,setUncertain};
  const submit=async(event:FormEvent)=>{
    event.preventDefault();
    if(!open)return;
    if(writing.current||busy)return;
    const available=accounts.some(account=>account.id===entry.accountId);
    if(!uncertain&&!available){setMessage(accountUnavailable);return;}
    writing.current=true;
    try{await submitReceiptEntry(event,actions,scanBusy,confirmedCurrency);}finally{writing.current=false;}
  };
  const remove=async()=>{
    if(!undo||writing.current)return;
    writing.current=true;setBusy(true);
    try{
      await api('/api/transactions/by-id/delete',{method:'POST',body:JSON.stringify({...undo,expectedRevision:0})});
      setUndo(undefined);setMessage(draftCopy(language,'undone'));
      await Promise.all([onChanged(),loadMatches()]);
    }catch{setMessage(draftCopy(language,'check'));}
    finally{writing.current=false;setBusy(false);}
  };
  const editEntry:Dispatch<SetStateAction<Entry>>=update=>setEntry(current=>trackEntryEdit(current,update,scanEdits.current));
  const receipt=(suggestion:ReceiptSuggestion,clearMissingDate=true,clearMissingAmount=true)=>{
    setEntry(current=>mergeEntryScan(current,suggestion,scanEdits.current,{accounts,clearMissingDate,clearMissingAmount}));setConfirmedCurrency(null);
  };
  const decide=(match:Match,decision:'confirmed'|'dismissed')=>decideMatch(match,decision,actions);
  const cleanup=()=>refreshAfterCategoryCleanup(onChanged,setMessage);
  if(header===null)return null;
  return <section aria-label={t('Manual transactions')} className={header || toolbar ? 'transaction-entry' : 'panel manual-transactions'}>
    <EntryActionsView header={header} toolbar={toolbar} disabled={!accounts.length||busy} open={open} start={start}/>
    <ManualMessage message={message}/>
    {!open&&undo&&<button type="button" className="text-button draft-undo" disabled={busy} onClick={()=>void remove()}>{draftCopy(language,'undo')}</button>}
    {open?<EntryForm key={entry.requestId} timeZone={timeZone} history={history} api={api} accounts={accounts} entry={entry} setEntry={editEntry} busy={busy} scanBusy={scanBusy} uncertain={uncertain} message={message} onSubmit={submit} onCancel={()=>setOpen(false)} onCategoryCleanup={cleanup} needsCurrencyConfirmation={currencyNeedsConfirmation(confirmedCurrency,entry.currency)} onConfirmCurrency={()=>setConfirmedCurrency(entry.currency)}>
      <ReceiptScan api={api} disabled={busy||uncertain} onBusy={setScanBusy} onBegin={()=>setMessage('')} onResult={receipt}/>
    </EntryForm>:null}
    {activity!==false && <MatchList accounts={accounts} matches={matches} busy={busy} onDecide={(match,decision)=>{void decide(match,decision);}}/>}
    {children}
  </section>;
}
