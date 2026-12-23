import {useMobileLanguage} from '../i18n/mobile-language';
import {CategoryServicesContext} from '../features/finance/categoryServices';
import React,{useEffect,useLayoutEffect,useMemo,useReducer,useRef,useState} from 'react';
import {AppState,View} from 'react-native';
import NativeLedger from '../native/specs/NativeLedger';
import NativeRecurring from '../native/specs/NativeRecurring';
import NativePreferences from '../native/specs/NativePreferences';
import NativeReview from '../native/specs/NativeReview';
import NativeSession from '../native/specs/NativeSession';
import {FinanceController,type FinancePorts} from '../features/finance/FinanceController';
import {Action,Copy,RecurringView,type AnalysisPeriod} from '../features/finance/FinanceViews';
import {systemMessage} from '../i18n/system-message';
import {recurringCurrencies} from '../features/finance/model';
import {PlanPanel} from '../features/finance/PlanPanel';
import type {Transaction,Stream} from '../features/finance/contracts';
import {ManualTransactions,type AddRequest} from '../features/finance/ManualTransactions';

import {operationId} from './financeActions';
import {HomeOutlet} from './HomeOutlet';
import {ActivityOutlet} from './ActivityOutlet';
import type {HomeNavigation,EvidenceScope} from '../../../shared/pulse-navigation';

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
const deviceStatuses:Record<string,string>={NeedsReview:'needs_review',Provisional:'provisional'};
// Only the plain Activity list follows the device default. A chart, category or payment link keeps its own scope.
function followDefaultStatus(controller:FinanceController){
  let active=true,applied:string|null|undefined;
  const statusOf=({filter}:{filter:string})=>deviceStatuses[filter]??null;
  const subscription=NativePreferences.onChanged(display=>{
    const status=statusOf(display);
    if(status===applied)return;
    applied=status;
    void controller.filterActivity({...controller.activityFilters,status});
  });
  // An unreadable setting must show every payment, never hide some.
  void NativePreferences.getSnapshot().then(statusOf,()=>null).then(status=>{
    if(!active)return;
    if(applied===undefined)applied=status;
    if(applied)controller.activityFilters={...controller.activityFilters,status:applied};
    return controller.start();
  });
  return ()=>{active=false;subscription.remove();};
}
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

    <RecurringView onRouteRefresh={()=>controller.reload()} dark={dark} state={controller.recurring.current()} filters={controller.recurringFilters} currencies={recurringCurrencies} selected={stream} mutation={controller.mutation.current()}
      onRetry={()=>{void controller.loadRecurring();}} onFilter={filters=>{void controller.filterRecurring(filters);}} onOpen={id=>openRecurringStream(controller,id,onOpenRecurring,setStream)}
      onLoadMore={()=>{void controller.loadRecurring(true);}} onClose={()=>setStream(null)} onClassify={classification=>classifyRecurringStream(controller,stream,classification,setStream)}/>
    <PlanPanel dark={dark} accounts={controller.snapshot.current().data?.accounts??[]} timeZone={controller.snapshot.current().data?.timeZone??'America/Toronto'} gate={controller.mutation} operationId={operationId}/>
  </>;
}

function FinanceDestination({home,evidence,dateLocked,dark,destination,controller,currencies,selected,stream,draft,setSelected,setStream,setDraft,onOpenRecurring,onOpenReview,onExplainPeriod,addRequest}:{home?:HomeNavigation;evidence?:EvidenceScope;dateLocked:boolean;dark:boolean;destination:FinanceDestination;controller:FinanceControllerInstance;currencies:string[];selected:Transaction|null;stream:Stream|null;draft:{category:string;note:string};setSelected(value:Transaction|null):void;setStream(value:Stream|null):void;setDraft(value:{category:string;note:string}):void;onOpenRecurring?(id:string):void;onOpenReview?():void;onExplainPeriod?(scope:AnalysisPeriod):void;addRequest:AddRequest|null}) {
  if(destination==='overview')return <><ManualTransactions owner={home?.identity} overview dark={dark} controller={controller} operationId={operationId} addRequest={addRequest}/><HomeOutlet home={home} dark={dark} controller={controller} currencies={currencies} onOpenReview={onOpenReview} onExplainPeriod={onExplainPeriod}/></>;
  if(destination==='activity')return <ActivityOutlet dateLocked={dateLocked} identity={home?.identity??null} onAsk={home?.ask} evidence={evidence} dark={dark} controller={controller} selected={selected} draft={draft} setSelected={setSelected} setDraft={setDraft} addRequest={addRequest}/>;
  return <RecurringPanel dark={dark} controller={controller} stream={stream} setStream={setStream} onOpenRecurring={onOpenRecurring}/>;
}
export function FinanceScreen({home,evidence,dark,destination,onOpenRecurring,onOpenReview,onExplainPeriod,analysisCategory,isFocused=true,addRequest=null}: {home?:HomeNavigation;evidence?:EvidenceScope;dark:boolean;destination:FinanceDestination;onOpenRecurring?(id:string):void;onOpenReview?():void;onExplainPeriod?(scope:AnalysisPeriod):void;analysisCategory?:{from:string;to:string;category:string};isFocused?:boolean;addRequest?:AddRequest|null}) {
  const {t:translateUi}=useMobileLanguage();

  const [,render]=useReducer(n=>n+1,0),controller=useMemo(()=>new FinanceController(ports,render),[]);
  const [selected,setSelected]=useState<Transaction|null>(null),[stream,setStream]=useState<Stream|null>(null),[draft,setDraft]=useState({category:'',note:''});
  useLayoutEffect(()=>controller.setFocused(isFocused),[controller,isFocused]);
  const lastRoute=useRef({destination,analysisCategory});
  useLayoutEffect(()=>{
    const last=lastRoute.current;
    controller.destination=destination;
    lastRoute.current={destination,analysisCategory};
    if(last.analysisCategory!==analysisCategory){
      void controller.filterActivity(analysisCategory??{});
    }else if(last.destination!==destination){
      void controller.loadDestination();
    }
    setSelected(null);setStream(null);
  },[controller,destination,analysisCategory]);
  useEffect(()=>{
    const scope=evidence?.selection;
    const category=lastRoute.current.analysisCategory;
    // A date without a report scope lists everything on it, not only counted spending.
    const dated=evidence?.day?{from:evidence.day,to:evidence.throughDay??evidence.day}:undefined;
    controller.activityFilters=category??(scope?{
      category:scope.filters.category,currency:scope.filters.currency,
      from:scope.from,to:scope.to,...dated,
    }:dated??{});
    const plainList=destination==='activity'&&!category&&!scope&&!dated&&!evidence?.paymentId;
    const stopDefault=plainList?followDefaultStatus(controller):undefined;
    if(!plainList)void controller.start();
    const resume=AppState.addEventListener('change',state=>{
      if(state!=='active')return;
      void controller.recover();
      controller.revalidate();

    });
    return ()=>{stopDefault?.();resume.remove();controller.dispose();};
  // The controller is scoped to this signed-in shell; the destination is handled below.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[controller]);
  const snapshot=controller.snapshot.current(),mutation=controller.mutation.current();
  const locked=snapshot.phase==='locked';
  useEffect(()=>{if(locked){setSelected(null);setStream(null);setDraft({category:'',note:''});}},[locked]);
  const currencies=currencyOptions(controller);
  // The view below reports its own failure. Say the same thing only once.
  const shown={overview:controller.report,activity:controller.activity,recurring:controller.recurring}[destination].current().message;
  return <CategoryServicesContext.Provider value={NativeLedger}><View style={destination==='recurring'?undefined:{flex:1}}>
    {snapshot.message&&(locked||shown!==snapshot.message)?<View accessibilityLiveRegion="polite" style={{paddingHorizontal:destination==='recurring'?0:20}}><Copy dark={dark} error>{systemMessage(translateUi,snapshot.message)}</Copy></View>:null}
    {snapshot.phase==='locked'?<Action dark={dark} label={translateUi('Retry')} onPress={()=>{void controller.reload();}}/>:<FinanceDestination dateLocked={Boolean(analysisCategory)} home={home} evidence={evidence} dark={dark} destination={destination} controller={controller} currencies={currencies} selected={selected} stream={stream} draft={draft} setSelected={setSelected} setStream={setStream} setDraft={setDraft} onOpenRecurring={onOpenRecurring} onOpenReview={onOpenReview} onExplainPeriod={onExplainPeriod} addRequest={addRequest}/>}
    {mutation.blocked&&mutation.status!=='saving'?<Action dark={dark} label={translateUi("Refresh submitted operation status")} onPress={()=>{void controller.recover();}}/>:null}
  </View></CategoryServicesContext.Provider>;
}
