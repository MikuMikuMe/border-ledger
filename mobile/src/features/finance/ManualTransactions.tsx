import type {PurchaseOwner} from '../../../../shared/purchase-description';
import {draftCopy,newManualDraft,noticeTime,type PostingChoice} from '../../../../shared/manual-draft';
import {useManualConfirmation} from './ManualConfirmation';
import {systemMessage} from '../../i18n/system-message';
import {useMobileLanguage} from '../../i18n/mobile-language';
import React,{useEffect,useRef,useState} from 'react';
import {View,type TextInput} from 'react-native';
import NativeLedger from '../../native/specs/NativeLedger';
import NativeSession from '../../native/specs/NativeSession';
import {Action,Card,Copy,DetailModal,MutationStatus} from './FinanceViews';
import {ManualEntryForm,type ManualDraft} from './ManualEntryForm';
import {ReceiptScan,ScanStatus,type ScanFeedback} from './ReceiptScan';
import {markReceiptEdits,mergeReceiptScan,type ReceiptEditField,type ReceiptSuggestion} from '../../../../src/domain/receipt';
import type {CategoryCleanup} from './CategoryPicker';
import {signedAmount,usable} from './model';
import type {FinanceController} from './FinanceController';
import type {MutationState,Snapshot,Operation} from './contracts';

type Account=Snapshot['accounts'][number];
export type AddRequest={mode:'manual'|'scan';onClose():void;onAccounts():void};
type Match={manualId:string;bankId:string;accountId:string;manualDate:string;bankDate:string;manualMerchant:string;bankMerchant:string;amountMinor:number;currency:string;bankAmountMinor?:number;bankCurrency?:string;category:string;note:string|null;decision:'open'|'confirmed'|'dismissed'|'stale';revision:number};
const matchStatus={open:'Needs review',confirmed:'Duplicate confirmed',dismissed:'Not a duplicate',stale:'Bank entry changed; both records count'};
const LEDGER_BUSY_MESSAGE='The ledger database is busy right now. Your data is safe. Try again shortly.';
/** The expensive matches join must never be re-issued while an identical load is in flight. */
let sharedMatchesLoad:Promise<Match[]>|null=null;
function matchesFailureMessage(error:unknown):string {
  const code=(error as {code?:unknown})?.code;
  const message=error instanceof Error?error.message:'';
  // Only the ledger's own ledger_unavailable busy response gets the busy copy;
  // native_unavailable (unrelated 5xx/oversize) stays on the generic message.
  return code==='ledger_unavailable'||message.includes(LEDGER_BUSY_MESSAGE)
    ? LEDGER_BUSY_MESSAGE : 'Could not load possible duplicates. Refresh and try again.';
}
function readMatchesShared() {
  if (!sharedMatchesLoad) {
    sharedMatchesLoad=(async()=>{
      const all:Match[]=[];let page:Match[];
      do {const data=JSON.parse(await NativeLedger.readManualMatches(all.length)) as {matches:Match[]};if(!Array.isArray(data.matches))throw new Error('Invalid match response');page=data.matches;all.push(...page);}while(page.length===200);
      return all;
    })().finally(()=>{sharedMatchesLoad=null;});
  }
  return sharedMatchesLoad;
}
async function readMatches() { return readMatchesShared(); }
async function pendingManualOperation() {
  let offset=0,found:string|null=null,page:Awaited<ReturnType<typeof NativeSession.readOperations>>;
  do {page=await NativeSession.readOperations({offset,limit:100});found??=page.find(item=>item.kind.startsWith('manual_')&&!['completed','rejected','revision_conflict','failed_local','canceled'].includes(item.status))?.operationId??null;offset+=page.length;} while(page.length===100);
  return found;
}
function accountName(accounts:Account[],id:string) { const account=accounts.find(item=>item.id===id); return account?[account.institution,account.displayName].filter(Boolean).join(' · '):null; }
function bankAmount(match:Match, locale?: string) { return match.bankAmountMinor!==undefined && match.bankCurrency?` · ${signedAmount(String(match.bankAmountMinor),match.bankCurrency,locale)}`:''; }
function MatchList({dark,accounts,matches,blocked,onDecide}:{dark:boolean;accounts:Account[];matches:Match[];blocked:boolean;onDecide(match:Match,decision:'confirmed'|'dismissed'):void}) {
  const {t:translateUi,language:locale}=useMobileLanguage();

  if(!matches.length)return null;
  return <><Copy dark={dark} heading>{translateUi("Possible duplicates")}</Copy><Copy dark={dark}>{translateUi("Both entries count until you confirm a duplicate. The bank entry is kept in totals.")}</Copy>{matches.map(match=><View key={`${match.manualId}:${match.bankId}`} style={{gap:6,marginTop:12}}>
    <Copy dark={dark}>{accountName(accounts,match.accountId)??translateUi('Account unavailable')}</Copy>
    <Copy dark={dark}>{translateUi("Manual:")} {match.manualDate} · {match.manualMerchant} · {signedAmount(String(match.amountMinor),match.currency,locale)}</Copy>
    <Copy dark={dark}>{translateUi("Bank:")} {match.bankDate} · {match.bankMerchant}{bankAmount(match, locale)} · {matchStatus[match.decision]}</Copy>
    <Copy dark={dark}>{translateUi("Category:")} {match.category}{match.note?` · ${match.note}`:''}</Copy>
    {match.decision!=='confirmed'&&match.decision!=='stale'?<Action dark={dark} label={translateUi("Confirm duplicate")} disabled={blocked} onPress={()=>onDecide(match,'confirmed')}/>:null}
    {match.decision!=='dismissed'?<Action dark={dark} label={match.decision==='confirmed'?translateUi("Undo confirmation"):translateUi("Not a duplicate")} disabled={blocked} onPress={()=>onDecide(match,'dismissed')}/>:null}
  </View>)}</>;
}
async function loadManualStatus(setMatches:(matches:Match[])=>void,setPending:(pending:string|null)=>void,setMessage:(message:string)=>void) {
  try {setMatches(await readMatches());}catch(error){setMessage(matchesFailureMessage(error));}
  try {setPending(await pendingManualOperation());}catch{setMessage('Could not check submitted manual changes.');}
}
async function resumeManualOperation(pending:string|null,controller:FinanceController,load:()=>Promise<void>,setMessage:(message:string)=>void) {
  if(!pending)return;
  try{const result=await NativeLedger.resumeManualWrite(pending);await controller.recover();await Promise.all([controller.reload(),load()]);setMessage(result.status==='completed'?'Submitted change saved.':'The submitted change still needs review.');}catch{setMessage('Could not check the submitted change. Try again when connected.');}
}
async function matchingOperation(id:string,reply:Promise<Operation|null>){
  const result=await reply;
  if(result?.operationId!==id)throw Error('Operation mismatch');
  return result;
}
function submitManual(controller:FinanceController,id:string,action:string,body:Record<string,unknown>){
  return controller.mutation.submit(id,
    ()=>matchingOperation(id,NativeLedger.startManualWrite(id,action,JSON.stringify(body))),
    key=>matchingOperation(key,NativeSession.queryOperation({operationId:key})));
}
async function writeManualOperation(action:'create'|'match',body:Record<string,unknown>,id:string,controller:FinanceController,load:()=>Promise<void>,setMessage:(message:string)=>void,onComplete:(result:Operation|null|undefined)=>void) {
    setMessage('');const result=await submitManual(controller,id,action,body);
    if(result?.status==='completed'){
      onComplete(result);
      if(action==='match')setMessage('Duplicate decision saved.');
      await Promise.all([controller.reload(),load()]);
    }
}
function ManualStatus({dark,message,pending,matches,accounts,blocked,onRefresh,onResume,onDecide}:{dark:boolean;message:string;pending:string|null;matches:Match[];accounts:Account[];blocked:boolean;onRefresh():void;onResume():void;onDecide(match:Match,decision:'confirmed'|'dismissed'):void}) {
  const {t:translateUi}=useMobileLanguage();

  if(![message,pending,matches.length].some(Boolean))return null;
  return <Card dark={dark}>
    {message?<Copy dark={dark}>{systemMessage(translateUi,message)}</Copy>:null}
    {message?<Action dark={dark} label={translateUi("Refresh manual transaction status")} onPress={onRefresh}/>:null}
    {pending?<Action dark={dark} label={translateUi("Retry submitted manual change")} onPress={onResume}/>:null}
    <MatchList dark={dark} accounts={accounts} matches={matches} blocked={blocked} onDecide={onDecide}/>
  </Card>;
}
type AccountSnapshot=ReturnType<FinanceController['snapshot']['current']>;
type EntryStatusProps={dark:boolean;snapshot:AccountSnapshot;mutation:MutationState;empty:boolean;request:AddRequest;onRetry():void;onCheck():void;onResend?():void};
function EntryStatusContent({dark,snapshot,mutation,empty,request,onRetry,onCheck,onResend}:EntryStatusProps) {
  const {t:translateUi}=useMobileLanguage();

  // Only the first load has no account on screen; a reload keeps the form as it is.
  if(snapshot.phase==='loading'&&snapshot.data===null)return <Copy dark={dark}>{translateUi("Loading accounts…")}</Copy>;
  if(!usable(snapshot)||snapshot.data===null)return <><Copy dark={dark}>{translateUi("Accounts are unavailable. Refresh and try again.")}</Copy>
    <Action dark={dark} label={translateUi("Refresh accounts")} onPress={onRetry}/></>;
  if(empty)return <><Copy dark={dark}>{translateUi("Add an account before recording a transaction.")}</Copy>
    <Action dark={dark} label={translateUi("Open Accounts")} onPress={request.onAccounts}/></>;
  // Resending can record the payment, so the button must not call it a check.
  if(onResend)return <><Copy dark={dark} error>{translateUi("Save status is unknown. Retry this same entry to check safely.")}</Copy>
    <Action dark={dark} label={translateUi("Retry submitted manual change")} onPress={onResend}/></>;
  return <><MutationStatus dark={dark} mutation={mutation}/>
    {mutation.status!=='checking'?<Action dark={dark} label={translateUi("Check pending changes")} onPress={onCheck}/>:null}</>;
}
function EntryStatus(props:EntryStatusProps) {
  const {t:translateUi}=useMobileLanguage();

  return <DetailModal inWindow dark={props.dark} title={translateUi("Add transaction")} onClose={props.request.onClose} dismissOutside compactClose closeLabel="Close">
    <EntryStatusContent {...props}/>
  </DetailModal>;
}

type RecoveryProps={owner?:PurchaseOwner|null;last?:PostingChoice;onRetry?():void};
type DraftProps=RecoveryProps&{timeZone?:string;dark:boolean;accounts:Account[];history:Snapshot['transactions'];mutation:MutationState;request:AddRequest;onCreate(draft:ManualDraft):void};
function AddDraft({dark,owner,accounts,history,mutation,request,onCreate,last,timeZone,onRetry}:DraftProps) {
  const [draft,setDraft]=useState<ManualDraft>(()=>newManualDraft(accounts,last,timeZone));
  const [preparing,setPreparing]=useState(request.mode==='scan');
  const [scanBusy,setScanBusy]=useState(false);
  const amountRef=useRef<React.ComponentRef<typeof TextInput>>(null);
  const [scanFeedback,setScanFeedback]=useState<ScanFeedback|null>(null);
  const [scanRequest,setScanRequest]=useState(0);
  const [confirmedCurrency,setConfirmedCurrency]=useState<string|null|undefined>(undefined);
  const scanEdits=useRef(new Set<ReceiptEditField>());
  const editDraft=(next:ManualDraft)=>{markReceiptEdits(draft,next,scanEdits.current);setDraft(next);};
  const receiveReceipt=(value:ReceiptSuggestion,clearMissingDate=true,clearMissingAmount=true)=>{
    setDraft(current=>mergeReceiptScan(current,value,scanEdits.current,{allowed:['CAD','USD'],clearMissingDate,clearMissingAmount}));
    setConfirmedCurrency(null);
    setPreparing(false);
  };
  const receipt=<ReceiptScan dark={dark} disabled={mutation.blocked} preparing={preparing} allowRescan={request.mode==='scan'} scanRequest={scanRequest}
    onLocalStatus={request.mode==='manual'?setScanFeedback:undefined} onBusy={setScanBusy} onResult={receiveReceipt} onInitialCancel={request.onClose} onEnterManually={()=>{setPreparing(false);amountRef.current?.focus();}}/>;
  return <ManualEntryForm owner={owner} timeZone={timeZone} onRetry={onRetry} amountRef={amountRef} dark={dark} history={history} accounts={accounts} draft={draft} onDraft={editDraft} mutation={mutation} onSave={()=>onCreate(draft)}
    scanFeedback={scanFeedback&&<ScanStatus dark={dark} {...scanFeedback}/>}
    onClose={request.onClose} onScan={request.mode==='manual'?()=>setScanRequest(count=>count+1):undefined} receipt={receipt} preparing={preparing} scanBusy={scanBusy}
    currencyConfirmed={confirmedCurrency===undefined||confirmedCurrency===draft.currency} onConfirmCurrency={()=>setConfirmedCurrency(draft.currency)}/>;
}

function useEntryStarted(ready:boolean,locked:boolean,onClose:()=>void) {
  const [started,setStarted]=useState(ready);
  const expired=started&&locked;
  useEffect(()=>{
    if(expired)onClose();
    else if(ready)setStarted(true);
  },[expired,ready,onClose]);
  return {started,expired};
}

function entryAccounts(snapshot:AccountSnapshot){
  const accounts=(snapshot.data?.accounts??[]).filter(account=>account.currencies.length>0);
  const loaded=usable(snapshot)&&snapshot.data!==null;
  return {accounts,empty:loaded&&!accounts.length,available:loaded&&accounts.length>0};
}
function entryHistory(snapshot:AccountSnapshot){return snapshot.data?.transactions??[];}
function AddTransaction({dark,owner,controller,request,onCreate,last,onRetry}:RecoveryProps&{dark:boolean;controller:FinanceController;request:AddRequest;onCreate(draft:ManualDraft):void}) {
  const snapshot=controller.snapshot.current(),mutation=controller.mutation.current();
  const {accounts,empty,available}=entryAccounts(snapshot);
  const ready=available&&!mutation.blocked;
  const {started,expired}=useEntryStarted(ready,snapshot.phase==='locked',request.onClose);
  if(expired)return null;
  if(!started&&!ready){
    return <EntryStatus dark={dark} snapshot={snapshot} mutation={mutation} empty={empty} request={request}
      onRetry={()=>{void controller.reload();}} onCheck={()=>{void controller.recover();}} onResend={onRetry}/>;
  }
  return <AddDraft owner={owner} last={last} timeZone={snapshot.data?.timeZone} onRetry={onRetry} dark={dark} history={entryHistory(snapshot)} accounts={accounts} mutation={{...mutation,blocked:!ready}} request={request} onCreate={onCreate}/>;
}

function canCreateTransaction(controller:FinanceController,accountId:string) {
  const snapshot=controller.snapshot.current();
  if(controller.mutation.current().blocked||!usable(snapshot))return false;
  const account=snapshot.data?.accounts.find(item=>item.id===accountId);
  return Boolean(account?.currencies.length);
}

type ManualProps={owner?:PurchaseOwner|null;dark:boolean;controller:FinanceController;operationId:()=>string;addRequest:AddRequest|null;overview?:boolean;onCategoryCleanup?(cleanup:CategoryCleanup):Promise<boolean>|void};

const dropped=['rejected','revision_conflict','failed_local','canceled'];
function useManualSave({controller,operationId,addRequest}:ManualProps,load:()=>Promise<void>,message:(value:string)=>void){
  const [confirmation,confirm]=useManualConfirmation();
  const [pending,setPending]=useState<{id:string;last:PostingChoice}>();
  const writing=useRef(false);
  function complete(last:PostingChoice,result?:Operation|null){
    setPending(undefined);
    confirm({status:'saved',transactionId:result?.resultId??undefined,last});
    addRequest?.onClose();
  }
  // The phone's journal knows what became of a save whose answer never reached this screen.
  async function settle({id,last}:NonNullable<typeof pending>){
    try{
      const result=await NativeSession.queryOperation({operationId:id});
      if(result?.status==='completed')complete(last,result);
      else if(!result||dropped.includes(result.status))setPending(undefined);
    }catch{message('Could not check the submitted change. Try again when connected.');}
  }
  async function create(draft:ManualDraft){
    if(writing.current)return;
    if(pending)return settle(pending);
    if(!canCreateTransaction(controller,draft.accountId))return;
    const id=operationId(),last={accountId:draft.accountId,currency:draft.currency};
    writing.current=true;
    try{
      const body={...draft,requestId:id,note:draft.note.trim()||null};
      await writeManualOperation('create',body,id,controller,load,message,result=>complete(last,result));
      if(controller.mutation.current().status==='reconciliation_required'){setPending({id,last});await load();}
    }finally{writing.current=false;}
  }
  async function retry(){
    if(writing.current||!pending)return;
    writing.current=true;
    try{
      const result=await matchingOperation(pending.id,NativeLedger.resumeManualWrite(pending.id));
      if(result.status==='completed')complete(pending.last,result);
      if(dropped.includes(result.status))setPending(undefined);
      await controller.recover();
      await Promise.all([controller.reload(),load()]);
    }catch{message('Could not check the submitted change. Try again when connected.');}
    finally{writing.current=false;}
  }
  async function undo(){
    if(writing.current||controller.mutation.current().blocked)return;
    if(!confirmation.transactionId)return;
    writing.current=true;
    const id=operationId(),body={transactionId:confirmation.transactionId,expectedRevision:0,requestId:id};
    try{
      const result=await submitManual(controller,id,'delete',body);
      const removed=result?.status==='completed';
      confirm({...confirmation,status:removed?'undone':'check'});
      await Promise.all([controller.reload(),load()]);
    }finally{writing.current=false;}
  }
  useEffect(()=>{
    if(confirmation.status!=='undone')return;
    const timer=setTimeout(()=>confirm(current=>current.status==='undone'?{last:current.last}:current),noticeTime);
    return ()=>clearTimeout(timer);
  },[confirmation.status,confirm]);
  // Another screen or a background check can settle the change. Then it must not claim the next draft.
  const {blocked}=controller.mutation.current(),unresolved=pending&&blocked;
  useEffect(()=>{if(pending&&!blocked&&!writing.current)void settle(pending);},[pending,blocked]);
  return {confirmation,create,undo,onRetry:unresolved?retry:undefined};
}

function Confirmation({dark,save,blocked}:{dark:boolean;save:ReturnType<typeof useManualSave>;blocked:boolean}){
  const {t,language}=useMobileLanguage();
  const {status,transactionId}=save.confirmation;
  if(!status)return null;
  return <View style={{flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:16}}>
    <View style={{flex:1}} accessibilityLiveRegion="polite"><Copy dark={dark}>{status==='saved'?t('Transaction saved.'):draftCopy(language,status)}</Copy></View>
    {status==='saved'&&transactionId&&<Action dark={dark} label={draftCopy(language,'undo')} disabled={blocked} onPress={save.undo}/>}
  </View>;
}

export function ManualTransactions(props:ManualProps){
  const {dark,controller,operationId,addRequest,overview}=props;
  const accounts=controller.snapshot.current().data?.accounts??[];
  const [matches,setMatches]=useState<Match[]>([]),[message,setMessage]=useState(''),[pending,setPending]=useState<string|null>(null);
  const load=()=>overview?pendingManualOperation().then(setPending,()=>{}):loadManualStatus(setMatches,setPending,setMessage);
  // Background ledger changes must not poll the expensive matches join. Only the
  // pending-operation check (cheap journal read) refreshes; matches reload on
  // mount or after a mutation through `load`.
  useEffect(()=>{
    void load();const subscription=NativeLedger.onChanged(()=>{
      void pendingManualOperation().then(setPending,()=>{});
    });return()=>subscription.remove();
  },[overview]);
  const save=useManualSave(props,load,setMessage);
  const blocked=controller.mutation.current().blocked;
  const decide=(match:Match,decision:'confirmed'|'dismissed')=>{
    const id=operationId();
    void writeManualOperation('match',{manualId:match.manualId,bankId:match.bankId,decision,expectedRevision:match.revision},id,controller,load,setMessage,()=>{});
  };
  return <>
    {!addRequest&&<Confirmation dark={dark} save={save} blocked={blocked}/>}
    <ManualStatus dark={dark} message={message} pending={pending} matches={matches} accounts={accounts} blocked={blocked}
      onRefresh={()=>{setMessage('');void load();}} onResume={()=>{void (save.onRetry?.()??resumeManualOperation(pending,controller,load,setMessage));}} onDecide={decide}/>
    {addRequest?<AddTransaction owner={props.owner} key={JSON.stringify([addRequest.mode,props.owner?.userId,props.owner?.ledgerId])} dark={dark} controller={controller} request={addRequest} onCreate={save.create} last={save.confirmation.last} onRetry={save.onRetry}/>:null}
  </>;
}
