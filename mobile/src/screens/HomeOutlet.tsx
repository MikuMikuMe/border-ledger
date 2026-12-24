import React,{useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Animated,RefreshControl,ScrollView,Text,View} from 'react-native';
import {useMobileLanguage} from '../i18n/mobile-language';
import type {FinanceController} from '../features/finance/FinanceController';
import type {Lens,Report} from '../features/finance/contracts';
import {focusAccessibility,useAccessibilityReturnFocus,type FocusTarget} from '../features/finance/accessibilityFocus';
import {Action,OverviewView,ReportPeriodPicker,Status,type AnalysisPeriod} from '../features/finance/FinanceViews';
import {CategorySpending} from '../features/finance/CategorySpending';
import {PulseHomeSkeleton} from '../features/pulse/PulseHomeSkeleton';
import {ReportDetails} from '../features/finance/ReportDetails';
import {errorState,reportView} from '../features/finance/model';
import {isEvidenceUnsupported,readMobileChart} from '../features/finance/spendingGroups';
import {HomeChart} from '../features/pulse/HomeChart';
import {useBack} from '../features/pulse/useBack';
import {hasPayments,useChartExchange} from '../features/pulse/useChartExchange';
import {Link,PaymentEvidence} from '../features/pulse/PaymentEvidence';
import {DoneForNow,QuickLook,Sparkline,WhatChanged} from '../features/pulse/MainChange';
import {OneCategory} from '../features/pulse/OneCategory';
import {mobilePulsePreferences} from '../features/pulse/preferences';
import {DateField} from '../components/ui/DatePicker';
import {RefreshMenu} from '../components/ui/RouteRefresh';
import {Money} from '../components/ui/PulseControls';
import {PulseIcon} from '../components/ui/PulseIcon';
import {palette} from '../components/ui/palette';
import {pulseText} from '../components/ui/typography';
import NativeAnalysis from '../native/specs/NativeAnalysis';
import NativeLedger from '../native/specs/NativeLedger';
import type {HomeNavigation} from '../../../shared/pulse-navigation';
import type {ChartSelection} from '../../../shared/chart-evidence';
import {amountForPayment,chartPresentation,comparisonFor,chartAsk,highestDay,mainChange,homeIdentityKey,homeSelection,laneTotals,originalLane,readAhead,readDefault,type HomeData,type LaneTotals} from '../../../shared/pulse-home';
import {modeToggleLabel} from '../features/pulse/modeToggleLabel';
import {homeCopy,type HomeCopy} from '../../../shared/i18n/pulse-home';

type Props={dark:boolean;controller:FinanceController;currencies:string[];home:HomeNavigation;
  onOpenReview?():void;onExplainPeriod?(scope:AnalysisPeriod):void};
type Context=Props&{copy:HomeCopy;exchange:ReturnType<typeof useChartExchange>;remember(ref:FocusTarget):void;reload():void};
const presets={Today:'today',Week:'week',Month:'month',Custom:'custom'} as const;

async function readOriginalLane(current:Awaited<ReturnType<typeof readMobileChart>>,selection:ChartSelection,read:(scope:ChartSelection)=>ReturnType<typeof readMobileChart>){
  if(!current)throw Error();
  const currency=originalLane(current);
  if(!currency||current.lanes.length<=1)return current;
  // The original lane is a refinement of an already usable chart: if that
  // trip fails, keep the first chart instead of blanking Home.
  try{
    const next=await read({...selection,filters:{...selection.filters,currency}});
    return next??current;
  }catch{return current;}
}

// Refinements must never hold the chart hostage: race each optional branch
// against a deadline and fall back to what is already known (first chart,
// no comparison, no lane totals). The required first-chart read gets its
// own 45 s deadline (within, below): above the stacked native bounds
// (10 s auth refresh + 15 s connect + 15 s read) a never-settling native
// promise still settles the screen as the usual failure (kept chart or
// retry) instead of stranding the skeleton. A losing promise keeps a
// catch so a late rejection stays handled, and timers clear on settle.
async function settleWithin<T>(read:Promise<T>,fallback:T,ms:number):Promise<T>{
  let timer:ReturnType<typeof setTimeout>|undefined;
  const timeout=new Promise<T>(resolve=>{timer=setTimeout(()=>resolve(fallback),ms);});
  // A rejection settles as the fallback too, and this handler means a late
  // rejection after the deadline is never unhandled.
  const guarded=read.then(value=>value,()=>fallback);
  try{return await Promise.race([guarded,timeout]);}
  finally{if(timer!==undefined)clearTimeout(timer);}
}
const refinementMs=3000;
const defaultMs=5000;
const requiredMs=45000;
// The required read: reject (never fall back) when the deadline fires, so
// the caller's failure path keeps the shown chart or offers retry.
async function within<T>(read:Promise<T>,ms:number):Promise<T>{
  read.catch(()=>{ /* A late rejection after the deadline stays handled. */ });
  let timer:ReturnType<typeof setTimeout>|undefined;
  const timeout=new Promise<T>((_resolve,reject)=>{timer=setTimeout(()=>reject(Error('The view took too long to load.')),ms);});
  try{return await Promise.race([read,timeout]);}
  finally{if(timer!==undefined)clearTimeout(timer);}
}

type HomeRead={data:HomeData;totals:LaneTotals|null};
function comparisonFallback(current:HomeData['current']):HomeData{
  return {current,previous:null,comparison:null,missed:true};
}
async function readHome(controller:FinanceController,selection:ChartSelection,preset:HomeNavigation['state']['preset'],cached?:HomeData|null):Promise<HomeRead>{
  const read=(scope:ChartSelection)=>readMobileChart(NativeLedger,scope).catch(error=>{
    if(errorState(error).phase==='locked')controller.lock();
    throw error;
  });
  const first=read(selection);
  const next=readAhead(selection,preset,read);
  // Start the optional work in parallel with the first chart; its deadlines
  // start only after the first chart settles, so a cold bridge queue cannot
  // expire a refinement that never had a chance.
  const totalsRead=laneTotals(selection,first,read);
  // The current chart is the read that must settle: if even it fails (or
  // returns nothing usable), let the failure reach the caller, which keeps
  // the shown chart or offers retry. The deadline bounds a native promise
  // that never settles above the stacked native timeouts.
  const firstChart=await within(first,requiredMs);
  if(!firstChart)throw Error();
  const totals=settleWithin(totalsRead,null,refinementMs);
  const current=await settleWithin(readOriginalLane(firstChart,selection,next),firstChart,refinementMs);
  const data=await settleWithin(comparisonFor(current,preset,next,cached),comparisonFallback(current),refinementMs);
  return {data,totals:await totals};
}

function currentSelection(home:HomeNavigation,controller:FinanceController){
  const report=controller.report.current().data,snapshot=controller.snapshot.current().data;
  if(!report?.from||!report.to)return null;
  if(!report.timeZone||!snapshot)return null;
  return homeSelection(home,snapshot.accounts,report.from,report.to,report.timeZone,report.reportingCurrency);
}

function defaultSettled(settledKey:string|null,stateKey:string|null,identityKey:string|null){
  if(!identityKey)return false;
  const byRef=settledKey===identityKey;
  const byState=stateKey===identityKey;
  return byRef||byState;
}
function defaultPending(fresh:boolean,identityKey:string|null,settledKey:string|null){
  if(!fresh)return false;
  if(!identityKey)return false;
  return settledKey!==identityKey;
}
function useAwaitingDefault(home:HomeNavigation){
  const [settledFor,setSettledFor]=useState<string|null>(null);
  const identityKey=homeIdentityKey(home);
  const fresh=home.visible&&!home.state.defaultApplied;
  // A read that finishes while Home is hidden never applies: the hide
  // cleanup closes the preference session, so readDefault's own active
  // flag is false and home.update({mode,defaultApplied}) never happens.
  // Recording that as settled would suppress the fresh read on show and
  // strand a saved Quick look default on Chart (PR #157 review). So only
  // an active (visible) completion settles the gate, and showing Home
  // again restarts the read while defaultApplied is still false: either
  // it applies, or it settles on failure — never a forever hang.
  const settled=useRef<string|null>(null);
  useEffect(()=>{
    if(!defaultPending(fresh,identityKey,settled.current))return;
    let active=true;
    const settle=()=>{
      if(!active)return;
      settled.current=identityKey;setSettledFor(identityKey);
    };
    let cleanup:(()=>void)|undefined;
    // A preference read that never settles must not strand the skeleton
    // over a ready chart: at the deadline settle the gate and close the
    // session, so a late read cannot apply over a later toggle. The saved
    // default is retried on the next fresh mount.
    const timer=setTimeout(()=>{settle();cleanup?.();},defaultMs);
    const session=mobilePulsePreferences(NativeAnalysis);
    const read=session.read.bind(session);
    // readDefault swallows failures without setting defaultApplied, so settle
    // here on any outcome (success, owner mismatch, or offline failure) —
    // but only while this effect is still active (Home visible). A hidden
    // completion is left unsettled so the next show retries/applies.
    session.read=async()=>{try{return await read();}finally{clearTimeout(timer);settle();}};
    cleanup=readDefault(home,session);
    return ()=>{active=false;clearTimeout(timer);cleanup();};
  },[fresh,identityKey,home.visible]);
  return fresh&&!defaultSettled(settled.current,settledFor,identityKey);
}

type ChartRead={controller:FinanceController;key:string;revision:number;data:HomeData|null;totals?:LaneTotals|null;failed?:boolean;summaryOnly?:boolean};
function chartRead(result:ChartRead|undefined,controller:FinanceController,key:string){
  const current=result?.key===key&&result.controller===controller?result:undefined;
  const cached=current?.revision===controller.report.revision&&!current.failed?current.data:null;
  return {current,cached};
}

function useChartRefresh(controller:FinanceController,ready:boolean,current?:ChartRead){
  const pending=ready&&current?.revision!==controller.report.revision;
  const reading=useRef(pending);
  React.useLayoutEffect(()=>{reading.current=pending;},[pending]);
  const reload=React.useCallback(()=>{
    // Pull is the escape hatch when nothing is shown yet (no chart data):
    // a hung read must not strand the skeleton. While a shown chart is
    // merely refreshing (data present), one pull stays gated. No chart
    // shown goes to reloadNow even when no chart read is pending: a hung
    // snapshot flight leaves the report loading/selectionless
    // (ready=false, pending=false) and plain reload() would dedupe into
    // that flight forever. reloadNow falls back to reload(true) when idle.
    const shown=!!current?.data;
    if(!shown)void controller.reloadNow();
    else if(!reading.current)void controller.reload();
  },[controller,current]);
  return {current,reload,refreshing:pending||controller.refreshing};
}

// A refresh already knows the period, so the chart is read beside the report instead of after it.
function useEarlyRead({home,controller}:Pick<Props,'home'|'controller'>,shown:ChartRead|undefined,selection:ChartSelection|null,preset:HomeNavigation['state']['preset']){
  const early=useRef<{controller:FinanceController;at:string;data:Promise<HomeRead>}|null>(null);
  const {revision}=controller.report;
  const refreshing=home.visible&&!!shown&&controller.report.current().phase==='loading';
  useEffect(()=>{
    if(!refreshing||!selection)return;
    // Never offer the shown chart for reuse: a refresh must not keep an old total.
    const data=readHome(controller,selection,preset);
    data.catch(()=>{ /* Whoever takes the read reports the failure. */ });
    early.current={controller,at:revision+1+shown.key,data};
  },[refreshing,controller]);
  const {phase}=controller.report.current();
  const usable=home.visible&&!!shown&&(phase==='loading'||phase==='ready');
  // Returning to Home or to a period, or recovering from a failure, must ask the server again.
  useEffect(()=>{if(!usable)early.current=null;},[usable]);
  return ()=>{
    const started=early.current;
    early.current=null;
    if(started?.controller===controller&&started.at===revision+(shown?.key??''))return started.data;
  };
}

function sameRead(read:HomeRead,cached:HomeData|null,totals:ChartRead['totals']){
  return read.data===cached&&JSON.stringify(read.totals)===JSON.stringify(totals);
}

// A failed read keeps the chart that is shown. A server without evidence has no chart to keep.
function failedRead(error:unknown,current?:ChartRead){
  const summaryOnly=isEvidenceUnsupported(error);
  return {data:summaryOnly?null:current?.data??null,totals:current?.totals,failed:!summaryOnly,summaryOnly};
}

type ReportInputs={controller:FinanceController;key:string;revision:number;ready:boolean;visible:boolean;hasSelection:boolean};
type InFlight={key:string;revision:number}|null;
// Whether a chart read should start for these inputs now. Extracted so the
// effect below stays a thin start/apply/cancel shell.
function sameFlight(flight:InFlight,inputs:ReportInputs){
  if(!flight)return false;
  const sameKey=flight.key===inputs.key;
  const sameRevision=flight.revision===inputs.revision;
  return sameKey&&sameRevision;
}
function inputsBlocked(inputs:ReportInputs){
  const hidden=!inputs.visible;
  const missing=!inputs.hasSelection;
  const waiting=!inputs.ready;
  return hidden||missing||waiting;
}
function shouldRead(inputs:ReportInputs,inFlight:InFlight){
  if(inputsBlocked(inputs))return false;
  return !sameFlight(inFlight,inputs);
}
// What a settled read becomes on screen. A read superseded by a same-selection
// revision bump still applies when nothing newer has settled: dropping it is
// what strands a fresh Overview on "Loading spending…" forever (the
// superseding read may hang on a cold native bridge). But a superseded read
// must never overwrite a newer settled chart (PR #157 review): the caller
// passes the latest settled revision for this key, and anything older than
// that is ignored — success or failure alike. A failure with nothing newer
// settled always settles the screen (kept chart or retry).
function failedChart(inputs:ReportInputs,error:unknown,current?:ChartRead){
  return {controller:inputs.controller,key:inputs.key,revision:inputs.revision,...failedRead(error,current)};
}
function cachedChart(inputs:ReportInputs,current:ChartRead|undefined,cached:HomeData|null){
  return {controller:inputs.controller,key:inputs.key,revision:inputs.revision,data:cached,totals:current?.totals};
}
type ChartRefs={
  inFlight:React.RefObject<InFlight>;
  settledByKey:React.RefObject<Map<string,number>>;
  written:React.RefObject<{key:string|null;revision:number}>;
};
function isNewerSettled(inputs:ReportInputs,settledByKey:Map<string,number>){
  const settled=settledByKey.get(inputs.key);
  return settled!==undefined&&settled>inputs.revision;
}
function mayWrite(value:ChartRead,inputs:ReportInputs,inFlightNow:InFlight,last:{key:string|null;revision:number}){
  if(last.key===null)return true;
  const sameWrittenKey=value.key===last.key;
  const newerForWritten=sameWrittenKey&&value.revision>=last.revision;
  if(newerForWritten)return true;
  const ownKey=value.key===inputs.key&&value.revision===inputs.revision;
  const startedLast=inFlightNow?.key===inputs.key;
  return ownKey&&startedLast;
}
function recordWritten(value:ChartRead,written:{key:string|null;revision:number}){
  const revision=Math.max(value.revision,written.key===value.key?written.revision:-Infinity);
  written.key=value.key;
  written.revision=revision;
}
// Settles one finished read: drops it when a newer revision for the same key
// already settled, records the per-key revision, and writes to the screen only
// when this result may replace the shown one. See useReport.
function settleChart(value:ChartRead|null,inputs:ReportInputs,refs:ChartRefs,set:(next:ChartRead)=>void){
  const clearSelf=()=>{
    const flight=refs.inFlight.current;
    if(flight?.key===inputs.key&&flight.revision===inputs.revision)refs.inFlight.current=null;
  };
  if(!value||isNewerSettled(inputs,refs.settledByKey.current)){clearSelf();return;}
  const settled=refs.settledByKey.current.get(value.key);
  if(settled===undefined||value.revision>settled)refs.settledByKey.current.set(value.key,value.revision);
  if(mayWrite(value,inputs,refs.inFlight.current,refs.written.current)){recordWritten(value,refs.written.current);set(value);}
  clearSelf();
}
function isStale(inputs:ReportInputs,settledRevisionForKey:number|undefined){
  if(settledRevisionForKey===undefined)return false;
  return settledRevisionForKey>inputs.revision;
}
function supersededChart(inputs:ReportInputs,current:ChartRead|undefined,read:HomeRead){
  const already=current?.data;
  if(already)return null;
  return {controller:inputs.controller,key:inputs.key,revision:inputs.revision,...read};
}
function settledChart(args:{inputs:ReportInputs;read?:HomeRead;error?:unknown;cancelled:boolean;current?:ChartRead;cached:HomeData|null;settledRevisionForKey:number|undefined}){
  const {inputs,read,error,cancelled,current,cached,settledRevisionForKey}=args;
  if(isStale(inputs,settledRevisionForKey))return null;
  if(error)return failedChart(inputs,error,current);
  if(!read)return null;
  if(sameRead(read,cached,current?.totals))return cachedChart(inputs,current,cached);
  if(cancelled)return supersededChart(inputs,current,read);
  return {controller:inputs.controller,key:inputs.key,revision:inputs.revision,...read};
}

function useReport({home,controller}:Props){
  const state=controller.report.current();
  const selection=currentSelection(home,controller);
  const preset=presets[controller.lens.window];
  const key=JSON.stringify([selection,preset]);
  const {revision}=controller.report;
  const [result,set]=useState<ChartRead>();
  const {current,cached}=chartRead(result,controller,key);
  const ready=state.phase==='ready'&&!!selection;
  const awaitingDefault=useAwaitingDefault(home);
  const takeEarly=useEarlyRead({home,controller},current,selection,preset);
  // The read this effect last started. A same-selection revision bump must
  // not abandon it: the bump's own read may hang on a cold native bridge,
  // and dropping the settled first result leaves ready=true with
  // current=undefined ("Loading spending…" forever). So a superseded read
  // still applies when nothing newer has settled, and every failure settles
  // the screen (kept chart or retry) instead of vanishing.
  const inFlight=useRef<{key:string;revision:number}|null>(null);
  // Latest revision actually applied per key. Key-aware (PR #157 review 2):
  // a single {key,revision} slot lets a late settle for an older key reset
  // the newer key's guard, after which that key's superseded read writes
  // stale data over its settled chart. Recording per value.key (max wins)
  // leaves other keys untouched; a late older-revision settle for a key
  // with a newer settled revision is dropped completely below.
  const settledByKey=useRef(new Map<string,number>());
  // Latest result actually written, and the key it belongs to. A late settle
  // for a key the user left must not replace result state (that hides the
  // shown chart until the current key's read lands): settle compares
  // value.key against this written key at settle time.
  const written=useRef<{key:string|null;revision:number}>({key:null,revision:-Infinity});
  const refs:ChartRefs={inFlight,settledByKey,written};
  useEffect(()=>{
    const inputs:ReportInputs={controller,key,revision,ready,visible:home.visible,hasSelection:!!selection};
    // Hidden with nothing shown: a read that hung while hidden must not block
    // the first read on show (sameFlight would repeat the frozen key/revision).
    if(!home.visible&&!current?.data)inFlight.current=null;
    if(!shouldRead(inputs,inFlight.current))return;
    let cancelled=false;
    inFlight.current={key,revision};
    const pending=takeEarly()??readHome(controller,selection!,preset,cached);
    const settle=(value:ChartRead|null)=>settleChart(value,inputs,{inFlight,settledByKey,written},set);
    void pending.then(
      read=>settle(settledChart({inputs,read,cancelled,current,cached,settledRevisionForKey:settledByKey.current.get(inputs.key)})),
      error=>settle(settledChart({inputs,error,cancelled,current,cached,settledRevisionForKey:settledByKey.current.get(inputs.key)})),
    );
    return ()=>{cancelled=true;};
  },[home.visible,key,controller,revision,ready]);
  return {...useChartRefresh(controller,ready,current),ready,awaitingDefault};
}

export function HomeOutlet(props:Omit<Props,'home'>&{home?:HomeNavigation}){
  if(!props.home?.identity)return null;
  return <Home {...props} home={props.home}/>;
}

function useReturnFocus(visible:boolean){
  const target=useRef<FocusTarget|null>(null);
  const wasVisible=useRef(visible);
  useEffect(()=>{
    if(!wasVisible.current&&visible)focusAccessibility(target.current);
    wasVisible.current=visible;
  },[visible]);
  return (ref:FocusTarget)=>{target.current=ref;};
}

function useScrollRestore(scrollRef:React.RefObject<React.ComponentRef<typeof ScrollView>|null>,home:HomeNavigation,data:HomeData|null|undefined){
  const restored=useRef(false);
  const identityKey=homeIdentityKey(home);
  const restoredFor=useRef<string|null>(null);
  const contentHeight=useRef(0);
  // The place saved before this Home opened. A position from the present scroll would stop the fling that made it.
  const saved=useRef(0);
  const dataRef=useRef(data);
  dataRef.current=data;
  if(restoredFor.current!==identityKey){restoredFor.current=identityKey;saved.current=home.state.scroll;restored.current=saved.current<=0;contentHeight.current=0;}
  const attempt=React.useCallback((height:number)=>{
    const y=saved.current;
    if(!identityKey||restored.current||!dataRef.current||height<y)return;
    restored.current=true;
    scrollRef.current?.scrollTo({y,animated:false});
  },[identityKey,scrollRef]);
  // Secondary trigger: content was already measured before data arrived.
  // The primary trigger is onContentSizeChange, once the height can reach y.
  React.useLayoutEffect(()=>{attempt(contentHeight.current);},[attempt,data]);
  return React.useCallback((_width:number,height:number)=>{contentHeight.current=height;attempt(height);},[attempt]);
}

function Home(props:Props){
  const {controller,home}=props;
  const {language}=useMobileLanguage();
  const {current,reload,refreshing,ready,awaitingDefault}=useReport(props);
  const data=current?.data;
  const scope=data?.current.scope;
  const copy=React.useMemo(()=>homeCopy(language,scope),[language,scope]);
  const state=controller.report.current();
  const remember=useReturnFocus(home.visible);
  const exchange=useChartExchange(home,data);
  useBack(home.visible&&exchange.temporary,()=>exchange.toggle(null));
  useBack(home.visible&&home.state.mode==='chart'&&!!home.state.day,()=>home.update({day:undefined,dayOnly:false}));
  const scrollRef=useRef<React.ComponentRef<typeof ScrollView>|null>(null);
  const onContentSizeChange=useScrollRestore(scrollRef,home,data);
  const context={...props,copy,reload,exchange,remember};
  const report=state.data;
  return <ScrollView ref={scrollRef} keyboardShouldPersistTaps="handled" onContentSizeChange={onContentSizeChange}
    onScrollEndDrag={event=>home.update({scroll:event.nativeEvent.contentOffset.y})}
    onMomentumScrollEnd={event=>home.update({scroll:event.nativeEvent.contentOffset.y})}
    contentContainerStyle={{width:'100%',maxWidth:760,alignSelf:'center',paddingHorizontal:20,paddingBottom:32}}
    refreshControl={<RefreshControl refreshing={!!report&&refreshing} onRefresh={reload}/>}>
    {current?.summaryOnly?<SummaryHome {...context}/>:<PulseHome {...context} report={report} scope={scope} current={current} ready={ready} awaitingDefault={awaitingDefault}/>}
  </ScrollView>;
}

// A server from before Pulse sends totals without the payments behind them. Show the Home that needs only those.
function SummaryHome(props:Context){
  const {dark,controller,currencies,reload,onOpenReview}=props;
  return <OverviewView dark={dark} state={controller.report.current()} snapshot={controller.snapshot.current().data} lens={controller.lens}
    currencies={currencies} onLens={lens=>changeLens(props,lens)} onRetry={reload} onOpenReview={onOpenReview}
    onLocked={controller.lock} categoryRefresh={controller.report.revision}/>;
}

// Quick look answers one question. The chart keeps every detail and filter.
function quickLook({state}:HomeNavigation,data?:HomeData|null){
  return state.mode==='quick_look'&&hasPayments(data);
}

// A filter changes the total, so Quick look must say that one is on.
function showsFilters(quick:boolean,{source,include}:Lens){
  return !quick||Boolean(source||include);
}

function HomeCategories({dark,controller,home,scope,data}:Context&{scope:ChartSelection;data?:HomeData|null}){
  // The category list also holds income, transfers and unreviewed payments, which the report scope would refuse.
  const counted=(id:string)=>data?.current.lanes.some(lane=>lane.rows.some(row=>row.id===id));
  return <CategorySpending dark={dark} onLocked={controller.lock} from={scope.from} to={scope.to}
    includeProvisional={controller.lens.include} timeZone={scope.timeZone} currency={scope.filters.currency}
    reportingCurrency={scope.reportingCurrency} refreshVersion={controller.report.revision}
    onOpen={item=>home.openActivity({selection:counted(item.id)?scope:undefined,paymentId:item.id})}/>;
}

// The skeleton shows only while a selection exists and its chart (or saved
// default) has not settled; it is then the one loading signal. When the
// report is ready but no selection formed yet (e.g. snapshot missing), the
// normal loading Status shows instead of a silent forever-skeleton; a
// reload with data on screen keeps the quiet Status path.
function skeletonWaits(ready:boolean,current?:ChartRead,awaitingDefault?:boolean){
  return ready&&(!current||awaitingDefault);
}

function reportLoadingState(state:ReturnType<FinanceController['report']['current']>,ready:boolean,snapshot:ReturnType<FinanceController['snapshot']['current']>):ReturnType<FinanceController['report']['current']>{
  // Ready but selectionless: the report phase is ready, so Status would go
  // quiet. Carry the snapshot's wait or failure instead of blanking.
  if(state.phase!=='ready'||ready)return state;
  if(snapshot.phase!=='loading'&&snapshot.message)return {phase:snapshot.phase,data:null,message:snapshot.message};
  return {phase:'loading',data:null,message:null};
}
function PulseHome({report,scope,current,ready,awaitingDefault,...context}:Context&{report:Report|null;scope?:ChartSelection;current?:ChartRead;ready:boolean;awaitingDefault:boolean}){
  const {dark,controller,home,reload}=context;
  const {t}=useMobileLanguage();
  const state=controller.report.current();
  const snapshot=controller.snapshot.current();
  if(home.state.done)return <DoneForNow dark={dark} copy={context.copy} home={home}/>;
  const data=current?.data,quick=quickLook(home,data);
  return <>
    <Controls {...context} report={report} scope={scope}/>
    {!skeletonWaits(ready,current,awaitingDefault)&&<Status showReadyRefresh={false} dark={dark} state={reportLoadingState(state,ready,snapshot)} label={t('report')} onRetry={reload}/>}
    <ReportContent {...context} current={current} ready={ready} awaitingDefault={awaitingDefault}/>
    {showsFilters(quick,controller.lens)&&<Filters {...context} report={report}/>}
    {!quick&&scope&&<HomeCategories {...context} scope={scope} data={data}/>}
  </>;
}

function LoadingSkeleton({dark,copy}:{dark:boolean;copy:HomeCopy}){
  return <PulseHomeSkeleton dark={dark} copy={copy}/>;
}

function ReportContent(props:Context&{current?:ChartRead;ready:boolean;awaitingDefault:boolean}){
  const {current,dark,copy,reload,ready,controller,home,currencies,awaitingDefault}=props;
  const data=current?.data;
  // Snapshot progress can change several times before the chart receives new evidence.
  const overview=React.useMemo(()=>data&&!awaitingDefault&&<Overview {...props} data={data} totals={current.totals}/>,
    [data,current?.totals,dark,copy,controller,home,home.state.day,home.state.dayOnly,home.state.mode,home.state.grouping,currencies.join(),awaitingDefault]);
  if(current)return <>
    {current.failed&&<Link dark={dark} label={copy.text('error')+' · '+copy.text('retry')} onPress={reload}/>}
    {awaitingDefault?<LoadingSkeleton dark={dark} copy={copy}/>:overview}
  </>;
  return ready?<LoadingSkeleton dark={dark} copy={copy}/>:null;
}

function changeLens({controller,home,copy}:Context,lens:Lens){
  const custom=lens.window==='Custom'?{key:'custom' as const,start:lens.startDate,end:lens.endDate,label:copy.period(lens.startDate,lens.endDate)}:null;
  home.update({preset:presets[lens.window],custom,day:undefined,currency:lens.source??undefined,includeProvisional:lens.include});
  void controller.setLens(lens);
}

function ModeToggle({dark,copy,chart,onToggle}:{dark:boolean;copy:HomeCopy;chart:boolean;onToggle:Context['exchange']['toggle']}){
  const {text}=copy,p=palette(dark);
  const mode=text(chart?'quick':'chart');
  // Same pairing as web: the spoken label starts with the visible target, then names the view being left.
  const spoken=modeToggleLabel(chart,text);
  const modeStyle={...pulseText.support,fontFamily:pulseText.section.fontFamily,color:p.accent,textAlign:'center' as const};
  return <Link dark={dark} label={spoken} onPress={onToggle}>
    <View style={{backgroundColor:p.selection,paddingVertical:8,paddingHorizontal:12,borderRadius:32,maxWidth:'100%'}}>
      {[text('quick'),text('chart')].map(label=>
        <Text key={label} accessible={false} style={[modeStyle,label!==mode&&{height:0,opacity:0}]}>
          {label.replaceAll(' ','\u00a0')}
        </Text>)}
    </View>
  </Link>;
}

function AskButton({dark,ask,onPress}:{dark:boolean;ask:string;onPress(ref:FocusTarget):void}){
  const p=palette(dark);
  return <Link dark={dark} label={ask} onPress={onPress}>
    <Text style={[pulseText.amount,{color:p.accent,flexShrink:1}]}>{ask}</Text>
    <PulseIcon name="ask" color={p.accent}/>
  </Link>;
}

function spendingLabel({text,compactPeriod}:HomeCopy,report:Report|null){
  return text('spending')+(report?.from&&report.to?' · '+compactPeriod(report.from,report.to):'');
}

function Controls(props:Context&{report:Report|null;scope?:ChartSelection}){
  const {controller,dark,home,copy,report,scope,remember}=props;
  const {day,throughDay,label:ask}=chartAsk(home.state,scope,copy);
  return <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap',columnGap:8,marginBottom:4}}>
    <ReportPeriodPicker dark={dark} report={report} compactLabel={spendingLabel(copy,report)} lens={controller.lens} onLens={lens=>changeLens(props,lens)}/>
    <View style={{flexDirection:'row',alignItems:'center',flexWrap:'wrap',columnGap:12,maxWidth:'100%'}}>
      <ModeToggle dark={dark} copy={copy} chart={home.state.mode==='chart'} onToggle={props.exchange.toggle}/>
      {scope&&home.state.mode==='chart'&&<AskButton dark={dark} ask={ask} onPress={ref=>{remember(ref);home.ask(scope,{day,throughDay,periodKey:home.state.preset});}}/>}
    </View>
  </View>;
}

function EmptyOverview({dark,text,onAdd}:{dark:boolean;text:string;onAdd():void}){
  const {t}=useMobileLanguage();
  return <>
    <Text style={[pulseText.section,{color:palette(dark).ink}]}>{text}</Text>
    <Link dark={dark} label={t('Add transaction')} onPress={onAdd}/>
  </>;
}

function CurrencyTabs(props:Context&{data:HomeData;totals?:LaneTotals|null;currency?:string|null}){
  if(props.data.current.scope.reportingCurrency)return null;
  return <View style={{flexDirection:'row',gap:12,flexWrap:'wrap'}}>
    {props.currencies.map(source=><Link key={source} dark={props.dark} label={props.copy.lane(source,props.totals)} selected={props.currency===source}
      onPress={()=>changeLens(props,{...props.controller.lens,source})}/>)}
  </View>;
}

function SelectedDaySummary({dark,copy,day,currency,onOpen}:{dark:boolean;copy:HomeCopy;day:ReturnType<typeof chartPresentation>['day'];currency:string;onOpen(ref:FocusTarget):void}){
  return <View accessibilityLiveRegion="polite">
    {copy.summary(day,currency).map((line,index)=><Text key={index} style={[pulseText.body,{color:palette(dark).ink}]}>{line.replace(' '+currency,'\u00a0'+currency)}</Text>)}
    <Link dark={dark} label={copy.text('activity')} onPress={onOpen}/>
  </View>;
}

type Series=ReturnType<typeof chartPresentation>;
type ChartProps=Context&{data:HomeData;series:Series};
function useSeen(shown:boolean){
  const seen=useRef(shown);
  if(shown)seen.current=true;
  return seen.current;
}

function ChartLayer({hidden,...props}:ChartProps&{hidden:boolean}){
  const {home}=props;
  return <View style={hidden?{height:0,overflow:'hidden'}:undefined} pointerEvents={hidden?'none':'auto'} importantForAccessibility={hidden?'no-hide-descendants':'auto'}>
    <HomeChart {...props} select={day=>home.update({day,dayOnly:false})}/>
  </View>;
}

function ChartDetails({explain,...props}:ChartProps&{explain():void}){
  const {dark,home,copy,series}=props;
  const {lane,day,activity,earlier,later}=series;
  const paged=home.state.grouping!=='daily'||Boolean(earlier||later);
  return <>
    {paged&&<ChartDates {...props}/>}
    {activity.day&&<SelectedDaySummary dark={dark} copy={copy} day={day} currency={lane.currency} onOpen={ref=>{props.remember(ref);home.openActivity(activity);}}/>}
    <PaymentEvidence {...props} explain={explain}/>
    <DataTable {...props}/>
  </>;
}

// What changed asks the same question, so only one of the two is open.
function Refile({dark,data,reload,shown}:Context&{data:HomeData;shown:boolean}){
  return shown&&data.comparison?<OneCategory dark={dark} moved={data.comparison.moved} reload={reload}/>:null;
}

function Explanation({shown,...props}:Context&{data:HomeData;change:ReturnType<typeof mainChange>;shown:boolean;onClose():void}){
  if(!shown||!props.home.visible)return null;
  return props.data.comparison?<WhatChanged {...props}/>:null;
}

function Overview(props:Context&{data:HomeData;totals?:LaneTotals|null}){
  const {dark,home,data,copy}=props;
  const series=React.useMemo(()=>hasPayments(data)?chartPresentation(data,home.state):null,
    [data,home.state.grouping,home.state.day,home.state.dayOnly]);
  const change=React.useMemo(()=>mainChange(data),[data]);
  const [explained,explain]=useState(false);
  const quick=home.state.mode==='quick_look';
  const charted=useSeen(!quick);
  if(!series)return <><CurrencyTabs {...props} currency={data.current.scope.filters.currency}/><EmptyOverview dark={dark} text={copy.text('empty')} onAdd={home.add}/></>;
  const {lane}=series,open=()=>explain(true);
  return <>
    <Total {...props} series={series}/>
    <CurrencyTabs {...props} currency={lane.currency}/>
    <Animated.View style={{opacity:props.exchange.opacity}}>
      {quick?<QuickLook {...props} change={change} onOpen={open}>
        {!change&&<PaymentEvidence {...props} series={series} explain={open}/>}
      </QuickLook>:null}
      {/* A chart seen once stays painted at its full size, so coming back to it shows no empty frame. */}
      {charted&&<ChartLayer {...props} series={series} hidden={quick}/>}
    </Animated.View>
    <Refile {...props} shown={quick&&!explained}/>
    <Explanation {...props} change={change} shown={explained} onClose={()=>explain(false)}/>
    {!quick&&<ChartDetails {...props} series={series} explain={open}/>}
  </>;
}

function DatePager({dark,copy,earlier,later,first,last,onPick}:{dark:boolean;copy:HomeCopy;earlier?:string|null;later?:string|null;first:string;last:string;onPick(day:string):void}){
  return <View style={{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:8}}>
    {earlier&&<Link dark={dark} label={copy.text('earlier')} onPress={()=>onPick(earlier)}/>}
    <Text style={[pulseText.support,{color:palette(dark).muted}]}>{copy.dated(first)} – {copy.dated(last)}</Text>
    {later&&<Link dark={dark} label={copy.text('later')} onPress={()=>onPick(later)}/>}
  </View>;
}

function ChartDates({dark,copy,home,series}:Context&{series:ReturnType<typeof chartPresentation>}){
  const {lane,earlier,later,first,last,activity}=series;
  const {from,to}=activity.selection;
  const date=activity.throughDay?'':activity.day??'';
  const [value,set]=useState(date);
  useEffect(()=>{set(date);},[date,home.state.day,from,to]);
  return <>
    {(earlier||later)&&<DatePager dark={dark} copy={copy} earlier={earlier} later={later} first={first} last={last} onPick={day=>home.update({day,dayOnly:false})}/>}
    <DateField dark={dark} label={copy.text('daily')} minimum={from}
      value={value} error={value&&!lane.select(value)?copy.period(from,to):undefined}
      onChange={day=>{set(day);if(lane.select(day))home.update({day,dayOnly:true});}}/>
  </>;
}

function GapRow({dark,copy,row,named,onOpen}:{dark:boolean;copy:HomeCopy;row:Series['pending'][number];named:boolean;onOpen():void}){
  const amount=copy.signed(amountForPayment(row),row.currency);
  return <Link dark={dark} label={row.merchant+' · '+amount+(named?' · '+copy.text('gap'):'')} onPress={onOpen}/>;
}

function GapNotice({dark,data,copy,series,home,reload}:Pick<Context,'dark'|'copy'|'home'|'reload'>&{data:HomeData;series:ReturnType<typeof chartPresentation>}){
  const {lane,pending}=series;
  const {text}=copy,p=palette(dark);
  const [open,setOpen]=useState(false),many=pending.length>2;
  useBack(open&&home.visible,()=>setOpen(false));
  return <View accessibilityRole="alert">
    <Text style={[pulseText.amount,{color:p.attention}]}>{text(lane.coveredMinor===null?'unavailable':'partial')}</Text>
    {many&&<Action dark={dark} variant="disclosure" expanded={open} label={text('gap')+' · '+pending.length} onPress={()=>setOpen(!open)}/>}
    {(!many||open)&&pending.slice(0,5).map(row=><GapRow key={row.id} dark={dark} copy={copy} row={row} named={!many}
      onOpen={()=>home.openActivity({selection:data.current.scope,paymentId:row.id})}/>)}
    {open&&pending.length>5&&<Link dark={dark} label={text('all')} onPress={()=>home.openActivity({selection:data.current.scope})}/>}
    <View style={{flexDirection:'row',flexWrap:'wrap',columnGap:20}}>
      <Link dark={dark} label={text('original')} onPress={()=>home.update({original:true,day:undefined})}/>
      <Link dark={dark} label={text('retry')} onPress={reload}/>
    </View>
  </View>;
}

function ComparisonAmount({dark,copy,comparison,currency}:{dark:boolean;copy:HomeCopy;comparison:NonNullable<HomeData['comparison']>;currency:string}){
  const {text,compactPeriod,signed}=copy,p=palette(dark),{from,to}=comparison.previousScope;
  return <><Text style={[pulseText.amount,{color:p.accent}]}>{signed(comparison.deltaMinor,currency)}</Text>
    <View style={{flexDirection:'row',alignItems:'center',gap:8,maxWidth:'100%'}}>
      <View style={{flexDirection:'row',gap:3}}>{[1,2,3].map(i=><View key={i} style={{width:5,height:2,backgroundColor:p.comparison}}/>)}</View>
      <Text style={[pulseText.support,{color:p.muted,flexShrink:1}]}>{text('previous',compactPeriod(from,to))}</Text>
    </View></>;
}

function ComparisonRow({dark,copy,comparison,missed,currency}:Pick<HomeData,'comparison'|'missed'>&{dark:boolean;copy:HomeCopy;currency:string}){
  return <View style={{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:8,marginTop:4,marginBottom:8}}>
    {comparison?<ComparisonAmount dark={dark} copy={copy} comparison={comparison} currency={currency}/>:
      <Text style={[pulseText.support,{color:palette(dark).muted}]}>{copy.text(missed?'missedComparison':'noComparison')}</Text>}
  </View>;
}

function Total({dark,data,copy,series,home,reload}:Context&{data:HomeData;series:ReturnType<typeof chartPresentation>}){
  const {lane}=series;
  return <>
    <View style={{flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',columnGap:12}}>
      {lane.coveredMinor!==null&&<Money dark={dark} hero amount={copy.amount(lane.coveredMinor,lane.currency)} currency={lane.currency}/>}
      {home.state.mode==='quick_look'&&<Sparkline dark={dark} series={series}/>}
    </View>
    {lane.totalMinor===null&&<GapNotice dark={dark} data={data} copy={copy} series={series} home={home} reload={reload}/>}
    <ComparisonRow dark={dark} copy={copy} comparison={data.comparison} missed={data.missed} currency={lane.currency}/>
  </>;
}

type TableProps=Context&{series:ReturnType<typeof chartPresentation>};
function tableLabel({text,summary,money}:HomeCopy,{points,prior,lane}:Series,index:number){
  const label=summary(points[index],lane.currency).join(' · '),earlier=prior[index];
  return earlier?label+' · '+text('previous',money(earlier.throughMinor,lane.currency)):label;
}

function TableRow({dark,copy,series,index,onSelect}:TableProps&{index:number;onSelect(day:string):void}){
  const point=series.points[index];
  return <Link dark={dark} label={tableLabel(copy,series,index)}
    selected={series.activity.day===point.date&&series.day.end===point.end} onPress={()=>onSelect(point.end)}/>;
}

function DataTable(props:TableProps){
  const {dark,home,copy,series}=props;
  const [open,setOpen]=useState(false);
  useBack(open&&home.visible,()=>setOpen(false));
  const select=(day:string)=>{home.update({day,dayOnly:false});setOpen(false);};
  const highest=highestDay(series.lane);
  return <>
    {highest&&<Link dark={dark} label={copy.highest(highest,series.lane.currency)} onPress={()=>home.update({day:highest.date,dayOnly:true})}/>}
    <Link dark={dark} label={copy.text('table')} onPress={()=>setOpen(!open)}/>
    {open&&series.points.map((point,index)=><TableRow {...props} key={point.date} index={index} onSelect={select}/>)}
  </>;
}

function filterLabel({copy,lens,grouping}:{copy:HomeCopy;lens:Lens;grouping:HomeNavigation['state']['grouping']}){
  const {text}=copy;
  return [text('filters'),lens.source,lens.include&&text('pending'),grouping!=='daily'&&text(grouping)].filter(Boolean).join(' · ');
}

function Filters(props:Context&{report:Report|null}){
  const {dark,copy,home,controller,report,reload}=props;
  const {t}=useMobileLanguage();
  const [open,toggle]=useState(false),[details,show]=useState(false);
  useBack(open&&home.visible,()=>toggle(false));
  const {remember}=useAccessibilityReturnFocus(details);
  const lens=controller.lens;
  return <>
    <View style={{flexDirection:'row',justifyContent:'space-between',flexWrap:'wrap',gap:8}}>
      <Link dark={dark} label={filterLabel({copy,lens,grouping:home.state.grouping})} onPress={()=>toggle(!open)}/>
      <RefreshMenu dark={dark} refresh={reload}/>
      {report&&<ReportDetails dark={dark} report={report} lens={lens} view={reportView(report,lens.include,lens.source)}
        open={details} onOpen={ref=>{remember(ref);show(true);}} onClose={()=>show(false)} snapshot={controller.snapshot.current().data}/>}
    </View>
    {open&&<FilterOptions {...props}/>}
    {!!report?.reviewCount&&<Link dark={dark} label={t('Review')+' · '+report.reviewCount} onPress={home.review}/>}
  </>;
}

function SourceFilter(props:Context){
  const {dark,copy:{text},controller,currencies}=props;
  const lens=controller.lens;
  return <View style={{flexDirection:'row',gap:12,flexWrap:'wrap'}}>
    {[null,...currencies].map(source=><Link key={source??'any'} dark={dark} label={source??text('any')}
      selected={source===lens.source} onPress={()=>changeLens(props,{...lens,source})}/>)}
  </View>;
}

function GroupingFilter({dark,copy:{text},home}:{dark:boolean;copy:HomeCopy;home:HomeNavigation}){
  return <View style={{flexDirection:'row',gap:12,flexWrap:'wrap'}}>
    {(['daily','weekly','monthly'] as const).map(grouping=><Link key={grouping} dark={dark} label={text(grouping)}
      selected={grouping===home.state.grouping} onPress={()=>home.update({grouping,day:undefined})}/>)}
  </View>;
}

function OriginalFilter({dark,copy:{text},home,currency}:{dark:boolean;copy:HomeCopy;home:HomeNavigation;currency:string}){
  return <Link dark={dark} label={home.state.original?text('convert',currency):text('original')}
    onPress={()=>home.update({original:!home.state.original,day:undefined})}/>;
}

function FilterOptions(props:Context&{report:Report|null}){
  const {dark,copy,home,controller,report}=props;
  const {text}=copy,lens=controller.lens;
  return <>
      <Link dark={dark} label={text('provisional')} selected={lens.include} onPress={()=>changeLens(props,{...lens,include:!lens.include})}/>
      <Text style={[pulseText.support,{color:palette(dark).muted}]}>{text('provisionalHelp')}</Text>
      <Text style={[pulseText.support,{color:palette(dark).muted}]}>{text('source')}</Text>
      <SourceFilter {...props}/>
      {report?.reportingCurrency&&<OriginalFilter dark={dark} copy={copy} home={home} currency={report.reportingCurrency}/>}
      <GroupingFilter dark={dark} copy={copy} home={home}/>
  </>;
}
