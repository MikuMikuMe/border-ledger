import React from 'react';
import {spendingComparisonText,type SpendingComparison} from '../../../../shared/spending-comparison';
import {analysisBlocks} from '../../../../shared/analysis-format';
import {View} from 'react-native';
import {Action,Card,Copy} from '../finance/FinanceViews';
import type {Provider} from './AnalysisSettingsView';
export type AnalysisPreview={provider:Provider;endpoint:string;model:string;configurationRevision:string;from:string;to:string;detail:boolean;mode:'budget'|'ledger';comparison?:SpendingComparison|null};
export function AnalysisReview({dark,preview,busy,onSend}:{dark:boolean;preview:AnalysisPreview|null;busy:boolean;onSend(preview:AnalysisPreview):void}) {
  if(!preview)return busy?<View accessibilityLiveRegion="polite"><Copy dark={dark}>Preparing the request…</Copy></View>:null;
  return <View style={{gap:8}}><Copy dark={dark} heading>Review before sending</Copy><Copy dark={dark}>{preview.provider} · {preview.model}</Copy><Copy dark={dark}>{preview.endpoint}</Copy><Copy dark={dark}>{preview.from} to {preview.to} · {preview.detail?'Transaction details':'Aggregated summaries'}</Copy><Copy dark={dark}>Your selected provider will receive this financial information.{preview.comparison?` Includes category totals for ${preview.comparison.from} to ${preview.comparison.to} for comparison.`:''}{preview.detail?' Transaction details include dates, merchants, amounts, categories, accounts, notes, and sources.':''}</Copy><Action dark={dark} label={busy?'Generating observations…':'Send for analysis'} disabled={busy} onPress={()=>onSend(preview)}/></View>;
}
export function AnalysisError({dark,message}:{dark:boolean;message:string}) {return message?<View accessibilityRole="alert"><Copy dark={dark} error>{message}</Copy></View>:null;}
export function AnalysisResult({dark,answer}:{dark:boolean;answer:string}) {return answer?<View accessibilityLiveRegion="polite"><Copy dark={dark} heading>AI observations</Copy><View style={{gap:12}}>{analysisBlocks(answer).map((block,index)=><View key={index} style={{paddingBottom:12,borderBottomWidth:block.kind==='bullet'?1:0,borderColor:dark?'#43534B':'#D2CCC0'}}><Copy dark={dark} heading={block.kind==='heading'}>{block.kind==='bullet'?'• ':''}{block.text}</Copy></View>)}</View><Copy dark={dark}>These observations are advisory.</Copy></View>:null;}

export function SpendingChanges({dark,preview}:{dark:boolean;preview:AnalysisPreview|null}) {
  if(!preview?.comparison) return null;
  const {comparison,from,to}=preview;
  const summaries=spendingComparisonText(comparison);
  return <View style={{gap:10}}>
    <Copy dark={dark} heading>What changed</Copy>
    <Copy dark={dark}>{from} to {to}</Copy>
    <Copy dark={dark}>Compared with {comparison.from} to {comparison.to}</Copy>
    {summaries.length===0 && <Copy dark={dark}>No confirmed spending recorded in these periods.</Copy>}
    {summaries.map(({currency,total,changes})=><Card key={currency} dark={dark}>
      <Copy dark={dark} heading>{currency} spending</Copy><Copy dark={dark}>{total}</Copy>
      {changes.map(row=><View key={row.category} style={{paddingTop:10,gap:2,borderTopWidth:1,borderColor:dark?'#43534B':'#D2CCC0'}}>
        <Copy dark={dark} strong>{row.category} · {row.change}</Copy>
        <Copy dark={dark}>{row.amounts}</Copy>
      </View>)}
    </Card>)}
  </View>;
}
