import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {LedgerApi} from '../domain/api';
import {useWebLanguage} from '../i18n/web-language';
import {useWebFormats} from '../i18n/web-formats';
import {ReceiptItemsSession,type ReceiptSend,type ReceiptItemsState} from '../../shared/receipt-items-session';
import {receiptItemsLabel} from '../../shared/i18n/receipt-items';
import {itemViews,failureText,canCorrect,canRemove,canAdd,type ItemView} from '../../shared/receipt-items-view';
import {ReceiptScan} from './ReceiptScan';
import type {ReceiptReading,SavedReceipt} from '../../shared/receipt-items';
import {getCurrencyMeta} from '../domain/currencies';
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
function amountText(amountMinor:number,currency:string):string|null {
  const digits=getCurrencyMeta(currency)?.minorUnitDigits;
  if(digits===undefined||amountMinor<0)return null;
  const text=String(amountMinor).padStart(digits+1,'0');
  return digits?text.slice(0,-digits)+'.'+text.slice(-digits):text;
}
function readingFromReceipt(receipt:SavedReceipt):ReceiptReading {
  return {shop:receipt.shop,currency:receipt.currency,total:null,incomplete:false,
    items:receipt.items.map(item=>({printed:item.printed,name:item.name,kind:item.kind,foodGroup:item.foodGroup,
      quantity:item.quantity,unit:item.unit,amount:item.amountMinor===null?null:amountText(item.amountMinor,item.currency),
      nameSource:item.nameSource,sure:item.sure}))};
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
function SavedItemRows({state,session}:{state:ReceiptItemsState;session:ReceiptItemsSession}) {
  const {language}=useWebLanguage();
  const [remembered,setRemembered]=useState(false);
  async function correct(position:number,name:string){
    setRemembered(false);
    await session.rename(position,name);
    if(session.state.reason===null)setRemembered(true);
  }
  return <>
    <ul className="receipt-items-list-saved">
      {itemViews(state).map(view=><CorrectedRow key={view.position} state={state} view={view} onSave={name=>void correct(view.position,name)}/>)}
    </ul>
    {remembered?<p role="status">{receiptItemsLabel(language,'Name copied from this shop')}</p>:null}
  </>;
}
function removeConfirmText(language:Parameters<typeof receiptItemsLabel>[0]){
  return receiptItemsLabel(language,'Remove this receipt from the payment?')+'\n\n'+receiptItemsLabel(language,'The payment stays as it was.');
}
function removedReadingOf(state:ReceiptItemsState,scanReading:ReceiptReading|null){
  return state.receipt?readingFromReceipt(state.receipt):scanReading;
}
function removalSucceeded(session:ReceiptItemsSession){
  return session.state.receipt===null&&session.state.status==='saved_without_items';
}
type SavedActions={onRemember(reading:ReceiptReading):void;onRemoved():void};
function SavedItems({state,session,api,transactionId,scanReading,onRemember,onRemoved}:{state:ReceiptItemsState;session:ReceiptItemsSession;api:LedgerApi;transactionId:string;scanReading:ReceiptReading|null}&SavedActions) {
  const {language}=useWebLanguage();
  async function removeReceipt(){
    if(!window.confirm(removeConfirmText(language)))return;
    const wasSaved=session.state.receipt!==null&&session.state.status==='saved';
    const removedBefore=removedReadingOf(state,scanReading);
    await session.remove();
    if(!removalSucceeded(session))return;
    if(wasSaved)onRemoved();
    if(removedBefore)onRemember(removedBefore);
  }
  return <><SavedItemRows state={state} session={session}/>
    {canRemove(state)?<button type="button" className="text-button" disabled={session.busy} onClick={()=>void removeReceipt()}>{receiptItemsLabel(language,'Remove receipt')}</button>:null}
  </>;
}
function AddReceipt({api,session,transactionId,onRemember,transactionChangedKey}:{api:LedgerApi;session:ReceiptItemsSession;transactionId:string;onRemember(reading:ReceiptReading):void;transactionChangedKey:string}) {
  const {language}=useWebLanguage();
  return <div key={transactionChangedKey}>
    <ReceiptScan api={api} disabled={session.busy} onBegin={()=>{}} onBusy={()=>{}} onResult={()=>{}} onItems={next=>{onRemember(next);void session.save(transactionId,next);}}/>
    <p>{receiptItemsLabel(language,'Add receipt')}</p>
  </div>;
}
type RememberedReading={key:string;reading:ReceiptReading};
function rememberedFor(remembered:RememberedReading|null,transactionId:string):ReceiptReading|null {
  return remembered?.key===transactionId?remembered.reading:null;
}
function FailedSection({state,session,language}:{state:ReceiptItemsState;session:ReceiptItemsSession;language:Parameters<typeof receiptItemsLabel>[0]}) {
  const failure=failureText(state.reason,language);
  return <>
    {state.status==='failed'&&failure?<p role="alert">{failure}</p>:null}
    {state.status==='failed'&&state.canRetry?<button type="button" className="text-button" disabled={session.busy} onClick={()=>void session.retry()}>{receiptItemsLabel(language,'Retry')}</button>:null}
  </>;
}
function RemovedNotice({language,removedReading,transactionId,onUndo,onClear}:{language:Parameters<typeof receiptItemsLabel>[0];removedReading:RememberedReading|null;transactionId:string;onUndo(reading:ReceiptReading):void;onClear():void}) {
  if(removedReading?.key!==transactionId)return null;
  const reading=removedReading.reading;
  return <p role="status">{receiptItemsLabel(language,'Receipt removed')} <button type="button" className="text-button" onClick={()=>{onClear();onUndo(reading);}}>{receiptItemsLabel(language,'Undo')}</button></p>;
}
function sameReading(current:RememberedReading|null,transactionId:string,reading:ReceiptReading):boolean{
  return current?.reading===reading&&current.key===transactionId;
}
function useReceiptMemory(transactionId:string){
  const [scanReading,setScanReading]=useState<RememberedReading|null>(null);
  const [removedReading,setRemovedReading]=useState<RememberedReading|null>(null);
  const rememberReading=(next:ReceiptReading)=>setScanReading(current=>sameReading(current,transactionId,next)?current:{key:transactionId,reading:next});
  const clearScanReading=()=>setScanReading(current=>current?.key===transactionId?null:current);
  const rememberRemoved=(next:ReceiptReading)=>{rememberReading(next);setRemovedReading(current=>current?.reading===next?current:{key:transactionId,reading:next});};
  return {scanReading:rememberedFor(scanReading,transactionId),removedReading,rememberReading,clearScanReading,rememberRemoved,clearRemoved:()=>setRemovedReading(null)};
}
type Memory=ReturnType<typeof useReceiptMemory>;
function ReceiptSectionBody({api,session,state,transactionId,memory}:{api:LedgerApi;session:ReceiptItemsSession;state:ReceiptItemsState;transactionId:string;memory:Memory}) {
  const {language}=useWebLanguage();
  return <section className="receipt-items-section" aria-label={receiptItemsLabel(language,'Items')}>
    <h3>{receiptItemsLabel(language,'Items')}</h3>
    <FailedSection state={state} session={session} language={language}/>
    {itemViews(state).length?<SavedItems state={state} session={session} api={api} transactionId={transactionId} scanReading={memory.scanReading} onRemember={memory.rememberRemoved} onRemoved={memory.clearScanReading}/>:null}
    <RemovedNotice language={language} removedReading={memory.removedReading} transactionId={transactionId} onUndo={reading=>void session.save(transactionId,reading)} onClear={memory.clearRemoved}/>
    {canAdd(state)?<AddReceipt api={api} session={session} transactionId={transactionId} onRemember={memory.rememberReading} transactionChangedKey={transactionId}/>:null}
  </section>;
}
/** The items of one saved payment: shown, corrected at once, removable with undo, addable when absent. */
export function ReceiptItemsSection({api,transactionId}:{api:LedgerApi;transactionId:string}) {
  const {language}=useWebLanguage();
  const {session,state}=useReceiptSession(api);
  const memory=useReceiptMemory(transactionId);
  useEffect(()=>{
    // A failed load leaves the section empty; the payment itself is unaffected.
    void session.load(transactionId).catch(()=>{});
  },[session,transactionId]);
  if(state.status==='idle')return <section className="receipt-items-section" aria-label={receiptItemsLabel(language,'Items')}><p role="status">{receiptItemsLabel(language,'Reading the items…')}</p></section>;
  return <ReceiptSectionBody api={api} session={session} state={state} transactionId={transactionId} memory={memory}/>;
}
