import React from 'react';
import {analysisBlocks} from '../../../../shared/analysis-format';
import {View} from 'react-native';
import {Action,Copy} from '../finance/FinanceViews';
import type {Provider} from './AnalysisSettingsView';
export type AnalysisPreview={provider:Provider;endpoint:string;model:string;configurationRevision:string;from:string;to:string;detail:boolean;mode:'budget'|'ledger';comparison?:{from:string;to:string}|null};
export function AnalysisReview({dark,preview,busy,onSend}:{dark:boolean;preview:AnalysisPreview|null;busy:boolean;onSend():void}) {
  if(!preview)return null;
  return <View style={{gap:8}}><Copy dark={dark} heading>Review before sending</Copy><Copy dark={dark}>{preview.provider} · {preview.model}</Copy><Copy dark={dark}>{preview.endpoint}</Copy><Copy dark={dark}>{preview.from} to {preview.to} · {preview.detail?'Transaction details':'Aggregated summaries'}</Copy><Copy dark={dark}>Your selected provider will receive this financial information.{preview.comparison?` Includes category totals for ${preview.comparison.from} to ${preview.comparison.to} for comparison.`:''}{preview.detail?' Transaction details include dates, merchants, amounts, categories, accounts, notes, and sources.':''}</Copy><Action dark={dark} label="Send for analysis" disabled={busy} onPress={onSend}/></View>;
}
export function AnalysisError({dark,message}:{dark:boolean;message:string}) {return message?<View accessibilityRole="alert"><Copy dark={dark} error>{message}</Copy></View>:null;}
export function AnalysisResult({dark,answer}:{dark:boolean;answer:string}) {return answer?<View accessibilityLiveRegion="polite"><Copy dark={dark} heading>Analysis</Copy><View style={{gap:12}}>{analysisBlocks(answer).map((block,index)=><View key={index} style={{paddingBottom:12,borderBottomWidth:block.kind==='bullet'?1:0,borderColor:dark?'#43534B':'#D2CCC0'}}><Copy dark={dark} heading={block.kind==='heading'}>{block.kind==='bullet'?'• ':''}{block.text}</Copy></View>)}</View><Copy dark={dark}>These observations are advisory.</Copy></View>:null;}
