import {useEffect,useRef,useState,type ComponentProps,type FormEvent} from 'react';
import {activityCopy} from '../../shared/activity-copy';
import {LedgerApiError,type LedgerApi} from '../domain/api';
import {getCurrencyMeta,parseMoneyMinor} from '../domain/currencies';
import type {Transaction} from '../domain/types';
import {useWebFormats} from '../i18n/web-formats';
import {useWebLanguage} from '../i18n/web-language';
import {mapApiTransaction,type AppAccount} from '../workspace-records';
import {EntryForm} from './ManualTransactions';
import {PulseSheet} from './PulseControls';
import {TransactionFacts} from './TransactionDetail';
import {transactionKinds} from './TransactionTable';

type Refresh={api:LedgerApi;onChanged():Promise<void>;onClose():void};
type Props=Refresh&{transaction:Transaction;accounts:AppAccount[];onAsk?():void};
type Entry=ComponentProps<typeof EntryForm>['entry'];
type Source=Pick<Transaction,'date'|'currency'|'merchant'|'kind'|'accountId'>&{amountMinor:string|number};

function entryFrom(row:Transaction):Entry{
  const digits=getCurrencyMeta(row.currency)!.minorUnitDigits;
  const minor=String(Math.abs(row.amountMinor)).padStart(digits+1,'0');
  const amount=digits?minor.slice(0,-digits)+'.'+minor.slice(-digits):minor;
  const {accountId,date,merchant,currency,category,kind}=row;
  return {requestId:crypto.randomUUID(),accountId,date,merchant,amount,currency,category,kind,direction:row.amountMinor<0?'out':'in',note:row.note??''};
}

function Comparison({row,accounts}:{row:Source;accounts:AppAccount[]}){
  const {formatOriginalAmount}=useWebFormats(),{t}=useWebLanguage();
  return <p>{row.merchant} · {formatOriginalAmount(Number(row.amountMinor),row.currency)} · {row.date} · {accounts.find(a=>a.id===row.accountId)?.name??t('Unavailable')} · {t(transactionKinds[row.kind])}</p>;
}

function validMoney(row:Pick<Source,'amountMinor'|'currency'>){
  return getCurrencyMeta(row.currency)&&/^-?\d+$/.test(String(row.amountMinor))&&Number.isSafeInteger(Number(row.amountMinor));
}

function areStrings(values:unknown[]){
  return values.every(value=>typeof value==='string');
}

function originalRow(row:Source){
  if(!validMoney(row)||!Object.hasOwn(transactionKinds,row.kind))throw Error();
  if(!areStrings([row.merchant,row.date,row.accountId]))throw Error();
  return row;
}

function Original({transaction,accounts,api}:Props){
  const {language}=useWebLanguage(),text=activityCopy(language);
  const [open,setOpen]=useState(false),[source,setSource]=useState<Source|null>(),[failed,setFailed]=useState(false);
  useEffect(()=>{
    if(!open)return;
    let active=true;
    setFailed(false);setSource(null);
    void api<Source>('/api/transactions/original',{method:'POST',body:JSON.stringify({transactionId:transaction.id})}).then(originalRow).then(row=>{
      if(active)setSource(row);
    }).catch(()=>{if(active)setFailed(true);});
    return ()=>{active=false;};
  },[open,api,transaction.id]);
  return <details onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>{text('original')}</summary>
    {source?<Comparison row={source} accounts={accounts}/>:<p role="status">{failed?text('unavailable'):text('loading')}</p>}
  </details>;
}

function accountChoicesFor(accounts:AppAccount[],base:Transaction){
  return accounts.map(account=>account.id===base.accountId
    ?{...account,currencies:[...new Set([...(account.currencies??[account.currency]),base.currency])]}
    :account);
}

function isPositiveAmount(amount:string,currency:Transaction['currency']){
  try{return parseMoneyMinor(amount.trim(),currency)>0;}
  catch{return false;}
}

function ConflictReview({latest,accounts,text,reviewRef,onChoose}:{
  latest:Transaction;accounts:AppAccount[];text:ReturnType<typeof activityCopy>;reviewRef:React.RefObject<HTMLDivElement|null>;onChoose(keep:boolean):void;
}){
  return <div className="activity-review" role="alert" tabIndex={-1} ref={reviewRef}>
    <strong>{text('changed')}</strong><p>{text('current')}</p>
    <Comparison row={latest} accounts={accounts}/><p>{latest.category}</p><p>{latest.note}</p><p>{text('review')}</p>
    <div className="activity-actions"><button className="primary-button" onClick={()=>onChoose(true)}>{text('keep')}</button>
      <button className="text-button" onClick={()=>onChoose(false)}>{text('latest')}</button></div>
  </div>;
}

type EditProps=Props&{cancel():void;busy:boolean;setBusy(value:boolean):void};
function EditPayment({transaction,accounts,api,onChanged,onClose,cancel,busy,setBusy}:EditProps){
  const {language,t}=useWebLanguage(),text=activityCopy(language);
  const [entry,setEntry]=useState(()=>entryFrom(transaction));
  const [base,setBase]=useState(transaction),[latest,setLatest]=useState<Transaction|null>(null);
  const [message,setMessage]=useState(''),[locked,setLocked]=useState(false);
  function choose(keep:boolean){
    if(!latest)return;
    setBase(latest);setLatest(null);setMessage('');
    if(!keep)setEntry(entryFrom(latest));
  }
  async function reconcile(){
    setLocked(true);
    const payload=await api<{transactions:Record<string,unknown>[]}>('/api/transactions?id='+encodeURIComponent(base.id));
    const row=payload.transactions.map(mapApiTransaction).find(item=>item?.id===base.id);
    if(row?.editRevision===undefined||row.annotationRevision===undefined)throw Error();
    setLatest(row);setLocked(false);
  }
  async function failure(error:unknown,saved:boolean){
    if(saved){
      setLocked(true);setMessage(t('Transaction saved, but refresh failed. Refresh Activity before continuing.'));return;
    }
    if(error instanceof LedgerApiError&&error.status===409){
      try{await reconcile();}catch{setMessage(text('unavailable'));}
      return;
    }
    if(error instanceof LedgerApiError&&error.status===400){setMessage(error.message);return;}
    setLocked(true);setMessage(t('Save status is unknown. Refresh Activity before trying again.'));
  }
  const disabled=Boolean(latest)||locked;
  async function save(event:FormEvent){
    event.preventDefault();
    if(busy||disabled)return;
    if(!isPositiveAmount(entry.amount,entry.currency)){
      setMessage(t('Enter a positive amount with the correct decimal places for the currency.'));return;
    }
    setBusy(true);setMessage('');
    let saved=false;
    try{
      await api('/api/transactions/by-id/edit',{method:'POST',body:JSON.stringify({...entry,note:entry.note.trim()||null,
        transactionId:base.id,expectedRevision:base.editRevision,expectedAnnotationRevision:base.annotationRevision})});
      saved=true;await onChanged();onClose();
    }catch(error){await failure(error,saved);}
    finally{setBusy(false);}
  }
  const review=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(latest)review.current?.focus();},[latest]);
  const choices=accountChoicesFor(accounts,base);
  return <>
    {latest&&<ConflictReview latest={latest} accounts={accounts} text={text} reviewRef={review} onChoose={choose}/>}
    {message&&<p role="alert">{message}</p>}
    <EntryForm api={api} accounts={choices} entry={entry} setEntry={setEntry} busy={busy} scanBusy={disabled}
      uncertain={false} message={message} onSubmit={save} onCancel={cancel}
      onCategoryCleanup={()=>{setLocked(true);setMessage(text('unavailable'));void onChanged().catch(()=>{});}}
      needsCurrencyConfirmation={false} onConfirmCurrency={()=>{}}>{null}</EntryForm>
  </>;
}

function PaymentFacts(props:Props&{edit():void;remove():void}){
  const {transaction,accounts,onAsk,edit,remove}=props;
  const {language}=useWebLanguage(),text=activityCopy(language);
  return <>
    <TransactionFacts transaction={transaction} account={accounts.find(a=>a.id===transaction.accountId)}/>
    <p>{transaction.category}{transaction.note?' · '+transaction.note:''}</p>
    <p>{text('revision')} {transaction.editRevision} · {transaction.annotationRevision}</p>
    <Original {...props}/>
    <button className="primary-button" onClick={edit}>{text('edit')}</button>
    {onAsk&&<button className="text-button" onClick={onAsk}>{text('ask')}</button>}
    <button className="text-button activity-delete" onClick={remove}>{text('remove')}</button>
  </>;
}

function DeleteConfirmation({text,busy,error,onConfirm}:{
  text:ReturnType<typeof activityCopy>;busy:boolean;error:string;onConfirm():void;
}){
  return <>
    <p>{text('consequence')} {text('policy')}</p>
    <button className="quiet-button activity-delete" disabled={busy} onClick={onConfirm}>{text('confirm')}</button>
    {error&&<p role="alert">{error}</p>}
  </>;
}

function PaymentSheetBody({mode,props,busy,setBusy,error,close,remove,setMode}:{
  mode:'detail'|'edit'|'delete';props:Props;busy:boolean;setBusy(value:boolean):void;
  error:string;close():void;remove():void;setMode(value:'detail'|'edit'|'delete'):void;
}){
  const {language,t}=useWebLanguage(),text=activityCopy(language);
  const {formatOriginalAmount}=useWebFormats();
  if(mode==='edit')return <EditPayment {...props} busy={busy} setBusy={setBusy} cancel={close}/>;
  const {transaction}=props;
  return <>
    <bdi className="record-amount">{formatOriginalAmount(transaction.amountMinor,transaction.currency)}</bdi>
    {mode==='delete'
      ?<DeleteConfirmation text={text} busy={busy} error={error} onConfirm={remove}/>
      :<PaymentFacts {...props} edit={()=>setMode('edit')} remove={()=>setMode('delete')}/>}
    <button className="text-button" disabled={busy} onClick={close}>{mode==='detail'?t('Close'):t('Cancel')}</button>
  </>;
}

export function ActivityPayment(props:Props){
  const {transaction,onClose,api,onChanged}=props;
  const text=activityCopy(useWebLanguage().language);
  const [mode,setMode]=useState<'detail'|'edit'|'delete'>('detail');
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const requestId=useRef(crypto.randomUUID());
  function close(){
    if(busy)return;
    if(mode==='detail')onClose();
    else setMode('detail');
  }
  async function remove(){
    if(busy)return;
    setBusy(true);
    try{
      await api('/api/transactions/by-id/delete',{method:'POST',body:JSON.stringify({transactionId:transaction.id,expectedRevision:transaction.editRevision,requestId:requestId.current})});
      await onChanged();onClose();
    }catch{setError(text('unavailable'));}
    finally{setBusy(false);}
  }
  return <PulseSheet label={mode==='edit'?text('edit'):transaction.merchant} onClose={close}>
    <div className="activity-payment">
      <PaymentSheetBody mode={mode} props={props} busy={busy} setBusy={setBusy} error={error} close={close} remove={()=>void remove()} setMode={setMode}/>
    </div>
  </PulseSheet>;
}

type Deleted={id:string;merchant:string;date:string;amountMinor:number;currency:string;accountName:string;deletedAt:string;revision:number};
function deletedRows({items}:{items:Deleted[]}){
  for(const row of items){
    if(!validMoney(row)||!Number.isSafeInteger(row.revision))throw Error();
    if(!areStrings([row.id,row.merchant,row.date,row.accountName,row.deletedAt]))throw Error();
  }
  return items;
}

function DeletedPaymentList({items,busy,error,text,onRefresh,onRestore}:{
  items:Deleted[];busy:boolean;error:boolean;text:ReturnType<typeof activityCopy>;onRefresh():void;onRestore(row:Deleted):void;
}){
  const {formatOriginalAmount}=useWebFormats();
  if(error)return <>
    <p role="alert">{text('unavailable')}</p>
    <button className="text-button" onClick={onRefresh}>{text('refresh')}</button>
  </>;
  return <>
    {items.map(row=><div key={row.id} className="activity-actions">
      <span>{row.merchant} · {row.date} · {row.accountName} · {formatOriginalAmount(row.amountMinor,row.currency)} · {row.deletedAt.slice(0,10)}</span>
      <button className="text-button" disabled={busy} onClick={()=>onRestore(row)}>{text('restore')}</button>
    </div>)}
  </>;
}

export function DeletedPayments({api,onChanged,onClose}:Refresh){
  const {language,t}=useWebLanguage(),text=activityCopy(language);
  const [items,setItems]=useState<Deleted[]>([]),[error,setError]=useState(false),[busy,setBusy]=useState(false);
  const [version,setVersion]=useState(0);
  useEffect(()=>{
    let active=true;
    setBusy(true);setError(false);
    void api<{items:Deleted[]}>('/api/transactions/deleted').then(deletedRows).then(rows=>{
      if(active)setItems(rows);
    }).catch(()=>{if(active)setError(true);}).finally(()=>{if(active)setBusy(false);});
    return ()=>{active=false;};
  },[api,version]);
  async function restore(row:Deleted){
    if(busy)return;
    setBusy(true);
    try{
      await api('/api/transactions/by-id/restore',{method:'POST',body:JSON.stringify({transactionId:row.id,expectedRevision:row.revision,requestId:crypto.randomUUID()})});
      await onChanged();setVersion(value=>value+1);
    }catch{setError(true);setBusy(false);}
  }
  const showEmpty=!busy&&!error&&!items.length;
  return <PulseSheet label={text('deleted')} onClose={onClose}>
    <div className="activity-payment">
      <p>{text('policy')}</p>
      <DeletedPaymentList items={items} busy={busy} error={error} text={text} onRefresh={()=>setVersion(value=>value+1)} onRestore={row=>void restore(row)}/>
      {showEmpty&&<p role="status">{text('empty')}</p>}
      <button className="text-button" onClick={onClose}>{t('Close')}</button>
    </div>
  </PulseSheet>;
}
