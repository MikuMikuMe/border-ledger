import {systemMessage} from '../../i18n/system-message';
import {useMobileLanguage} from '../../i18n/mobile-language';
import React,{useRef,useState} from 'react';
import {Alert,TextInput,View} from 'react-native';
import {parseMoneyMinor} from '../../../../src/domain/currencies';
import {palette} from '../../components/ui/palette';
import {DateField} from '../../components/ui/DatePicker';
import {Action,Copy,DetailModal,MutationStatus} from './FinanceViews';
import {CurrencyPicker} from './CurrencyPicker';
import {CategoryPicker,type CategoryCleanup} from './CategoryPicker';
import type {MutationState,Snapshot} from './contracts';

export type ManualDraft={accountId:string;date:string;merchant:string;amount:string;currency:string;kind:string;direction:string;category:string;note:string};
type Account=Snapshot['accounts'][number];
function validateDraft(draft:ManualDraft) {
  const date=new Date(`${draft.date}T00:00:00.000Z`);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(draft.date))return 'Enter a valid date in YYYY-MM-DD format.';
  if(!Number.isFinite(date.valueOf()))return 'Enter a valid date in YYYY-MM-DD format.';
  if(date.toISOString().slice(0,10)!==draft.date)return 'Enter a valid date in YYYY-MM-DD format.';
  try {if(parseMoneyMinor(draft.amount.trim(),draft.currency)<=0)throw new Error('Invalid amount');}
  catch {return 'Enter a positive amount with the correct decimal places for the currency.';}
  return '';
}
function fieldError(error:string,prefix:string) { return error.startsWith(prefix)?error:undefined; }
function Field({dark,label,value,onChange,disabled,error,keyboard='default'}:{dark:boolean;label:string;value:string;onChange(value:string):void;disabled:boolean;error?:string;keyboard?:'default'|'decimal-pad'}){
  const {t:translateUi}=useMobileLanguage();
  const colors=palette(dark);
  return <View style={{gap:4}}><Copy dark={dark}>{label}</Copy><TextInput accessibilityLabel={label} accessibilityHint={error} value={value} editable={!disabled} onChangeText={onChange} keyboardType={keyboard} style={{minHeight:48,borderWidth:1,borderRadius:8,paddingHorizontal:12,fontFamily:'DMSans',fontSize:16,color:colors.text,borderColor:error?colors.error:colors.inputBorder}}/>{error?<View accessibilityLiveRegion="polite"><Copy dark={dark} error>{systemMessage(translateUi,error)}</Copy></View>:null}</View>;
}
function closeManualDraft(translateUi:ReturnType<typeof useMobileLanguage>['t'],draft:ManualDraft,initial:ManualDraft,mutation:MutationState,onClose:()=>void){
  if(mutation.status==='saving')return;
  const changed=(Object.keys(initial) as (keyof ManualDraft)[]).some(key=>draft[key]!==initial[key]);
  if(changed){Alert.alert(translateUi('Discard transaction?'), mutation.blocked?translateUi('Your unsaved changes will be lost. Check the operation status before trying again.'):translateUi('Your unsaved changes will be lost.'),[{text:translateUi('Keep editing'),style:'cancel'},{text:translateUi('Discard'),style:'destructive',onPress:onClose}]);return;}
  onClose();
}
function submitManualDraft(draft:ManualDraft,setError:(error:string)=>void,onSave:()=>void){
  const validation=validateDraft(draft);
  setError(validation);if(!validation)onSave();
}
function TransactionRecovery({dark,recovery}:{dark:boolean;recovery?:{message:string;onRefresh():void}}) {
  const {t:translateUi}=useMobileLanguage();

  if(!recovery)return null;
  return <View accessibilityLiveRegion="polite"><Copy dark={dark} error>{systemMessage(translateUi,recovery.message)}</Copy><Action dark={dark} label={translateUi("Refresh transaction")} onPress={recovery.onRefresh}/></View>;
}
function canSave(draft:ManualDraft,mutation:MutationState,scanBusy:boolean,currencyConfirmed:boolean) {
  return !mutation.blocked && !scanBusy && currencyConfirmed && !!draft.accountId && !!draft.date && !!draft.merchant.trim() && !!draft.amount && !!draft.category.trim();
}
function KindFields({dark,draft,disabled,update}:{dark:boolean;draft:ManualDraft;disabled:boolean;update(key:keyof ManualDraft,value:string):void}) {
  const {t:translateUi}=useMobileLanguage();

  return <><Copy dark={dark}>{translateUi("Type")}</Copy><View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>{['expense','income','transfer','refund','fee'].map(kind=><Action key={kind} dark={dark} label={kind} disabled={disabled} radio selected={draft.kind===kind} onPress={()=>update('kind',kind)}/>)}</View>
    {draft.kind==='transfer'?<><Copy dark={dark}>{translateUi("Direction")}</Copy><Action dark={dark} label={translateUi("Out of account")} disabled={disabled} radio selected={draft.direction==='out'} onPress={()=>update('direction','out')}/><Action dark={dark} label={translateUi("Into account")} disabled={disabled} radio selected={draft.direction==='in'} onPress={()=>update('direction','in')}/></>:null}</>;
}
function formTitle(mode:'add'|'edit') {return mode==='edit'?'Edit transaction':'Add transaction';}
type ManualEntryFormProps={dark:boolean;accounts:Account[];draft:ManualDraft;onDraft(value:ManualDraft):void;mutation:MutationState;onSave():void;onClose():void;mode?:'add'|'edit';recovery?:{message:string;onRefresh():void};onCategoryCleanup?(cleanup:CategoryCleanup):Promise<boolean>|void;receipt?:React.ReactNode;preparing?:boolean;currencyConfirmed?:boolean;scanBusy?:boolean;onConfirmCurrency?():void};
export function ManualEntryForm({dark,accounts,draft,onDraft,mutation,onSave,onClose,onCategoryCleanup,recovery,receipt,preparing=false,currencyConfirmed=true,scanBusy=false,onConfirmCurrency,mode='add'}:ManualEntryFormProps) {
  const {t:translateUi}=useMobileLanguage();

  const [error,setError]=useState('');
  const initial=useRef({...draft});
  const close=()=>closeManualDraft(translateUi,draft,initial.current,mutation,onClose);
  const selected=accounts.find(account=>account.id===draft.accountId);
  const update=(key:keyof ManualDraft,value:string)=>{setError('');onDraft({...draft,[key]:value});};
  const submit=()=>submitManualDraft(draft,setError,onSave);
  return <DetailModal dark={dark} title={preparing?translateUi("Scan receipt"):formTitle(mode)} onClose={close} dismissOutside>
    {!preparing?<><Field dark={dark} disabled={mutation.blocked} label={translateUi("Amount")} error={fieldError(error,'Enter a positive amount')} value={draft.amount} keyboard="decimal-pad" onChange={value=>update('amount',value)}/>
    <CurrencyPicker dark={dark} accountCurrency={selected?.currencies[0]} value={draft.currency} disabled={mutation.blocked} onChange={code=>update('currency',code)}/>
    {!currencyConfirmed?<Action dark={dark} label={translateUi("Confirm receipt currency")} onPress={()=>onConfirmCurrency?.()}/>:null}
    <Field dark={dark} disabled={mutation.blocked} label={translateUi("Description")} value={draft.merchant} onChange={value=>update('merchant',value)}/>
    <DateField dark={dark} disabled={mutation.blocked} label={translateUi("Date (YYYY-MM-DD)")} title={translateUi("Choose date")} error={fieldError(error,'Enter a valid date')} value={draft.date} onChange={value=>update('date',value)}/>
    <Copy dark={dark}>{translateUi("Account")}</Copy>{accounts.map(account=><Action key={account.id} dark={dark} label={`${account.institution??''} ${account.displayName}`} disabled={mutation.blocked} radio selected={draft.accountId===account.id} onPress={()=>{if(draft.accountId!==account.id)onDraft({...draft,accountId:account.id,currency:account.currencies[0]??''});}}/>)}
    </>:null}
    {receipt}
    {!preparing?<><KindFields dark={dark} draft={draft} disabled={mutation.blocked} update={update}/>
    <CategoryPicker dark={dark} disabled={mutation.blocked} value={draft.category} onChange={value=>update('category',value)} onCleanup={onCategoryCleanup}/><Field dark={dark} disabled={mutation.blocked} label={translateUi("Note (optional)")} value={draft.note} onChange={value=>update('note',value)}/>
    <TransactionRecovery dark={dark} recovery={recovery}/>
    <MutationStatus dark={dark} mutation={mutation}/><Action dark={dark} variant="primary" label={translateUi("Save transaction")} disabled={!selected||!canSave(draft,mutation,scanBusy,currencyConfirmed)} onPress={submit}/>
    </>:null}
    <Action dark={dark} label={mutation.blocked?translateUi("Close"):translateUi("Cancel")} onPress={close}/>
  </DetailModal>;
}
