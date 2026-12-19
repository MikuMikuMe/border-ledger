import {useMobileLanguage} from '../../i18n/mobile-language';
import React,{useRef} from 'react';
import {Alert,TextInput,View} from 'react-native';
import {pulseText} from '../../components/ui/typography';
import {palette} from '../../components/ui/palette';
import {DateField} from '../../components/ui/DatePicker';
import {Action,Copy,DetailModal} from './FinanceViews';
import type {PlanDraft} from '../../native/specs/NativeRecurring';
export type PlanAccount={id:string;displayName:string;currencies:string[]};
export type PlanEditorDraft=Omit<PlanDraft,'amountMinor'>&{amount:string};
function Choices({dark,label,values,current,onChoose,names={}}:{dark:boolean;label:string;values:string[];current:string;onChoose(value:string):void;names?:Record<string,string>}) {
  return <View style={{gap:6}}><Copy dark={dark}>{label}</Copy><View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>{values.map(value=><Action dark={dark} key={value} label={`${label}: ${names[value]??value}`} text={names[value]??value} selected={value===current} onPress={()=>onChoose(value)}/>)}</View></View>;
}
function Field({dark,label,value,onChange,decimal=false}:{dark:boolean;decimal?:boolean;label:string;value:string;onChange(value:string):void}) {
  const colors=palette(dark);
  return <View style={{gap:6}}><Copy dark={dark}>{label}</Copy><TextInput inputMode={decimal?'decimal':'text'} accessibilityLabel={label} value={value} onChangeText={onChange} style={{minHeight:48,borderWidth:1,borderRadius:12,padding:12,borderColor:colors.inputBorder,color:colors.text,...pulseText.body}}/></View>;
}
export function PlanEditor({dark,draft,accounts,editing,busy,saving=false,onChange,onSave,onClose,feedback}:{feedback?:React.ReactNode;dark:boolean;draft:PlanEditorDraft;accounts:PlanAccount[];editing:boolean;busy:boolean;saving?:boolean;onChange(value:PlanEditorDraft):void;onSave():void;onClose():void}) {
  const {t:translateUi}=useMobileLanguage();

  const initial=useRef({...draft});
  const close=()=>{
    if(saving)return;
    const changed=(Object.keys(initial.current) as (keyof PlanEditorDraft)[]).some(key=>draft[key]!==initial.current[key]);
    if(changed){Alert.alert(translateUi("Discard plan?"),translateUi("Your local plan draft may be lost. Check the operation status before trying again."),[{text:translateUi("Keep editing"),style:'cancel'},{text:translateUi("Discard"),style:'destructive',onPress:onClose}]);return;}
    onClose();
  };
  const update=(values:Partial<PlanEditorDraft>)=>onChange({...draft,...values});
  const account=accounts.find(item=>item.id===draft.accountId);
  return <DetailModal dark={dark} title={editing?translateUi("Edit recurring plan"):translateUi("Add recurring plan")} onClose={close} dismissOutside compactClose closeLabel={translateUi('Cancel plan editing')}>
    <Choices dark={dark} label={translateUi("Account")} values={accounts.map(a=>a.id)} current={draft.accountId} names={Object.fromEntries(accounts.map(a=>[a.id,a.displayName]))} onChoose={id=>update({accountId:id,currency:accounts.find(a=>a.id===id)?.currencies[0]??draft.currency})}/>
    <Choices dark={dark} label={translateUi("Currency")} values={account?.currencies??[draft.currency]} current={draft.currency} onChoose={currency=>update({currency})}/>
    <Field dark={dark} label={translateUi("Payee")} value={draft.merchant} onChange={merchant=>update({merchant})}/><Field decimal dark={dark} label={translateUi("Amount")} value={draft.amount} onChange={amount=>update({amount})}/>
    <Choices dark={dark} label={translateUi("Direction")} names={{expense:translateUi('Expense'),income:translateUi('Income')}} values={['expense','income']} current={draft.direction} onChoose={direction=>update({direction})}/>
    <Choices dark={dark} label={translateUi("Repeats")} names={{weekly:translateUi('Weekly'),biweekly:translateUi('Every two weeks'),monthly:translateUi('Monthly'),yearly:translateUi('Yearly')}} values={['weekly','biweekly','monthly','yearly']} current={draft.frequency} onChoose={frequency=>update({frequency})}/>
    <DateField dark={dark} label={translateUi("First date (YYYY-MM-DD)")} title={translateUi("Choose first date")} value={draft.startDate} onChange={startDate=>update({startDate})}/><DateField dark={dark} label={translateUi("End date (optional YYYY-MM-DD)")} title={translateUi("Choose end date")} minimum={draft.startDate} value={draft.endDate??''} onChange={endDate=>update({endDate:endDate||null})}/>
    <Copy dark={dark}>{translateUi("Dates are estimates. Matching checks the account, currency, payee and amount within seven days.")}</Copy>
    {feedback}
    <Action dark={dark} variant="primary" label={translateUi("Save recurring plan")} disabled={busy||!draft.accountId||!draft.merchant.trim()} onPress={onSave}/>
  </DetailModal>;
}
