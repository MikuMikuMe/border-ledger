import React,{useEffect,useMemo,useReducer} from 'react';
import {Text,View} from 'react-native';
import {palette} from '../../components/ui/palette';
import {pulseText} from '../../components/ui/typography';
import {useMobileLanguage} from '../../i18n/mobile-language';
import NativeAnalysis from '../../native/specs/NativeAnalysis';
import {Action} from '../finance/FinanceViews';
import type {MovedPayment} from '../../../../shared/chart-comparison';
import {OneCategoryPrompt} from '../../../../shared/one-category';
import {oneCategoryView} from '../../../../shared/i18n/one-category';
import {Link} from './PaymentEvidence';

/** One payment filed under two categories: the owner picks one here, without leaving the comparison. */
export function OneCategory({dark,moved,reload}:{dark:boolean;moved:readonly MovedPayment[];reload():void}){
  const {language}=useMobileLanguage();
  const p=palette(dark);
  const [,render]=useReducer(n=>n+1,0);
  const prompt=useMemo(()=>new OneCategoryPrompt(async request=>JSON.parse(await NativeAnalysis.executePulse(JSON.stringify(request))),render),[]);
  useEffect(()=>()=>prompt.dispose(),[prompt]);
  useEffect(()=>{void prompt.find(moved);},[prompt,moved]);
  const view=oneCategoryView(prompt,language,async()=>reload());
  if(!view)return null;
  return <View style={{backgroundColor:p.selection,borderRadius:20,padding:16,gap:8,marginTop:16}}>
    {view.saved?<View style={{flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',columnGap:12}}>
      <Text accessibilityLiveRegion="polite" style={[pulseText.body,{color:p.ink,flexShrink:1}]}>{view.saved}</Text>
      <Link dark={dark} label={view.undo.label} onPress={()=>{void view.undo.run();}}/>
    </View>:null}
    {view.question&&<>
      <Text accessibilityRole="header" style={[pulseText.amount,{color:p.ink}]}>{view.title}</Text>
      <Text style={[pulseText.body,{color:p.ink}]}>{view.question.text}</Text>
      {view.question.all?<Text style={[pulseText.support,{color:p.muted}]}>{view.question.all}</Text>:null}
      {view.question.options.map(option=><Action key={option.label} dark={dark} label={option.label} disabled={view.busy} onPress={()=>{void option.run();}}/>)}
    </>}
    {view.failure?<Text accessibilityLiveRegion="polite" style={[pulseText.body,{color:p.error}]}>{view.failure}</Text>:null}
  </View>;
}
