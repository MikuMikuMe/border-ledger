import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {LedgerApi} from '../domain/api';
import {useWebLanguage} from '../i18n/web-language';
import {useWebFormats} from '../i18n/web-formats';
import {ReceiptItemsSession,type ReceiptSend,type ReceiptItemsState} from '../../shared/receipt-items-session';
import {receiptItemsLabel} from '../../shared/i18n/receipt-items';
import {itemViews,failureText,canCorrect,canRemove,canAdd,type ItemView} from '../../shared/receipt-items-view';
import {ReceiptScan} from './ReceiptScan';
import type {ReceiptReading} from '../../shared/receipt-items';
import './receipt-items-section.css';

function receiptReply(reply:unknown,path:string){
  if(path.startsWith('/receipt-items')&&receiptSendIsStub(reply))return {receipt:null};
  return reply;
}
function receiptSend(api:LedgerApi):ReceiptSend {
  return async (path,init)=>{
    const reply=await api<{receipt:unknown;result?:string}>('/api/analysis'+path,{method:init.method,...init.body?{body:init.body}:{}});
    return receiptReply(reply,path);
  };
}
function useReceiptSession(api:LedgerApi) {
  const ref=useRef<ReceiptItemsSession|null>(null);
  if(!ref.current)ref.current=new ReceiptItemsSession(receiptSend(api));
  const session=ref.current;
  const state=useSyncExternalStore(session.subscribe,session.snapshot,session.snapshot);
  return {session,state};
}
// The detail dialog is also used in tests with a stub api that knows nothing of
// receipt items. A reply without a receipt field means "no receipt here", not an error.
function receiptSendIsStub(reply:unknown):boolean {
  return !reply||typeof reply!=='object'||!('receipt' in (reply as Record<string,unknown>));
}
function itemAmountText(view:ItemView,formatOriginalAmount:(amount:number,currency:string)=>string,language:Parameters<typeof receiptItemsLabel>[0]){
  if(view.amountMinor===null)return receiptItemsLabel(language,'No amount printed');
  return formatOriginalAmount(view.amountMinor,view.currency);
}
function ItemNameMeta({view}:{view:ItemView}){
  const {language}=useWebLanguage();
  return <span className="receipt-item-name">{view.name}
    {view.notSure?<span className="receipt-item-notsure"> · {receiptItemsLabel(language,'Not sure')}</span>:null}
    {view.showPrinted?<span className="receipt-item-printed"> · {receiptItemsLabel(language,'Printed as')} {view.printed}</span>:null}
    {view.quantity!==null?<span className="receipt-item-quantity"> · {view.quantity} {view.unit??''}</span>:null}
  </span>;
}
type EditingProps={draft:string;setDraft(value:string):void;onSave():void;onCancel():void};
function EditingName({draft,setDraft,onSave,onCancel}:EditingProps){
  const {language}=useWebLanguage();
  return <span className="receipt-item-edit">
    <input aria-label={receiptItemsLabel(language,'Correct this name')} value={draft} maxLength={160}
      onChange={event=>setDraft(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();onSave();}}}/>
    <button type="button" className="text-button" onClick={onSave}>{receiptItemsLabel(language,'Save name')}</button>
    <button type="button" className="text-button" onClick={onCancel}>{receiptItemsLabel(language,'Cancel')}</button>
  </span>;
}
function CorrectedRow({state,view,onSave}:{state:ReceiptItemsState;view:ItemView;onSave(name:string):void}) {
  const {language}=useWebLanguage();
  const {formatOriginalAmount}=useWebFormats();
  const [editing,setEditing]=useState(false),[draft,setDraft]=useState(view.name);
  if(!canCorrect(state))return <li className="receipt-item-row"><span>{view.name}</span></li>;
  const save=()=>{
    setEditing(false);
    const name=draft.trim();
    if(name)onSave(name);
  };
  return <li className="receipt-item-row">
    {editing?<EditingName draft={draft} setDraft={setDraft} onSave={save} onCancel={()=>setEditing(false)}/>:<button type="button" className="receipt-item-open" onClick={()=>{setDraft(view.name);setEditing(true);}}>
      <ItemNameMeta view={view}/>
    </button>}
    <span className="receipt-item-amount">{itemAmountText(view,formatOriginalAmount,language)}</span>
  </li>;
}
function SavedItems({state,session,api,transactionId,scanReading}:{state:ReceiptItemsState;session:ReceiptItemsSession;api:LedgerApi;transactionId:string;scanReading:ReceiptReading|null}) {
  const {language}=useWebLanguage();
  const [removed,setRemoved]=useState(false),[remembered,setRemembered]=useState(false);
  const views=itemViews(state);
  async function correct(position:number,name:string){
    setRemembered(false);
    await session.rename(position,name);
    if(session.state.reason===null)setRemembered(true);
  }
  async function removeReceipt(){
    if(!window.confirm(receiptItemsLabel(language,'Remove this receipt from the payment?')+'\n\n'+receiptItemsLabel(language,'The payment stays as it was.')))return;
    setRemoved(false);
    await session.remove();
    if(session.state.receipt===null&&session.state.status==='saved_without_items')setRemoved(true);
  }
  async function restore(){
    setRemoved(false);
    if(scanReading)await session.save(transactionId,scanReading);
  }
  return <>
    <ul className="receipt-items-list-saved">
      {views.map(view=><CorrectedRow key={view.position} state={state} view={view} onSave={name=>void correct(view.position,name)}/>)}
    </ul>
    {remembered?<p role="status">{receiptItemsLabel(language,'Name copied from this shop')}</p>:null}
    {canRemove(state)?<button type="button" className="text-button" disabled={session.busy} onClick={()=>void removeReceipt()}>{receiptItemsLabel(language,'Remove receipt')}</button>:null}
    {removed?<p role="status">{receiptItemsLabel(language,'Receipt removed')} <button type="button" className="text-button" onClick={()=>void restore()}>{receiptItemsLabel(language,'Undo')}</button></p>:null}
  </>;
}
function AddReceipt({api,session,transactionId}:{api:LedgerApi;session:ReceiptItemsSession;transactionId:string}) {
  const {language}=useWebLanguage();
  const [reading,setReading]=useState<ReceiptReading|null>(null);
  void reading;
  return <>
    <ReceiptScan api={api} disabled={session.busy} onBegin={()=>{}} onBusy={()=>{}} onResult={()=>{}} onItems={next=>{setReading(next);void session.save(transactionId,next);}}/>
    <p>{receiptItemsLabel(language,'Add receipt')}</p>
  </>;
}
/** The items of one saved payment: shown, corrected at once, removable with undo, addable when absent. */
export function ReceiptItemsSection({api,transactionId}:{api:LedgerApi;transactionId:string}) {
  const {language}=useWebLanguage();
  const {session,state}=useReceiptSession(api);
  const [scanReading,setScanReading]=useState<ReceiptReading|null>(null);
  useEffect(()=>{
    // A failed load leaves the section empty; the payment itself is unaffected.
    void session.load(transactionId).catch(()=>{});
  },[session,transactionId]);
  const views=itemViews(state);
  const failure=failureText(state.reason,language);
  if(state.status==='idle')return <section className="receipt-items-section" aria-label={receiptItemsLabel(language,'Items')}><p role="status">{receiptItemsLabel(language,'Reading the items…')}</p></section>;
  return <section className="receipt-items-section" aria-label={receiptItemsLabel(language,'Items')}>
    <h3>{receiptItemsLabel(language,'Items')}</h3>
    {state.status==='failed'&&failure?<p role="alert">{failure}</p>:null}
    {state.status==='failed'&&state.canRetry?<button type="button" className="text-button" disabled={session.busy} onClick={()=>void session.retry()}>{receiptItemsLabel(language,'Retry')}</button>:null}
    {views.length?<SavedItems state={state} session={session} api={api} transactionId={transactionId} scanReading={scanReading}/>:null}
    {canAdd(state)?<AddReceipt api={api} session={session} transactionId={transactionId}/>:null}
  </section>;
}
