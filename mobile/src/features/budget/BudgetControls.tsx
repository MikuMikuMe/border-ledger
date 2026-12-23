import {pulseText} from '../../components/ui/typography';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {useAccessibilityReturnFocus} from '../finance/accessibilityFocus';
import React,{useEffect,useRef,useState} from 'react';
import {BackHandler,Pressable,TextInput,View} from 'react-native';
import {palette} from '../../components/ui/palette';
import {Copy} from '../finance/FinanceViews';
import {systemMessage} from '../../i18n/system-message';
import {amountWithCode,dayLabel,signedAmount} from '../finance/model';
import {getCurrencyMeta} from '../../../../src/domain/currencies';
export type BudgetWrite=(action:string,build:(id:string)=>unknown)=>void;
export const budgetMoney=(value:number|null,currency:string, locale?: string)=>value===null?'Unavailable':amountWithCode(String(value),currency,locale);
export function budgetDecimal(value:number,currency:string) {
 const digits=getCurrencyMeta(currency)?.minorUnitDigits??2,n=BigInt(Math.abs(value)),scale=10n**BigInt(digits);
 return (value<0?'-':'')+(digits?`${n/scale}.${(n%scale).toString().padStart(digits,'0')}`:n.toString());
}
// Spoken amounts: sign first (a screen reader says "minus"), then currency, then the unsigned amount — as shown.
export function budgetSpokenMoney(value:number|null,currency:string,t:ReturnType<typeof useMobileLanguage>['t']):string {
  if(value===null)return t("unavailable");
  const amount = budgetDecimal(Math.abs(value), currency);
  return value<0 ? t("Minus {value1} {value2}", {value1: currency, value2: amount}) : `${currency} ${amount}`;
}
const paymentMoney=(value:number|null,currency:string,locale?:string)=>value===null?budgetMoney(value,currency):signedAmount(String(value),currency,locale);
function rateLabel({rate,rateDate}:{rate:string|null;rateDate:string|null},{t,language}:ReturnType<typeof useMobileLanguage>) {
 if(!rate)return ' · '+t("rate unavailable");
 return t(" · Approx. rate {value1} · {value2}",{value1:rate,value2:rateDate?dayLabel(rateDate,language):t("rate date unavailable")});
}
function activityWords({merchant,category}:Pick<Parameters<typeof BudgetActivityRow>[0],'merchant'|'category'>,day:string) {
 return {title:merchant||category,detail:[day,merchant&&category].filter(Boolean).join(' · '),spoken:[merchant,category,day].filter(Boolean).join(', ')};
}
function spokenKind(kind:string|undefined,t:ReturnType<typeof useMobileLanguage>['t']):string {
 if(kind==='income')return t('Income');
 if(kind==='expense')return t('Expense');
 if(kind==='fee')return t('Fee');
 if(kind==='refund')return t('Refund');
 return kind?systemMessage(t,kind):'';
}
export function BudgetActivityRow({dark,date,merchant,category,kind,sourceCurrency,sourceMinor,activityMinor,currency,rate,rateDate}:{dark:boolean;date:string;merchant?:string;category:string;kind?:string;sourceCurrency:string;sourceMinor:number;activityMinor:number|null;currency:string;rate:string|null;rateDate:string|null}) {
  const mobileLanguage=useMobileLanguage(),{t:translateUi,language:locale}=mobileLanguage;

 const foreign=sourceCurrency!==currency;
 const words=activityWords({merchant,category},dayLabel(date,locale));
 const rateNote=foreign?rateLabel({rate,rateDate},mobileLanguage):'';
 const original=foreign||sourceMinor!==activityMinor?` ${translateUi("Original")} ${budgetSpokenMoney(sourceMinor,sourceCurrency,translateUi)}${rateNote}.`:'';
 return <View accessible accessibilityLabel={`${words.spoken}, ${budgetSpokenMoney(activityMinor,currency,translateUi)}.${spokenKind(kind,translateUi)?` ${spokenKind(kind,translateUi)}.`:''}${original}`} style={{gap:4,paddingVertical:10,borderTopWidth:1,borderColor:palette(dark).border}}><View style={{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',gap:8}}><Copy dark={dark} heading>{words.title}</Copy><Copy dark={dark}>{paymentMoney(activityMinor,currency,locale)}</Copy></View><Copy dark={dark}>{words.detail}</Copy>{original?<Copy dark={dark}>{translateUi("Original")} {paymentMoney(sourceMinor,sourceCurrency,locale)}{rateNote}</Copy>:null}</View>;
}
export function BudgetField({dark,label,value,onChange,numeric=false}:{dark:boolean;label:string;value:string;onChange(value:string):void;numeric?:boolean}) {
 const colors=palette(dark);
 return <View style={{gap:4,marginTop:8}}><Copy dark={dark}>{label}</Copy><TextInput accessibilityLabel={label} value={value} onChangeText={onChange} keyboardType={numeric?'numeric':'default'} style={{minHeight:48,borderWidth:1,borderRadius:12,padding:12,borderColor:colors.inputBorder,color:colors.text,...pulseText.body}}/></View>;
}
export function useBudgetDisclosure(busy=false,initiallyOpen=false) {
 const [expanded,setExpanded]=useState(initiallyOpen);
 const {remember,suppress}=useAccessibilityReturnFocus(expanded);
 useEffect(()=>{if(!expanded)return;const subscription=BackHandler?.addEventListener('hardwareBackPress',()=>{if(!busy)setExpanded(false);return true;});return()=>subscription?.remove();},[expanded,busy]);
 return {expanded,setExpanded,remember,suppress};
}
export function useBudgetDraft<T extends string>(initial:T) {
 const [value,setValue]=useState(initial),previous=useRef(initial);
 useEffect(()=>{const baseline=previous.current;setValue(current=>current===baseline?initial:current);previous.current=initial;},[initial]);
 return [value,setValue] as const;
}
export function BudgetDisclosure({dark,label,spokenValue,expanded,onPress,onActivate,children}:{dark:boolean;label:string;spokenValue:string;expanded:boolean;onPress():void;onActivate?(ref:React.RefObject<React.ComponentRef<typeof View>|null>):void;children:React.ReactNode}) {
  const {t:translateUi}=useMobileLanguage();

 const ref=useRef<React.ComponentRef<typeof View>>(null);
 return <Pressable ref={ref} accessibilityRole="button" accessibilityLabel={label} accessibilityValue={{text:spokenValue}} accessibilityState={{expanded}} onPress={()=>{onActivate?.(ref);onPress();}} style={({pressed})=>({minHeight:48,paddingVertical:12,opacity:pressed?0.65:1})}><View style={{gap:4}}>{children}<Copy dark={dark}>{expanded?translateUi("Close editor"):translateUi("Edit")}</Copy></View></Pressable>;
}
