import {dayLabel} from './model';
import {activeChoice,duplicateReview,type Purchase,type PurchaseOwner} from '../../../../shared/purchase-description';
import {purchaseCopy} from '../../../../shared/i18n/purchase';
import {PurchaseDescription} from './PurchaseDescription';
import {merchantMatches,typedAmount} from '../../../../shared/manual-draft';
import {pulseText} from '../../components/ui/typography';
import {getCurrencyMeta} from '../../../../src/domain/currencies';
import {amountPreview} from '../../../../shared/icon-chooser';
import {systemMessage} from '../../i18n/system-message';
import {useMobileLanguage} from '../../i18n/mobile-language';
import React,{useRef,useState} from 'react';
import {Alert,Pressable,Text,TextInput,View,type LayoutChangeEvent} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {getReportWindows} from '../../../../src/domain/reporting';
import {parseMoneyMinor} from '../../../../src/domain/currencies';
import {palette} from '../../components/ui/palette';
import {DateField,DatePicker} from '../../components/ui/DatePicker';
import {PulseIcon} from '../../components/ui/PulseIcon';
import {EntryLine,LineValue} from './EntryLine';
import {Action,Copy,DetailModal,MutationStatus} from './FinanceViews';
import {CurrencyPicker} from './CurrencyPicker';
import {useAccessibilityReturnFocus} from './accessibilityFocus';
import {CategoryPicker,useCategoryList} from './CategoryPicker';
import type {MutationState,Snapshot,Transaction} from './contracts';
import {accountOptions} from '../../../../shared/activity-accounts';

export type ManualDraft={accountId:string;date:string;merchant:string;amount:string;currency:string;kind:string;direction:string;category:string;note:string};
type Account=Snapshot['accounts'][number];
function validateDraft(draft:ManualDraft) {
  const date=new Date(`${draft.date}T00:00:00.000Z`);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(draft.date))return 'Enter the date as year-month-day, like 2026-12-23.';
  if(!Number.isFinite(date.valueOf()))return 'Enter the date as year-month-day, like 2026-12-23.';
  if(date.toISOString().slice(0,10)!==draft.date)return 'Enter the date as year-month-day, like 2026-12-23.';
  try {if(parseMoneyMinor(draft.amount.trim(),draft.currency)<=0)throw new Error('Invalid amount');}
  catch {return 'Enter an amount above zero. Check the decimal places.';}
  return '';
}
function fieldError(error:string,prefix:string) { return error.startsWith(prefix)?error:undefined; }
function closeManualDraft(translateUi:ReturnType<typeof useMobileLanguage>['t'],{draft,mutation,onClose,onRetry}:ManualEntryFormProps,initial:ManualDraft){
  if(mutation.status==='saving')return;
  const changed=(Object.keys(initial) as (keyof ManualDraft)[]).some(key=>draft[key]!==initial[key]);
  // A submitted save stays on the phone, so closing then loses nothing.
  if(changed&&onRetry){Alert.alert(translateUi('Close'),translateUi('This payment is kept. You can send it again.'),[{text:translateUi('Cancel'),style:'cancel'},{text:translateUi('Close'),onPress:onClose}]);return;}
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
  return !mutation.blocked && !scanBusy && currencyConfirmed && !!draft.accountId  && !!draft.merchant.trim() && !!draft.amount && !!draft.category.trim();
}
function KindFields({dark,draft,disabled,update}:{dark:boolean;draft:ManualDraft;disabled:boolean;update(key:keyof ManualDraft,value:string):void}) {
  const {t:translateUi}=useMobileLanguage();

  return <><Copy dark={dark}>{translateUi("Type")}</Copy><View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>{(Object.keys(kindNames) as (keyof typeof kindNames)[]).map(kind=><Action key={kind} dark={dark} label={translateUi(kindNames[kind])} disabled={disabled} radio selected={draft.kind===kind} onPress={()=>update('kind',kind)}/>)}</View>
    {draft.kind==='transfer'?<><Copy dark={dark}>{translateUi("Direction")}</Copy><Action dark={dark} label={translateUi("Out of account")} disabled={disabled} radio selected={draft.direction==='out'} onPress={()=>update('direction','out')}/><Action dark={dark} label={translateUi("Into account")} disabled={disabled} radio selected={draft.direction==='in'} onPress={()=>update('direction','in')}/></>:null}</>;
}
const kindNames={expense:'Expense',income:'Income',transfer:'Transfer',refund:'Refund',fee:'Fee'} as const;
const kindName=(t:ReturnType<typeof useMobileLanguage>['t'],kind:string)=>Object.hasOwn(kindNames,kind)?t(kindNames[kind as keyof typeof kindNames]):kind;
function formTitle(mode:'add'|'edit') {return mode==='edit'?'Edit transaction':'Add transaction';}
type ManualEntryFormProps={owner?:PurchaseOwner|null;timeZone?:string;amountRef?:React.RefObject<React.ComponentRef<typeof TextInput>|null>;dark:boolean;accounts:Account[];history?:Transaction[];draft:ManualDraft;onDraft(value:ManualDraft):void;mutation:MutationState;onSave():void;onClose():void;mode?:'add'|'edit';recovery?:{message:string;onRefresh():void};onScan?():void;receipt?:React.ReactNode;scanFeedback?:React.ReactNode;preparing?:boolean;currencyConfirmed?:boolean;scanBusy?:boolean;onConfirmCurrency?():void;onRetry?():void};
type Step='description'|'draft'|'category'|'account'|'currency';
type Update=(key:keyof ManualDraft,value:string)=>void;
type FormFields=Pick<ManualEntryFormProps,'dark'|'draft'|'mutation'> & {amount:ReturnType<typeof useAmountFocus>;update:Update;error:string;history?:Transaction[];scanFeedback?:React.ReactNode};
function draftDay({t,language}:ReturnType<typeof useMobileLanguage>,date:string,timeZone?:string){
 const label=dayLabel(date,language),today=getReportWindows(new Date(),timeZone==='Asia/Shanghai'?timeZone:'America/Toronto')[0].end;
 return date===today?t('Today')+', '+label:label||t('Choose date');
}
// The amount comes first: large, centred and in the app's own colour.
function AmountFields({timeZone,amount,dark,draft,mutation,update,error,scanFeedback,onStep}:FormFields&{timeZone?:string;onStep(step:Step):void}){
 const language=useMobileLanguage(),{t}=language,colors=palette(dark);
 const [choosing,setChoosing]=useState(false);
 const trigger=useRef<React.ComponentRef<typeof View>>(null),{remember}=useAccessibilityReturnFocus(choosing);
 const issue=fieldError(error,'Enter an amount'),day=draftDay(language,draft.date,timeZone);
 return <View onLayout={amount.onBlockLayout} style={{gap:8,paddingBottom:12}}>
  <Pressable ref={trigger} accessibilityRole="button" accessibilityLabel={day===t('Choose date')?day:day+', '+t('Choose date')} accessibilityState={{disabled:mutation.blocked,expanded:choosing}} disabled={mutation.blocked}
   onPress={()=>{remember(trigger);setChoosing(true);}} android_ripple={{color:colors.ripple}} style={{alignSelf:'center',minHeight:48,flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:12}}>
   <PulseIcon name="calendar" size={18} color={colors.muted}/><Text style={[pulseText.amount,{color:colors.text}]}>{day}</Text><PulseIcon name="down" size={16} color={colors.muted}/>
  </Pressable>
  {choosing&&<DatePicker dark={dark} title={t('Choose date')} value={draft.date} onChoose={value=>update('date',value)} onClose={()=>setChoosing(false)}/>}
  <TextInput ref={amount.input} onLayout={amount.onLayout} accessibilityLabel={t('Amount')} accessibilityHint={issue&&systemMessage(t,issue)} value={draft.amount} editable={!mutation.blocked} onChangeText={value=>update('amount',typedAmount(value,draft.currency))}
   keyboardType="decimal-pad" placeholder={Number(0).toFixed(getCurrencyMeta(draft.currency)?.minorUnitDigits)} placeholderTextColor={colors.accent+'99'} selectionColor={colors.accent} onFocus={()=>amount.setFocused(true)} onBlur={()=>amount.setFocused(false)}
   numberOfLines={1} style={[pulseText.hero,{lineHeight:undefined,minHeight:84,textAlign:'center',color:colors.accent,borderWidth:2,borderRadius:12,borderColor:issue?colors.error:amount.focused?colors.boundary:'transparent',paddingVertical:4}]}/>
  {issue&&<View accessibilityLiveRegion="polite"><Copy dark={dark} error>{systemMessage(t,issue)}</Copy></View>}
  <Pressable accessibilityRole="button" accessibilityLabel={draft.currency+', '+t('Currency')} accessibilityState={{disabled:mutation.blocked}} disabled={mutation.blocked} onPress={()=>onStep('currency')} android_ripple={{color:colors.ripple}}
   style={{alignSelf:'center',minHeight:48,minWidth:80,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:6,paddingHorizontal:16,borderRadius:20,overflow:'hidden',backgroundColor:colors.selection}}>
   <Text style={[pulseText.amount,{color:colors.accent}]}>{draft.currency}</Text><PulseIcon name="down" size={16} color={colors.accent}/>
  </Pressable>
  {scanFeedback}
 </View>;
}
function LineInput({dark,label,value,placeholder,disabled,onChange}:{dark:boolean;label:string;value:string;placeholder:string;disabled:boolean;onChange(value:string):void}){
 const colors=palette(dark);
 return <TextInput accessibilityLabel={label} value={value} editable={!disabled} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={colors.muted} selectionColor={colors.accent}
  style={[pulseText.amount,{flex:1,minHeight:56,paddingHorizontal:0,textAlign:'right',color:colors.text}]}/>;
}
function MerchantLine({dark,draft,mutation,update,history}:FormFields){
 const {t}=useMobileLanguage();
 const matches=merchantMatches(history??[],draft.merchant);
 return <><EntryLine first dark={dark} label={t('Merchant')}><LineInput dark={dark} label={t('Merchant')} placeholder={t('Shop or person')} disabled={mutation.blocked} value={draft.merchant} onChange={value=>update('merchant',value)}/></EntryLine>
  {matches.length>0&&<View style={{flexDirection:'row',flexWrap:'wrap',gap:8,paddingVertical:8}}>{matches.map(name=><Action key={name} dark={dark} label={name} disabled={mutation.blocked} onPress={()=>update('merchant',name)}/>)}</View>}</>;
}
// Two accounts with one name get the same numbers here as in the Activity filter.
function accountName(accounts:Account[],id:string){
 return accountOptions(accounts.map(({id,institution,displayName})=>({id,institution,name:displayName}))).find(option=>option.id===id)?.label;
}
function AccountLine({dark,accounts,selected,disabled,onStep}:{dark:boolean;accounts:Account[];selected?:Account;disabled:boolean;onStep(step:Step):void}){
 const {t}=useMobileLanguage();
 const account=(selected&&accountName(accounts,selected.id))??t('Account unavailable');
 return <EntryLine dark={dark} label={t('Account')}><LineValue dark={dark} label={t('Account')} value={account} text={account} icon="down" disabled={disabled} onPress={()=>onStep('account')}/></EntryLine>;
}
function DetailsFields({dark,draft,mutation,update,error,expanded,toggle}:FormFields&{expanded:boolean;toggle():void}){
 const {t}=useMobileLanguage();
 return <><EntryLine dark={dark} label={t('Note')}><LineInput dark={dark} label={t('Note (optional)')} placeholder={t('Optional')} disabled={mutation.blocked} value={draft.note} onChange={value=>update('note',value)}/></EntryLine>
  <EntryLine dark={dark} label={t('Type')}><LineValue dark={dark} label={t('Type')} value={kindName(t,draft.kind)} text={kindName(t,draft.kind)} icon="down" expanded={expanded} onPress={toggle}/></EntryLine>
  {expanded?<View style={{gap:8,paddingVertical:12}}><KindFields dark={dark} draft={draft} disabled={mutation.blocked} update={update}/>
   <DateField dark={dark} disabled={mutation.blocked} label={t('Date (YYYY-MM-DD)')} title={t('Choose date')} error={fieldError(error,'Enter the date')} value={draft.date} onChange={value=>update('date',value)}/></View>:null}</>;
}
function AccountChoices({dark,accounts,draft,mutation,onDraft,onDone}:Pick<ManualEntryFormProps,'dark'|'accounts'|'draft'|'mutation'|'onDraft'>&{onDone():void}){
 const choose=(account:Account)=>{
  if(account.id!==draft.accountId)onDraft({...draft,accountId:account.id,currency:account.currencies.includes(draft.currency)?draft.currency:account.currencies[0]??''});
  onDone();
 };
 return <>{accounts.map(account=><Action key={account.id} dark={dark} radio selected={account.id===draft.accountId} disabled={mutation.blocked} label={[accountName(accounts,account.id),...account.currencies].filter(Boolean).join(' · ')} onPress={()=>choose(account)}/>)}</>;
}
function entryTitle(step:Step,preparing:boolean,mode:'add'|'edit',language:ReturnType<typeof useMobileLanguage>){
 if(step==='description')return purchaseCopy(language.language)('open');
 return language.t(standardTitle(step,preparing,mode));
}
function standardTitle(step:Exclude<Step,'description'>,preparing:boolean,mode:'add'|'edit'){
 if(preparing)return 'Scan receipt';
 return ({draft:formTitle(mode),category:'Choose category',account:'Account',currency:'Currency'} as const)[step];
}
function ReceiptCurrency({dark,currency,currencyConfirmed=true,onConfirmCurrency}:Pick<ManualEntryFormProps,'dark'|'currencyConfirmed'|'onConfirmCurrency'>&{currency:string}){
 const {t}=useMobileLanguage();
 return currencyConfirmed?null:<Action dark={dark} label={t('Yes, this receipt is in {currency}',{currency})} onPress={()=>onConfirmCurrency?.()}/>;
}
function entryClose(step:Step,back:()=>void,discard:()=>void){return step==='draft'?discard:back;}
function DraftStatus({dark,mutation,recovery,onRetry}:Pick<ManualEntryFormProps,'dark'|'mutation'|'recovery'|'onRetry'>){
 const {t}=useMobileLanguage();
 return <><TransactionRecovery dark={dark} recovery={recovery}/>{onRetry?<Copy dark={dark} error>{t('Save status is unknown. Retry this same entry to check safely.')}</Copy>:mutation.status!=='completed'&&<MutationStatus dark={dark} mutation={mutation}/>}</>;
}
function EntryHelpers({dark,mutation,scanBusy,onScan,onStep}:Pick<ManualEntryFormProps,'dark'|'mutation'|'scanBusy'|'onScan'>&{onStep(step:Step):void}){
 const {t,language}=useMobileLanguage(),colors=palette(dark),disabled=Boolean(scanBusy)||mutation.blocked;
 if(!onScan)return null;
 const link=(label:string,icon:'scan'|'ask',press:()=>void)=><Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{disabled}} disabled={disabled} onPress={press} android_ripple={{color:colors.ripple}}
  style={{minHeight:48,flexDirection:'row',alignItems:'center',gap:8,opacity:disabled?.6:1}}><PulseIcon name={icon} size={20} color={colors.accent}/><Text style={[pulseText.amount,{color:colors.accent}]}>{label}</Text></Pressable>;
 return <View style={{flexDirection:'row',flexWrap:'wrap',justifyContent:'center',columnGap:28,paddingTop:8}}>{link(t('Scan receipt'),'scan',onScan)}{link(purchaseCopy(language)('open'),'ask',()=>onStep('description'))}</View>;
}
function useAmountFocus({mode,amountRef}:ManualEntryFormProps){
 const fallback=useRef<React.ComponentRef<typeof TextInput>>(null);
 const input=amountRef??fallback;
 const pending=useRef(mode!=='edit');
 const [focused,setFocused]=useState(false),[blockTop,setBlockTop]=useState(0),[bottom,setBottom]=useState(0);
 const onLayout=(event?:LayoutChangeEvent)=>{
  if(event)setBottom(event.nativeEvent.layout.y+event.nativeEvent.layout.height);
  if(!pending.current)return;
  pending.current=false;
  input.current?.focus();
 };
 const onBlockLayout=(event:LayoutChangeEvent)=>setBlockTop(event.nativeEvent.layout.y);
 return {input,onLayout,onBlockLayout,focused,setFocused,keepVisible:focused&&bottom?blockTop+bottom:undefined};
}
function useEntryForm(props:ManualEntryFormProps){
 const {draft,mutation,onDraft,onSave}=props;
 const amount=useAmountFocus(props),{input}=amount;
 const {t}=useMobileLanguage();
 const [error,setError]=useState(''),[details,setDetails]=useState(false),[step,setStep]=useState<Step>('draft');
 const initial=useRef({...draft});
 const [described,setDescribed]=useState(false),[acknowledged,acknowledge]=useState('');
 const match=described?duplicateReview(props.history??[],draft,5000):undefined;
 const pending=match&&match.key!==acknowledged?match:undefined;
 const back=()=>setStep('draft');
 const close=entryClose(step,back,()=>closeManualDraft(t,props,initial.current));
 const update=(key:keyof ManualDraft,value:string)=>{setError('');onDraft({...draft,[key]:value});};
 const apply=(purchase:Purchase)=>{
  setError('');setDescribed(true);acknowledge('');onDraft({...draft,...purchase});back();
 };
 const submit=()=>submitManualDraft(draft,issue=>{setError(issue);if(issue.startsWith('Enter the date'))setDetails(true);else if(issue)input.current?.focus();},onSave);
 return {apply,pending,acknowledge,described,error,details:details||!draft.date,toggleDetails:()=>setDetails(!details),step,close,back,update,submit,next:setStep,amount};
}
type ReviewProps={props:ManualEntryFormProps;form:ReturnType<typeof useEntryForm>;retired:boolean};
function DuplicateReview({props,form,retired}:ReviewProps){
 const copy=purchaseCopy(useMobileLanguage().language),{dark}=props,{pending}=form;
 if(retired)return <Copy dark={dark} error>{copy('retired')}</Copy>;
 if(!pending)return null;
 return <View accessibilityLiveRegion="polite">
  {!!pending.text&&<Copy dark={dark}>{copy('duplicate')+' · '+pending.text}</Copy>}
  {pending.limited&&<Copy dark={dark}>{copy('limited')}</Copy>}
  <Action dark={dark} label={copy(pending.text?'keep':'checked')} disabled={props.mutation.blocked} onPress={()=>form.acknowledge(pending.key)}/>
 </View>;
}
function SavePurchase({props,form,retired}:ReviewProps){
 const {t}=useMobileLanguage();
 const {pending,submit}=form;
 const {dark,draft,accounts,mutation,scanBusy=false,currencyConfirmed=true}=props;
 const accountAvailable=!pending&&!retired&&accounts.some(account=>account.id===draft.accountId);
 const action=props.onRetry
  ?<Action dark={dark} variant="primary" label={t('Retry submitted manual change')} onPress={props.onRetry}/>
  :<Action dark={dark} variant="primary" label={t(mutation.status==='saving'?'Saving…':'Save transaction')} disabled={!accountAvailable||!canSave(draft,mutation,scanBusy,currencyConfirmed)} onPress={submit}/>;
 return props.mode==='edit'?<SafeAreaView edges={['bottom']}>{action}</SafeAreaView>:action;
}
function IdentityStep({props,form}:{props:ManualEntryFormProps;form:ReturnType<typeof useEntryForm>}){
 const {step,back,update}=form,{dark,accounts,draft,mutation}=props;
 if(step==='account')return <AccountChoices {...props} onDone={back}/>;
 if(step!=='currency')return null;
 const selected=accounts.find(account=>account.id===draft.accountId);
 return <CurrencyPicker dark={dark} accountCurrency={selected?.currencies[0]} value={draft.currency} disabled={mutation.blocked} onChange={code=>{update('currency',code);back();}}/>;
}
function DescriptionStep({props,form,selected,categories}:{props:ManualEntryFormProps;form:ReturnType<typeof useEntryForm>;selected?:Account;categories:ReturnType<typeof useCategoryList>['categories']}){
 if(form.step!=='description')return null;
 const {dark,owner,timeZone,mutation,history}=props;
 const account=mutation.blocked?undefined:selected;
 return <PurchaseDescription currentCategory={props.draft.category} key={JSON.stringify([account?.id,timeZone,props.draft])} {...{dark,owner,timeZone,account,categories,history}} onUse={form.apply}/>;
}
export function ManualEntryForm(props:ManualEntryFormProps) {
 const {dark,accounts,history,draft,mutation,recovery,receipt,preparing=false,mode='add'}=props;
 const language=useMobileLanguage(),form=useEntryForm(props);
 const {t}=language;
 const {step,close,next,update,error}=form;
 const title=entryTitle(step,preparing,mode,language);
 const showDraft=!preparing&&step==='draft';
 const selected=accounts.find(account=>account.id===draft.accountId);
 const fields={scanFeedback:props.scanFeedback,amount:form.amount,dark,draft,mutation,update,error,history};
 const list=useCategoryList(!preparing);
 const retired=form.described&&!activeChoice({currentCategory:draft.category,categories:list.categories});
 const {trigger}=useAccessibilityReturnFocus(step==='category');
 const categoryProps={triggerRef:trigger,amountLabel:amountPreview(draft),list,dark,value:draft.category,disabled:mutation.blocked,history,merchant:draft.merchant,onChange:(value:string)=>update('category',value),onOpenChange:(open:boolean)=>next(open?'category':'draft')};
 const categoryStep=step==='category'?<CategoryPicker {...categoryProps} open/>:undefined;
 return <DetailModal inWindow={mode==='add'} dark={dark} title={title} fullScreen compactClose closeLabel={step==='draft'?t('Close'):t('Back')} onClose={close} footer={showDraft&&<SavePurchase {...{props,form,retired}}/>} childStep={categoryStep} keepVisible={form.amount.keepVisible}>
  {showDraft?<><DuplicateReview {...{props,form,retired}}/><AmountFields {...fields} timeZone={props.timeZone} onStep={next}/>
   <ReceiptCurrency dark={dark} currency={draft.currency} currencyConfirmed={props.currencyConfirmed} onConfirmCurrency={props.onConfirmCurrency}/>
   <MerchantLine {...fields}/><CategoryPicker {...categoryProps} open={false}/><AccountLine accounts={accounts} dark={dark} selected={selected} disabled={mutation.blocked} onStep={next}/><DetailsFields {...fields} expanded={form.details} toggle={form.toggleDetails}/><EntryHelpers {...{dark,mutation}} scanBusy={props.scanBusy} onScan={props.onScan} onStep={next}/><DraftStatus {...{dark,mutation,recovery}} onRetry={props.onRetry}/></>:null}
  <DescriptionStep {...{props,form,selected}} categories={list.categories}/>
  <IdentityStep {...{props,form}}/>
  <View style={{display:step==='draft'?'flex':'none'}}>{receipt}</View>
 </DetailModal>;
}
