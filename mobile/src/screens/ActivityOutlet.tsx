import NativeLedger,{type TransactionOriginal} from '../native/specs/NativeLedger';
import {readMobileChart} from '../features/finance/spendingGroups';
import {activityCopy} from '../../../shared/activity-copy';
import {scopeLabel} from '../../../shared/i18n/ask-scope';
import {systemMessage} from '../i18n/system-message';
import {errorState,matchesAccount,signedAmount} from '../features/finance/model';
import {useCategoryList} from '../features/finance/CategoryPicker';
import {activityRows,authorizedSelection,matchesPayment,type ActivityRows} from '../../../shared/activity-evidence';
import type {HomeNavigation} from '../../../shared/pulse-navigation';
import React,{useState} from 'react';
import {View} from 'react-native';
import {useMobileLanguage} from '../i18n/mobile-language';
import {TransactionEditor} from '../features/finance/TransactionEditor';
import type {FinanceController as FinanceControllerInstance} from '../features/finance/FinanceController';
import type {Transaction} from '../features/finance/contracts';
import type {CategoryCleanup} from '../features/finance/CategoryPicker';
import {RecentlyDeleted} from '../features/finance/RecentlyDeleted';
import {Action,Copy,ActivityView} from '../features/finance/FinanceViews';
import {ManualTransactions,type AddRequest} from '../features/finance/ManualTransactions';
import {useRetireSavedPayment} from '../features/finance/ManualConfirmation';
import {confirmTransactionDeletion,operationId,refreshCategoryActivity,refreshCategoryCleanedTransaction} from './financeActions';
import type {ChartSeries} from '../../../shared/spending-series';
import type {EvidenceScope} from '../../../shared/pulse-navigation';

function OriginalRecord({dark,id,controller}:{dark:boolean;id:string;controller:FinanceControllerInstance}){
  const {language,t}=useMobileLanguage(),text=activityCopy(language);
  const [open,setOpen]=useState(false);
  const {source,failed}=useOriginal(open,id);
  const account=controller.snapshot.current().data?.accounts.find(row=>row.id===source?.accountId)?.displayName;
  return <>
    <Action dark={dark} variant="disclosure" label={text('original')} expanded={open} onPress={()=>setOpen(value=>!value)}/>
    {open&&(source?<><Copy dark={dark}>{source.merchant} · {signedAmount(source.amountMinor,source.currency,language)}</Copy>
      <Copy dark={dark} muted>{[source.date,account??t('Unavailable'),systemMessage(t,source.kind.charAt(0).toUpperCase()+source.kind.slice(1))].join(' · ')}</Copy></>:
      <Copy dark={dark} error={failed}>{failed?text('unavailable'):t('Loading')}</Copy>)}
  </>;
}

type ScopeProps={identity:HomeNavigation['identity'];onAsk?:HomeNavigation['ask'];evidence?:EvidenceScope};

type EvidenceSnapshot={
  scope?:EvidenceScope;
  rows:ActivityRows;
  selection?:EvidenceScope['selection'];
  onRestored?:()=>void;
  retry?:()=>void;
};

function useOriginal(open:boolean,id:string){
  const [source,setSource]=useState<TransactionOriginal|null>(null),[failed,setFailed]=useState(false);
  React.useEffect(()=>{
    if(!open)return;
    let active=true;
    setFailed(false);setSource(null);
    void NativeLedger.readTransactionOriginal(id).then(row=>{if(active)setSource(row);}).catch(()=>{if(active)setFailed(true);});
    return ()=>{active=false;};
  },[open,id]);
  return {source,failed};
}

function draftFor(row:Transaction){
  return {category:row.category??'',note:row.note??''};
}

function renewsEvidence(evidence?:EvidenceScope){
  if(!evidence)return false;
  if(evidence.returnKey!=='overview')return false;
  if(evidence.paymentId)return false;
  if(evidence.budgetMode)return false;
  return evidence.budgetRevision===undefined;
}

function restoreSelection(selection:NonNullable<EvidenceScope['selection']>,evidence?:EvidenceScope){
  // Only a live Overview list can advance its report pin after a local restore.
  if(!renewsEvidence(evidence))return selection;
  return {...selection,revision:undefined,coverage:undefined};
}

function evidenceSnapshot(chart:ChartSeries|null,scope:EvidenceScope|undefined,refresh:()=>void):EvidenceSnapshot{
  const rows=activityRows(chart,scope);
  return {scope,rows,selection:chart?.scope,onRestored:rows instanceof Map?refresh:undefined};
}

function currentSnapshot(snapshot:EvidenceSnapshot|undefined,evidence:EvidenceScope|undefined):EvidenceSnapshot{
  return snapshot&&snapshot.scope===evidence?snapshot:{rows:'loading'};
}

function useActivityEvidence({identity,evidence}:ScopeProps):EvidenceSnapshot{
  const selection=authorizedSelection(identity,evidence);
  const [snapshot,setSnapshot]=useState<EvidenceSnapshot>();
  React.useEffect(()=>{
    setSnapshot(undefined);
    if(!selection)return;
    const next=restoreSelection(selection,evidence);
    let active=true,sequence=0;
    const read=async(request:NonNullable<EvidenceScope['selection']>)=>{
      const token=++sequence;
      let lost=false;
      const chart=await readMobileChart(NativeLedger,request).catch(error=>{lost=errorState(error).phase!=='locked';return null;});
      if(!active||sequence!==token)return;
      if(lost){setSnapshot({scope:evidence,rows:'failed',retry:()=>{setSnapshot(undefined);void read(request);}});return;}
      setSnapshot(evidenceSnapshot(chart,evidence,refresh));
    };
    function refresh(){
      if(!active)return;
      setSnapshot(undefined);
      void read(next);
    }
    void read(selection);
    return ()=>{active=false;};
  },[evidence,selection]);
  if(!selection)return {rows:selection};
  return currentSnapshot(snapshot,evidence);
}

function matchesEvidence(row:Transaction,rows:ActivityRows){
  if(rows===undefined)return true;
  return matchesPayment({...row,date:row.occurredAt.slice(0,10),annotationRevision:row.revision,amountMinor:row.sourceAmountMinor},rows);
}

type ActivityState=ReturnType<FinanceControllerInstance['activity']['current']>;
const lostList=({phase}:ActivityState)=>['offline','error'].includes(phase);

function retryLost(retryEvidence:EvidenceSnapshot['retry'],controller:FinanceControllerInstance){
  if(!retryEvidence)return undefined;
  return ()=>{retryEvidence();if(lostList(controller.activity.current()))void controller.reload();};
}

function scopedState(activity:ActivityState,rows:ActivityRows){
  // The selection's own message and Retry already cover a list that failed with it.
  if(rows==='failed'&&lostList(activity))return {phase:'ready' as const,data:null,message:null};
  if(rows===undefined||!activity.data)return activity;
  // An unread or changed selection is not an empty one.
  if(!(rows instanceof Map))return {...activity,data:null};
  return {...activity,data:{...activity.data,items:activity.data.items.filter(row=>matchesEvidence(row,rows))}};
}

function isInActivityScope(row:Transaction,accountId:string|null|undefined,rows:ActivityRows){
  return matchesAccount(row,accountId)&&matchesEvidence(row,rows);
}

function needsPaymentRefresh(paymentId:string,rows:ActivityRows){
  if(rows===undefined)return true;
  if(!(rows instanceof Map))return false;
  return rows.has(paymentId);
}

function visibleTransaction(selected:Transaction|null,inScope:(row:Transaction)=>boolean){
  if(!selected||!inScope(selected))return null;
  return selected;
}

function activityAsk(onAsk:ScopeProps['onAsk'],selection:EvidenceScope['selection'],rows:ActivityRows,visible:Transaction|null){
  if(!onAsk||!selection||!(rows instanceof Map))return undefined;
  return ()=>onAsk(selection,visible?{paymentId:visible.id}:undefined);
}

function ActivityComparison({dark,visible,ask,controller}:{dark:boolean;visible:Transaction;ask?:()=>void;controller:FinanceControllerInstance}){
  const {language}=useMobileLanguage(),text=activityCopy(language);
  return <>
    <OriginalRecord key={visible.id} dark={dark} id={visible.id} controller={controller}/>
    {ask&&<Action dark={dark} label={text('ask')} onPress={ask}/>}
  </>;
}

function RowsStatus({dark,rows}:{dark:boolean;rows:ActivityRows}){
  const text=activityCopy(useMobileLanguage().language);
  if(rows==='loading')return <Copy dark={dark}>{text('loading')}</Copy>;
  if(rows===null)return <Copy dark={dark}>{text('stale')}</Copy>;
  return rows==='failed'?<View accessibilityLiveRegion="polite"><Copy dark={dark} error>{text('notLoaded')}</Copy></View>:null;
}

// An open payment has its own Ask. The list offers one only for a category.
function categoryAsk(ask:(()=>void)|undefined,visible:Transaction|null,selection:EvidenceScope['selection']){
  return visible||!selection?.filters.category?undefined:ask;
}

function ActivityStatus({dark,rows,retry,ask,visible,selection,evidence}:{evidence?:EvidenceScope;dark:boolean;rows:ActivityRows;retry?:()=>void;ask?:()=>void;visible:Transaction|null;selection?:EvidenceScope['selection']}){
  const {language,t}=useMobileLanguage(),text=activityCopy(language);
  const scope=selection&&evidence,askCategory=categoryAsk(ask,visible,selection);
  const shown=[scope,rows===null,typeof rows==='string',retry].some(Boolean);
  return <View style={{paddingHorizontal:20,gap:8,paddingTop:shown?12:0}}>
    {scope&&<Copy dark={dark}>{scopeLabel(language,scope)}</Copy>}
    <RowsStatus dark={dark} rows={rows}/>
    {retry&&<Action dark={dark} label={t('Retry')} onPress={retry}/>}
    {askCategory&&<Action dark={dark} label={text('ask')} onPress={askCategory}/>}
  </View>;
}

function ActivityEditor({editing,visible,dark,controller,onClose,onSaved,onCategoryCleanup}:{editing:boolean;visible:Transaction|null;dark:boolean;controller:FinanceControllerInstance;onClose():void;onSaved():void;onCategoryCleanup(cleanup:CategoryCleanup):Promise<boolean>}){
  if(!editing||!visible)return null;
  return <TransactionEditor key={visible.id} dark={dark} transaction={visible} controller={controller} operationId={operationId} onClose={onClose} onSaved={onSaved} onCategoryCleanup={onCategoryCleanup}/>;
}

function openActivityTransaction(controller:FinanceControllerInstance,selectedScope:(row:Transaction)=>boolean,setSelected:(value:Transaction|null)=>void,setDraft:(value:{category:string;note:string})=>void){
  return (id:string)=>{
    const transaction=controller.activity.current().data?.items.find(row=>row.id===id);
    if(!transaction||!selectedScope(transaction))return;
    setSelected(transaction);
    setDraft({category:transaction.category??'',note:transaction.note??''});
    void controller.recover();
  };
}

function saveActivityTransaction(controller:FinanceControllerInstance,selected:Transaction|null,draft:{category:string;note:string},onSaved:()=>void){
  return ()=>{
    if(!selected)return;
    void controller.annotate(operationId(),selected,draft).then(()=>{
      if(controller.mutation.current().status==='completed')onSaved();
    });
  };
}

function useDeleteActivityTransaction(translateUi:ReturnType<typeof useMobileLanguage>['t'],selected:Transaction|null,controller:FinanceControllerInstance,setSelected:(value:Transaction|null)=>void){
  const retireSavedPayment=useRetireSavedPayment();
  return ()=>confirmTransactionDeletion(translateUi,selected,controller,()=>{
    if(selected)retireSavedPayment(selected.id);
    setSelected(null);
  });
}

function activityCategoryCleanup({controller,selected,draft,setSelected,setDraft}:{
  controller:FinanceControllerInstance;
  selected:Transaction|null;
  draft:{category:string;note:string};
  setSelected(value:Transaction|null):void;
  setDraft(value:{category:string;note:string}):void;
}){
  return async(cleanup:CategoryCleanup)=>{
    if(!selected)return refreshCategoryActivity(controller,cleanup);
    const transaction=await refreshCategoryCleanedTransaction(controller,selected,cleanup);
    if(!transaction)return false;
    setSelected(transaction);
    if(draft.category===cleanup.from)setDraft({...draft,category:cleanup.to});
    return true;
  };
}

type PaymentRefresh={controller:FinanceControllerInstance;paymentId?:string;rows:ActivityRows;accountId:string|null|undefined;setSelected(value:Transaction|null):void;setDraft(value:{category:string;note:string}):void};

function usePaymentRefresh({controller,paymentId,rows,accountId,setSelected,setDraft}:PaymentRefresh){
  React.useEffect(()=>{
    if(!paymentId)return;
    if(!needsPaymentRefresh(paymentId,rows))return;
    let current=true;
    void controller.refreshTransaction(paymentId).then(row=>{
      if(!current)return;
      if(!row)return;
      if(!isInActivityScope(row,accountId,rows))return;
      setSelected(row);
      setDraft(draftFor(row));
    }).catch(()=>{if(current)controller.revalidate();});
    return ()=>{current=false;};
  },[controller,paymentId,setSelected,setDraft,rows,accountId]);
}

export function ActivityOutlet({identity,onAsk,dateLocked,dark,controller,selected,draft,setSelected,setDraft,addRequest,evidence}:ScopeProps&{dateLocked?:boolean;dark:boolean;controller:FinanceControllerInstance;selected:Transaction|null;draft:{category:string;note:string};setSelected(value:Transaction|null):void;setDraft(value:{category:string;note:string}):void;addRequest:AddRequest|null}) {
  const {t:translateUi}=useMobileLanguage();
  const {rows,selection,onRestored,retry:retryEvidence}=useActivityEvidence({identity,evidence});
  const {categories}=useCategoryList(rows!==null);
  const icons=React.useMemo(()=>new Map(categories.map(item=>[item.name,item])),[categories]);
  const activity=controller.activity.current();
  const state=scopedState(activity,rows);
  const retry=retryLost(retryEvidence,controller);
  const {accountId}=controller.activityFilters;
  const inScope=(row:Transaction)=>isInActivityScope(row,accountId,rows);
  const visible=visibleTransaction(selected,inScope);
  const ask=activityAsk(onAsk,selection,rows,visible);
  const [editing,setEditing]=useState(false);
  const paymentId=evidence?.paymentId;
  usePaymentRefresh({controller,paymentId,rows,accountId,setSelected,setDraft});
  const openTransaction=openActivityTransaction(controller,inScope,setSelected,setDraft);
  // An edit gives the payment a new revision, so a list from Overview has to be read again to keep it.
  const onEdited=()=>{if(renewsEvidence(evidence))onRestored?.();};
  const saveTransaction=saveActivityTransaction(controller,selected,draft,()=>{onEdited();setSelected(null);});
  const deleteTransaction=useDeleteActivityTransaction(translateUi,selected,controller,setSelected);
  const categoryCleanup=activityCategoryCleanup({controller,selected,draft,setSelected,setDraft});
  const comparison=visible?<ActivityComparison dark={dark} visible={visible} ask={ask} controller={controller}/>:null;
  return <><ManualTransactions owner={identity} dark={dark} controller={controller} operationId={operationId} addRequest={addRequest} onCategoryCleanup={categoryCleanup}/>
    <ActivityStatus dark={dark} rows={rows} retry={retry} ask={ask} visible={visible} selection={selection} evidence={evidence}/>
    <ActivityView accounts={controller.snapshot.current().data?.accounts} dateLocked={dateLocked||Boolean(evidence?.selection)} icons={icons} comparison={comparison} dark={dark} refreshing={controller.refreshing} state={state} facetRows={controller.activityFacetRows.filter(row=>matchesEvidence(row,rows))} evidenceById={rows instanceof Map?rows:undefined} reportingCurrency={selection?.reportingCurrency??controller.report.current().data?.reportingCurrency??null} timeZone={controller.report.current().data?.timeZone??controller.snapshot.current().data?.timeZone} filters={controller.activityFilters} selected={editing?null:visible} draft={draft} mutation={controller.mutation.current()}
    actions={<RecentlyDeleted dark={dark} controller={controller} operationId={operationId} onRestored={onRestored}/>}
    onRetry={()=>{void controller.reload();}} onFilter={filters=>{void controller.filterActivity(filters);}} onOpen={openTransaction}
    onLoadMore={()=>{void controller.loadActivity(true);}} onEdit={()=>setEditing(true)} onDelete={deleteTransaction} onClose={()=>setSelected(null)} onDraft={setDraft} onSave={saveTransaction} onCategoryCleanup={categoryCleanup}/>
    <ActivityEditor editing={editing} visible={visible} dark={dark} controller={controller} onClose={()=>{setEditing(false);setSelected(null);}} onSaved={onEdited} onCategoryCleanup={categoryCleanup}/></>;
}
