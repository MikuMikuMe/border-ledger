import {dayLabel} from './model';
import {typedAmount} from '../../../../shared/manual-draft';
import {getCurrencyMeta} from '../../../../src/domain/currencies';
import {useMobileLanguage} from '../../i18n/mobile-language';
import React,{useRef,useState} from 'react';
import {Alert,Pressable,Text,TextInput,View,type LayoutChangeEvent} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {pulseText} from '../../components/ui/typography';
import {palette} from '../../components/ui/palette';
import {DateField,DatePicker} from '../../components/ui/DatePicker';
import {PulseIcon} from '../../components/ui/PulseIcon';
import {EntryLine,LineValue} from './EntryLine';
import {Action,Copy,DetailModal} from './FinanceViews';
import {CurrencyPicker} from './CurrencyPicker';
import {useAccessibilityReturnFocus} from './accessibilityFocus';
import type {PlanDraft} from '../../native/specs/NativeRecurring';

export type PlanAccount={id:string;displayName:string;currencies:string[]};
export type PlanEditorDraft=Omit<PlanDraft,'amountMinor'>&{amount:string};
export type PlanEditorProps={dark:boolean;draft:PlanEditorDraft;accounts:PlanAccount[];editing:boolean;busy:boolean;saving?:boolean;amountError?:boolean;onChange(value:PlanEditorDraft):void;onSave():void;onClose():void;feedback?:React.ReactNode};

type Step='draft'|'account'|'currency';

const directions=[['expense','Expense'],['income','Income']] as const;
const frequencies=[['weekly','Weekly'],['biweekly','Every two weeks'],['monthly','Monthly'],['yearly','Yearly']] as const;

function planDayLabel(language:ReturnType<typeof useMobileLanguage>,date:string){
  const label=dayLabel(date,language.language);
  const today=new Date(),local=new Date(0);
  local.setUTCFullYear(today.getFullYear(),today.getMonth(),today.getDate());
  return date===local.toISOString().slice(0,10)?language.t('Today')+', '+label:label;
}

function PlanDateChip({dark,draft,disabled,onChange}:{dark:boolean;draft:PlanEditorDraft;disabled:boolean;onChange(value:Partial<PlanEditorDraft>):void}){
  const language=useMobileLanguage(),{t}=language,colors=palette(dark);
  const [choosing,setChoosing]=useState(false);
  const trigger=useRef<React.ComponentRef<typeof View>>(null);
  const {remember}=useAccessibilityReturnFocus(choosing);
  const day=planDayLabel(language,draft.startDate);
  return <><Pressable ref={trigger} accessibilityRole="button" accessibilityLabel={day+', '+t('Choose date')} accessibilityState={{disabled,expanded:choosing}} disabled={disabled}
    onPress={()=>{remember(trigger);setChoosing(true);}} android_ripple={{color:colors.ripple}} style={{alignSelf:'center',minHeight:48,flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:12}}>
    <PulseIcon name="calendar" size={18} color={colors.muted}/><Text style={[pulseText.amount,{color:colors.text}]}>{day}</Text><PulseIcon name="down" size={16} color={colors.muted}/>
  </Pressable>
  {choosing&&<DatePicker dark={dark} title={t('Choose first date')} value={draft.startDate} onChoose={value=>onChange({startDate:value})} onClose={()=>setChoosing(false)}/>}
  </>;
}

type FocusRef=React.RefObject<boolean>;
function usePlanAmountFocus(pending:FocusRef){
  const input=useRef<React.ComponentRef<typeof TextInput>>(null);
  const [focused,setFocused]=useState(false);
  const onLayout=(event?:LayoutChangeEvent)=>{
    if(!pending.current)return;
    pending.current=false;
    input.current?.focus();
  };
  return {input,onLayout,focused,setFocused};
}

function PlanAmount({dark,draft,disabled,amountError,pendingFocus,onChange,onStep}:{dark:boolean;draft:PlanEditorDraft;disabled:boolean;amountError:boolean;pendingFocus:FocusRef;onChange(value:Partial<PlanEditorDraft>):void;onStep(step:Step):void}){
  const {t}=useMobileLanguage(),colors=palette(dark);
  const amount=usePlanAmountFocus(pendingFocus);
  return <View style={{gap:8,paddingBottom:12}}>
    <PlanDateChip dark={dark} draft={draft} disabled={disabled} onChange={onChange}/>
    <TextInput ref={amount.input} onLayout={amount.onLayout} accessibilityLabel={t('Amount')} value={draft.amount} editable={!disabled} onChangeText={value=>onChange({amount:typedAmount(value,draft.currency)})}
      keyboardType="decimal-pad" placeholder={Number(0).toFixed(getCurrencyMeta(draft.currency)?.minorUnitDigits)} placeholderTextColor={colors.accent+'99'} selectionColor={colors.accent}
      onFocus={()=>amount.setFocused(true)} onBlur={()=>amount.setFocused(false)}
      numberOfLines={1} style={[pulseText.hero,{lineHeight:undefined,minHeight:84,textAlign:'center',color:colors.accent,borderWidth:2,borderRadius:12,borderColor:amountError?colors.error:amount.focused?colors.boundary:'transparent',paddingVertical:4}]}/>
    <PlanCurrencyPill dark={dark} draft={draft} disabled={disabled} onStep={onStep}/>
  </View>;
}

function PlanCurrencyPill({dark,draft,disabled,onStep}:{dark:boolean;draft:PlanEditorDraft;disabled:boolean;onStep(step:Step):void}){
  const {t}=useMobileLanguage(),colors=palette(dark);
  return <Pressable accessibilityRole="button" accessibilityLabel={`${draft.currency}, ${t('Currency')}`} accessibilityState={{disabled}} disabled={disabled} onPress={()=>onStep('currency')} android_ripple={{color:colors.ripple}}
    style={{alignSelf:'center',minHeight:48,minWidth:80,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:6,paddingHorizontal:16,borderRadius:20,overflow:'hidden',backgroundColor:colors.selection}}>
    <Text style={[pulseText.amount,{color:colors.accent}]}>{draft.currency}</Text><PulseIcon name="down" size={16} color={colors.accent}/>
  </Pressable>;
}

function PlanPayeeLine({dark,draft,disabled,onChange}:{dark:boolean;draft:PlanEditorDraft;disabled:boolean;onChange(value:Partial<PlanEditorDraft>):void}){
  const {t}=useMobileLanguage(),colors=palette(dark);
  return <EntryLine first dark={dark} label={t('Payee')}><TextInput accessibilityLabel={t('Payee')} value={draft.merchant} editable={!disabled} onChangeText={merchant=>onChange({merchant})} placeholder={t('Shop or person')} placeholderTextColor={colors.muted} selectionColor={colors.accent}
    style={[pulseText.amount,{flex:1,minHeight:56,paddingHorizontal:0,textAlign:'right',color:colors.text}]}/></EntryLine>;
}

function PlanAccountLine({dark,accounts,draft,disabled,onStep}:{dark:boolean;accounts:PlanAccount[];draft:PlanEditorDraft;disabled:boolean;onStep(step:Step):void}){
  const {t}=useMobileLanguage();
  const account=accounts.find(item=>item.id===draft.accountId)?.displayName??t('Account unavailable');
  return <EntryLine dark={dark} label={t('Account')}><LineValue dark={dark} label={t('Account')} value={account} text={account} icon="down" disabled={disabled} onPress={()=>onStep('account')}/></EntryLine>;
}

function PlanDirectionChoices({dark,draft,disabled,onChange}:{dark:boolean;draft:PlanEditorDraft;disabled:boolean;onChange(value:Partial<PlanEditorDraft>):void}){
  const {t}=useMobileLanguage();
  return <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>{directions.map(([direction,label])=><Action key={direction} dark={dark} label={t(label)} disabled={disabled} radio selected={draft.direction===direction} onPress={()=>onChange({direction})}/>)}</View>;
}

function PlanRepeatsChoices({dark,draft,disabled,onChange}:{dark:boolean;draft:PlanEditorDraft;disabled:boolean;onChange(value:Partial<PlanEditorDraft>):void}){
  const {t}=useMobileLanguage();
  return <View style={{gap:8}}><Copy dark={dark}>{t('Repeats')}</Copy><View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>{frequencies.map(([frequency,label])=><Action key={frequency} dark={dark} label={t(label)} disabled={disabled} radio selected={draft.frequency===frequency} onPress={()=>onChange({frequency})}/>)}</View></View>;
}

function PlanDirectionDetails({dark,draft,disabled,onChange}:{dark:boolean;draft:PlanEditorDraft;disabled:boolean;onChange(value:Partial<PlanEditorDraft>):void}){
  const {t}=useMobileLanguage();
  return <View style={{gap:8,paddingVertical:12}}>
    <PlanDirectionChoices dark={dark} draft={draft} disabled={disabled} onChange={onChange}/>
    <PlanRepeatsChoices dark={dark} draft={draft} disabled={disabled} onChange={onChange}/>
    <DateField dark={dark} disabled={disabled} label={t('End date (optional YYYY-MM-DD)')} title={t('Choose end date')} minimum={draft.startDate} value={draft.endDate??''} onChange={value=>onChange({endDate:value||null})}/>
  </View>;
}

function PlanDirectionLine({dark,draft,disabled,expanded,toggle,onChange}:{dark:boolean;draft:PlanEditorDraft;disabled:boolean;expanded:boolean;toggle():void;onChange(value:Partial<PlanEditorDraft>):void}){
  const {t}=useMobileLanguage();
  const directionName=draft.direction==='income'?t('Income'):t('Expense');
  return <><EntryLine dark={dark} label={t('Direction')}><LineValue dark={dark} label={t('Direction')} value={directionName} text={directionName} icon="down" expanded={expanded} disabled={disabled} onPress={toggle}/></EntryLine>
    {expanded?<PlanDirectionDetails dark={dark} draft={draft} disabled={disabled} onChange={onChange}/>:null}</>;
}

function PlanAccountChoices({dark,accounts,draft,disabled,onChange,onDone}:{dark:boolean;accounts:PlanAccount[];draft:PlanEditorDraft;disabled:boolean;onChange(value:Partial<PlanEditorDraft>):void;onDone():void}){
  const choose=(account:PlanAccount)=>{
    if(account.id!==draft.accountId)onChange({accountId:account.id,currency:account.currencies.includes(draft.currency)?draft.currency:account.currencies[0]??draft.currency});
    onDone();
  };
  return <>{accounts.map(account=><Action key={account.id} dark={dark} radio selected={account.id===draft.accountId} disabled={disabled} label={`${account.displayName} · ${account.currencies.join(' · ')}`} onPress={()=>choose(account)}/>)}</>;
}

function PlanCurrencyStep({dark,accounts,draft,disabled,onChange,onDone}:{dark:boolean;accounts:PlanAccount[];draft:PlanEditorDraft;disabled:boolean;onChange(value:Partial<PlanEditorDraft>):void;onDone():void}){
  const account=accounts.find(item=>item.id===draft.accountId);
  return <CurrencyPicker dark={dark} accountCurrency={account?.currencies[0]} codes={account?.currencies} value={draft.currency} disabled={disabled} onChange={code=>{onChange({currency:code});onDone();}}/>;
}

function planTitle(editing:boolean,step:Step,t:ReturnType<typeof useMobileLanguage>['t']){
  if(step==='account')return t('Account');
  if(step==='currency')return t('Currency');
  return editing?t('Edit recurring plan'):t('Add recurring plan');
}

function PlanSaveAction({dark,draft,editing,busy,saving,onSave}:{dark:boolean;draft:PlanEditorDraft;editing:boolean;busy:boolean;saving:boolean;onSave():void}){
  const {t}=useMobileLanguage();
  const action=<Action dark={dark} variant="primary" label={t('Save recurring plan')} disabled={busy||saving||!draft.accountId||!draft.merchant.trim()} onPress={onSave}/>;
  return editing?<SafeAreaView edges={['bottom']}>{action}</SafeAreaView>:action;
}

type DraftFieldsArgs={dark:boolean;draft:PlanEditorDraft;accounts:PlanAccount[];busy:boolean;saving:boolean;amountError:boolean;expanded:boolean;toggle():void;pendingFocus:FocusRef;feedback?:React.ReactNode;onChange(value:Partial<PlanEditorDraft>):void;onStep(step:Step):void};
function PlanDraftFields({dark,draft,accounts,busy,saving,amountError,expanded,toggle,pendingFocus,feedback,onChange,onStep}:DraftFieldsArgs){
  const {t}=useMobileLanguage();
  const disabled=busy||saving;
  return <><PlanAmount dark={dark} draft={draft} disabled={disabled} amountError={amountError} pendingFocus={pendingFocus} onChange={onChange} onStep={onStep}/>
    {feedback}
    <PlanPayeeLine dark={dark} draft={draft} disabled={disabled} onChange={onChange}/>
    <PlanAccountLine dark={dark} accounts={accounts} draft={draft} disabled={disabled} onStep={onStep}/>
    <PlanDirectionLine dark={dark} draft={draft} disabled={disabled} expanded={expanded} toggle={toggle} onChange={onChange}/>
    <Copy dark={dark}>{t('Dates are estimates. Matching checks the account, currency, payee and amount within seven days.')}</Copy></>;
}

type PlanEditorController={
  step:Step;expanded:boolean;toggle():void;pendingFocus:FocusRef;close():void;back():void;next(step:Step):void;update(values:Partial<PlanEditorDraft>):void;
};

function usePlanEditor(props:PlanEditorProps):PlanEditorController{
  const {t:translateUi}=useMobileLanguage(),{draft,editing,saving,onChange,onClose}=props;
  const [step,setStep]=useState<Step>('draft');
  const [expanded,setExpanded]=useState(draft.endDate!==null);
  const pendingFocus=useRef(!editing);
  const initial=useRef({...draft});
  const close=()=>{
    if(saving)return;
    const changed=(Object.keys(initial.current) as (keyof PlanEditorDraft)[]).some(key=>draft[key]!==initial.current[key]);
    if(changed){Alert.alert(translateUi("Discard plan?"),translateUi("Your local plan draft may be lost. Check the operation status before trying again."),[{text:translateUi("Keep editing"),style:'cancel'},{text:translateUi("Discard"),style:'destructive',onPress:onClose}]);return;}
    onClose();
  };
  const back=()=>setStep('draft');
  return {step,expanded,toggle:()=>setExpanded(!expanded),pendingFocus,close,back,next:setStep,update:values=>onChange({...draft,...values})};
}

function PlanEditorStep({props,form}:{props:PlanEditorProps;form:PlanEditorController}){
  const {dark,draft,accounts,busy,saving=false,amountError=false,feedback}=props;
  if(form.step==='account')return <PlanAccountChoices dark={dark} accounts={accounts} draft={draft} disabled={busy||saving} onChange={form.update} onDone={form.back}/>;
  if(form.step==='currency')return <PlanCurrencyStep dark={dark} accounts={accounts} draft={draft} disabled={busy||saving} onChange={form.update} onDone={form.back}/>;
  return <PlanDraftFields dark={dark} draft={draft} accounts={accounts} busy={busy} saving={saving} amountError={amountError} expanded={form.expanded} toggle={form.toggle} pendingFocus={form.pendingFocus} feedback={feedback} onChange={form.update} onStep={form.next}/>;
}

function PlanEditorFooter({props,step}:{props:PlanEditorProps;step:Step}){
  if(step!=='draft')return null;
  const {dark,draft,editing,busy,saving=false,onSave}=props;
  return <PlanSaveAction dark={dark} draft={draft} editing={editing} busy={busy} saving={saving} onSave={onSave}/>;
}

export function PlanEditor(props:PlanEditorProps) {
  const {t:translateUi}=useMobileLanguage();
  const {dark,editing}=props;
  const form=usePlanEditor(props);
  const {step}=form;
  const currentClose=step==='draft'?form.close:form.back;
  const title=planTitle(editing,step,translateUi);
  const footer=step==='draft'?<PlanEditorFooter props={props} step={step}/>:undefined;
  return <DetailModal inWindow={!editing} dark={dark} title={title} fullScreen compactClose closeLabel={step==='draft'?translateUi('Cancel plan editing'):translateUi('Back')} onClose={currentClose} dismissOutside footer={footer}>
    <PlanEditorStep props={props} form={form}/>
  </DetailModal>;
}
