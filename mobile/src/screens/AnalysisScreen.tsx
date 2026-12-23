import {useMobileLanguage} from '../i18n/mobile-language';
import {AppState} from 'react-native';
import React, {useEffect, useMemo, useState} from 'react';
import {getReportWindows, type ReportingTimezone} from '../../../src/domain/reporting';
import {AnalysisContent,type SpendingAnalysisScope,type CategoryEvidence} from '../features/budget/AnalysisContent';
import {Copy} from '../features/finance/FinanceViews';
import NativePreferences from '../native/specs/NativePreferences';
import NativeLedger from '../native/specs/NativeLedger';
import type {EvidenceScope,HomeNavigation} from '../../../shared/pulse-navigation';
import {defaultAsk,type AskDefaults} from '../../../shared/pulse-ask';
import {askContext} from '../../../shared/ask-thread';
import {AskLedger} from '../features/budget/AskLedger';
import {askPeriods,scopeKeeper,wholePeriod,withPeriod,type ChosenPeriod} from '../../../shared/ask-periods';

type Props={dark:boolean;isFocused?:boolean;scrollToTop():void;scope?:SpendingAnalysisScope;onCategoryActivity?:(scope:CategoryEvidence)=>void;
  identity?:HomeNavigation['identity'];evidence?:EvidenceScope;onEvidence?:(scope:EvidenceScope)=>void};
function reportingZone(saved:unknown):ReportingTimezone{return saved==='Asia/Shanghai'?saved:'America/Toronto';}
const away=new Set<string|null|undefined>(['background','inactive']);

type Target={identity?:HomeNavigation['identity'];hasSelection:boolean;active:()=>boolean;setTimezone:(tz:ReportingTimezone)=>void;setDefaults:(value:AskDefaults|null)=>void};
// A question that already names its period needs no defaults.
async function loadDefaults({identity,hasSelection,active,setDefaults}:Target,known:Pick<AskDefaults,'timeZone'|'currency'>){
  if(hasSelection||!identity)return;
  const snapshot=await NativeLedger.getSnapshot();
  if(snapshot&&active())setDefaults({...known,accountIds:snapshot.accounts.map(item=>item.id).sort()});
}

async function loadReporting(target:Target){
  const preferences=await NativePreferences.readReporting();
  if(!target.active())return;
  const timeZone=reportingZone(preferences.reportingTimezone);
  target.setTimezone(timeZone);
  await loadDefaults(target,{timeZone,currency:preferences.preferredCurrency});
}

function useReporting({identity,evidence}:Props){
  const [timezone,setTimezone]=useState<ReportingTimezone|null>(null);
  const [defaults,setDefaults]=useState<AskDefaults|null>(null);
  useEffect(()=>{
    let active=true;
    setDefaults(null);
    void loadReporting({identity,hasSelection:Boolean(evidence?.selection),active:()=>active,setTimezone,setDefaults})
      .catch(()=>{if(active)setTimezone('America/Toronto');});
    return ()=>{active=false;};
  },[identity?.userId,identity?.ledgerId,evidence?.selection]);
  return {timezone,defaults};
}

function isWider({filters,lens}:NonNullable<EvidenceScope['selection']>){return Boolean(filters.currency)||lens!=='confirmed';}

function analysisScope({scope,evidence}:Props){
  const selection=evidence?.selection;
  if(!scope||!selection)return scope;
  return {...scope,widerScope:isWider(selection)};
}

type Period=Pick<SpendingAnalysisScope,'from'|'to'>;
const samePeriod=(a:Period,b:Period)=>a.from===b.from&&a.to===b.to;

function evidenceFor(evidence:EvidenceScope,selection:NonNullable<EvidenceScope['selection']>,scope?:Period):EvidenceScope{
  if(!scope||samePeriod(scope,selection))return evidence;
  return {periodKey:'custom',returnKey:evidence.returnKey,selection:{...selection,from:scope.from,to:scope.to,revision:undefined,coverage:undefined}};
}

function selectedScope(props:Props,defaults:AskDefaults|null,end:string):EvidenceScope|undefined{
  const {evidence,scope}=props;
  return evidence?.selection?evidenceFor(evidence,evidence.selection,scope):defaultScope(props,defaults,end);
}

function defaultScope({identity,scope}:Props,defaults:AskDefaults|null,end:string){
  if(!identity||!defaults)return;
  if(scope?.widerScope)return;
  const {from,to}=scope??{from:end.slice(0,7)+'-01',to:end};
  return defaultAsk(identity,defaults,from,to);
}

function useForeground(){
  const [state,setState]=useState(AppState.currentState);
  useEffect(()=>{const subscription=AppState.addEventListener('change',setState);return ()=>subscription.remove();},[]);
  return !away.has(state);
}

export function AnalysisScreen(props:Props) {
  const {dark,scrollToTop,scope,onCategoryActivity,isFocused=true,identity,evidence,onEvidence}=props;
  const {t:translateUi}=useMobileLanguage();
  const visible=useForeground();
  const [chosen,setChosen]=useState<ChosenPeriod|null>(null);
  const {timezone,defaults}=useReporting(props);
  const keep=useMemo(()=>scopeKeeper(),[identity?.userId,identity?.ledgerId]);
  if(!timezone) return <Copy dark={dark}>{translateUi("Loading analysis…")}</Copy>;
  const [today]=getReportWindows(new Date(),timezone);
  const active=isFocused&&visible;
  const shownFor=(period?:Period)=>keep(period?selectedScope({...props,scope:period},defaults,today.end):withPeriod(selectedScope(props,defaults,today.end),chosen));
  return <AnalysisContent active={active} scoped={!wholePeriod(evidence)} key={JSON.stringify([identity,scope,evidence])}
    ask={(config,detailsAllowed,period)=>{
      const context=askContext(identity,shownFor(period),config,detailsAllowed);
      if(!active||!context)return null;
      const periods=period?undefined:askPeriods(context.evidence,setChosen);
      return <AskLedger dark={dark} context={context} key={JSON.stringify([context.identity,context.evidence])} onEvidence={onEvidence} periods={periods}/>;
    }} scope={analysisScope(props)} onCategoryActivity={onCategoryActivity} dark={dark} month={today.end.slice(0,7)} through={today.end} scrollToTop={scrollToTop}/>;
}
