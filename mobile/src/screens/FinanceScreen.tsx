import {useMobileLanguage} from '../i18n/mobile-language';
import {RecentlyDeleted} from '../features/finance/RecentlyDeleted';
import {TransactionEditor} from '../features/finance/TransactionEditor';
import {CategoryServicesContext} from '../features/finance/categoryServices';
import React,{useEffect,useMemo,useReducer,useRef,useState} from 'react';
import {Alert,AppState,Text,View} from 'react-native';
import NativeLedger from '../native/specs/NativeLedger';
import NativeRecurring from '../native/specs/NativeRecurring';
import NativePreferences from '../native/specs/NativePreferences';
import NativeReview from '../native/specs/NativeReview';
import NativeSession from '../native/specs/NativeSession';
import {FinanceController,type FinancePorts} from '../features/finance/FinanceController';
import {Action,ActivityDetail,ActivityView,OverviewView,RecurringView} from '../features/finance/FinanceViews';
import {recurringCurrencies} from '../features/finance/model';
import {PlanPanel} from '../features/finance/PlanPanel';
import type {Transaction,Stream} from '../features/finance/contracts';
import {ManualTransactions,type AddRequest} from '../features/finance/ManualTransactions';
import type {CategoryCleanup} from '../features/finance/CategoryPicker';

const ports:FinancePorts={
 ledger:NativeLedger,
 recurring:{
  readPage:NativeRecurring.readPage,
  readSummary:(startDate,endDate)=>NativeRecurring.readSummary({startDate,endDate}),
  startClassify:(operationId,id,expectedRevision,classification)=>NativeRecurring.startClassify({operationId,id,expectedRevision,classification}),
  onChanged:NativeRecurring.onChanged,
 },
 preferences:{readReporting:NativePreferences.readReporting},
 review:{startAnnotate:(operationId,value)=>NativeReview.startAnnotate({operationId,value})},
 session:{
  readOperations:(offset,limit)=>NativeSession.readOperations({offset,limit}),
  queryOperation:operationId=>NativeSession.queryOperation({operationId}),
 },
};
let operationSequence=0;
const operationId=()=>`mobile_${Date.now().toString(36)}_${(++operationSequence).toString(36)}_${Math.random().toString(36).slice(2,14)}`;

type FinanceDestination='overview'|'activity'|'recurring';
type FinanceControllerInstance=FinanceController;

function currencyOptions(controller:FinanceControllerInstance):string[] {
  const snapshot=controller.snapshot.current();
  return [...new Set([
    ...(snapshot.data?.accounts.flatMap(a=>a.currencies)??[]),
    ...(snapshot.data?.transactions.map(t=>t.currency)??[]),
    ...(controller.report.current().data?.currencyTotals.map(t=>t.currency)??[]),
  ])].sort();
}

async function refreshCategoryActivity(controller:FinanceControllerInstance,cleanup:CategoryCleanup):Promise<boolean> {
 const filters=controller.activityFilters;
 if(filters.category===cleanup.from)await controller.filterActivity({...filters,category:cleanup.to});else await controller.loadActivity(false,true);
 return controller.activity.current().phase==='ready';
}

async function refreshCategoryCleanedTransaction(controller:FinanceControllerInstance,transaction:Transaction,cleanup:CategoryCleanup):Promise<Transaction|null> {
 if(!await refreshCategoryActivity(controller,cleanup))return null;
 return controller.activity.current().data?.items.find(row=>row.id===transaction.id)??await controller.refreshTransaction(transaction.id);
}

function confirmTransactionDeletion(translateUi:ReturnType<typeof useMobileLanguage>['t'],transaction:Transaction|null,controller:FinanceControllerInstance,onDone:()=>void) {
  if(!transaction || transaction.editRevision==null)return;
  Alert.alert(translateUi('Delete transaction?'), translateUi('It will be removed from your totals. You can restore it for 365 days.'),[
    {text:translateUi('Cancel'),style:'cancel'},
    {text:translateUi('Delete'),style:'destructive',onPress:()=>{void (async()=>{
      const id=operationId(),body={transactionId:transaction.id,requestId:id,expectedRevision:transaction.editRevision};
      await controller.mutation.submit(id,()=>NativeLedger.startManualWrite(id,'delete',JSON.stringify(body)),key=>NativeSession.queryOperation({operationId:key}));
      if(controller.mutation.current().status==='completed'){onDone();await controller.reload();}
    })();}},
  ]);
}

function OverviewPanel({dark,controller,currencies,onOpenReview}:{dark:boolean;controller:FinanceControllerInstance;currencies:string[];onOpenReview?():void}) {
  const {t:translateUi}=useMobileLanguage();
  const [selected,setSelected]=useState<Transaction|null>(null),[draft,setDraft]=useState({category:'',note:''}),[refresh,setRefresh]=useState(0),[editing,setEditing]=useState(false);
  const open=(transaction:Transaction)=>{setSelected(transaction);setDraft({category:transaction.category??'',note:transaction.note??''});void controller.recover();};
  const save=()=>{if(!selected)return;void controller.annotate(operationId(),selected,draft).then(()=>{if(controller.mutation.current().status==='completed'){setSelected(null);setRefresh(value=>value+1);}});};
  const categoryCleanup=async(cleanup:CategoryCleanup)=>{if(!selected)return false;const transaction=await refreshCategoryCleanedTransaction(controller,selected,cleanup);if(!transaction)return false;setSelected(transaction);setDraft(current=>({...current,category:current.category===cleanup.from?cleanup.to:current.category}));setRefresh(value=>value+1);return true;};
  return <><OverviewView dark={dark} state={controller.report.current()} previous={controller.previousReport.current()} snapshot={controller.snapshot.current().data} lens={controller.lens} currencies={currencies} onLens={lens=>{void controller.setLens(lens);}} onRetry={()=>{void controller.reload();}} onOpenCategoryActivity={open} onOpenReview={onOpenReview} categoryRefresh={refresh}/>{selected&&!editing?<ActivityDetail dark={dark} selected={selected} draft={draft} mutation={controller.mutation.current()} onDraft={setDraft} onSave={save} onClose={()=>setSelected(null)} onEdit={()=>setEditing(true)} onDelete={()=>confirmTransactionDeletion(translateUi,selected,controller,()=>{setSelected(null);setRefresh(value=>value+1);})} onCategoryCleanup={categoryCleanup}/>:null}{selected&&editing?<TransactionEditor dark={dark} transaction={selected} controller={controller} operationId={operationId} onClose={()=>{setEditing(false);setSelected(null);setRefresh(value=>value+1);}} onCategoryCleanup={categoryCleanup}/>:null}</>;
}

function ActivityPanel({dark,controller,selected,draft,setSelected,setDraft,addRequest}:{dark:boolean;controller:FinanceControllerInstance;selected:Transaction|null;draft:{category:string;note:string};setSelected(value:Transaction|null):void;setDraft(value:{category:string;note:string}):void;addRequest:AddRequest|null}) {
  const {t:translateUi}=useMobileLanguage();
  const [editing,setEditing]=useState(false);
  const openTransaction=(id:string)=>{
    const transaction=controller.activity.current().data?.items.find(row=>row.id===id);
    if(!transaction)return;
    setSelected(transaction);
    setDraft({category:transaction.category??'',note:transaction.note??''});
    void controller.recover();
  };
  const saveTransaction=()=>{
    if(!selected)return;
    void controller.annotate(operationId(),selected,draft).then(()=>{
      if(controller.mutation.current().status==='completed')setSelected(null);
    });
  };
  const deleteTransaction=()=>confirmTransactionDeletion(translateUi,selected,controller,()=>setSelected(null));
  const categoryCleanup=async(cleanup:CategoryCleanup)=>{if(!selected)return refreshCategoryActivity(controller,cleanup);const transaction=await refreshCategoryCleanedTransaction(controller,selected,cleanup);if(!transaction)return false;setSelected(transaction);if(draft.category===cleanup.from)setDraft({...draft,category:cleanup.to});return true;};
  return <><ManualTransactions dark={dark} controller={controller} operationId={operationId} addRequest={addRequest} onCategoryCleanup={categoryCleanup}/><ActivityView dark={dark} state={controller.activity.current()} facetRows={controller.activityFacetRows} timeZone={controller.report.current().data?.timeZone??controller.snapshot.current().data?.timeZone} filters={controller.activityFilters} selected={editing?null:selected} draft={draft} mutation={controller.mutation.current()}
    actions={<RecentlyDeleted dark={dark} controller={controller} operationId={operationId}/>}
    onRetry={()=>{void controller.loadActivity();}} onFilter={filters=>{void controller.filterActivity(filters);}} onOpen={openTransaction}
    onLoadMore={()=>{void controller.loadActivity(true);}} onEdit={()=>setEditing(true)} onDelete={deleteTransaction} onClose={()=>setSelected(null)} onDraft={setDraft} onSave={saveTransaction} onCategoryCleanup={categoryCleanup}/>{editing&&selected?<TransactionEditor dark={dark} transaction={selected} controller={controller} operationId={operationId} onClose={()=>{setEditing(false);setSelected(null);}} onCategoryCleanup={categoryCleanup}/>:null}</>;
}

function openRecurringStream(controller:FinanceControllerInstance,id:string,onOpenRecurring:((id:string)=>void)|undefined,setStream:(value:Stream|null)=>void):void {
  if(onOpenRecurring){onOpenRecurring(id);return;}
  const data=controller.recurring.current().data;
  const selected=[...(data?.page.items??[]),...(data?.summary?.upcoming.map(u=>u.stream)??[]),...(data?.summary?.latestPaymentChanges??[])].find(item=>item.id===id);
  setStream(selected??null);
  void controller.recover();
}

function classifyRecurringStream(controller:FinanceControllerInstance,stream:Stream|null,classification:string,setStream:(value:Stream|null)=>void):void {
  if(!stream)return;
  void controller.classify(operationId(),stream,classification).then(()=>{
    if(controller.mutation.current().status==='completed')setStream(null);
  });
}

function RecurringPanel({dark,controller,stream,setStream,onOpenRecurring}:{dark:boolean;controller:FinanceControllerInstance;stream:Stream|null;setStream(value:Stream|null):void;onOpenRecurring?(id:string):void}) {
  return <>
    <PlanPanel dark={dark} accounts={controller.snapshot.current().data?.accounts??[]} timeZone={controller.snapshot.current().data?.timeZone??'America/Toronto'} gate={controller.mutation} operationId={operationId}/>
    <RecurringView dark={dark} state={controller.recurring.current()} filters={controller.recurringFilters} currencies={recurringCurrencies} selected={stream} mutation={controller.mutation.current()}
      onRetry={()=>{void controller.loadRecurring();}} onFilter={filters=>{void controller.filterRecurring(filters);}} onOpen={id=>openRecurringStream(controller,id,onOpenRecurring,setStream)}
      onLoadMore={()=>{void controller.loadRecurring(true);}} onClose={()=>setStream(null)} onClassify={classification=>classifyRecurringStream(controller,stream,classification,setStream)}/>
  </>;
}

function FinanceDestination({dark,destination,controller,currencies,selected,stream,draft,setSelected,setStream,setDraft,onOpenRecurring,onOpenReview,addRequest}:{dark:boolean;destination:FinanceDestination;controller:FinanceControllerInstance;currencies:string[];selected:Transaction|null;stream:Stream|null;draft:{category:string;note:string};setSelected(value:Transaction|null):void;setStream(value:Stream|null):void;setDraft(value:{category:string;note:string}):void;onOpenRecurring?(id:string):void;onOpenReview?():void;addRequest:AddRequest|null}) {
  if(destination==='overview')return <OverviewPanel dark={dark} controller={controller} currencies={currencies} onOpenReview={onOpenReview}/>;
  if(destination==='activity')return <ActivityPanel dark={dark} controller={controller} selected={selected} draft={draft} setSelected={setSelected} setDraft={setDraft} addRequest={addRequest}/>;
  return <RecurringPanel dark={dark} controller={controller} stream={stream} setStream={setStream} onOpenRecurring={onOpenRecurring}/>;
}
export function FinanceScreen({dark,destination,onOpenRecurring,onOpenReview,addRequest=null}: {dark:boolean;destination:FinanceDestination;onOpenRecurring?(id:string):void;onOpenReview?():void;addRequest?:AddRequest|null}) {
  const {t:translateUi}=useMobileLanguage();

  const [,render]=useReducer(n=>n+1,0),controller=useMemo(()=>new FinanceController(ports,render),[]);
  const [selected,setSelected]=useState<Transaction|null>(null),[stream,setStream]=useState<Stream|null>(null),[draft,setDraft]=useState({category:'',note:''});
  const currentDestination=useRef(destination);currentDestination.current=destination;
  useEffect(()=>{
    void controller.start();
    const resume=AppState.addEventListener('change',state=>{
      if(state!=='active')return;
      void controller.recover();
      void controller.reload(false);
      if(currentDestination.current==='recurring')void controller.loadRecurring();
    });
    return ()=>{resume.remove();controller.dispose();};
  // The controller is scoped to this signed-in shell; the destination is handled below.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[controller]);
  useEffect(()=>{setSelected(null);setStream(null);if(destination==='recurring')void controller.loadRecurring();},[controller,destination]);
  const snapshot=controller.snapshot.current(),mutation=controller.mutation.current();
  const currencies=currencyOptions(controller);
  return <CategoryServicesContext.Provider value={NativeLedger}><View>
    {snapshot.message?<Text accessibilityLiveRegion="polite" style={{color:dark?'#FFB4AB':'#A83F3F',fontSize:15}}>{snapshot.message}</Text>:null}
    <FinanceDestination dark={dark} destination={destination} controller={controller} currencies={currencies} selected={selected} stream={stream} draft={draft} setSelected={setSelected} setStream={setStream} setDraft={setDraft} onOpenRecurring={onOpenRecurring} onOpenReview={onOpenReview} addRequest={addRequest}/>
    {mutation.blocked&&mutation.status!=='saving'?<Action dark={dark} label={translateUi("Refresh submitted operation status")} onPress={()=>{void controller.recover();}}/>:null}
  </View></CategoryServicesContext.Provider>;
}
