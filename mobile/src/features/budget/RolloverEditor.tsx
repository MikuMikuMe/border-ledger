import {useMobileLanguage} from '../../i18n/mobile-language';
import React,{useState} from 'react';
import {View} from 'react-native';
import {Action,Copy} from '../finance/FinanceViews';
import {useBudgetDraft} from './BudgetControls';
import {DateField} from '../../components/ui/DatePicker';
import type {RolloverPolicy} from './budgetTracking';
export type RolloverRule={category:string;effectiveMonth:string;policy:RolloverPolicy};
export function currentRolloverPolicy(rules:RolloverRule[],category:string,month:string):RolloverPolicy {
 return [...rules].filter(row=>row.category===category&&row.effectiveMonth<=month).sort((a,b)=>b.effectiveMonth.localeCompare(a.effectiveMonth))[0]?.policy??'carry_all';
}
export function RolloverEditor({dark,category,month,rules,busy,onPreview,onChange,draft}:{dark:boolean;category:string;month:string;rules:RolloverRule[];busy:boolean;onPreview(category:string,month:string,policy:RolloverPolicy):void;onChange?():void;draft?:{policy:RolloverPolicy;month:string;setPolicy(value:RolloverPolicy):void;setMonth(value:string):void}}) {
  const {t:translateUi}=useMobileLanguage();

 const current=currentRolloverPolicy(rules,category,month);
 const [localPolicy,setLocalPolicy]=useBudgetDraft(current),[localMonth,setLocalMonth]=useState(month);
 const policy=draft?.policy??localPolicy,effectiveMonth=draft?.month??localMonth,setPolicy=draft?.setPolicy??setLocalPolicy,setMonth=draft?.setMonth??setLocalMonth;
 return <View style={{gap:8,marginTop:16}}><Copy dark={dark} heading>{translateUi("Month-end rollover")}</Copy><Copy dark={dark}>{translateUi("Choose what carries into the following month. A dated change also updates later category balances.")}</Copy><DateField dark={dark} label={translateUi("Outgoing month for {value1}", {value1: String(category)})} title={translateUi("Choose outgoing month")} monthOnly value={effectiveMonth} onChange={value=>{onChange?.();setMonth(value);}}/>{([{value:'carry_all',label:'Carry all balances'},{value:'carry_positive',label:'Carry positive balances only'},{value:'reset',label:'Reset next month to zero'}] as const).map(item=><Action key={item.value} dark={dark} label={translateUi(item.label)} radio selected={policy===item.value} disabled={busy} onPress={()=>{onChange?.();setPolicy(item.value);}}/>)}<Action dark={dark} label={translateUi("Preview rollover for {value1}", {value1: String(category)})} disabled={busy||!/^\d{4}-(0[1-9]|1[0-2])$/.test(effectiveMonth)} onPress={()=>onPreview(category,effectiveMonth,policy)}/></View>;
}
