import {useMobileLanguage} from '../i18n/mobile-language';
import React, {useEffect, useState} from 'react';
import {getReportWindows, type ReportingTimezone} from '../../../src/domain/reporting';
import {AnalysisContent} from '../features/budget/AnalysisContent';
import {Copy} from '../features/finance/FinanceViews';
import NativePreferences from '../native/specs/NativePreferences';

export function AnalysisScreen({dark,scrollToTop}:{dark:boolean;scrollToTop():void}) {
  const {t:translateUi}=useMobileLanguage();

  const [timezone,setTimezone]=useState<ReportingTimezone|null>(null);
  useEffect(()=>{
    NativePreferences.readReporting().then(preferences=>{
      setTimezone(preferences.reportingTimezone==='Asia/Shanghai'?'Asia/Shanghai':'America/Toronto');
    }).catch(()=>setTimezone('America/Toronto'));
  },[]);
  if(!timezone) return <Copy dark={dark}>{translateUi("Loading analysis…")}</Copy>;
  const [today]=getReportWindows(new Date(),timezone);
  return <AnalysisContent dark={dark} month={today.end.slice(0,7)} through={today.end} scrollToTop={scrollToTop}/>;
}
