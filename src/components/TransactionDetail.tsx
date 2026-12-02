import {CategoryPicker} from './CategoryPicker';
import {useEffect,useRef,useState,type FormEvent,type MouseEvent} from 'react';
import type {LedgerApi} from '../domain/api';
import {LedgerApiError} from '../domain/api';
import {formatOriginalAmount} from '../domain/format';
import type {Transaction} from '../domain/types';
import {StateBadge, transactionSourceLabel} from './TransactionTable';
import './transaction-records.css';

type Props={transaction:Transaction;api:LedgerApi;onChanged():Promise<void>;onClose():void};
function saveFailure(error:unknown,saved:boolean){
  if(saved)return {locked:true,message:'Transaction saved, but refresh failed. Refresh Activity before continuing.'};
  if(!(error instanceof LedgerApiError)||error.status>=500)return {locked:true,message:'Save status is unknown. Refresh Activity before trying again.'};
  if(error.status===409)return {locked:true,message:'This transaction changed elsewhere. Close and refresh before trying again.'};
  return {locked:false,message:error.message};
}
function useAnnotationEditor({transaction,api,onChanged,onClose}:Props){
  const [category,setCategory]=useState(transaction.category),[note,setNote]=useState(transaction.note??'');
  const [busy,setBusy]=useState(false),[locked,setLocked]=useState(false),[savedState,setSavedState]=useState(false),[message,setMessage]=useState('');
  const dirty=category!==transaction.category||note!==(transaction.note??'');
  const close=()=>{if(busy)return;if(dirty&&!savedState){if(!window.confirm('Discard your unsaved category and note changes?'))return;}onClose();};
  const save=async(event:FormEvent)=>{
    event.preventDefault();
    if(busy)return;
    if(locked)return;
    if(transaction.annotationRevision===undefined)return;
    setBusy(true);setMessage('');let saved=false;
    try{
      await api(`/api/transactions/${encodeURIComponent(transaction.id)}/annotation`,{method:'PATCH',body:JSON.stringify({expectedRevision:transaction.annotationRevision,category,note:note.trim()?note:null})});
      saved=true;setSavedState(true);await onChanged();onClose();
    }catch(error){const result=saveFailure(error,saved);setLocked(result.locked);setMessage(result.message);}
    finally{setBusy(false);}
  };
  const cleanup=()=>{setLocked(true);setMessage("Category updated. Close and reopen this transaction after refresh.");void onChanged().catch(()=>setMessage("Category updated, but refresh failed. Refresh Activity before continuing."));};
  return {category,setCategory,note,setNote,busy,locked,message,close,save,cleanup};
}
function clickedOutside(event:MouseEvent<HTMLDialogElement>){
  if(event.target!==event.currentTarget)return false;
  const bounds=event.currentTarget.getBoundingClientRect();
  return event.clientX<bounds.left||event.clientX>bounds.right||event.clientY<bounds.top||event.clientY>bounds.bottom;
}export function TransactionDetail(props:Props){
  const {transaction}=props,dialog=useRef<HTMLDialogElement>(null);
  const editor=useAnnotationEditor({...props,onClose:()=>{
    dialog.current?.close();
    props.onClose();
  }});
  useEffect(()=>{
    const node=dialog.current;
    node?.showModal();
    return ()=>node?.close();
  },[]);
  const readOnly=editor.busy||editor.locked;
  const disabled=readOnly||!editor.category.trim()||transaction.annotationRevision===undefined;
  return <dialog ref={dialog} className="transaction-detail" aria-labelledby="transaction-detail-title" onCancel={event=>{event.preventDefault();editor.close();}} onClick={event=>{if(clickedOutside(event))editor.close();}}>
    <div className="transaction-detail-header"><h2 id="transaction-detail-title">{transaction.merchant}</h2><button type="button" className="text-button" onClick={editor.close} disabled={editor.busy}>Close</button></div>
    <p className="detail-amount"><bdi>{formatOriginalAmount(transaction.amountMinor, transaction.currency)}</bdi></p>
    <dl className="transaction-detail-facts">
      <div><dt>Accounting date</dt><dd><time dateTime={transaction.date}>{transaction.date}</time></dd></div>
      <div><dt>Source</dt><dd>{transactionSourceLabel(transaction.source)}</dd></div>
      <div><dt>State</dt><dd><StateBadge status={transaction.status} /></dd></div>
      <div><dt>Type</dt><dd className="transaction-detail-kind">{transaction.kind}</dd></div>
    </dl>
    <form onSubmit={event=>{void editor.save(event);}} className="transaction-detail-form">
      <CategoryPicker api={props.api} value={editor.category} disabled={readOnly} onChange={editor.setCategory} onCleanup={editor.cleanup}/>
      <label>Note<textarea aria-label="Note" maxLength={1000} readOnly={readOnly} value={editor.note} onChange={event=>editor.setNote(event.target.value)}/></label>
      {editor.message?<p role="alert">{editor.message}</p>:null}
      {transaction.annotationRevision===undefined?<p role="alert">Editing is unavailable. Refresh Activity and try again.</p>:null}
      <button type="submit" className="primary-button" disabled={disabled}>Save annotation</button>
    </form>
  </dialog>;
}
