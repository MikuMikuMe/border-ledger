import {guideCopy} from '../../../shared/budget-guidance-copy';
import type {PlanView} from '../../../shared/budget-pulse';
import {pulseText} from '../components/ui/typography';
import {useRouteRefresh} from '../components/ui/RouteRefresh';
import {useMobileLanguage} from '../i18n/mobile-language';
import {useAccessibilityReturnFocus} from '../features/finance/accessibilityFocus';
import React,{useEffect,useState} from 'react';
import {BackHandler,TextInput,View} from 'react-native';
import {palette} from '../components/ui/palette';
import {DatePicker} from '../components/ui/DatePicker';
import {Action,Copy,DetailModal,MutationStatus} from '../features/finance/FinanceViews';
import {monthLabel} from '../features/finance/model';
import {getCurrencyMeta} from '../../../src/domain/currencies';
import {BudgetContent} from '../features/budget/BudgetContent';
import {useMobileBudget} from '../features/budget/useMobileBudget';
import {TrackingContent} from '../features/budget/TrackingContent';
import {CopyPlanPreview,RolloverChangePreview} from '../features/budget/BudgetPreviews';
import type {BudgetService} from '../features/budget/budgetService';

type State=ReturnType<typeof useMobileBudget>;
function BudgetNotice({dark,mutation,editor}:{dark:boolean;mutation:State['mutation'];editor:boolean}) {
  const {language}=useMobileLanguage();
  const [onOpen]=useState(mutation);
  if(mutation.status!=='completed')return <MutationStatus dark={dark} mutation={mutation}/>;
  if(editor&&mutation===onOpen)return null;
  return <View accessibilityLiveRegion="polite"><Copy dark={dark}>{guideCopy(language).text('saved')}</Copy></View>;
}
const canRecover=({mutation}:State)=>mutation.blocked&&mutation.status!=='saving';
function BudgetStatus({dark,state,editor=false}:{dark:boolean;state:State;editor?:boolean}) {
  const {t}=useMobileLanguage();
  return <>
    {state.error&&<View accessibilityRole="alert"><Copy dark={dark} error>{state.error}</Copy></View>}
    {state.loading&&!state.view&&<Copy dark={dark}>{t("Loading budget…")}</Copy>}
    <BudgetNotice dark={dark} mutation={state.mutation} editor={editor}/>
    {canRecover(state)&&<Action dark={dark} label={t("Check if my last change was saved")} onPress={()=>void state.recover()}/>}
  </>;
}
function BudgetSetup({dark,state}:{dark:boolean;state:State}) {
  const {t:translateUi}=useMobileLanguage();

  const colors=palette(dark);
  return <View style={{gap:8}}><Copy dark={dark} heading>{translateUi("Choose your budget currency")}</Copy><Copy dark={dark}>{translateUi("Transactions retain their original currency and use dated exchange rates.")}</Copy><TextInput accessibilityLabel={translateUi("Budget currency")} value={state.currency} autoCapitalize="characters" onChangeText={value=>state.setCurrency(value.toUpperCase())} style={{minHeight:48,borderWidth:1,borderRadius:8,padding:10,borderColor:colors.inputBorder,color:colors.text,...pulseText.body}}/><Action dark={dark} label={translateUi("Create budget")} disabled={state.mutation.blocked||!getCurrencyMeta(state.currency)} onPress={()=>state.write('settings',()=>({currency:state.currency,startMonth:state.month}))}/></View>;
}
// Reloading the month already on screen does not block its controls; only the first load or nothing to show does.
function budgetBusy(state:State){return [state.loading&&!state.view,state.mutation.blocked,state.previewLoading].some(Boolean);}
function monthView({view,month}:State){return view?.summary.month===month?view:null;}
function BudgetBody({dark,state}:{dark:boolean;state:State}) {
  if(state.configured===false) return <BudgetSetup dark={dark} state={state}/>;
  const view=monthView(state),busy=budgetBusy(state);
  if(!view)return null;
  if(view.mode==='tracking')return <TrackingContent key={`${state.month}:tracking`} dark={dark} view={view} busy={busy} onWrite={state.write} onCopy={state.previewCopy} status={<BudgetStatus dark={dark} state={state} editor/>}/>;
  return <BudgetContent key={`${state.month}:envelope`} dark={dark} currency={view.settings.currency} view={view} busy={busy} onWrite={state.write} onRollover={state.previewRollover} onPreviewChange={state.cancelPreview} status={<BudgetStatus dark={dark} state={state} editor/>}/>;
}
function BudgetResult({dark,state,kind,close}:{dark:boolean;state:State;kind:'copy'|'rollover';close():void}){
  const {t}=useMobileLanguage();
  return <DetailModal dark={dark} title={kind==='copy'?t("Plan copy"):t("Rollover change")} onClose={close}>
    <BudgetStatus dark={dark} state={state}/>
    {state.mutation.status==='ready'?<Copy dark={dark}>{t("Status checked. Refresh the budget to see the current result.")}</Copy>:null}
    <Action dark={dark} label={t("Close budget result")} onPress={close}/>
  </DetailModal>;
}
function PreviewModal({dark,state,title,close,children}:{dark:boolean;state:State;title:string;close():void;children:React.ReactNode}){
  return <DetailModal dark={dark} title={title} onClose={close}><BudgetStatus dark={dark} state={state} editor/>{children}</DetailModal>;
}
function BudgetPreviews({dark,state}:{dark:boolean;state:State}) {
  const {t:translateUi}=useMobileLanguage();

 const [submitted,setSubmitted]=useState<'copy'|'rollover'|null>(null);
 const hasPreview=Boolean(state.copyPreview||state.rolloverPreview);
 const close=()=>{setSubmitted(null);state.cancelPreview();};
 useEffect(()=>{if(!hasPreview&&!submitted)return;const subscription=BackHandler?.addEventListener('hardwareBackPress',()=>{close();return true;});return()=>subscription?.remove();},[hasPreview,state.cancelPreview,submitted]);
 const currency=state.view?.settings.currency??state.currency;
 const write=(kind:'copy'|'rollover'):State['write']=>(action,build)=>{setSubmitted(kind);state.write(action,build);};
 return <>{state.previewLoading?<Copy dark={dark}>{translateUi("Preparing change preview…")}</Copy>:null}{state.copyPreview?<PreviewModal dark={dark} state={state} title={translateUi("Review plan copy")} close={close}><CopyPlanPreview dark={dark} currency={currency} preview={state.copyPreview} busy={state.mutation.blocked} onWrite={write('copy')} onCancel={close}/></PreviewModal>:null}{state.rolloverPreview?<PreviewModal dark={dark} state={state} title={translateUi("Review rollover change")} close={close}><RolloverChangePreview dark={dark} currency={currency} preview={state.rolloverPreview} busy={state.mutation.blocked} onWrite={write('rollover')} onCancel={close}/></PreviewModal>:null}{submitted&&!hasPreview?<BudgetResult dark={dark} state={state} kind={submitted} close={close}/>:null}</>;
}
function useBudgetRefresh(state:State,pickingMonth:boolean,refreshLedger?:()=>Promise<unknown>) {
 const editing=[state.previewLoading,pickingMonth,state.copyPreview,state.rolloverPreview,state.mutation.blocked].some(Boolean);
 // Payments are checked against the account list, so it is read before the plan.
 useRouteRefresh(editing?undefined:async()=>{await refreshLedger?.().catch(()=>undefined);await state.load();});
}

function BudgetModes({dark,state,busy}:{dark:boolean;state:State;busy:boolean}){
  const {t}=useMobileLanguage();
  return <View accessibilityRole="radiogroup" style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
    {(['envelope','tracking'] as const).map(mode=><Action key={mode} dark={dark}
      label={mode==='envelope'?t("Envelope"):t("Tracking")} radio selected={state.mode===mode}
      disabled={busy} onPress={()=>state.selectMode(mode)}/>)}
  </View>;
}
function BudgetMonth({dark,state,busy,refreshLedger}:{dark:boolean;state:State;busy:boolean;refreshLedger?():Promise<unknown>}){
  const {t:translateUi,language}=useMobileLanguage();
  const [pickingMonth,setPickingMonth]=useState(false);
  useBudgetRefresh(state,pickingMonth,refreshLedger);
  const {remember:rememberMonth}=useAccessibilityReturnFocus(pickingMonth);
  return <>
    <View style={{flexDirection:'row',alignItems:'center',gap:8}}>
      <View style={{minWidth:48}}><Action dark={dark} label={translateUi("Previous budget month")} text="‹" disabled={busy} onPress={()=>state.shiftMonth(-1)}/></View>
      <View style={{flex:1}}><Action dark={dark} label={translateUi("Choose budget month")} onActivate={rememberMonth} text={monthLabel(state.month,language)} value={monthLabel(state.month,language)} disabled={busy} onPress={()=>setPickingMonth(true)}/></View>
      <View style={{minWidth:48}}><Action dark={dark} label={translateUi("Next budget month")} text="›" disabled={busy} onPress={()=>state.shiftMonth(1)}/></View>
    </View>
    {pickingMonth?<DatePicker dark={dark} title={translateUi("Choose budget month")} monthOnly value={state.month} onChoose={state.chooseMonth} onClose={()=>setPickingMonth(false)}/>:null}
  </>;
}
export function BudgetScreen({dark,service,renderPlan,initialMonth,refreshLedger}:{dark:boolean;service?:BudgetService;refreshLedger?():Promise<unknown>;initialMonth?:string;renderPlan?(view:PlanView,body:React.ReactNode):React.ReactNode}) {
  const {t:translateUi}=useMobileLanguage();
  const state=useMobileBudget(service,initialMonth),busy=budgetBusy(state);
  const body=<BudgetBody dark={dark} state={state}/>;
  return <View style={{gap:12}}>
    <BudgetMonth dark={dark} state={state} busy={busy} refreshLedger={refreshLedger}/>
    {state.configured?<BudgetModes dark={dark} state={state} busy={busy}/>:null}
    <BudgetStatus dark={dark} state={state}/>
    {state.error?<Action dark={dark} label={translateUi("Refresh budget")} disabled={(state.loading&&!state.view)||state.mutation.blocked} onPress={()=>void state.load()}/>:null}
    <BudgetPreviews dark={dark} state={state}/>
    {state.view&&renderPlan?renderPlan(state.view,body):body}
  </View>;
}
