import { systemMessage } from '../../shared/i18n';
import { useWebFormats } from '../i18n/web-formats';
import { useWebLanguage } from '../i18n/web-language';
import {CategoryPicker} from './CategoryPicker';
import {lazyView} from '../lazy-view';
import {useEffect,useRef,useState,type FormEvent,type MouseEvent,type ReactNode} from 'react';
import type {LedgerApi} from '../domain/api';
import {LedgerApiError} from '../domain/api';

const ReceiptItemsSection=lazyView(async()=>(await import('./ReceiptItemsSection')).ReceiptItemsSection);

import type {Account, Transaction, TransactionSourceTime} from '../domain/types';
import {StateBadge, transactionKinds, transactionSourceLabel} from './TransactionTable';
import './transaction-records.css';

type Props={
  transaction:Transaction;
  account?:Pick<Account,'name'|'currency'>;
  api:LedgerApi;
  onChanged():Promise<void>;
  onClose():void;
  onCompareStatement?(close:()=>boolean):void;
};
function saveFailure(error:unknown,saved:boolean){
  if(saved)return {locked:true,message:'Transaction saved, but refresh failed. Refresh Activity before continuing.'};
  if(!(error instanceof LedgerApiError)||error.status>=500)return {locked:true,message:'Save status is unknown. Refresh Activity before trying again.'};
  if(error.status===409)return {locked:true,message:'This transaction changed elsewhere. Close and refresh before trying again.'};
  return {locked:false,message:error.message};
}
function canCloseAnnotation(busy:boolean,dirty:boolean,saved:boolean,t:ReturnType<typeof useWebLanguage>["t"]) {
  if(busy)return false;
  return !dirty||saved||window.confirm(t('Discard your unsaved category and note changes?'));
}

function writeAnnotation(api:LedgerApi,id:string,{expectedRevision,category,note}:{expectedRevision:number;category:string;note:string}) {
  return api(`/api/transactions/${encodeURIComponent(id)}/annotation`,{
    method:'PATCH',
    body:JSON.stringify({expectedRevision,category,note:note.trim() ? note : null}),
  });
}

function useAnnotationEditor({transaction,api,onChanged,onClose}:Props){
  const { t } = useWebLanguage();
  const [category,setCategory]=useState(transaction.category),[note,setNote]=useState(transaction.note??'');
  const [busy,setBusy]=useState(false),[locked,setLocked]=useState(false),[savedState,setSavedState]=useState(false),[message,setMessage]=useState('');
  const dirty=category!==transaction.category||note!==(transaction.note??'');
  const close=()=>{
    if(!canCloseAnnotation(busy,dirty,savedState,t))return false;
    onClose();
    return true;
  };
  const save=async(event:FormEvent)=>{
    event.preventDefault();
    if(busy)return;
    if(locked)return;
    if(transaction.annotationRevision===undefined)return;
    setBusy(true);setMessage('');let saved=false;
    try{
      await writeAnnotation(api,transaction.id,{expectedRevision:transaction.annotationRevision,category,note});
      saved=true;setSavedState(true);await onChanged();onClose();
    }catch(error){const result=saveFailure(error,saved);setLocked(result.locked);setMessage(result.message);}
    finally{setBusy(false);}
  };
  const cleanup=()=>{setLocked(true);setMessage("Category updated. Close and reopen this transaction after refresh.");void onChanged().catch(()=>setMessage("Category updated, but refresh failed. Refresh Activity before continuing."));};
  return {category,setCategory,note,setNote,busy,locked,message,close,save,cleanup};
}
function clickedOutside(event:MouseEvent<HTMLDialogElement>){
  if(event.target!==event.currentTarget)return false;
  const {left,right,top,bottom}=event.currentTarget.getBoundingClientRect();
  const {clientX,clientY}=event;
  const distanceInsideDialog=Math.min(clientX-left,right-clientX,clientY-top,bottom-clientY);
  return distanceInsideDialog<0;
}
function sourceTimeFact(t:ReturnType<typeof useWebLanguage>["t"],source?:TransactionSourceTime) {
  if(!source)return {label:t('Source time'),value:t('Date only')};
  const value=[source.time,source.zone].filter(Boolean).join(' · ');
  if(source.kind==='notification')return {label:t('Notification posted'),value};
  return {label:t(source.precision==='date'?'Bank-reported date':'Bank-reported time'),value};
}

export function TransactionFacts({transaction,account,children}:Pick<Props,'transaction'|'account'>&{children?:ReactNode}) {
  const { t } = useWebLanguage();
  const { formatDate } = useWebFormats();
  const {label,value}=sourceTimeFact(t,transaction.sourceTime);
  return <dl className="transaction-detail-facts">
    <div><dt>{t("Accounting date")}</dt><dd><time dateTime={transaction.date}>{formatDate(transaction.date,{year:"numeric"})}</time></dd></div>
    <div><dt>{t("Source")}</dt><dd>{transactionSourceLabel(transaction.source,t)}</dd></div>
    <div><dt>{label}</dt><dd>{value}</dd></div>
    {account && <div><dt>{t("Account")}</dt><dd>{account.name} · {account.currency}</dd></div>}
    <div><dt>{t("State")}</dt><dd><StateBadge status={transaction.status} /></dd></div>
    <div><dt>{t("Type")}</dt><dd className="transaction-detail-kind">{t(transactionKinds[transaction.kind])}</dd></div>
    {children}
  </dl>;
}

function TransactionAnnotationForm({editor,revision,api}:{
  editor:ReturnType<typeof useAnnotationEditor>;
  revision:number|undefined;
  api:LedgerApi;
}) {
  const { t } = useWebLanguage();
  const readOnly=editor.busy||editor.locked;
  const disabled=readOnly||!editor.category.trim()||revision===undefined;
  const messages=[editor.message, revision===undefined ? 'Editing is unavailable. Refresh Activity and try again.' : ''].filter(Boolean);
  return <form onSubmit={event=>{void editor.save(event);}} className="transaction-detail-form">
    <CategoryPicker api={api} value={editor.category} disabled={readOnly} onChange={editor.setCategory} onCleanup={editor.cleanup}/>
    <label>{t("Note")}<textarea aria-label={t("Note")} maxLength={1000} readOnly={readOnly} value={editor.note} onChange={event=>editor.setNote(event.target.value)}/></label>
    {messages.map(message=><p key={message} role="alert">{systemMessage(t, message)}</p>)}
    <button type="submit" className="primary-button" disabled={disabled}>{t("Save annotation")}</button>
  </form>;
}

export function TransactionDetail(props:Props){
  const { formatOriginalAmount } = useWebFormats();
  const { t } = useWebLanguage();
  const {transaction,account,onCompareStatement}=props,dialog=useRef<HTMLDialogElement>(null);
  const editor=useAnnotationEditor({...props,onClose:()=>{
    dialog.current?.close();
    props.onClose();
  }});
  useEffect(()=>{
    const node=dialog.current;
    if(!node)return;
    node.showModal();
    return ()=>node.close();
  },[]);
  return <dialog ref={dialog} className="transaction-detail" aria-labelledby="transaction-detail-title" onCancel={event=>{event.preventDefault();editor.close();}} onClick={event=>{if(clickedOutside(event))editor.close();}}>
    <div className="transaction-detail-header"><h2 id="transaction-detail-title">{transaction.merchant}</h2><button type="button" className="text-button" onClick={editor.close} disabled={editor.busy}>{t("Close")}</button></div>
    <p className="detail-amount"><bdi>{formatOriginalAmount(transaction.amountMinor, transaction.currency)}</bdi></p>
    <TransactionFacts transaction={transaction} account={account} />
    {onCompareStatement && <div className="transaction-reconciliation">
      <button type="button" className="outline-button" onClick={()=>onCompareStatement(editor.close)} disabled={editor.busy}>{t("Compare with a statement")}</button>
      <p>{t("Review the statement preview before saving any rows.")}</p>
    </div>}
    <ReceiptItemsSection api={props.api} transactionId={transaction.id}/>
    <TransactionAnnotationForm editor={editor} revision={transaction.annotationRevision} api={props.api} />
  </dialog>;
}
