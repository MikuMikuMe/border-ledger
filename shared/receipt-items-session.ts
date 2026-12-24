import type {NamingResult,ReadItem,ReceiptReading,SavedItem,SavedReceipt} from './receipt-items';

/**
 * One request to the analysis API, without React. `path` is relative to /api/analysis:
 * '/receipt-items', '/receipt-items/name' or '/receipt-items/names'. `body` is JSON text.
 * Resolves with the parsed answer. A refusal rejects with an error that has a numeric `status`
 * (like LedgerApiError on the website); a lost connection rejects with any other error.
 */
export type ReceiptSendInit={method:'GET'|'POST';body?:string};
export type ReceiptSend=(path:string,init:ReceiptSendInit)=>Promise<unknown>;
/** The fields of a new payment. */
export type ReceiptPayment={accountId:string;date:string;merchant:string;category:string;currency:string;kind:string;amount:string;note?:string|null};
/** A new payment, or the id of a payment that exists. */
export type ReceiptTarget=ReceiptPayment|string;
export type ReceiptItemsStatus='idle'|'saving'|'saved'|'saved_without_items'|'failed';
/**
 * already_has_receipt: this payment already has a receipt, so a second one is refused.
 * invalid: the server refused the content. not_found: the payment or line is gone.
 * conflict: the receipt changed meanwhile. not_allowed: this session may not do it.
 * unavailable: lost answer or server fault. retry() sends the same requestId again.
 */
export type ReceiptFailureReason='already_has_receipt'|'not_found'|'invalid'|'conflict'|'not_allowed'|'unavailable';
/** not_allowed for the names is not a failure: the printed words stay and the screen shows nothing else about it. */
export type ReceiptNaming='idle'|'asking'|NamingResult;
export type ReceiptItemsState={
  status:ReceiptItemsStatus;
  /** Set when status is failed; otherwise null. */
  reason:ReceiptFailureReason|null;
  transactionId:string|null;
  receipt:SavedReceipt|null;
  items:SavedItem[];
  naming:ReceiptNaming;
  /** True when retry() is offered: it resends the same requestId, so nothing is saved twice. */
  canRetry:boolean;
};

type SaveAttempt={requestId:string;key:string;body:string;targetKind:'payment'|'transaction';transactionId:string|null};
type Ask={receiptId:string;state:ReceiptNaming;task:Promise<void>};
type Failure={reason:ReceiptFailureReason;retryable:boolean};
type FailureShape={status?:unknown;retryable?:unknown};

const namingResults:readonly NamingResult[]=['named','nothing','busy','not_allowed','failed'];
const reasonsByStatus:Record<number,ReceiptFailureReason>={400:'invalid',401:'not_allowed',403:'not_allowed',404:'not_found',413:'invalid'};
const idleState=():ReceiptItemsState=>({status:'idle',reason:null,transactionId:null,receipt:null,items:[],naming:'idle',canRetry:false});
const isRecord=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const isText=(value:unknown):value is string=>typeof value==='string';
class UnexpectedReply extends Error {}

function isItem(value:unknown):value is SavedItem {
  if(!isRecord(value))return false;
  const {position,printed,name,kind,nameSource,sure}=value;
  return typeof position==='number'&&isText(printed)&&isText(name)&&isText(kind)&&isText(nameSource)&&typeof sure==='boolean';
}
function hasReceiptFields(value:Record<string,unknown>){
  return isText(value.id)&&isText(value.transactionId)&&isText(value.shop)&&isText(value.currency)
    &&typeof value.toName==='number'&&typeof value.naming==='boolean';
}
function isReceipt(value:unknown):value is SavedReceipt {
  if(!isRecord(value)||!Array.isArray(value.items))return false;
  return hasReceiptFields(value)&&value.items.every(isItem);
}
function readReceiptOrNull(value:unknown):SavedReceipt|null {
  if(value===null)return null;
  if(!isReceipt(value))throw new UnexpectedReply();
  return value;
}
function isSaveReply(data:unknown):data is {transactionId:string;receipt:unknown} {
  if(!isRecord(data))return false;
  if(!isText(data.transactionId))return false;
  return data.transactionId.length>0;
}
function readSaveReply(data:unknown){
  if(!isSaveReply(data))throw new UnexpectedReply();
  return {transactionId:data.transactionId,receipt:readReceiptOrNull(data.receipt)};
}
function readReceiptReply(data:unknown):SavedReceipt|null {
  if(!isRecord(data)||!('receipt' in data))throw new UnexpectedReply();
  return readReceiptOrNull(data.receipt);
}
function readNamesReply(data:unknown){
  if(!isRecord(data)||!namingResults.includes(data.result as NamingResult))throw new UnexpectedReply();
  return {result:data.result as NamingResult,receipt:readReceiptOrNull(data.receipt)};
}
function errorShape(error:unknown):FailureShape {
  if(!error||typeof error!=='object')return {};
  return error as FailureShape;
}
function statusReason(status:number,existingPayment:boolean):ReceiptFailureReason|null {
  if(status===409)return existingPayment?'already_has_receipt':'conflict';
  return reasonsByStatus[status]??null;
}
function canRetryStatus(status:number,carried:FailureShape){
  return status===0||status>=500||carried.retryable===true;
}
function classify(error:unknown,existingPayment:boolean):Failure {
  if(error instanceof UnexpectedReply)return {reason:'unavailable',retryable:false};
  const carried=errorShape(error);
  const status=typeof carried.status==='number'?carried.status:0;
  const reason=statusReason(status,existingPayment);
  if(reason)return {reason,retryable:false};
  return {reason:'unavailable',retryable:canRetryStatus(status,carried)};
}
function itemPayload({printed,name,kind,foodGroup,quantity,unit,amount,nameSource,sure}:ReadItem){
  return {printed,name,kind,foodGroup,quantity,unit,amount,nameSource,sure};
}
function paymentPayload(payment:ReceiptPayment){
  const {accountId,date,merchant,category,currency,kind,amount,note=null}=payment;
  return {accountId,date,merchant,category,currency,kind,amount,note};
}
function savePayload(target:ReceiptTarget,reading:ReceiptReading){
  const common={shop:reading.shop,currency:reading.currency,items:reading.items.map(itemPayload)};
  return typeof target==='string'?{transactionId:target,...common}:{payment:paymentPayload(target),...common};
}
const newRequestId=()=>crypto.randomUUID();
const jsonBody=(value:unknown)=>JSON.stringify(value);

// No React here. One state for the screens, one request at a time, and the same requestId after a lost answer.
export class ReceiptItemsSession {
  private current:ReceiptItemsState=idleState();
  private listeners=new Set<()=>void>();
  private attempt?:SaveAttempt;
  private saving:Promise<void>|null=null;
  private pending=0;
  private epoch=0;
  private transactionId:string|null=null;
  private ask?:Ask;
  private askedReceipts=new Set<string>();
  readonly snapshot=()=>this.current;
  readonly subscribe=(listener:()=>void)=>{this.listeners.add(listener);return()=>{this.listeners.delete(listener);};};
  constructor(private readonly send:ReceiptSend,private readonly onChange:()=>void=()=>{}){}
  get state(){return this.current;}
  get busy(){return this.pending>0||this.saving!==null;}

  private set(next:ReceiptItemsState){
    this.current=next;
    for(const listener of [...this.listeners])listener();
    this.onChange();
  }
  private fresh(status:ReceiptItemsStatus):ReceiptItemsState{
    return {status,reason:null,transactionId:this.transactionId,receipt:null,items:[],naming:'idle',canRetry:false};
  }
  /** A reading without lines has nothing to attach: the payment is saved without items, and no request is sent. */
  private nothingToAttach(target:ReceiptTarget){
    this.epoch++;
    this.attempt=undefined;
    this.transactionId=isText(target)?target:null;
    this.set(this.fresh('saved_without_items'));
    return Promise.resolve();
  }
  /**
   * Saves the payment (a new one, or the payment with the given id) and the read lines together.
   * Calling it again with the same content after a lost answer reuses the same requestId, so nothing is saved twice.
   */
  save(target:ReceiptTarget,reading:ReceiptReading):Promise<void>{
    if(this.saving)return this.saving;
    if(!reading.items.length)return this.nothingToAttach(target);
    const payload=savePayload(target,reading),key=JSON.stringify(payload);
    const requestId=this.attempt?.key===key?this.attempt.requestId:newRequestId();
    const existing=isText(target);
    const attempt:SaveAttempt={requestId,key,body:jsonBody({requestId,...payload}),
      targetKind:existing?'transaction':'payment',transactionId:existing?target:null};
    this.attempt=attempt;
    return this.runSave(attempt);
  }
  /** Sends the failed save again with its own requestId. Does nothing when no retry is offered. */
  retry():Promise<void>{
    if(this.saving)return this.saving;
    if(!this.attempt||!this.current.canRetry)return Promise.resolve();
    return this.runSave(this.attempt);
  }
  private runSave(attempt:SaveAttempt):Promise<void>{
    const run=this.performSave(attempt);
    this.saving=run;
    return run.finally(()=>{if(this.saving===run)this.saving=null;});
  }
  private keepsOnSave(attempt:SaveAttempt){
    const same=attempt.targetKind==='transaction'&&this.transactionId===attempt.transactionId;
    return same?{receipt:this.current.receipt,items:this.current.items}:{receipt:null,items:[]};
  }
  private async performSave(attempt:SaveAttempt):Promise<void>{
    const epoch=++this.epoch,keeps=this.keepsOnSave(attempt);
    this.transactionId=attempt.transactionId;
    this.set({...keeps,status:'saving',reason:null,transactionId:this.transactionId,naming:'idle',canRetry:false});
    try{
      const data=await this.send('/receipt-items',{method:'POST',body:attempt.body});
      if(epoch!==this.epoch)return;
      const saved=readSaveReply(data);
      this.transactionId=saved.receipt?.transactionId??saved.transactionId;
      this.acceptSavedReceipt(saved.receipt);
    }catch(error){
      if(epoch!==this.epoch)return;
      const failure=classify(error,attempt.targetKind==='transaction');
      this.set({...keeps,status:'failed',reason:failure.reason,transactionId:this.transactionId,naming:'idle',canRetry:failure.retryable});
    }
  }
  private acceptSavedReceipt(receipt:SavedReceipt|null){
    if(!receipt||!receipt.items.length)return this.showEmpty();
    const known=this.askedReceipts.has(receipt.id);
    const naming=known?this.ask?.state??'idle':this.initialNaming(receipt);
    this.set({...this.fresh('saved'),transactionId:receipt.transactionId,receipt,items:receipt.items,naming});
    if(receipt.toName>0&&!known)void this.askNames(receipt);
  }
  private showEmpty(){
    this.set({...this.fresh('saved_without_items'),receipt:null,items:[]});
  }
  private initialNaming(receipt:SavedReceipt):ReceiptNaming{
    return receipt.toName>0?'asking':'idle';
  }
  /** Names are asked for once for a saved receipt, in the background. */
  private askNames(receipt:SavedReceipt):Promise<void>{
    this.askedReceipts.add(receipt.id);
    const ask:Ask={receiptId:receipt.id,state:'asking',task:Promise.resolve()};
    this.ask=ask;
    if(this.current.receipt?.id===receipt.id)this.set({...this.current,naming:'asking'});
    const task=this.lookupNames(receipt,ask);
    ask.task=task;
    return task;
  }
  /** Resolves when the current names look-up has answered. */
  whenNamed():Promise<void>{
    return this.ask?.task??Promise.resolve();
  }
  private async lookupNames(receipt:SavedReceipt,ask:Ask):Promise<void>{
    let state:ReceiptNaming='failed',updated:SavedReceipt|null=null;
    try{
      const body=jsonBody({transactionId:receipt.transactionId,requestId:newRequestId()});
      const reply=readNamesReply(await this.send('/receipt-items/names',{method:'POST',body}));
      state=reply.result;
      updated=reply.receipt;
    }catch{state='failed';}
    ask.state=state;
    if(this.current.receipt?.id!==receipt.id)return;
    if(updated)this.applyNames(updated,state);
    else this.set({...this.current,naming:state});
  }
  private applyNames(updated:SavedReceipt,naming:ReceiptNaming){
    const local=this.current.receipt?.items??[];
    const items=updated.items.map(item=>{
      const own=local.find(entry=>entry.position===item.position);
      return own?.nameSource==='person'&&item.nameSource!=='person'?own:item;
    });
    const kept=this.current;
    const outcome=kept.status==='failed'?{status:'failed' as const,reason:kept.reason,canRetry:kept.canRetry}
      :{status:'saved' as const,reason:null,canRetry:false};
    this.set({...kept,...outcome,receipt:{...updated,items},items,naming});
  }
  /** Reads the receipt of a payment. A payment with no receipt is saved_without_items with receipt null. */
  async load(transactionId:string):Promise<void>{
    const epoch=++this.epoch;
    this.attempt=undefined;
    this.transactionId=transactionId;
    this.set(this.fresh('idle'));
    this.pending++;
    try{
      const path='/receipt-items?transactionId='+encodeURIComponent(transactionId);
      const data=await this.send(path,{method:'GET'});
      if(epoch!==this.epoch)return;
      this.showLoaded(readReceiptReply(data));
    }catch(error){
      if(epoch!==this.epoch)return;
      this.set({...this.fresh('failed'),reason:classify(error,false).reason});
    }finally{this.pending--;}
  }
  private showLoaded(receipt:SavedReceipt|null){
    if(!receipt||!receipt.items.length)return this.showEmpty();
    this.transactionId=receipt.transactionId;
    const naming=this.loadedNaming(receipt);
    this.set({...this.fresh('saved'),receipt,items:receipt.items,naming});
  }
  private loadedNaming(receipt:SavedReceipt):ReceiptNaming{
    const asked=this.ask?.receiptId===receipt.id?this.ask:undefined;
    return asked&&(asked.state==='asking'||receipt.toName>0)?asked.state:'idle';
  }
  /** Corrects the name of one line; the server remembers it for this shop. */
  async rename(position:number,name:string):Promise<void>{
    const receipt=this.current.receipt;
    if(!receipt){
      this.set({...this.current,status:'failed',reason:'not_found',canRetry:false});
      return;
    }
    const epoch=++this.epoch;
    this.pending++;
    try{
      const body=jsonBody({transactionId:receipt.transactionId,position,name});
      const data=await this.send('/receipt-items/name',{method:'POST',body});
      if(epoch!==this.epoch)return;
      const updated=readReceiptReply(data);
      if(!updated)throw new UnexpectedReply();
      this.showUpdated(updated);
    }catch(error){
      if(epoch!==this.epoch)return;
      this.set({...this.current,status:'failed',reason:classify(error,false).reason,canRetry:false});
    }finally{this.pending--;}
  }
  private showUpdated(updated:SavedReceipt){
    const naming=this.ask?.receiptId===updated.id?this.ask.state:this.current.naming;
    const status=updated.items.length?'saved':'saved_without_items';
    this.set({...this.fresh(status),transactionId:updated.transactionId,receipt:updated,items:updated.items,naming});
  }
  /** Takes the receipt away from its payment. The payment and its amount stay. */
  async remove():Promise<void>{
    const receipt=this.current.receipt;
    if(!receipt){
      this.set(this.fresh('saved_without_items'));
      return;
    }
    const epoch=++this.epoch;
    this.pending++;
    try{
      const body=jsonBody({requestId:newRequestId(),transactionId:receipt.transactionId,replaces:receipt.id,items:[]});
      const data=await this.send('/receipt-items',{method:'POST',body});
      if(epoch!==this.epoch)return;
      const saved=readSaveReply(data);
      this.transactionId=saved.transactionId;
      this.attempt=undefined;
      this.askedReceipts.delete(receipt.id);
      this.set({...this.fresh('saved_without_items'),receipt:null,items:[]});
    }catch(error){
      if(epoch!==this.epoch)return;
      this.set({...this.current,status:'failed',reason:classify(error,false).reason,canRetry:false});
    }finally{this.pending--;}
  }
}
