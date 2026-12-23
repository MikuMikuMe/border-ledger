import {useMobileLanguage} from '../../i18n/mobile-language';
import React,{useState} from 'react';
import {View} from 'react-native';
import {Action,Copy} from './FinanceViews';
import {activityCopy} from '../../../../shared/activity-copy';
import NativeLedger from '../../native/specs/NativeLedger';
import NativeSession from '../../native/specs/NativeSession';
import {ManualEntryForm,type ManualDraft} from './ManualEntryForm';
import {useRetireSavedPayment} from './ManualConfirmation';
import {systemMessage} from '../../i18n/system-message';
import {signedAmount} from './model';
import {transactionDraft} from './transactionDraft';
import type {MutationState,Transaction} from './contracts';
import type {FinanceController} from './FinanceController';
import type {CategoryCleanup} from './CategoryPicker';

function editorMutation(state:MutationState,conflict:boolean):MutationState {
 return {...state,blocked:state.blocked||conflict,status:state.status==='revision_conflict'?'ready':state.status};
}
function editorRecovery(conflict:boolean,failed:boolean,refresh:()=>void) {
 if(conflict)return {message:failed?'Transaction unavailable. Close and refresh Activity to find the latest record.':'This transaction changed elsewhere. Refresh to review the latest values.',onRefresh:refresh};
 return undefined;
}
type Props={dark:boolean;transaction:Transaction;controller:FinanceController;operationId:()=>string;onClose():void;onSaved():void;onCategoryCleanup(cleanup:CategoryCleanup):Promise<boolean>};
async function reviewLatest(controller:FinanceController,id:string,review:(row:Transaction)=>void,fail:()=>void){
 try{
  const row=await controller.refreshTransaction(id);
  if(!row)return fail();
  transactionDraft(row);
  review(row);
 }catch{fail();}
}

function availableAccounts(controller:FinanceController){
 return controller.snapshot.current().data?.accounts??[];
}

export function TransactionEditor({dark,transaction,controller,operationId,onClose,onSaved}:Props) {
 const retireSavedPayment=useRetireSavedPayment();
 const [latest,setLatest]=useState<Transaction|null>(null);
 const [draft,setDraft]=useState<ManualDraft>(()=>transactionDraft(transaction));
 const [current,setCurrent]=useState(transaction),[conflict,setConflict]=useState(false),[refreshFailed,setRefreshFailed]=useState(false),[formVersion,setFormVersion]=useState(0);
 const save=async()=>{
  if(current.editRevision==null||conflict)return;
  const id=operationId();
  const body={...draft,transactionId:current.id,requestId:id,expectedRevision:current.editRevision,expectedAnnotationRevision:current.revision,note:draft.note.trim()||null};
  await controller.mutation.submit(id,()=>NativeLedger.startManualWrite(id,'edit',JSON.stringify(body)),key=>NativeSession.queryOperation({operationId:key}));
  if(controller.mutation.current().status==='completed'){retireSavedPayment(current.id);onSaved();onClose();await controller.reload();}
  else if(controller.mutation.current().status==='revision_conflict')setConflict(true);
 };
 const refresh=()=>reviewLatest(controller,current.id,setLatest,()=>setRefreshFailed(true));
 function choose(value:Transaction,keep:boolean){
  setCurrent(value);
  if(!keep){setDraft(transactionDraft(value));setFormVersion(version=>version+1);}
  setLatest(null);setRefreshFailed(false);setConflict(false);
 }
 const accounts=availableAccounts(controller);
 const comparison=latest&&<ConflictPreview dark={dark} latest={latest} choose={choose} controller={controller}/>;
 const state=controller.mutation.current();
 const mutation=editorMutation(state,conflict);
 const recovery=latest?undefined:editorRecovery(conflict,refreshFailed,refresh);
 return <ManualEntryForm key={formVersion} dark={dark} mode="edit" accounts={accounts} receipt={comparison} draft={draft} onDraft={setDraft} mutation={mutation} recovery={recovery} onSave={()=>{void save();}} onClose={onClose}/>;
}

function ConflictPreview({dark,latest,choose,controller}:Pick<Props,'dark'|'controller'>&{latest:Transaction;choose(value:Transaction,keep:boolean):void}){
 const {language,t}=useMobileLanguage();
 const text=activityCopy(language);
 const accounts=availableAccounts(controller);
 return <View style={{gap:8}} accessibilityLiveRegion="polite">
  <Copy dark={dark} heading>{text('current')}</Copy>
  <Copy dark={dark}>{[latest.merchant,latest.occurredAt.slice(0,10),accounts.find(a=>a.id===latest.accountId)?.displayName,
   latest.category,systemMessage(t,latest.kind.charAt(0).toUpperCase()+latest.kind.slice(1)),latest.sourceAmountMinor&&signedAmount(latest.sourceAmountMinor,latest.currency,language),latest.note].filter(Boolean).join(' · ')}</Copy>
  <Copy dark={dark}>{text('review')}</Copy>
  <Action dark={dark} label={text('keep')} onPress={()=>choose(latest,true)}/>
  <Action dark={dark} label={text('latest')} onPress={()=>choose(latest,false)}/>
 </View>;
}
