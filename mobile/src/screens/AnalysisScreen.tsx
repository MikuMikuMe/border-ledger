import {useMobileLanguage} from '../i18n/mobile-language';
import {AppState} from 'react-native';
import React, {useEffect, useState} from 'react';
import {getReportWindows, type ReportingTimezone} from '../../../src/domain/reporting';
import {AnalysisContent,type SpendingAnalysisScope,type CategoryEvidence} from '../features/budget/AnalysisContent';
import {Copy} from '../features/finance/FinanceViews';
import NativePreferences from '../native/specs/NativePreferences';
import NativeLedger from '../native/specs/NativeLedger';
import type {EvidenceScope,HomeNavigation} from '../../../shared/pulse-navigation';
import {defaultAsk,type AskDefaults} from '../../../shared/pulse-ask';
import {askContext} from '../../../shared/ask-thread';
import {AskLedger} from '../features/budget/AskLedger';

type Props={dark:boolean;isFocused?:boolean;scrollToTop():void;scope?:SpendingAnalysisScope;onCategoryActivity?:(scope:CategoryEvidence)=>void;
  identity?:HomeNavigation['identity'];evidence?:EvidenceScope;onEvidence?:(scope:EvidenceScope)=>void};
async function loadReporting(target:{identity?:HomeNavigation['identity'];hasSelection:boolean;active:()=>boolean;setTimezone:(tz:ReportingTimezone)=>void;setDefaults:(value:AskDefaults|null)=>void}){
  const preferences=await NativePreferences.readReporting();
  if(!target.active())return;
  const timeZone=preferences.reportingTimezone==='Asia/Shanghai'?'Asia/Shanghai':'America/Toronto';
  target.setTimezone(timeZone);
  if(target.hasSelection||!target.identity)return;
  const snapshot=await NativeLedger.getSnapshot();
  if(snapshot&&target.active())target.setDefaults({timeZone,accountIds:snapshot.accounts.map(item=>item.id).sort(),currency:preferences.preferredCurrency});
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

function selectedScope({identity,evidence,scope}:Props,defaults:AskDefaults|null,end:string){
  if(evidence?.selection)return evidence;
  if(!identity||!defaults)return;
  if(scope?.widerScope)return;
  return defaultAsk(identity,defaults,scope?.from??end.slice(0,7)+'-01',scope?.to??end);
}

export function AnalysisScreen(props:Props) {
  const {dark,scrollToTop,scope,onCategoryActivity,isFocused=true,identity,evidence,onEvidence}=props;
  const {t:translateUi}=useMobileLanguage();
  const [foreground,setForeground]=useState(AppState.currentState);
  useEffect(()=>{const subscription=AppState.addEventListener('change',setForeground);return ()=>subscription.remove();},[]);
  const {timezone,defaults}=useReporting(props);
  if(!timezone) return <Copy dark={dark}>{translateUi("Loading analysis…")}</Copy>;
  const [today]=getReportWindows(new Date(),timezone);
  const active=isFocused && foreground!=='background' && foreground!=='inactive';
  const selected=selectedScope(props,defaults,today.end);
  return <AnalysisContent active={active} scoped={Boolean(evidence?.selection)} key={JSON.stringify([identity,scope,evidence])}
    ask={(config,detailsAllowed)=>{
      const context=askContext(identity,selected,config,detailsAllowed);
      if(!active||!context)return null;
      return <AskLedger dark={dark} context={context} key={JSON.stringify([context.identity,context.evidence])} onEvidence={onEvidence}/>;
    }} scope={scope} onCategoryActivity={onCategoryActivity} dark={dark} month={today.end.slice(0,7)} through={today.end} scrollToTop={scrollToTop}/>;
}
