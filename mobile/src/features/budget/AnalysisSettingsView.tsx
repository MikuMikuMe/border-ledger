import {useMobileLanguage} from '../../i18n/mobile-language';
import React from 'react';
import {TextInput,View} from 'react-native';
import {palette} from '../../components/ui/palette';
import {pulseText} from '../../components/ui/typography';
import {Action,Copy} from '../finance/FinanceViews';
export type Provider='openai'|'anthropic'|'deepseek';
export type AnalysisConfiguration={provider:Provider;model:string;revision:string;sharingConfirmed:boolean;detailsAllowed?:boolean};
export type AnalysisPreferences={merchantSummary:boolean;transactionDetails:boolean;revision:number};
export type AnalysisSettings={configurations:AnalysisConfiguration[];preferences?:AnalysisPreferences};
export function AnalysisInput({dark,label,value,onChange,secure=false}:{dark:boolean;label:string;value:string;onChange(value:string):void;secure?:boolean}) {
  return <View style={{gap:4}}><Copy dark={dark}>{label}</Copy><TextInput accessibilityLabel={label} value={value} onChangeText={onChange} secureTextEntry={secure} autoCapitalize="none" autoCorrect={false} style={{minHeight:48,borderWidth:1,borderRadius:8,padding:10,borderColor:palette(dark).inputBorder,color:palette(dark).text,...pulseText.body}}/></View>;
}
interface Props {expanded:boolean;dark:boolean;settings:AnalysisSettings|null;provider:Provider;endpoint:string;model:string;credential:string;busy:boolean;onProvider(value:Provider):void;onModel(value:string):void;onCredential(value:string):void;onSave():void;onRemove(provider:Provider):void}
export function AnalysisSettingsView(props:Props) {
  const {t:translateUi}=useMobileLanguage();
  const {expanded,dark,settings,provider,endpoint,model,credential,busy,onProvider,onModel,onCredential,onSave,onRemove}=props;
  if(!expanded)return null;
  return <View style={{gap:10}}><Copy dark={dark}>{translateUi("Provider:")} {provider}</Copy><Action dark={dark} label={translateUi("Use OpenAI")} onPress={()=>onProvider('openai')}/><Action dark={dark} label={translateUi("Use Anthropic")} onPress={()=>onProvider('anthropic')}/><Action dark={dark} label={translateUi("Use DeepSeek")} onPress={()=>onProvider('deepseek')}/><Copy dark={dark}>{translateUi("Official endpoint:")} {endpoint}</Copy><AnalysisInput dark={dark} label={translateUi("Model")} value={model} onChange={onModel}/><AnalysisInput dark={dark} label={translateUi("API key")} value={credential} onChange={onCredential} secure/><Action dark={dark} label={translateUi("Save or replace key")} variant="primary" disabled={busy||!credential||!model} onPress={onSave}/>
    {settings?.configurations.map(item=><View key={item.provider}><Copy dark={dark}>{item.provider} · {item.model}</Copy><Action dark={dark} label={translateUi("Remove {value1} key", {value1: String(item.provider)})} disabled={busy} onPress={()=>onRemove(item.provider)}/></View>)}
  </View>;
}
