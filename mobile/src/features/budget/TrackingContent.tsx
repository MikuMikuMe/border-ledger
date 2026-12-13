import {useMobileLanguage} from '../../i18n/mobile-language';
import React,{useState} from 'react';
import {View} from 'react-native';
import {palette} from '../../components/ui/palette';
import {Action,Copy,DetailModal} from '../finance/FinanceViews';
import {parseMoneyMinor} from '../../../../src/domain/currencies';
import {BudgetActivityRow,BudgetDisclosure,BudgetField,budgetDecimal,budgetMoney,budgetSpokenMoney,useBudgetDisclosure,useBudgetDraft,type BudgetWrite} from './BudgetControls';
import type {Direction,TrackingCategory,TrackingData} from './budgetTracking';

function TrackingRow({dark,row,view,busy,onWrite,status}:{dark:boolean;row:TrackingCategory;view:TrackingData;busy:boolean;onWrite:BudgetWrite;status?:React.ReactNode}) {
  const {t:translateUi,language:locale}=useMobileLanguage();

 const {expanded,setExpanded,remember}=useBudgetDisclosure(busy),[amount,setAmount]=useBudgetDraft(budgetDecimal(row.plannedMinor,view.settings.currency));
 const [error,setError]=useState(false);
 const c=view.settings.currency,spokenValue=`Planned ${budgetSpokenMoney(row.plannedMinor,c)}. Actual ${budgetSpokenMoney(row.actualMinor,c)}. ${row.direction==='expense'?'Remaining':'Difference'} ${budgetSpokenMoney(row.varianceMinor,c)}.`;
 return <View style={{borderTopWidth:1,borderColor:palette(dark).border,paddingVertical:4}}>
  <BudgetDisclosure dark={dark} label={translateUi("Edit {value1} {value2}", {value1: String(row.direction), value2: String(row.category)})} spokenValue={spokenValue} expanded={expanded} onActivate={remember} onPress={()=>setExpanded(!expanded)}><Copy dark={dark} heading>{row.category}</Copy><Copy dark={dark}>{row.direction==='expense'?translateUi("Remaining"):translateUi("Difference")} {budgetMoney(row.varianceMinor,c, locale)}</Copy><Copy dark={dark}>{translateUi("Planned")} {budgetMoney(row.plannedMinor,c, locale)} {translateUi("· Actual")} {budgetMoney(row.actualMinor,c, locale)}</Copy></BudgetDisclosure>
  {row.missingTransactionIds.length?<Copy dark={dark} error>{translateUi("Actual amount unavailable: some exchange rates are missing.")}</Copy>:null}
  {expanded?<DetailModal dark={dark} title={translateUi("Edit {value1} plan", {value1: String(row.category)})} onClose={()=>{if(!busy)setExpanded(false);}} dismissOutside compactClose closeLabel="Close plan editor"><View style={{gap:8,paddingBottom:16}}>{status}{row.missingTransactionIds.length?<Copy dark={dark} error>{translateUi("Actual amount unavailable: some exchange rates are missing.")}</Copy>:null}<BudgetField dark={dark} numeric label={translateUi("Planned {value1} for {value2}", {value1: String(row.direction), value2: String(row.category)})} value={amount} onChange={value=>{setAmount(value);setError(false);}}/>{error?<View accessibilityRole="alert"><Copy dark={dark} error>{translateUi("Enter a valid amount.")}</Copy></View>:null}<Action dark={dark} label={translateUi("Save {value1} plan for {value2}", {value1: String(row.direction), value2: String(row.category)})} disabled={busy} onPress={()=>{let plannedMinor:number;try{plannedMinor=parseMoneyMinor(amount.trim(),view.settings.currency);}catch{setError(true);return;}onWrite('tracking-plans',operationId=>({month:view.summary.month,direction:row.direction,category:row.category,plannedMinor,expectedRevision:view.settings.revision,operationId}));}}/></View></DetailModal>:null}
 </View>;
}
function AddPlan({dark,view,busy,onWrite,status}:{dark:boolean;view:TrackingData;busy:boolean;onWrite:BudgetWrite;status?:React.ReactNode}) {
  const {t:translateUi}=useMobileLanguage();

 const {expanded,setExpanded,remember}=useBudgetDisclosure(busy),[direction,setDirection]=useState<Direction>('expense'),[category,setCategory]=useState(''),[amount,setAmount]=useState(''),[error,setError]=useState(false);
 return <View style={{gap:8,marginTop:16}}><Action dark={dark} label={translateUi("Add a category plan")} onActivate={remember} onPress={()=>setExpanded(true)}/>{expanded?<DetailModal dark={dark} title={translateUi("Add a category plan")} onClose={()=>{if(!busy)setExpanded(false);}} dismissOutside compactClose closeLabel="Close new plan">{status}<View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>{(['income','expense'] as const).map(value=><Action key={value} dark={dark} label={value==='income'?translateUi("Income plan"):translateUi("Expense plan")} selected={direction===value} onPress={()=>setDirection(value)}/>)}</View><BudgetField dark={dark} label={translateUi("Plan category")} value={category} onChange={setCategory}/><BudgetField dark={dark} numeric label={translateUi("Planned amount")} value={amount} onChange={value=>{setAmount(value);setError(false);}}/>{error?<View accessibilityRole="alert"><Copy dark={dark} error>{translateUi("Enter a valid amount.")}</Copy></View>:null}<Action dark={dark} label={translateUi("Save category plan")} disabled={busy||!category.trim()} onPress={()=>{let plannedMinor:number;try{plannedMinor=parseMoneyMinor(amount.trim(),view.settings.currency);}catch{setError(true);return;}onWrite('tracking-plans',operationId=>({month:view.summary.month,direction,category:category.trim(),plannedMinor,expectedRevision:view.settings.revision,operationId}));}}/></DetailModal>:null}</View>;
}
function Summary({dark,view}:{dark:boolean;view:TrackingData}) {
  const {t:translateUi,language:locale}=useMobileLanguage();

 const s=view.summary,c=view.settings.currency;
 return <View style={{gap:8}}>{[{label:translateUi('Income'),planned:s.plannedIncomeMinor,actual:s.actualIncomeMinor},{label:translateUi('Expenses'),planned:s.plannedExpenseMinor,actual:s.actualExpenseMinor},{label:translateUi('Savings'),planned:s.plannedSavingsMinor,actual:s.actualSavingsMinor}].map(row=><View key={row.label} style={{gap:4,paddingVertical:8}}><Copy dark={dark} heading>{row.label}</Copy><Copy dark={dark}>{translateUi("Planned")} {budgetMoney(row.planned,c, locale)} {translateUi("· Actual")} {budgetMoney(row.actual,c, locale)}</Copy></View>)}<Copy dark={dark}>{translateUi("Expenses include fees and subtract refunds. Savings = income − expenses. Plans are forecasts for this month.")}</Copy></View>;
}
export function TrackingContent({dark,view,busy,onWrite,onCopy,status}:{dark:boolean;view:TrackingData;busy:boolean;onWrite:BudgetWrite;onCopy():void;status?:React.ReactNode}) {
  const {t:translateUi}=useMobileLanguage();

 return <View style={{gap:16}}><Summary dark={dark} view={view}/><Action dark={dark} label={translateUi("Copy previous month")} disabled={busy} onPress={onCopy}/>{(['income','expense'] as const).map(direction=><View key={direction} style={{gap:8}}><Copy dark={dark} heading>{direction==='income'?translateUi("Income categories"):translateUi("Expense categories")}</Copy>{view.summary.categories.filter(row=>row.direction===direction).map(row=><TrackingRow key={`${direction}:${row.category}`} dark={dark} row={row} view={view} busy={busy} onWrite={onWrite} status={status}/>)}{!view.summary.categories.some(row=>row.direction===direction)?<Copy dark={dark}>{translateUi("Add a plan to compare it with this month’s actual")} {direction}.</Copy>:null}</View>)}<AddPlan dark={dark} view={view} busy={busy} onWrite={onWrite} status={status}/><Copy dark={dark} heading>{translateUi("Counted transactions")}</Copy>{view.activity.map(row=><BudgetActivityRow key={row.id} dark={dark} {...row} currency={view.settings.currency}/>)}</View>;
}
