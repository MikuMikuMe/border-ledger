import {lazyPanel} from './lazy-panel';
import {duplicateReview,type Purchase} from '../../shared/purchase-description';
import {purchaseCopy} from '../../shared/i18n/purchase';
import {createPortal} from 'react-dom';
import {ArrowLeft,CalendarDays,ChevronDown,Plus,ScanLine} from 'lucide-react';
import {draftCopy,draftToday,merchantMatches,merchantCategory,newManualDraft,noticeTime,typedAmount,type EntryHistory,type PostingChoice} from '../../shared/manual-draft';
import './manual-entry.css';
import { isMessageKey, systemMessage, type MessageKey } from '../../shared/i18n';
import { transactionKinds } from './TransactionTable';
import { useWebFormats } from '../i18n/web-formats';
import { useWebLanguage } from '../i18n/web-language';
import {amountPreview} from '../../shared/icon-chooser';
import {useCategoryPicker} from './useCategoryPicker';
import {DraftCategory} from './DraftCategory';
import {CategoryPicker} from './CategoryPicker';
import { DateField } from './DateField';
import {markReceiptEdits,mergeReceiptScan,type ReceiptEditField,type ReceiptSuggestion} from '../domain/receipt';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction, type FormEvent, type ReactNode, type RefObject } from 'react';
// Reuse the established pulse-sheet dialog styles; the sheet container itself
// is rendered locally below (mirroring PulseControls.PulseSheet) so jsdom,
// which lacks showModal, still renders the form instead of throwing.
import './pulse-controls.css';
import type { LedgerApi } from '../domain/api';
import { LedgerApiError, ledgerSession } from '../domain/api';
import {ReceiptItemsSession,type ReceiptSend} from '../../shared/receipt-items-session';
import {receiptItemsLabel} from '../../shared/i18n/receipt-items';
import {failureText} from '../../shared/receipt-items-view';
import type {ReceiptReading} from '../../shared/receipt-items';
import {focusPage} from '../workspace-refresh';
import {accountOptions} from '../../shared/activity-accounts';

import { getCurrencyMeta, parseMoneyMinor } from '../domain/currencies';
import {focusElement} from '../workspace-navigation';

// Dialog-only panels: load on demand so they stay out of first paint.
function ReceiptScanPlaceholder({state,retry}:{state:'loading'|'failed';retry():void}){
  const {t}=useWebLanguage();
  return <div className="receipt-scan"><button type="button" className="receipt-picker" disabled={state==='loading'} aria-disabled={state==='loading'} onClick={state==='failed'?retry:undefined}><ScanLine size={22} aria-hidden="true"/>{t('Scan receipt image')}{state==='failed'&&<> ({t('Retry')})</>}</button></div>;
}
const ReceiptScanLazy=lazyPanel(async()=>(await import('./ReceiptScan')).ReceiptScan,ReceiptScanPlaceholder);
// Only read when the describing panel opens, so it stays out of the first-load graph.
function PurchaseDescriptionPlaceholder({state,retry}:{state:'loading'|'failed';retry():void}){
  const {language,t}=useWebLanguage(),copy=purchaseCopy(language);
  return <div className="purchase-description"><button type="button" disabled={state==='loading'} aria-disabled={state==='loading'} onClick={state==='failed'?retry:undefined}>{copy('open')}{state==='failed'&&` (${t('Retry')})`}</button></div>;
}
const PurchaseDescriptionLazy=lazyPanel(async()=>(await import('./PurchaseDescription')).PurchaseDescription,PurchaseDescriptionPlaceholder);

type Account = {id:string;name:string;institution:string;currency:string;currencies?:string[]};
type Match = {manualId:string;bankId:string;accountId:string;manualDate:string;bankDate:string;manualMerchant:string;bankMerchant:string;amountMinor:number;currency:string;bankAmountMinor?:number;bankCurrency?:string;category:string;note:string|null;decision:'open'|'confirmed'|'dismissed'|'stale';revision:number};
const accountUnavailable='This account is not available. Choose another account.' satisfies MessageKey;
const unknownOutcome='Save status is unknown. Retry this same entry to check safely.' satisfies MessageKey;
const matchesError='Could not load possible duplicates. Refresh and try again.';
// Server text is not written for people or translated, so only our own sentences are shown.
const plainRefusal=(message:string)=>isMessageKey(message)?message:'This entry was not accepted. Check the details and try again.';
const amountErrorText='Enter an amount above zero. Check the decimal places.';
const matchStatus={open:'Needs review',confirmed:'Duplicate confirmed',dismissed:'Not a duplicate',stale:'Bank entry changed; both records count'} as const;

type Entry = {requestId:string;accountId:string;date:string;merchant:string;amount:string;currency:string;kind:string;direction:string;category:string;note:string};

function usableCurrency(value: unknown): value is string {
  return typeof value === 'string' && !!getCurrencyMeta(value);
}
export function parseAccountCurrencies(value: unknown, fallback: string): string[] {
  try {
    const parsed: unknown = typeof value === 'string' ? JSON.parse(value) : value;
    if(Array.isArray(parsed) && parsed.length){
      const codes=parsed.filter(usableCurrency);
      return codes.length?codes:[fallback];
    }
    return [fallback];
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

// Two accounts with one name get the same numbers here as in the Transactions filter.
function accountName(accounts:Account[],id:string) { return accountOptions(accounts).find(option=>option.id===id)?.label??null; }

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
  return <label className="draft-amount"><span>{t("Amount")}</span><input autoFocus ref={input} placeholder={Number(0).toFixed(scale)} required inputMode="decimal" aria-invalid={error || undefined} aria-describedby={error ? id : undefined} value={entry.amount} onChange={event=>update('amount',typedAmount(event.target.value,entry.currency))}/>{error?<span id={id} className="manual-field-error" role="alert">{t(amountErrorText)}</span>:null}</label>;
}

function CurrencyField({selected,value,onChange}:{selected:Account|undefined;value:string;onChange(value:string):void}) {
  const { t } = useWebLanguage();
  const currencies=new Set([value,...(selected?.currencies??[]),selected?.currency].filter(Boolean));
  return <label className="draft-currency"><span>{t("Currency")}</span><select value={value} onChange={event=>onChange(event.target.value)}>{[...currencies].map(code=><option key={code}>{code}</option>)}</select></label>;
}

type FieldProps={entry:Entry;update(name:keyof Entry,value:string):void};

function MerchantField({entry,update,history=[]}:FieldProps&{history?:EntryHistory[]}){
  const {t,language}=useWebLanguage();
  const names=merchantMatches(history,entry.merchant);
  return <div>
    <label>{t("Merchant")}<input required maxLength={160} placeholder={draftCopy(language,'who')} value={entry.merchant} onChange={event=>update('merchant',event.target.value)}/></label>
    {names.map(name=><button type="button" key={name} className="text-button" onClick={()=>update('merchant',name)}>{name}</button>)}
  </div>;
}

// The day in words. The date field lies over it, so typing and the calendar both work.
function DraftDay({entry,update,timeZone}:FieldProps&{timeZone?:string}){
  const {t,language}=useWebLanguage(),{formatDate}=useWebFormats();
  const day=entry.date?formatDate(entry.date,entry.date.slice(0,4)===draftToday(timeZone).slice(0,4)?undefined:{year:'numeric'}):t('Date');
  return <div className="draft-day">
    <span aria-hidden="true"><CalendarDays size={18}/>{entry.date===draftToday(timeZone)?draftCopy(language,'today')+', '+day:day}<ChevronDown size={18}/></span>
    <DateField label={t("Date")} required value={entry.date} onValueChange={value=>update('date',value)}/>
  </div>;
}

function EntryDetails({entry,update,draft}:FieldProps&{draft:boolean}){
  const {t,language}=useWebLanguage();
  const kind=transactionKinds[entry.kind as keyof typeof transactionKinds];
  const fields=<>
      {!draft&&<DateField label={t("Date")} required value={entry.date} onValueChange={value=>update('date',value)}/>}
      <label>{t("Type")}<select value={entry.kind} onChange={event=>update('kind',event.target.value)}>{Object.entries(transactionKinds).map(([kind,label])=><option key={kind} value={kind}>{t(label)}</option>)}</select></label>
      {entry.kind==='transfer'?<label>{t("Direction")}<select value={entry.direction} onChange={event=>update('direction',event.target.value)}><option value="out">{t("Out of account")}</option><option value="in">{t("Into account")}</option></select></label>:null}
      <label>{t(draft?"Note":"Note (optional)")}<textarea rows={draft?1:2} placeholder={draft?draftCopy(language,'optional'):undefined} maxLength={1000} value={entry.note} onChange={event=>update('note',event.target.value)}/></label>
  </>;
  if(draft)return fields;
  return <details className="draft-details" open>
    <summary>{t('Transaction details')} <span>{entry.date} · {t(kind)}</span></summary>
    <div>{fields}</div>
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
        {accounts.map(account=><option key={account.id} value={account.id}>{accountName(accounts,account.id)}</option>)}
    </select>
  </span></label>;
}

type Description=ReturnType<typeof useDescription>;
type CategoryFields=FieldProps&HistoryProps&{api:LedgerApi;disabled:boolean;onCleanup():void;description:Description;account:string};

function AddCategory({entry,api,update,history=[],disabled,description,timeZone,account}:CategoryFields){
  const picker=useCategoryPicker(api,entry.category,name=>update('category',name));
  const owner=ledgerSession.snapshot().identity;
  return <>
    {description.open&&<PurchaseDescriptionLazy key={JSON.stringify([owner?.userId,owner?.ledgerId,timeZone])}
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

function EntryButtons({busy,retry,disabled,draft,onCancel}:{draft:boolean;busy:boolean;retry:boolean;disabled:boolean;onCancel():void}){
  const {t}=useWebLanguage();
  return <div className="manual-actions">
    <button type="submit" className="primary-button" disabled={busy||disabled}>{busy?t("Saving…"):retry?t('Retry same entry'):t("Save transaction")}</button>
    {!draft&&<button type="button" className="quiet-button" disabled={busy} onClick={onCancel}>{retry?t('Close'):t("Cancel")}</button>}
  </div>;
}

function useDescription(entry:Entry,history:EntryHistory[],setEntry:Dispatch<SetStateAction<Entry>>,available:boolean){
  const [started,start]=useState<Entry>(),[applied,mark]=useState(false),[acknowledged,acknowledge]=useState('');
  const trigger=useRef<HTMLButtonElement>(null);
  const match=applied?duplicateReview(history,entry,500):undefined;
  const pending=match&&match.key!==acknowledged?match:undefined;
  const close=()=>{start(undefined);if(trigger.current)focusElement(trigger.current);};
  const use=(purchase:Purchase)=>{
    setEntry(current=>current===entry?{...current,...purchase}:current);
    mark(true);acknowledge('');close();
  };
  return {open:available&&started===entry,available,start:()=>start(entry),trigger,close,use,pending,match,acknowledge};
}

function DescribeButton({description,locked}:{description:Description;locked:boolean}){
  const copy=purchaseCopy(useWebLanguage().language);
  return <button type="button" className="text-button" aria-expanded={description.open} ref={description.trigger}
    disabled={locked||!description.available} onClick={description.open?description.close:description.start}>{copy('open')}</button>;
}

function DuplicateReview({description,uncertain}:{description:Description;uncertain:boolean}){
  const copy=purchaseCopy(useWebLanguage().language),{pending,match}=description;
  if(uncertain||!match)return null;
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

function SaveBlockReason({draft,reviewing,needsCurrency,hasCategory}:{draft:boolean;reviewing:boolean;needsCurrency?:boolean;hasCategory?:boolean}){
  const {t}=useWebLanguage();
  if(!draft||reviewing)return null;
  if(needsCurrency)return <p role="alert" className="manual-field-error">{t('Confirm the receipt currency before saving.')}</p>;
  if(hasCategory===false)return <p role="alert" className="manual-field-error">{t('Select a category')}. {t('Choose a category')}</p>;
  return null;
}

// Below the fields. Only a new entry shows its message and the describe button here.
function EntryFooter({draft,description,message,locked,buttons,children,needsCurrency,hasCategory}:{draft:boolean;description:Description;message:string;locked:boolean;buttons:ReactNode;children:ReactNode;needsCurrency?:boolean;hasCategory?:boolean}){
  const reviewing=description.open;
  return <>
    {draft&&<ManualMessage message={message}/>}
    <SaveBlockReason draft={draft} reviewing={reviewing} needsCurrency={needsCurrency} hasCategory={hasCategory}/>
    {!reviewing&&buttons}
    {draft&&<div className="draft-helper"><DescribeButton description={description} locked={locked}/></div>}
    {children&&<div hidden={reviewing} className="manual-receipt-action">{children}</div>}
  </>;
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
  const blocked=entryBlocked(description,uncertain);
  const locked=busy||uncertain;
  const update=(name:keyof Entry,value:string)=>setEntry(current=>({...current,[name]:value}));
  return <form onSubmit={event=>submitReviewed(event,description,blocked,onSubmit)} className={history?'manual-form is-draft':'manual-form'}>
    <fieldset disabled={locked}>
      {!history&&<legend>{t('Transaction details')}</legend>}
      {history&&<DraftDay entry={entry} update={update} timeZone={timeZone}/>}
      <div className="draft-money">
        <AmountField entry={entry} update={update} error={message===amountErrorText}/>
        <CurrencyField selected={selected} value={entry.currency} onChange={value=>update('currency',value)}/>
      </div>
      <MerchantField {...{entry,update,history}}/>
      <EntryCategory {...{api,entry,update,history,description,timeZone}} account={posting.account}
        disabled={locked} onCleanup={onCategoryCleanup}/>
      <AccountField accounts={accounts} selected={selected} setEntry={setEntry}/>
      <EntryDetails entry={entry} update={update} draft={!!history}/>
      {needsCurrencyConfirmation?<>
        <label className="receipt-currency"><input type="checkbox" checked={false} onChange={onConfirmCurrency}/> {t('Yes, this receipt is in {currency}',{currency:entry.currency})}</label>
        <p role="alert" className="manual-field-error">{t('Confirm the receipt currency before saving.')}</p>
      </>:null}
    </fieldset>
    <DuplicateReview description={description} uncertain={uncertain}/>
    <EntryFooter draft={!!history} needsCurrency={needsCurrencyConfirmation} hasCategory={Boolean(entry.category.trim())} {...{description,message,locked}} buttons={<EntryButtons busy={busy} retry={uncertain} disabled={posting.disabled||blocked} draft={!!history} onCancel={onCancel}/>}>{children}</EntryFooter>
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
function receiptSend(api:LedgerApi):ReceiptSend {
  return async (path,init)=>api('/api/analysis'+path,{method:init.method,...init.body?{body:init.body}:{}});
}
async function saveWithItems(api:LedgerApi,entry:Entry,reading:ReceiptReading,session?:ReceiptItemsSession):Promise<string> {
  const itemsSession=session??new ReceiptItemsSession(receiptSend(api));
  await itemsSession.save({
    accountId:entry.accountId,date:entry.date,merchant:entry.merchant,category:entry.category,
    currency:entry.currency,kind:entry.kind,amount:entry.amount,
    note:entry.note.trim()||null,
  },reading);
  const id=itemsSession.state.transactionId??'';
  if(!id)throw Object.assign(new Error(itemsSession.state.reason??'save failed'),{status:itemsSession.state.reason==='already_has_receipt'?409:400});
  return id;
}
async function submitEntry(actions:EntryActions,options:{reading:ReceiptReading|null;session?:ReceiptItemsSession}) {
    const {saved,entry,pendingKey,api,onChanged,loadMatches,setBusy,setMessage,setOpen,setUncertain}=actions;
    if(!validEntryAmount(entry)){setMessage(amountErrorText);return;}
    setBusy(true);setMessage('');
    try {
      storePendingEntry(pendingKey,entry);
      const id=options.reading&&options.reading.items.length
        ?await saveWithItems(api,entry,options.reading,options.session)
        :await saveEntry(api,entry);
      clearPendingEntry(pendingKey);saved(id);
      setOpen(false);setUncertain(false);setMessage('Transaction saved.');
      await Promise.all([onChanged(),loadMatches()]).catch(()=>setMessage('Transaction saved, but refresh failed. Refresh to see the latest activity.'));
    } catch(error) {
      const rejected=saveRejected(error);
      if(rejected)clearPendingEntry(pendingKey);
      // A refusal can be corrected, so its form is shown again.
      if(rejected)setOpen(true);
      setUncertain(!rejected);setMessage(rejected ? plainRefusal(error.message) : unknownOutcome);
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

function restorePendingEntry(pendingKey:string|null,{setEntry,setUncertain,setMessage}:{setEntry:Dispatch<SetStateAction<Entry>>;setUncertain:Dispatch<SetStateAction<boolean>>;setMessage:Dispatch<SetStateAction<string>>}) {
  if(!pendingKey)return;
  try{
    const saved=sessionStorage.getItem(pendingKey);
    if(!saved)return;
    setEntry(parsePendingEntry(saved));setUncertain(true);
    setMessage('A previous save is unresolved. Retry this same entry to check safely.');
  }catch{setMessage('Could not restore your unfinished entry. Check Activity to see if it was saved before you add it again.');}
}

function currencyNeedsConfirmation(confirmed:string|null|undefined,currency:string) {return confirmed!==undefined && confirmed!==currency;}
type SubmitOptions={scanBusy:boolean;confirmedCurrency:string|null|undefined;reading:ReceiptReading|null;session?:ReceiptItemsSession};
function submitReceiptEntry(actions:EntryActions,options:SubmitOptions) {
  if(options.scanBusy)return Promise.resolve();
  if(options.confirmedCurrency!==undefined && options.confirmedCurrency!==actions.entry.currency){actions.setMessage('Confirm the receipt currency before saving.');return Promise.resolve();}
  return submitEntry(actions,{reading:options.reading,session:options.session});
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

function openSheet(node:HTMLDialogElement|null,closing:{current:boolean}){
  if(!node)return;
  const opener=document.activeElement;
  if(typeof node.showModal==='function')node.showModal();
  else node.setAttribute('open','');
  node.querySelector<HTMLInputElement>('.draft-amount input')?.focus();
  return ()=>{
    node.close?.();
    if(!closing.current&&opener instanceof HTMLElement)focusElement(opener);
  };
}
function EntrySheet({onClose,children}:{/** Returns false when the sheet must stay. */onClose():boolean;children:ReactNode}) {
  const {t}=useWebLanguage();
  const dialog=useRef<HTMLDialogElement>(null),title=useId(),closing=useRef(false);
  useLayoutEffect(()=>openSheet(dialog.current,closing),[]);
  const requestClose=()=>{
    if(!closing.current)closing.current=onClose();
    return closing.current;
  };
  return <dialog ref={dialog} className="pulse-sheet" aria-labelledby={title}
    onCancel={event=>{
      if(event.target!==event.currentTarget)return;
      event.preventDefault();
      requestClose();
    }}
    onClose={event=>{
      // A second Escape closes a dialog without asking. Follow it, or show the sheet again.
      if(event.target===event.currentTarget&&!requestClose())dialog.current?.showModal?.();
    }}>
    <header className="draft-heading">
      <button type="button" aria-label={t('Close')} onClick={requestClose}><ArrowLeft size={22} aria-hidden="true"/></button>
      <h2 id={title} className="pulse-section">{t('Add transaction')}</h2>
    </header>
    {children}
  </dialog>;
}
function Unresolved({entry,message,busy,onRetry}:{entry:Entry;message:string;busy:boolean;onRetry():void}){
  const {t}=useWebLanguage();
  return <div className="draft-result">
    <p><strong>{entry.merchant} · {entry.amount} {entry.currency} · {entry.date}</strong></p>
    <ManualMessage message={message||unknownOutcome}/>
    <button type="button" className="text-button draft-undo" disabled={busy} onClick={onRetry}>{busy?t('Saving…'):t('Retry same entry')}</button>
  </div>;
}
function useManualMatches(api:LedgerApi,activity:boolean|undefined,message:string,setMessage:Dispatch<SetStateAction<string>>) {
  const [matches,setMatches]=useState<Match[]>([]);
  // Stable per api binding: a successful busy-retry issues a fresh binding, so
  // this effect re-runs and refetches instead of leaving the matches error.
  const loadMatches=useCallback(async()=>{try {setMatches(await readMatches(api));setMessage(current=>current===matchesError?'':current);}catch {setMessage(matchesError);}},[api,setMessage]);
  useEffect(()=>{if(activity!==false)void loadMatches();},[activity,loadMatches]);
  useEffect(()=>{
    if(message!==matchesError)return;
    const retry=()=>void loadMatches();
    window.addEventListener('online',retry);
    return ()=>window.removeEventListener('online',retry);
  },[message,loadMatches]);
  return {matches,loadMatches};
}
type UndoState={transactionId:string;requestId:string};
function undoStillPresent(api:LedgerApi,transactionId:string,isActive:()=>boolean,retire:()=>void){
  void api<{transactions:{override_revision?:number}[]}>('/api/transactions?id='+encodeURIComponent(transactionId))
    .then(({transactions})=>{
      const row=transactions[0];
      const present=Boolean(row)&&!row.override_revision;
      if(isActive()&&!present)retire();
    }).catch(()=>{}); // An inconclusive read cannot invalidate a revision-zero write.
}
function useUndoRetirement({undo,history,api,setUndo,setMessage}:{undo:UndoState|undefined;history:NonNullable<HistoryProps['history']>;api:LedgerApi;setUndo:Dispatch<SetStateAction<UndoState|undefined>>;setMessage:Dispatch<SetStateAction<string>>}) {
  const savedAgainst=useRef<HistoryProps['history']>(undefined);
  useEffect(()=>{
    if(!undo || history===savedAgainst.current)return;
    savedAgainst.current=undefined;
    const retire=()=>{setUndo(undefined);setMessage(current=>current==='Transaction saved.'?'':current);};
    const row=history.find(payment=>payment.id===undo.transactionId);
    if(row){
      if(row.editRevision)retire();
      return;
    }
    // A backdated payment can be absent from every page the workspace has shown.
    let active=true;
    undoStillPresent(api,undo.transactionId,()=>active,retire);
    return ()=>{active=false;};
  },[history,undo,api,setUndo,setMessage]);
  return savedAgainst;
}
function useUndoRemoval({undo,api,onChanged,loadMatches,writing,setFailedRemoval,setBusy,setUndo,setMessage,language}:{
  undo:UndoState|undefined;api:LedgerApi;onChanged:()=>Promise<void>;loadMatches:()=>Promise<void>;writing:RefObject<boolean>;
  setFailedRemoval:Dispatch<SetStateAction<{requestId:string;conflict:boolean}|undefined>>;setBusy:Dispatch<SetStateAction<boolean>>;
  setUndo:Dispatch<SetStateAction<UndoState|undefined>>;setMessage:Dispatch<SetStateAction<string>>;language:ReturnType<typeof useWebLanguage>['language'];
}) {
  return async()=>{
    if(!undo||writing.current)return;
    writing.current=true;setBusy(true);
    try{
      await api('/api/transactions/by-id/delete',{method:'POST',body:JSON.stringify({...undo,expectedRevision:0})});
      setUndo(undefined);setMessage(draftCopy(language,'undone'));
      await Promise.all([onChanged(),loadMatches()]);
    }catch(error){
      setFailedRemoval({requestId:undo.requestId,conflict:error instanceof LedgerApiError && error.code==='revision_conflict'});
    }
    finally{writing.current=false;setBusy(false);}
  };
}
function useUndoNotice(message:string,language:ReturnType<typeof useWebLanguage>['language'],setMessage:Dispatch<SetStateAction<string>>) {
  useEffect(()=>{
    const removed=draftCopy(language,'undone');
    if(message!==removed)return;
    const timer=setTimeout(()=>setMessage(current=>current===removed?'':current),noticeTime);
    return ()=>clearTimeout(timer);
  },[message,language,setMessage]);
}
function useDismissEntry({busy,uncertain,entry,blank,setMessage,setOpen,t}:{
  busy:boolean;uncertain:boolean;entry:Entry;blank:RefObject<Entry>;setMessage:Dispatch<SetStateAction<string>>;setOpen:Dispatch<SetStateAction<boolean>>;
  t:ReturnType<typeof useWebLanguage>['t'];
}) {
  return()=>{
    if(busy)return false;
    if(!uncertain){
      const typed=JSON.stringify(entry)!==JSON.stringify(blank.current);
      if(typed&&!window.confirm(t('Discard transaction?')+'\n\n'+t('Your unsaved changes will be discarded.')))return false;
      setMessage('');
    }
    setOpen(false);
    return true;
  };
}
function useEntryTrigger(open:boolean,disabled:boolean) {
  const addButton=useRef<HTMLButtonElement>(null),wasOpen=useRef(false);
  useEffect(()=>{
    if(disabled)return;
    const closing=wasOpen.current&&!open;
    wasOpen.current=open;
    if(!closing)return;
    if(addButton.current)focusElement(addButton.current);
  },[open,disabled]);
  return addButton;
}

function EntryActionsView({header,toolbar,disabled,missingAccount,open,start}:{
  header?:HTMLDivElement;toolbar?:ReactNode;disabled:boolean;missingAccount:boolean;open:boolean;start():void;
}) {
  const {t}=useWebLanguage();
  const addButton=useEntryTrigger(open,disabled);
  return <>
    {header ? createPortal(<button ref={addButton} type="button" className="shell-add" aria-label={t('Add transaction')}
      disabled={disabled} title={missingAccount?t('Add an account before recording a transaction.'):undefined}
      aria-expanded={open} onClick={open ? ()=>document.querySelector<HTMLInputElement>('.draft-amount input')?.focus() : start}>
      <Plus size={22} aria-hidden="true"/><span className="shell-sr">{t('Add transaction')}</span>
    </button>,header) : <div className="section-heading">{toolbar ?? <div><h2>{t("Manual transactions")}</h2><p>{t("Add one transaction or review possible duplicates.")}</p></div>}{!open?<button ref={addButton} type="button" className="outline-button" disabled={disabled} onClick={start}>{t("Add transaction")}</button>:null}</div>}
    {missingAccount?<p>{t("Add an account before recording a transaction.")}</p>:null}
  </>;
}

type HistoryProps={history?:(EntryHistory&{id?:string;editRevision?:number})[];timeZone?:string};
const emptyHistory:NonNullable<HistoryProps["history"]>=[];
export function ManualTransactions({accounts,loaded=true,history=emptyHistory,timeZone,api,onChanged,toolbar,children,header,activity}:HistoryProps&{/** False until the account list is known. */loaded?:boolean;header?:HTMLDivElement|null;activity?:boolean;accounts:Account[];api:LedgerApi;onChanged:()=>Promise<void>;toolbar?:ReactNode;children?:ReactNode}) {
  const {t,language}=useWebLanguage();
  const [last,setLast]=useState<PostingChoice>();
  const [undo,setUndo]=useState<{transactionId:string;requestId:string}>();
  const [failedRemoval,setFailedRemoval]=useState<{requestId:string;conflict:boolean}>();
  const failure=failedRemoval?.requestId===undo?.requestId?failedRemoval:undefined;
  const writing=useRef(false);
  const [entry,setEntry]=useState(()=>newEntry(accounts));
  const blank=useRef(entry);
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false);
  const [message,setMessage]=useState('');
  const [scanBusy,setScanBusy]=useState(false);
  const [confirmedCurrency,setConfirmedCurrency]=useState<string|null|undefined>(undefined);
  const scanEdits=useRef(new Set<ReceiptEditField>());
  const [scanReading,setScanReading]=useState<ReceiptReading|null>(null);
  const itemsSessionRef=useRef<ReceiptItemsSession|null>(null);
  const identity=ledgerSession.snapshot().identity;
  const pendingKey=identity?'manual-pending:'+JSON.stringify([identity.userId,identity.ledgerId]):null;
  const {matches,loadMatches}=useManualMatches(api,activity,message,setMessage);
  // Start fetching the dialog-only receipt panel as soon as the entry sheet opens.
  useEffect(()=>{if(open)void ReceiptScanLazy.preload().catch(()=>{});},[open]);
  useEffect(()=>{restorePendingEntry(pendingKey,{setEntry,setUncertain,setMessage});},[pendingKey]);
  const savedAgainst=useUndoRetirement({undo,history,api,setUndo,setMessage});
  const start=()=>{
    // The unresolved entry comes first. A new one would replace it.
    if(uncertain){setOpen(true);return;}
    blank.current=newEntry(accounts,last,timeZone);
    setUndo(undefined);scanEdits.current.clear();setScanReading(null);setEntry(blank.current);setMessage('');setUncertain(false);setConfirmedCurrency(undefined);setOpen(true);
  };
  const saved=(transactionId:string)=>{
    setLast({accountId:entry.accountId,currency:entry.currency});
    savedAgainst.current=history;
    setUndo({transactionId,requestId:crypto.randomUUID()});
  };
  const actions={saved,entry,pendingKey,api,onChanged,loadMatches,setBusy,setMessage,setOpen,setUncertain};
  const send=async()=>{
    if(!open&&!uncertain)return;
    if(writing.current||busy)return;
    const available=accounts.some(account=>account.id===entry.accountId);
    if(!uncertain&&!available){setMessage(accountUnavailable);return;}
    writing.current=true;
    try{await submitReceiptEntry(actions,{scanBusy,confirmedCurrency,reading:scanReading,session:itemsSessionRef.current??undefined});}finally{writing.current=false;}
  };
  const submit=(event:FormEvent)=>{event.preventDefault();return send();};
  const remove=useUndoRemoval({undo,api,onChanged,loadMatches,writing,setFailedRemoval,setBusy,setUndo,setMessage,language});
  const editEntry:Dispatch<SetStateAction<Entry>>=update=>setEntry(current=>trackEntryEdit(current,update,scanEdits.current));
  const receipt=(suggestion:ReceiptSuggestion,clearMissingDate=true,clearMissingAmount=true,reading?:ReceiptReading)=>{
    setEntry(current=>mergeEntryScan(current,suggestion,scanEdits.current,{accounts,clearMissingDate,clearMissingAmount}));setConfirmedCurrency(null);
    if(reading){
      setScanReading(reading);
      if(!itemsSessionRef.current)itemsSessionRef.current=new ReceiptItemsSession(receiptSend(api));
    }
  };
  const decide=(match:Match,decision:'confirmed'|'dismissed')=>decideMatch(match,decision,actions);
  const dismiss=useDismissEntry({busy,uncertain,entry,blank,setMessage,setOpen,t});
  useUndoNotice(message,language,setMessage);
  const cleanup=()=>refreshAfterCategoryCleanup(onChanged,setMessage);
  if(header===null)return null;
  return <section aria-label={t('Manual transactions')} className={header || toolbar ? 'transaction-entry' : 'panel manual-transactions'}>
    <EntryActionsView header={header} toolbar={toolbar} disabled={!accounts.length||busy} missingAccount={loaded&&!accounts.length} open={open} start={start}/>
    {!open&&uncertain&&<Unresolved entry={entry} message={message} busy={busy} onRetry={()=>void send()}/>}
    {!open&&!uncertain&&(message||undo)&&<div className="draft-result">
      <ManualMessage message={failure?draftCopy(language,'check'):message}/>
      {undo&&!failure?.conflict&&<button type="button" className="text-button draft-undo" disabled={busy} onClick={()=>{focusPage();void remove();}}>{draftCopy(language,'undo')}</button>}
    </div>}
    {open&&<EntrySheet onClose={dismiss}>
      <EntryForm key={entry.requestId} timeZone={timeZone} history={history} api={api} accounts={accounts} entry={entry} setEntry={editEntry} busy={busy} scanBusy={scanBusy} uncertain={uncertain} message={message} onSubmit={submit} onCancel={dismiss} onCategoryCleanup={cleanup} needsCurrencyConfirmation={currencyNeedsConfirmation(confirmedCurrency,entry.currency)} onConfirmCurrency={()=>setConfirmedCurrency(entry.currency)}>
        <ReceiptScanLazy api={api} disabled={busy||uncertain} onBusy={setScanBusy} onBegin={()=>setMessage('')} onResult={receipt} onItems={reading=>setScanReading(reading)}/>
      </EntryForm>
    </EntrySheet>}
    {activity!==false && <MatchList accounts={accounts} matches={matches} busy={busy} onDecide={(match,decision)=>{void decide(match,decision);}}/>}
    {children}
  </section>;
}
