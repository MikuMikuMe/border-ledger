import {activeChoice,duplicateReview,type Purchase,type PurchaseOwner} from '../../../../shared/purchase-description';
import {purchaseCopy} from '../../../../shared/i18n/purchase';
import {PurchaseDescription} from './PurchaseDescription';
import {merchantMatches} from '../../../../shared/manual-draft';
import {pulseText} from '../../components/ui/typography';
import {getCurrencyMeta} from '../../../../src/domain/currencies';
import {amountPreview} from '../../../../shared/icon-chooser';
import {systemMessage} from '../../i18n/system-message';
import {useMobileLanguage} from '../../i18n/mobile-language';
import React,{useRef,useState} from 'react';
import {Alert,TextInput,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {parseMoneyMinor} from '../../../../src/domain/currencies';
import {palette} from '../../components/ui/palette';
import {DateField} from '../../components/ui/DatePicker';
import {Action,Copy,DetailModal,MutationStatus} from './FinanceViews';
import {CurrencyPicker} from './CurrencyPicker';
import {CategoryPicker,useCategoryList} from './CategoryPicker';
import type {MutationState,Snapshot,Transaction} from './contracts';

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
function FieldCaption({dark,label,action}:{dark:boolean;label:string;action?:React.ReactNode}){
  const caption=<Copy dark={dark}>{label}</Copy>;
  if(!action)return caption;
  return <View style={{flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',columnGap:8}}>{caption}{action}</View>;
}
function Field({inputRef,onLayout,dark,label,value,onChange,disabled,error,keyboard='default',placeholder,action}:{action?:React.ReactNode;onLayout?():void;inputRef?:React.RefObject<React.ComponentRef<typeof TextInput>|null>;dark:boolean;label:string;value:string;onChange(value:string):void;disabled:boolean;error?:string;placeholder?:string;keyboard?:'default'|'decimal-pad'}){
  const {t:translateUi}=useMobileLanguage();
  const colors=palette(dark);
  return <View style={{gap:4}}><FieldCaption {...{dark,label,action}}/><TextInput ref={inputRef} onLayout={onLayout} placeholder={placeholder} placeholderTextColor={colors.muted} accessibilityLabel={label} accessibilityHint={error} value={value} editable={!disabled} onChangeText={onChange} keyboardType={keyboard} style={{minHeight:48,borderBottomWidth:1,paddingHorizontal:4,...(keyboard==='decimal-pad'?pulseText.hero:pulseText.body),color:colors.text,borderColor:error?colors.error:colors.inputBorder}}/>{error?<View accessibilityLiveRegion="polite"><Copy dark={dark} error>{systemMessage(translateUi,error)}</Copy></View>:null}</View>;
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
  return !mutation.blocked && !scanBusy && currencyConfirmed && !!draft.accountId  && !!draft.merchant.trim() && !!draft.amount && !!draft.category.trim();
}
function KindFields({dark,draft,disabled,update}:{dark:boolean;draft:ManualDraft;disabled:boolean;update(key:keyof ManualDraft,value:string):void}) {
  const {t:translateUi}=useMobileLanguage();

  return <><Copy dark={dark}>{translateUi("Type")}</Copy><View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>{['expense','income','transfer','refund','fee'].map(kind=><Action key={kind} dark={dark} label={kind} disabled={disabled} radio selected={draft.kind===kind} onPress={()=>update('kind',kind)}/>)}</View>
    {draft.kind==='transfer'?<><Copy dark={dark}>{translateUi("Direction")}</Copy><Action dark={dark} label={translateUi("Out of account")} disabled={disabled} radio selected={draft.direction==='out'} onPress={()=>update('direction','out')}/><Action dark={dark} label={translateUi("Into account")} disabled={disabled} radio selected={draft.direction==='in'} onPress={()=>update('direction','in')}/></>:null}</>;
}
function formTitle(mode:'add'|'edit') {return mode==='edit'?'Edit transaction':'Add transaction';}
type ManualEntryFormProps={owner?:PurchaseOwner|null;timeZone?:string;amountRef?:React.RefObject<React.ComponentRef<typeof TextInput>|null>;dark:boolean;accounts:Account[];history?:Transaction[];draft:ManualDraft;onDraft(value:ManualDraft):void;mutation:MutationState;onSave():void;onClose():void;mode?:'add'|'edit';recovery?:{message:string;onRefresh():void};onScan?():void;receipt?:React.ReactNode;preparing?:boolean;currencyConfirmed?:boolean;scanBusy?:boolean;onConfirmCurrency?():void;onRetry?():void};
type Step='description'|'draft'|'category'|'account'|'currency';
type Update=(key:keyof ManualDraft,value:string)=>void;
type FormFields=Pick<ManualEntryFormProps,'amountRef'|'dark'|'draft'|'mutation'> & {onAmountLayout():void;update:Update;error:string;history?:Transaction[]};
function AmountFields({amountRef,onAmountLayout,dark,draft,mutation,update,error,scanAction,descriptionAction,history}:FormFields&{scanAction?:React.ReactNode;descriptionAction?:React.ReactNode}){
 const {t}=useMobileLanguage();
 return <><View style={{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:12}}>
   <View style={{flexBasis:168,flexGrow:1}}><Field inputRef={amountRef} onLayout={onAmountLayout} dark={dark} disabled={mutation.blocked} label={t('Amount')} error={fieldError(error,'Enter a positive amount')} value={draft.amount} keyboard="decimal-pad" placeholder={Number(0).toFixed(getCurrencyMeta(draft.currency)?.minorUnitDigits)} onChange={value=>update('amount',value)}/></View>
   {scanAction}
  </View>
  <Field action={descriptionAction} dark={dark} disabled={mutation.blocked} label={t('Description')} value={draft.merchant} onChange={value=>update('merchant',value)}/>
  {merchantMatches(history??[],draft.merchant).map(name=><Action key={name} dark={dark} label={name} disabled={mutation.blocked} onPress={()=>update('merchant',name)}/>)}</>;
}
function IdentityFields({dark,selected,currency,disabled,onStep}:{dark:boolean;selected?:Account;currency:string;disabled:boolean;onStep(step:Step):void}){
 const {t}=useMobileLanguage();
 const account=selected?[selected.institution,selected.displayName].filter(Boolean).join(' · '):t('Account unavailable');
 return <View style={{flexDirection:'row',flexWrap:'wrap',gap:12}}>
  <View style={{flexGrow:2,minWidth:160,maxWidth:'100%'}}><Copy dark={dark}>{t('Account')}</Copy><Action dark={dark} variant="selector" label={t('Account')} value={account} text={account} disabled={disabled} onPress={()=>onStep('account')}/></View>
  <View style={{flexGrow:1,minWidth:84,maxWidth:'100%'}}><Copy dark={dark}>{t('Currency')}</Copy><Action dark={dark} variant="selector" label={t('Currency')} value={currency} text={currency} disabled={disabled} onPress={()=>onStep('currency')}/></View>
 </View>;
}
function DetailsFields({dark,draft,mutation,update,error,expanded,toggle}:FormFields&{expanded:boolean;toggle():void}){
 const {t}=useMobileLanguage();
 return <><Action dark={dark} variant="disclosure" label={t('Transaction details')} text={[draft.date,systemMessage(t,draft.kind),draft.note].filter(Boolean).join(' · ')} expanded={expanded} onPress={toggle}/>
  {expanded?<><DateField dark={dark} disabled={mutation.blocked} label={t('Date (YYYY-MM-DD)')} title={t('Choose date')} error={fieldError(error,'Enter a valid date')} value={draft.date} onChange={value=>update('date',value)}/>
   <KindFields dark={dark} draft={draft} disabled={mutation.blocked} update={update}/>
   <Field dark={dark} disabled={mutation.blocked} label={t('Note (optional)')} value={draft.note} onChange={value=>update('note',value)}/></>:null}</>;
}
function AccountChoices({dark,accounts,draft,mutation,onDraft,onDone}:Pick<ManualEntryFormProps,'dark'|'accounts'|'draft'|'mutation'|'onDraft'>&{onDone():void}){
 const choose=(account:Account)=>{
  if(account.id!==draft.accountId)onDraft({...draft,accountId:account.id,currency:account.currencies.includes(draft.currency)?draft.currency:account.currencies[0]??''});
  onDone();
 };
 return <>{accounts.map(account=><Action key={account.id} dark={dark} radio selected={account.id===draft.accountId} disabled={mutation.blocked} label={[account.institution,account.displayName,...account.currencies].filter(Boolean).join(' · ')} onPress={()=>choose(account)}/>)}</>;
}
function entryTitle(step:Step,preparing:boolean,mode:'add'|'edit',language:ReturnType<typeof useMobileLanguage>){
 if(step==='description')return purchaseCopy(language.language)('open');
 return language.t(standardTitle(step,preparing,mode));
}
function standardTitle(step:Exclude<Step,'description'>,preparing:boolean,mode:'add'|'edit'){
 if(preparing)return 'Scan receipt';
 return ({draft:formTitle(mode),category:'Choose category',account:'Account',currency:'Currency'} as const)[step];
}
function entryClose(step:Step,back:()=>void,discard:()=>void){return step==='draft'?discard:back;}
function DraftStatus({dark,mutation,recovery}:Pick<ManualEntryFormProps,'dark'|'mutation'|'recovery'>){
 return <><TransactionRecovery dark={dark} recovery={recovery}/>{mutation.status!=='completed'&&<MutationStatus dark={dark} mutation={mutation}/>}</>;
}
function DraftIdentity(props:FormFields & {selected?:Account;onScan?():void;scanBusy:boolean;currencyConfirmed:boolean;onConfirmCurrency?():void;onStep(step:Step):void}){
 const {t,language}=useMobileLanguage();
 const scanAction=props.onScan?<Action dark={props.dark} label={t('Scan receipt')} disabled={props.scanBusy||props.mutation.blocked} onPress={props.onScan}/>:null;
 const descriptionAction=props.onScan&&<Action dark={props.dark} variant="disclosure" label={purchaseCopy(language)('open')} disabled={props.scanBusy||props.mutation.blocked} onPress={()=>props.onStep('description')}/>;
 return <><AmountFields {...props} {...{scanAction,descriptionAction}}/>
  <IdentityFields dark={props.dark} selected={props.selected} currency={props.draft.currency} disabled={props.mutation.blocked} onStep={props.onStep}/>
  {!props.currencyConfirmed?<Action dark={props.dark} label={t('Confirm receipt currency')} onPress={()=>props.onConfirmCurrency?.()}/>:null}</>;
}
function useAmountFocus({mode,amountRef}:ManualEntryFormProps){
 const fallback=useRef<React.ComponentRef<typeof TextInput>>(null);
 const input=amountRef??fallback;
 const pending=useRef(mode!=='edit');
 const onAmountLayout=()=>{
  if(!pending.current)return;
  pending.current=false;
  input.current?.focus();
 };
 return {input,onAmountLayout};
}
function useEntryForm(props:ManualEntryFormProps){
 const {draft,mutation,onClose,onDraft,onSave}=props;
 const {input,onAmountLayout}=useAmountFocus(props);
 const {t}=useMobileLanguage();
 const [error,setError]=useState(''),[details,setDetails]=useState(false),[step,setStep]=useState<Step>('draft');
 const initial=useRef({...draft});
 const [described,setDescribed]=useState(false),[acknowledged,acknowledge]=useState('');
 const match=described?duplicateReview(props.history??[],draft,5000):undefined;
 const pending=match&&match.key!==acknowledged?match:undefined;
 const back=()=>setStep('draft');
 const close=entryClose(step,back,()=>closeManualDraft(t,draft,initial.current,mutation,onClose));
 const update=(key:keyof ManualDraft,value:string)=>{setError('');onDraft({...draft,[key]:value});};
 const apply=(purchase:Purchase)=>{
  setError('');setDescribed(true);acknowledge('');onDraft({...draft,...purchase});back();
 };
 const submit=()=>submitManualDraft(draft,issue=>{setError(issue);if(issue.startsWith('Enter a valid date'))setDetails(true);else if(issue)input.current?.focus();},onSave);
 return {apply,pending,acknowledge,described,error,details:details||!draft.date,toggleDetails:()=>setDetails(!details),step,close,back,update,submit,next:setStep,input,onAmountLayout};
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
 const {dark,accounts,history,draft,mutation,recovery,receipt,preparing=false,currencyConfirmed=true,onConfirmCurrency,mode='add'}=props;
 const language=useMobileLanguage(),form=useEntryForm(props);
 const {t}=language;
 const {step,close,next,update,error}=form;
 const title=entryTitle(step,preparing,mode,language);
 const showDraft=!preparing&&step==='draft';
 const selected=accounts.find(account=>account.id===draft.accountId);
 const fields={amountRef:form.input,onAmountLayout:form.onAmountLayout,dark,draft,mutation,update,error,history};
 const list=useCategoryList(!preparing);
 const retired=form.described&&!activeChoice({currentCategory:draft.category,categories:list.categories});
 const categoryProps={amountLabel:amountPreview(draft),list,dark,value:draft.category,disabled:mutation.blocked,history,merchant:draft.merchant,onChange:(value:string)=>update('category',value),onOpenChange:(open:boolean)=>next(open?'category':'draft')};
 const categoryStep=step==='category'?<CategoryPicker {...categoryProps} open/>:undefined;
 return <DetailModal inWindow={mode==='add'} dark={dark} title={title} fullScreen compactClose closeLabel={step==='draft'?t('Close'):t('Back')} onClose={close} footer={showDraft&&<SavePurchase {...{props,form,retired}}/>} childStep={categoryStep}>
  {showDraft?<><DuplicateReview {...{props,form,retired}}/><DraftIdentity {...fields} selected={selected} onScan={props.onScan} scanBusy={Boolean(props.scanBusy)} onStep={next} currencyConfirmed={currencyConfirmed} onConfirmCurrency={onConfirmCurrency}/>
   <CategoryPicker {...categoryProps} open={false}/><DetailsFields {...fields} expanded={form.details} toggle={form.toggleDetails}/><DraftStatus {...{dark,mutation,recovery}}/></>:null}
  <DescriptionStep {...{props,form,selected}} categories={list.categories}/>
  <IdentityStep {...{props,form}}/>
  <View style={{display:step==='draft'?'flex':'none'}}>{receipt}</View>
 </DetailModal>;
}
