import {systemMessage} from '../../i18n/system-message';
import {useMobileLanguage} from '../../i18n/mobile-language';
import React,{useEffect,useRef,useState} from 'react';
import {View} from 'react-native';
import NativeLedger from '../../native/specs/NativeLedger';
import NativeSession from '../../native/specs/NativeSession';
import {Action,Card,Copy,DetailModal,MutationStatus} from './FinanceViews';
import {ManualEntryForm,type ManualDraft} from './ManualEntryForm';
import {ReceiptScan} from './ReceiptScan';
import {markReceiptEdits,mergeReceiptScan,type ReceiptEditField,type ReceiptSuggestion} from '../../../../src/domain/receipt';
import type {CategoryCleanup} from './CategoryPicker';
import {formatMoney} from './model';
import type {FinanceController} from './FinanceController';
import type {MutationState,Snapshot} from './contracts';

type Account=Snapshot['accounts'][number];
export type AddRequest={mode:'manual'|'scan';onClose():void;onAccounts():void};
type Match={manualId:string;bankId:string;accountId:string;manualDate:string;bankDate:string;manualMerchant:string;bankMerchant:string;amountMinor:number;currency:string;bankAmountMinor?:number;bankCurrency?:string;category:string;note:string|null;decision:'open'|'confirmed'|'dismissed'|'stale';revision:number};
const matchStatus={open:'Needs review',confirmed:'Duplicate confirmed',dismissed:'Not a duplicate',stale:'Bank entry changed; both records count'};
function today(){const date=new Date();return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,10);}
function initial(accounts:Account[]):ManualDraft{return {accountId:accounts[0]?.id??'',date:today(),merchant:'',amount:'',currency:accounts[0]?.currencies[0]??'',kind:'expense',direction:'out',category:'',note:''};}
async function readMatches() {
  const all:Match[]=[];let page:Match[];
  do {const data=JSON.parse(await NativeLedger.readManualMatches(all.length)) as {matches:Match[]};if(!Array.isArray(data.matches))throw new Error('Invalid match response');page=data.matches;all.push(...page);}while(page.length===200);
  return all;
}
async function pendingManualOperation() {
  let offset=0,found:string|null=null,page:Awaited<ReturnType<typeof NativeSession.readOperations>>;
  do {page=await NativeSession.readOperations({offset,limit:100});found??=page.find(item=>item.kind.startsWith('manual_')&&!['completed','rejected','revision_conflict','failed_local','canceled'].includes(item.status))?.operationId??null;offset+=page.length;} while(page.length===100);
  return found;
}
function accountName(accounts:Account[],id:string) { const account=accounts.find(item=>item.id===id); return account?[account.institution,account.displayName].filter(Boolean).join(' · '):'Account unavailable'; }
function bankAmount(match:Match, locale?: string) { return match.bankAmountMinor!==undefined && match.bankCurrency?` · ${formatMoney(String(match.bankAmountMinor),match.bankCurrency, undefined, locale)}`:''; }
function MatchList({dark,accounts,matches,blocked,onDecide}:{dark:boolean;accounts:Account[];matches:Match[];blocked:boolean;onDecide(match:Match,decision:'confirmed'|'dismissed'):void}) {
  const {t:translateUi,language:locale}=useMobileLanguage();

  if(!matches.length)return null;
  return <><Copy dark={dark} heading>{translateUi("Possible duplicates")}</Copy><Copy dark={dark}>{translateUi("Both entries count until you confirm a duplicate. The bank entry is kept in totals.")}</Copy>{matches.map(match=><View key={`${match.manualId}:${match.bankId}`} style={{gap:6,marginTop:12}}>
    <Copy dark={dark}>{accountName(accounts,match.accountId)}</Copy>
    <Copy dark={dark}>{translateUi("Manual:")} {match.manualDate} · {match.manualMerchant} · {formatMoney(String(match.amountMinor),match.currency, undefined, locale)}</Copy>
    <Copy dark={dark}>{translateUi("Bank:")} {match.bankDate} · {match.bankMerchant}{bankAmount(match, locale)} · {matchStatus[match.decision]}</Copy>
    <Copy dark={dark}>{translateUi("Category:")} {match.category}{match.note?` · ${match.note}`:''}</Copy>
    {match.decision!=='confirmed'&&match.decision!=='stale'?<Action dark={dark} label={translateUi("Confirm duplicate")} disabled={blocked} onPress={()=>onDecide(match,'confirmed')}/>:null}
    {match.decision!=='dismissed'?<Action dark={dark} label={match.decision==='confirmed'?translateUi("Undo confirmation"):translateUi("Not a duplicate")} disabled={blocked} onPress={()=>onDecide(match,'dismissed')}/>:null}
  </View>)}</>;
}
async function loadManualStatus(setMatches:(matches:Match[])=>void,setPending:(pending:string|null)=>void,setMessage:(message:string)=>void) {
  try {setMatches(await readMatches());}catch{setMessage('Could not load possible duplicates.');}
  try {setPending(await pendingManualOperation());}catch{setMessage('Could not check submitted manual changes.');}
}
async function resumeManualOperation(pending:string|null,controller:FinanceController,load:()=>Promise<void>,setMessage:(message:string)=>void) {
  if(!pending)return;
  try{const result=await NativeLedger.resumeManualWrite(pending);await controller.recover();await Promise.all([controller.reload(),load()]);setMessage(result.status==='completed'?'Submitted change saved.':'The submitted change still needs review.');}catch{setMessage('Could not check the submitted change. Try again when connected.');}
}
async function writeManualOperation(action:'create'|'match',body:Record<string,unknown>,id:string,controller:FinanceController,load:()=>Promise<void>,setMessage:(message:string)=>void,onComplete:()=>void) {
    setMessage('');await controller.mutation.submit(id,()=>NativeLedger.startManualWrite(id,action,JSON.stringify(body)),key=>NativeSession.queryOperation({operationId:key}));
    if(controller.mutation.current().status==='completed'){onComplete();await Promise.all([controller.reload(),load()]);setMessage(action==='create'?'Transaction saved.':'Duplicate decision saved.');}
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
type EntryStatusProps={dark:boolean;snapshot:AccountSnapshot;mutation:MutationState;empty:boolean;request:AddRequest;onRetry():void;onCheck():void};
function EntryStatusContent({dark,snapshot,mutation,empty,request,onRetry,onCheck}:EntryStatusProps) {
  const {t:translateUi}=useMobileLanguage();

  if(snapshot.phase==='loading')return <Copy dark={dark}>{translateUi("Loading accounts…")}</Copy>;
  if(snapshot.phase!=='ready'||snapshot.data===null)return <><Copy dark={dark}>{translateUi("Accounts are unavailable. Refresh and try again.")}</Copy>
    <Action dark={dark} label={translateUi("Refresh accounts")} onPress={onRetry}/></>;
  if(empty)return <><Copy dark={dark}>{translateUi("Add an account before recording a transaction.")}</Copy>
    <Action dark={dark} label={translateUi("Open Accounts")} onPress={request.onAccounts}/></>;
  return <><MutationStatus dark={dark} mutation={mutation}/>
    {mutation.status!=='checking'?<Action dark={dark} label={translateUi("Check pending changes")} onPress={onCheck}/>:null}</>;
}
function EntryStatus(props:EntryStatusProps) {
  const {t:translateUi}=useMobileLanguage();

  return <DetailModal dark={props.dark} title={translateUi("Add transaction")} onClose={props.request.onClose} dismissOutside compactClose closeLabel="Close">
    <EntryStatusContent {...props}/>
  </DetailModal>;
}

type DraftProps={dark:boolean;accounts:Account[];mutation:MutationState;request:AddRequest;onCreate(draft:ManualDraft):void;onCategoryCleanup?(cleanup:CategoryCleanup):Promise<boolean>|void};
function AddDraft({dark,accounts,mutation,request,onCreate,onCategoryCleanup}:DraftProps) {
  const [draft,setDraft]=useState<ManualDraft>(()=>initial(accounts));
  const [preparing,setPreparing]=useState(request.mode==='scan');
  const [scanBusy,setScanBusy]=useState(false);
  const [confirmedCurrency,setConfirmedCurrency]=useState<string|null|undefined>(undefined);
  const scanEdits=useRef(new Set<ReceiptEditField>());
  const editDraft=(next:ManualDraft)=>{markReceiptEdits(draft,next,scanEdits.current);setDraft(next);};
  const receiveReceipt=(value:ReceiptSuggestion,clearMissingDate=true,clearMissingAmount=true)=>{
    setDraft(current=>mergeReceiptScan(current,value,scanEdits.current,{allowed:['CAD','USD'],clearMissingDate,clearMissingAmount}));
    setConfirmedCurrency(null);
    setPreparing(false);
  };
  const receipt=<ReceiptScan dark={dark} disabled={mutation.blocked} preparing={preparing} allowRescan={request.mode==='scan'}
    onBusy={setScanBusy} onResult={receiveReceipt} onInitialCancel={request.onClose} onEnterManually={()=>setPreparing(false)}/>;
  return <ManualEntryForm dark={dark} accounts={accounts} draft={draft} onDraft={editDraft} mutation={mutation} onSave={()=>onCreate(draft)}
    onClose={request.onClose} onCategoryCleanup={onCategoryCleanup} receipt={receipt} preparing={preparing} scanBusy={scanBusy}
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

function AddTransaction({dark,controller,request,onCreate,onCategoryCleanup}:{dark:boolean;controller:FinanceController;request:AddRequest;onCreate(draft:ManualDraft):void;onCategoryCleanup?:DraftProps['onCategoryCleanup']}) {
  const snapshot=controller.snapshot.current(),mutation=controller.mutation.current();
  const accounts=(snapshot.data?.accounts??[]).filter(account=>account.currencies.length>0);
  const accountsReady=snapshot.phase==='ready'&&snapshot.data!==null;
  const ready=accountsReady&&accounts.length>0&&!mutation.blocked;
  const {started,expired}=useEntryStarted(ready,snapshot.phase==='locked',request.onClose);
  if(expired)return null;
  if(!started&&!ready){
    return <EntryStatus dark={dark} snapshot={snapshot} mutation={mutation} empty={accountsReady&&accounts.length===0} request={request}
      onRetry={()=>{void controller.reload();}} onCheck={()=>{void controller.recover();}}/>;
  }
  return <AddDraft dark={dark} accounts={accounts} mutation={{...mutation,blocked:!ready}} request={request} onCreate={onCreate} onCategoryCleanup={onCategoryCleanup}/>;
}

function canCreateTransaction(controller:FinanceController,accountId:string) {
  const snapshot=controller.snapshot.current();
  if(controller.mutation.current().blocked||snapshot.phase!=='ready')return false;
  const account=snapshot.data?.accounts.find(item=>item.id===accountId);
  return Boolean(account?.currencies.length);
}

export function ManualTransactions({dark,controller,operationId,addRequest,onCategoryCleanup}:{dark:boolean;controller:FinanceController;operationId:()=>string;addRequest:AddRequest|null;onCategoryCleanup?:DraftProps['onCategoryCleanup']}){
  const accounts=controller.snapshot.current().data?.accounts??[];
  const [matches,setMatches]=useState<Match[]>([]),[message,setMessage]=useState(''),[pending,setPending]=useState<string|null>(null);
  const load=()=>loadManualStatus(setMatches,setPending,setMessage);
  useEffect(()=>{void load();const subscription=NativeLedger.onChanged(()=>{void load();});return()=>subscription.remove();},[]);
  const create=(draft:ManualDraft)=>{
    if(!canCreateTransaction(controller,draft.accountId))return;
    const id=operationId();
    void writeManualOperation('create',{...draft,requestId:id,note:draft.note.trim()||null},id,controller,load,setMessage,()=>addRequest?.onClose());
  };
  const decide=(match:Match,decision:'confirmed'|'dismissed')=>{
    const id=operationId();
    void writeManualOperation('match',{manualId:match.manualId,bankId:match.bankId,decision,expectedRevision:match.revision},id,controller,load,setMessage,()=>{});
  };
  return <>
    <ManualStatus dark={dark} message={message} pending={pending} matches={matches} accounts={accounts} blocked={controller.mutation.current().blocked}
      onRefresh={()=>{setMessage('');void load();}} onResume={()=>{void resumeManualOperation(pending,controller,load,setMessage);}} onDecide={decide}/>
    {addRequest?<AddTransaction key={addRequest.mode} dark={dark} controller={controller} request={addRequest} onCreate={create} onCategoryCleanup={onCategoryCleanup}/>:null}
  </>;
}
