import React from 'react';
import type {AnalysisReportData} from '../../../../shared/analysis-report';
import {View} from 'react-native';
import {Action,Copy} from '../finance/FinanceViews';
import type {Provider} from './AnalysisSettingsView';
export type AnalysisPreview={provider:Provider;endpoint:string;model:string;configurationRevision:string;from:string;to:string;detail:boolean;mode:'budget'|'ledger'} & AnalysisReportData;
export function AnalysisReview({dark,preview,busy,onSend}:{dark:boolean;preview:AnalysisPreview|null;busy:boolean;onSend(preview:AnalysisPreview):void}) {
  if(!preview)return busy?<View accessibilityLiveRegion="polite"><Copy dark={dark}>Preparing the request…</Copy></View>:null;
  return <View style={{gap:8}}><Copy dark={dark} heading>Review before sending</Copy><Copy dark={dark}>{preview.provider} · {preview.model}</Copy><Copy dark={dark}>{preview.endpoint}</Copy><Copy dark={dark}>{preview.from} to {preview.to} · {preview.detail?'Transaction details':'Aggregated summaries'}</Copy><Copy dark={dark}>Your selected provider will receive this financial information.{preview.comparison?` Includes category totals for ${preview.comparison.from} to ${preview.comparison.to} for comparison.`:''}{preview.merchantPatterns==='share'?' Includes merchant names, totals and payment counts from the selected dates.':''}{preview.detail?' Transaction details include dates, merchants, amounts, categories, accounts, notes, and sources.':''}</Copy><Action dark={dark} label={busy?'Generating observations…':'Send for analysis'} disabled={busy} onPress={()=>onSend(preview)}/></View>;
}
export function AnalysisError({dark,message}:{dark:boolean;message:string}) {return message?<View accessibilityRole="alert"><Copy dark={dark} error>{message}</Copy></View>:null;}
