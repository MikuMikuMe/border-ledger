import {systemMessage} from '../../i18n/system-message';
import {useMobileLanguage} from '../../i18n/mobile-language';
import type {AnalysisReportData,AnalysisRun} from '../../../../shared/analysis-report';
import {providerSharingNotice} from '../../../../shared/analysis-review';
import {requireBudgetPreview} from '../../../../shared/analysis-compatibility';
import type {MerchantPatterns} from '../../../../shared/merchant-patterns';
import {analysisPeriodLabel} from '../../../../shared/spending-comparison';
import {validDateRange} from '../../../../src/domain/reporting';
import {useRouteRefresh} from '../../components/ui/RouteRefresh';
import {AnalysisContext} from './AnalysisContext';
import {useAccessibilityReturnFocus} from '../finance/accessibilityFocus';
import React,{useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Alert,Switch,TextInput,View} from 'react-native';
import {DateField} from '../../components/ui/DatePicker';
import {AnalysisSettingsView,type AnalysisConfiguration,type AnalysisPreferences,type AnalysisSettings,type Provider} from './AnalysisSettingsView';
import {AnalysisResult,SpendingChanges} from './AnalysisReport';
import {Action,Copy,DetailModal} from '../finance/FinanceViews';
import NativeAnalysis from '../../native/specs/NativeAnalysis';
import {palette} from '../../components/ui/palette';
import {MerchantAlignment} from './MerchantAlignment';
const endpoints={openai:'https://api.openai.com/v1/chat/completions',anthropic:'https://api.anthropic.com/v1/messages',deepseek:'https://api.deepseek.com/chat/completions'};
const scopeLabels={ledger:'Full ledger',budget:'Budget'} as const;
const alternateScope={ledger:'budget',budget:'ledger'} as const;
function monthEnd(month:string) {
  return new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).toISOString().slice(0,10);
}
export type SpendingAnalysisScope={from:string;to:string;widerScope?:boolean};
export type CategoryEvidence={from:string;to:string;category:string};
type ContextProps={ask?:(config:AnalysisConfiguration|undefined,detailsAllowed:boolean)=>React.ReactNode;scoped?:boolean;scope?:SpendingAnalysisScope;onCategoryActivity?:(evidence:CategoryEvidence)=>void};

function validAnalysisPeriod({from,to}:SpendingAnalysisScope) {
  return validDateRange(from,to) && Date.parse(to)-Date.parse(from)<=366*86400000;
}
type AnalysisCall = <T>(action:string,body:unknown)=>Promise<T>;
type AnalysisScope={provider:Provider;from:string;to:string;detail:boolean;mode:'budget'|'ledger'};
type Selection=AnalysisScope & {comparePreviousMonth:boolean;usePreferredCurrency:boolean;merchantPatterns:MerchantPatterns};
type Preview=AnalysisScope & AnalysisReportData & {configurationRevision:string;budgetRevision?:number};

type EvidenceProps={dark:boolean;call:AnalysisCall;configuration:AnalysisConfiguration;period:SpendingAnalysisScope;onCategory?:(category:string)=>void};
function SpendingPreview({dark,call,configuration,period,onCategory}:EvidenceProps) {
  const {t}=useMobileLanguage();
  const [preview,setPreview]=useState<Preview|null>(null);
  const {from,to}=period;
  const {provider,revision}=configuration;
  useEffect(()=>{
    let active=true;
    const selection={provider,from,to,mode:'ledger' as const,detail:false,comparePreviousMonth:true,usePreferredCurrency:true};
    void call<Preview>('preview',selection).then(value=>{
      if(!active||value.configurationRevision!==revision)return;
      if(matchesAnalysisScope(value,selection))setPreview(value);
    }).catch(()=>{}); // An explicit Run can retry if this read fails.
    return ()=>{active=false;};
  },[call,provider,revision,from,to]);
  if(preview&&!preview.comparison)return <Copy dark={dark} muted>{t("No previous-month comparison for these dates.")}</Copy>;
  return <SpendingChanges dark={dark} preview={preview} onCategory={onCategory}/>;
}

function confirmProviderSharing(provider:Provider, {t:translateUi,language}:ReturnType<typeof useMobileLanguage>) {
  return new Promise<boolean>(resolve=>Alert.alert(translateUi('Allow AI analysis?'),providerSharingNotice(provider,language),[
    {text:translateUi('Cancel'),style:'cancel',onPress:()=>resolve(false)},
    {text:translateUi('Allow'),onPress:()=>resolve(true)},
  ],{cancelable:true,onDismiss:()=>resolve(false)}));
}

function AnalysisError({dark,message}:{dark:boolean;message:string}) {
  const {t:translateUi}=useMobileLanguage();
  return message?<View accessibilityRole="alert"><Copy dark={dark} error>{systemMessage(translateUi,message)}</Copy></View>:null;
}

function matchesAnalysisScope(preview:Preview,selection:AnalysisScope & {merchantPatterns?:MerchantPatterns}) {
  return (['provider','from','to','detail','mode','merchantPatterns'] as const).every(key=>preview[key]===selection[key]);
}

function providerRunBody(request:Preview,configuration:AnalysisConfiguration,selection:Selection) {
  const {provider,from,to,detail,mode,configurationRevision,comparison,reportingCurrency,merchantPatterns}=request;
  if(configurationRevision!==configuration.revision) throw new Error('Provider settings changed. Reopen analysis and try again.');
  if(!matchesAnalysisScope(request,selection)) throw new Error('Analysis scope changed. Review the dates and sharing options.');
  requireBudgetPreview(mode,request);
  return {
    provider,from,to,detail,mode,configurationRevision,budgetRevision:request.budgetRevision,comparePreviousMonth:Boolean(comparison),
    usePreferredCurrency:true,reportingCurrency,merchantPatterns,confirmed:true,consentMode:'provider',
  };
}

function useAnalysisRequest(call:AnalysisCall,scrollToTop:()=>void,authorize:(configuration:AnalysisConfiguration,current:()=>boolean)=>Promise<boolean>) {
  const requestVersion=useRef(0);
  const [result,setResult]=useState<(Preview & AnalysisRun)|null>(null);
  const cancel=useCallback(()=>{requestVersion.current++;},[]);
  const reset=useCallback(()=>{
    cancel();
    setResult(null);
  },[cancel]);
  useEffect(()=>()=>{requestVersion.current++;},[]);
  async function run(selection:Selection,configuration:AnalysisConfiguration) {
    const version=++requestVersion.current;
    const current=()=>version===requestVersion.current;
    try {
      const authorized=configuration.sharingConfirmed||await authorize(configuration,current);
      if(!authorized||!current()) return;
      const request=await call<Preview>('preview',selection);
      if(!current()) return;
      const analysis=await call<AnalysisRun>('run',providerRunBody(request,configuration,selection));
      if(!current()) return;
      setResult({...request,...analysis});
      scrollToTop();
    } catch(error) {
      if(current()) throw error;
    }
  }
  return {result,reset,run,cancel};
}

function MerchantSharing({dark,enabled,onChange}:{dark:boolean;enabled:boolean;onChange:(value:boolean)=>void}) {
  const {t:translateUi}=useMobileLanguage();

  return <View style={{flexDirection:'row',alignItems:'center',gap:12,minHeight:48}}>
    <View style={{flex:1}}><Copy dark={dark}>{translateUi("Share merchant summaries with AI")}</Copy><Copy dark={dark}>{translateUi("Names, totals and payment counts for this request.")}</Copy></View>
    <Switch accessibilityLabel={translateUi("Share merchant summaries with AI")} accessibilityHint={translateUi("Shares names, totals and payment counts for this request")} value={enabled} onValueChange={onChange}/>
  </View>;
}

type ChatMessage={role:'user'|'assistant';content:string};
function conversation({analysis,history,question}:{analysis:string;history:ChatMessage[];question:string}):ChatMessage[]{
  const messages:ChatMessage[]=[{role:'user',content:question}];
  // Reserve room for the selection and headers inside the native 16 KiB request cap.
  const context:ChatMessage[]=[{role:'assistant',content:analysis},...history];
  for(const item of context.slice(-6).reverse()){
    const turn={role:item.role,content:item.content.slice(0,1200)};
    if(encodeURIComponent(JSON.stringify([turn,...messages])).replace(/%../g,'x').length>14500)break;
    messages.unshift(turn);
  }
  return messages;
}
async function askAnalysisChat({call,request,messages,message,emptyReply}:{call:AnalysisCall;request:Preview & AnalysisRun;messages:ChatMessage[];message:string;emptyReply:string}) {
  requireBudgetPreview(request.mode,request);
  const reply=await call<{analysis:string}>('chat',{
    provider:request.provider,from:request.from,to:request.to,detail:request.detail,mode:request.mode,
    comparePreviousMonth:Boolean(request.comparison),usePreferredCurrency:true,reportingCurrency:request.reportingCurrency,
    merchantPatterns:request.merchantPatterns,budgetRevision:request.budgetRevision,configurationRevision:request.configurationRevision,confirmed:true,consentMode:'provider',
    messages:conversation({analysis:request.analysis,history:messages,question:message}),
  });
  if(!reply?.analysis)throw new Error(emptyReply);
  return reply.analysis;
}
async function runAnalysisChat({call,request,history,message,emptyReply,fallbackReply,isMounted,onAnswer,onFailure,onSettled}:{call:AnalysisCall;request:Preview & AnalysisRun;history:ChatMessage[];message:string;emptyReply:string;fallbackReply:string;isMounted:()=>boolean;onAnswer:(answer:string)=>void;onFailure:(message:string)=>void;onSettled:()=>void}) {
  try {
    const answer=await askAnalysisChat({call,request,messages:history,message,emptyReply});
    if(!isMounted())return;
    onAnswer(answer);
  } catch(error) {
    if(!isMounted())return;
    onFailure(error instanceof Error?error.message:fallbackReply);
  } finally {if(isMounted())onSettled();}
}
function AnalysisChat({dark,call,request,onError}:{dark:boolean;call:AnalysisCall;request:Preview & AnalysisRun;onError(message:string):void}) {
  const {t:translateUi}=useMobileLanguage();
  const [draft,setDraft]=useState('');
  const [messages,setMessages]=useState<ChatMessage[]>([]);
  const [busy,setBusy]=useState(false);
  const mountedRef=useRef(true);
  useEffect(()=>{mountedRef.current=true;return ()=>{mountedRef.current=false;};},[]);
  const send=async()=>{
    const message=draft.trim();
    if(!message||busy)return;
    const history=messages;
    setDraft('');
    setBusy(true);
    onError('');
    await runAnalysisChat({call,request,history,message,emptyReply:translateUi('The AI reply was empty.'),fallbackReply:translateUi('The conversation could not be completed.'),isMounted:()=>mountedRef.current,onAnswer:answer=>{
      const nextMessages:ChatMessage[]=[...history,{role:'user',content:message},{role:'assistant',content:answer}];
      setMessages(nextMessages.slice(-12));
      onError('');
    },onFailure:errorMessage=>{
      setDraft(message);
      onError(errorMessage);
    },onSettled:()=>setBusy(false)});
  };
  return <View style={{gap:10}} accessibilityLabel={translateUi('Ask about this spending')}>
    <Copy dark={dark} heading>{translateUi('Ask about this spending')}</Copy>
    <Copy dark={dark}>{translateUi('Ask a follow-up about the period, categories or merchants. Each question is sent only when you tap Ask.')}</Copy>
    {messages.map((item,index)=><View key={`${item.role}-${index}`} accessibilityLabel={`${item.role==='user'?translateUi('You: '):translateUi('AI: ')}${item.content}`}><Copy dark={dark}>{item.role==='user'?translateUi('You: '):translateUi('AI: ')}{item.content}</Copy></View>)}
    <TextInput accessibilityLabel={translateUi('Question about this spending')} value={draft} maxLength={2000} editable={!busy} multiline onChangeText={setDraft} placeholder={translateUi('Ask a question')} placeholderTextColor={palette(dark).muted} style={{minHeight:48,borderWidth:1,borderRadius:8,padding:10,borderColor:palette(dark).inputBorder,color:palette(dark).text,fontFamily:'DMSans',fontSize:16}}/>
    <Action dark={dark} label={busy?translateUi('Asking…'):translateUi('Ask')} variant="primary" disabled={busy||!draft.trim()} onPress={()=>void send()}/>
  </View>;
}

type SettingsRefs={
  setSettings:(value:AnalysisSettings|null|undefined)=>void;
  setDetail:(value:boolean)=>void;
  setShareMerchants:(value:boolean)=>void;
  preferencesRef:{current:AnalysisPreferences|null};
  detailRef:{current:boolean};
  merchantSharingRef:{current:boolean};
};

function applyLoadedSettings(value:AnalysisSettings,target:SettingsRefs){
  target.setSettings(value);
  target.preferencesRef.current=value.preferences??null;
  if(!value.preferences)return;
  const detailAllowed=value.preferences.transactionDetails&&value.detailedTransactions;
  target.detailRef.current=detailAllowed;
  target.merchantSharingRef.current=value.preferences.merchantSummary;
  target.setDetail(detailAllowed);
  target.setShareMerchants(value.preferences.merchantSummary);
}

function resolveProvider({selected,settings}:{selected:Provider|null;settings:AnalysisSettings|null}):Provider{
  return selected
    ??settings?.configurations.find(item=>item.provider==='openai')?.provider
    ??settings?.configurations[0]?.provider
    ??'openai';
}

function isVerifiedResult({result,configuration,settings}:{result:(Preview & AnalysisRun)|null;configuration?:AnalysisConfiguration;settings:AnalysisSettings|null}){
  return Boolean(result && configuration?.sharingConfirmed && configuration.revision===result.configurationRevision &&
    configuration.provider===result.provider && (!result.detail || settings?.detailedTransactions));
}

function VerifiedAnalysisView({dark,result,categoryLink,error,call,onError,onReset,scrollToTop}:{dark:boolean;result:Preview & AnalysisRun;categoryLink?:(category:string)=>void;error:string;call:AnalysisCall;onError:(message:string)=>void;onReset:()=>void;scrollToTop:()=>void}){
  const {t:translateUi}=useMobileLanguage();
  return <View style={{gap:20}}>
    <SpendingChanges dark={dark} preview={result} onCategory={categoryLink}/>
    <AnalysisContext dark={dark} preview={result}/>
    <AnalysisResult dark={dark} answer={result.analysis}/>
    <AnalysisError dark={dark} message={error}/>
    <AnalysisChat dark={dark} call={call} request={result} onError={onError}/>
    <Action dark={dark} label={translateUi("New analysis")} variant="primary" onPress={()=>{onReset();onError('');scrollToTop();}}/>
  </View>;
}

function PeriodPreview({dark,call,configuration,period,onCategory}:Omit<EvidenceProps,'configuration'>&{configuration?:AnalysisConfiguration}){
  if(!configuration)return null;
  const key=JSON.stringify([configuration.provider,configuration.revision,period.from,period.to]);
  return <SpendingPreview key={key} dark={dark} call={call} configuration={configuration} period={period} onCategory={onCategory}/>;
}

function AnalysisSummary({dark,scope,valid,selection,configuration,call,categoryLink}:{dark:boolean;scope?:SpendingAnalysisScope;valid:boolean;selection:Selection;configuration?:AnalysisConfiguration;call:AnalysisCall;categoryLink?:(category:string)=>void}){
  const localeState=useMobileLanguage(),{t:translateUi}=localeState;
  const {from,to,detail,mode}=selection;
  return <>
    <Copy dark={dark}>{translateUi("Compare confirmed spending with the previous month and get a short AI explanation. Your provider may charge for requests.")}</Copy>
    {scope?.widerScope&&<Copy dark={dark}>{translateUi("Analysis includes confirmed activity across all categories and source currencies.")}</Copy>}
    {valid?<Copy dark={dark}>{analysisPeriodLabel(from,to,localeState.language)}</Copy>
      :<Copy dark={dark} error>{translateUi("Choose a valid period of up to one year.")}</Copy>}
    {configuration&&<Copy dark={dark}>{translateUi("Provider:")} {configuration.provider} · {configuration.model} · {translateUi(detail?"Transaction details":"Transaction summaries")}</Copy>}
    {scope&&valid&&mode==='ledger'&&<PeriodPreview dark={dark} call={call} configuration={configuration}
      period={{from,to}} onCategory={categoryLink}/>}
  </>;
}

function AnalysisControls({dark,configuration,call,mode,setMode,from,setFrom,to,setTo,detail,detailedTransactions,shareMerchants,updatePreferences,reset}:{dark:boolean;configuration:AnalysisConfiguration;call:AnalysisCall;mode:'budget'|'ledger';setMode:(mode:'budget'|'ledger')=>void;from:string;setFrom:(value:string)=>void;to:string;setTo:(value:string)=>void;detail:boolean;detailedTransactions?:boolean;shareMerchants:boolean;updatePreferences:(next:Partial<AnalysisPreferences>)=>void;reset:()=>void}){
  const localeState=useMobileLanguage(),{t:translateUi}=localeState;
  return <>
    <MerchantAlignment dark={dark} configuration={configuration} call={call} onChanged={reset}/>
    <Copy dark={dark}>{translateUi("Analysis:")} {translateUi(scopeLabels[mode])}</Copy>
    <Action dark={dark} label={translateUi("Switch to ")+translateUi(scopeLabels[alternateScope[mode]]).toLocaleLowerCase(localeState.language)} onPress={()=>{setMode(alternateScope[mode]);reset();}}/>
    <DateField dark={dark} label={translateUi("From (YYYY-MM-DD)")} title={translateUi("Choose analysis start date")} value={from} onChange={value=>{setFrom(value);reset();}}/>
    <DateField dark={dark} label={translateUi("To (YYYY-MM-DD)")} title={translateUi("Choose analysis end date")} value={to} onChange={value=>{setTo(value);reset();}}/>
    <View style={{flexDirection:'row',alignItems:'center',gap:12}}>
      <View style={{flex:1}}><Copy dark={dark}>{translateUi("Include transaction details")}</Copy></View>
      <Switch accessibilityLabel={translateUi("Include transaction details")} value={detail} disabled={!detailedTransactions} onValueChange={value=>updatePreferences({transactionDetails:value})}/>
    </View>
    <MerchantSharing dark={dark} enabled={shareMerchants} onChange={value=>updatePreferences({merchantSummary:value})}/>
  </>;
}

function ProviderSettingsAction({dark,scoped,needsProvider,busy,rememberSettings,onOpen}:{dark:boolean;scoped?:boolean;needsProvider:boolean;busy:boolean;rememberSettings:ReturnType<typeof useAccessibilityReturnFocus>['remember'];onOpen:()=>void}){
  const {t:translateUi}=useMobileLanguage();
  const variant=scoped?'disclosure':needsProvider?'primary':undefined;
  return <Action dark={dark}
    label={needsProvider?translateUi("Set up an AI provider"):translateUi("Show provider and privacy settings")}
    text={needsProvider?translateUi("Set up an AI provider"):translateUi("Provider and privacy settings")}
    variant={variant} onActivate={rememberSettings} disabled={busy} onPress={onOpen}/>;
}

function AnalysisProgress({dark,busy,expanded}:{dark:boolean;busy:boolean;expanded:boolean}){
  const {t}=useMobileLanguage();
  if(!busy||expanded)return null;
  return <View accessibilityLiveRegion="polite"><Copy dark={dark}>{t("Preparing analysis…")}</Copy></View>;
}

function resolveCategoryLink(mode:'budget'|'ledger',onCategoryActivity:ContextProps['onCategoryActivity'],from:string,to:string){
  if(mode!=='ledger'||!onCategoryActivity)return undefined;
  return (category:string)=>onCategoryActivity({category,from,to});
}

function ProviderSettingsModal({dark,expanded,busy,error,settings,provider,endpoint,model,credential,onClose,onProvider,onModel,onCredential,onSave,onRemove,onSharing}:{dark:boolean;expanded:boolean;busy:boolean;error:string;settings:AnalysisSettings|null;provider:Provider;endpoint:string;model:string;credential:string;onClose:()=>void;onProvider:(next:Provider)=>void;onModel:(value:string)=>void;onCredential:(value:string)=>void;onSave:()=>void;onRemove:(selected:Provider)=>void;onSharing:(enabled:boolean)=>void}){
  const {t:translateUi}=useMobileLanguage();
  if(!expanded)return null;
  return <DetailModal dark={dark} title={translateUi("Provider and privacy settings")} onClose={onClose} dismissOutside compactClose closeLabel="Close provider and privacy settings">
    <AnalysisError dark={dark} message={error}/>
    <AnalysisSettingsView expanded={expanded} dark={dark} settings={settings} provider={provider} endpoint={endpoint} model={model} credential={credential} busy={busy}
      onProvider={onProvider} onModel={onModel} onCredential={onCredential} onSave={onSave} onRemove={onRemove} onSharing={onSharing}/>
  </DetailModal>;
}

function AnalysisSetupHeader({dark,resolved,ask,scoped,scope,valid,selection,configuration,detailedTransactions,call,categoryLink}:{dark:boolean;resolved:AnalysisSettings|null|undefined;ask:ContextProps['ask'];scoped?:boolean;scope:ContextProps['scope'];valid:boolean;selection:Selection;configuration?:AnalysisConfiguration;detailedTransactions?:boolean;call:AnalysisCall;categoryLink?:(category:string)=>void}){
  const {t:translateUi}=useMobileLanguage();
  return <>
    {resolved===undefined?<Copy dark={dark}>{translateUi('Loading analysis…')}</Copy>:ask?.(configuration,Boolean(detailedTransactions))}
    {!scoped&&<AnalysisSummary dark={dark} scope={scope} valid={valid} selection={selection} configuration={configuration} call={call} categoryLink={categoryLink}/>}
  </>;
}

function RunAnalysisAction({dark,show,busy,valid,onPress}:{dark:boolean;show:boolean;busy:boolean;valid:boolean;onPress:()=>void}){
  const {t:translateUi}=useMobileLanguage();
  if(!show)return null;
  return <Action dark={dark} label={translateUi("Run analysis")} variant="primary" disabled={busy||!valid} onPress={()=>valid&&onPress()}/>;
}

function AnalysisSetupBody({dark,resolved,ask,scoped,scope,valid,selection,configuration,settings,needsProvider,busy,error,expanded,rememberSettings,call,categoryLink,mode,setMode,from,setFrom,to,setTo,detail,shareMerchants,updatePreferences,reset,onRun,onOpenSettings,settingsModal}:{dark:boolean;resolved:AnalysisSettings|null|undefined;ask:ContextProps['ask'];scoped?:boolean;scope:ContextProps['scope'];valid:boolean;selection:Selection;configuration?:AnalysisConfiguration;settings:AnalysisSettings|null;needsProvider:boolean;busy:boolean;error:string;expanded:boolean;rememberSettings:ReturnType<typeof useAccessibilityReturnFocus>['remember'];call:AnalysisCall;categoryLink?:(category:string)=>void;mode:'budget'|'ledger';setMode:(mode:'budget'|'ledger')=>void;from:string;setFrom:(value:string)=>void;to:string;setTo:(value:string)=>void;detail:boolean;shareMerchants:boolean;updatePreferences:(next:Partial<AnalysisPreferences>)=>void;reset:()=>void;onRun:(configuration:AnalysisConfiguration)=>void;onOpenSettings:()=>void;settingsModal:React.ReactNode}){
  const showOptions=!scoped&&Boolean(configuration);
  return <View style={{gap:12,marginTop:20}}>
    <AnalysisSetupHeader dark={dark} resolved={resolved} ask={ask} scoped={scoped} scope={scope} valid={valid} selection={selection}
      configuration={configuration} detailedTransactions={settings?.detailedTransactions} call={call} categoryLink={categoryLink}/>
    <AnalysisError dark={dark} message={error}/>
    <RunAnalysisAction dark={dark} show={showOptions} busy={busy} valid={valid} onPress={()=>configuration&&onRun(configuration)}/>
    <ProviderSettingsAction dark={dark} scoped={scoped} needsProvider={needsProvider} busy={busy} rememberSettings={rememberSettings} onOpen={onOpenSettings}/>
    {settingsModal}
    {showOptions&&configuration&&<AnalysisControls dark={dark} configuration={configuration} call={call} mode={mode} setMode={setMode}
      from={from} setFrom={setFrom} to={to} setTo={setTo} detail={detail} detailedTransactions={settings?.detailedTransactions}
      shareMerchants={shareMerchants} updatePreferences={updatePreferences} reset={reset}/>}
    <AnalysisProgress dark={dark} busy={busy} expanded={expanded}/>
  </View>;
}

async function runLockedAction({pending,setBusy,setError,work,fallback}:{pending:{current:boolean};setBusy:(busy:boolean)=>void;setError:(message:string)=>void;work:()=>Promise<void>;fallback:string}){
  if(pending.current) return;
  pending.current=true;
  setBusy(true);
  setError('');
  try {await work();}
  catch(error) {setError(error instanceof Error ? error.message : fallback);}
  finally {pending.current=false;setBusy(false);}
}

function isRefreshCurrent(generation:number,settingsRead:{current:number},preferenceIntentAtStart:number|undefined,preferenceIntentRef:{current:number}){
  return generation===settingsRead.current&&(preferenceIntentAtStart===undefined||preferenceIntentAtStart===preferenceIntentRef.current);
}

async function waitForPreferenceWrites({preferenceIntentAtStart,retainEditor,generation,settingsRead,preferenceWriteRef,setSettings}:{preferenceIntentAtStart?:number;retainEditor:boolean;generation:number;settingsRead:{current:number};preferenceWriteRef:{current:Promise<void>};setSettings:React.Dispatch<React.SetStateAction<AnalysisSettings|null|undefined>>}){
  if(preferenceIntentAtStart!==undefined)return true;
  if(!retainEditor)setSettings(undefined);
  await preferenceWriteRef.current;
  return generation===settingsRead.current;
}

function useAnalysisRefresh({call,reset,translateUi,setSettings,setDetail,setShareMerchants,setError,preferencesRef,detailRef,merchantSharingRef,preferenceWriteRef,preferenceIntentRef}:{call:AnalysisCall;reset:()=>void;translateUi:ReturnType<typeof useMobileLanguage>['t'];setSettings:React.Dispatch<React.SetStateAction<AnalysisSettings|null|undefined>>;setDetail:(value:boolean)=>void;setShareMerchants:(value:boolean)=>void;setError:(message:string)=>void;preferencesRef:{current:AnalysisPreferences|null};detailRef:{current:boolean};merchantSharingRef:{current:boolean};preferenceWriteRef:{current:Promise<void>};preferenceIntentRef:{current:number}}){
  const settingsRead=useRef(0);
  const refresh=useCallback(async({preferenceIntentAtStart,retainEditor=false}:{preferenceIntentAtStart?:number;retainEditor?:boolean}={})=>{
    const generation=++settingsRead.current;
    const ready=await waitForPreferenceWrites({preferenceIntentAtStart,retainEditor,generation,settingsRead,preferenceWriteRef,setSettings});
    if(!ready)return;
    try {
      const value=await call<AnalysisSettings>('settings',{});
      if(!isRefreshCurrent(generation,settingsRead,preferenceIntentAtStart,preferenceIntentRef))return;
      applyLoadedSettings(value,{setSettings,setDetail,setShareMerchants,preferencesRef,detailRef,merchantSharingRef});
      setError('');
    } catch(error) {
      if(!isRefreshCurrent(generation,settingsRead,preferenceIntentAtStart,preferenceIntentRef))return;
      reset();
      setSettings(null);
      setError(translateUi('Analysis settings are unavailable.'));
      throw error;
    }
  },[call,detailRef,merchantSharingRef,preferenceIntentRef,preferenceWriteRef,preferencesRef,reset,setDetail,setError,setSettings,setShareMerchants,translateUi]);
  return {settingsRead,refresh};
}

function initialPeriod(scope:SpendingAnalysisScope|undefined,month:string,through:string){
  return {start:scope?.from??month+'-01',end:scope?.to??through};
}

function findConfiguration(settings:AnalysisSettings|null,provider:Provider){
  return settings?.configurations.find(item=>item.provider===provider);
}

function updateAuthorizedConfiguration(settings:AnalysisSettings|null,provider:Provider,revision:string){
  return settings&&{
    ...settings,configurations:settings.configurations.map(item=>item.provider===provider&&item.revision===revision?{...item,sharingConfirmed:true}:item),
  };
}

async function saveProviderConfiguration({configuration,provider,endpoint,model,credential,localeState,call,pending,setCredential,reset,refresh}:{configuration?:AnalysisConfiguration;provider:Provider;endpoint:string;model:string;credential:string;localeState:ReturnType<typeof useMobileLanguage>;call:AnalysisCall;pending:{current:boolean};setCredential:React.Dispatch<React.SetStateAction<string>>;reset:()=>void;refresh:()=>Promise<void>}){
  const needsConsent=!configuration?.sharingConfirmed;
  if(needsConsent) {
    if(!await confirmProviderSharing(provider,localeState)) return;
    if(!pending.current) return;
  }
  await call('configuration',{provider,endpoint,model,credential,...(needsConsent?{sharingConfirmed:true}:{})});
  setCredential(current=>current===credential?'':current);
  reset();
  await refresh();
}

async function authorizeProviderSharing({item,current,localeState,call,setSettings}:{item:AnalysisConfiguration;current:()=>boolean;localeState:ReturnType<typeof useMobileLanguage>;call:AnalysisCall;setSettings:React.Dispatch<React.SetStateAction<AnalysisSettings|null|undefined>>}){
  if(!await confirmProviderSharing(item.provider,localeState) || !current()) return false;
  await call('consent',{provider:item.provider,configurationRevision:item.revision});
  if(!current())return false;
  setSettings(settings=>updateAuthorizedConfiguration(settings??null,item.provider,item.revision));
  return true;
}

function useAnalysisPreferences({call,refresh,reset,translateUi,setSettings,setDetail,setShareMerchants,setError,preferencesRef,detailRef,merchantSharingRef,preferenceWriteRef,preferenceIntentRef}:{call:AnalysisCall;refresh:(opts:{preferenceIntentAtStart?:number})=>Promise<void>;reset:()=>void;translateUi:ReturnType<typeof useMobileLanguage>['t'];setSettings:React.Dispatch<React.SetStateAction<AnalysisSettings|null|undefined>>;setDetail:(value:boolean)=>void;setShareMerchants:(value:boolean)=>void;setError:(message:string)=>void;preferencesRef:{current:AnalysisPreferences|null};detailRef:{current:boolean};merchantSharingRef:{current:boolean};preferenceWriteRef:{current:Promise<void>};preferenceIntentRef:{current:number}}){
  const persist=useCallback(async(intent:number)=>{
    const saved=preferencesRef.current;
    if(!saved)return;
    const value=await call<AnalysisPreferences>('preferences',{
      merchantSummary:merchantSharingRef.current,
      transactionDetails:detailRef.current,
      expectedRevision:saved.revision,
    });
    preferencesRef.current=value;
    setSettings(current=>current?{...current,preferences:value}:current);
    if(intent===preferenceIntentRef.current)setError('');
  },[call,detailRef,merchantSharingRef,preferenceIntentRef,preferencesRef,setError,setSettings]);
  const recover=useCallback(async(intent:number)=>{
    if(intent!==preferenceIntentRef.current)return;
    const message=translateUi('Analysis preferences could not be saved.');
    try {await refresh({preferenceIntentAtStart:intent});} catch {}
    if(intent===preferenceIntentRef.current)setError(message);
  },[preferenceIntentRef,refresh,setError,translateUi]);
  return ({transactionDetails:detailValue=detailRef.current,merchantSummary:merchantSummaryValue=merchantSharingRef.current}:Partial<AnalysisPreferences>)=>{
    const intent=++preferenceIntentRef.current;
    detailRef.current=detailValue;
    merchantSharingRef.current=merchantSummaryValue;
    setDetail(detailValue);
    setShareMerchants(merchantSummaryValue);
    setError('');
    reset();
    if(!preferencesRef.current)return;
    preferenceWriteRef.current=preferenceWriteRef.current.catch(()=>undefined)
      .then(()=>persist(intent)).catch(()=>recover(intent));
  };
}

function resolveRouteRefresh({active,busy,expanded,refresh}:{active:boolean;busy:boolean;expanded:boolean;refresh:(opts?:{retainEditor?:boolean})=>Promise<void>}){
  if(!active)return undefined;
  if(busy)return undefined;
  if(expanded)return undefined;
  return ()=>refresh({retainEditor:true});
}

function useAnalysisLifecycle({active,busy,expanded,cancel,refresh,settingsRead,setSettings,pending}:{active:boolean;busy:boolean;expanded:boolean;cancel:()=>void;refresh:(opts?:{retainEditor?:boolean})=>Promise<void>;settingsRead:{current:number};setSettings:React.Dispatch<React.SetStateAction<AnalysisSettings|null|undefined>>;pending:{current:boolean}}){
  useLayoutEffect(()=>{
    if(active)void refresh().catch(()=>{});
    return ()=>{
      settingsRead.current++;
      cancel();
      setSettings(undefined);
    };
  },[active,cancel,refresh,setSettings,settingsRead]);
  useRouteRefresh(resolveRouteRefresh({active,busy,expanded,refresh}));
  useEffect(()=>()=>{pending.current=false;},[pending]);
}

function useVerifiedReset(settings:AnalysisSettings|null,result:(Preview & AnalysisRun)|null,verifiedResult:boolean,reset:()=>void){
  useLayoutEffect(()=>{
    if(!settings)return;
    if(!result)return;
    if(!verifiedResult)reset();
  },[settings,result,verifiedResult,reset]);
}

function removeProvider(call:AnalysisCall,selected:Provider,reset:()=>void,refresh:()=>Promise<void>){
  return async()=>{await call('remove',{provider:selected});reset();await refresh();};
}

function toggleProviderSharing({call,enabled,setDetail,reset,refresh}:{call:AnalysisCall;enabled:boolean;setDetail:(value:boolean)=>void;reset:()=>void;refresh:()=>Promise<void>}){
  return async()=>{await call('sharing',{enabled});setDetail(false);reset();await refresh();};
}

export function AnalysisContent({dark,ask,scoped,month,through=monthEnd(month),scope,onCategoryActivity,active=true,scrollToTop=()=>{},execute=NativeAnalysis.execute}:ContextProps & {dark:boolean;active?:boolean;month:string;through?:string;scrollToTop?():void;execute?:(action:string,body:string)=>Promise<string>}) {
  const localeState=useMobileLanguage(), {t:translateUi}=localeState;
  const [resolved,setSettings]=useState<AnalysisSettings|null>(),[selectedProvider,setProvider]=useState<Provider|null>(null),[model,setModel]=useState(''),[credential,setCredential]=useState('');
  const settings=resolved??null;
  const {start,end}=initialPeriod(scope,month,through);
  const [from,setFrom]=useState(start),[to,setTo]=useState(end);
  const [shareMerchants,setShareMerchants]=useState(false);
  const [detail,setDetail]=useState(false),[mode,setMode]=useState<'budget'|'ledger'>('ledger'),[error,setError]=useState(''),[busy,setBusy]=useState(false),[expanded,setExpanded]=useState(false);
  const detailRef=useRef(false),merchantSharingRef=useRef(false);
  const preferencesRef=useRef<AnalysisPreferences|null>(null),preferenceWriteRef=useRef(Promise.resolve()),preferenceIntentRef=useRef(0);
  const pending=useRef(false);
  const {remember:rememberSettings}=useAccessibilityReturnFocus(expanded);
  const call=useCallback(async<T=unknown,>(action:string,body:unknown={}):Promise<T>=>JSON.parse(await execute(action,JSON.stringify(body))) as T,[execute]);
  const authorize=(item:AnalysisConfiguration,current:()=>boolean)=>authorizeProviderSharing({item,current,localeState,call,setSettings});
  const {result,reset,run,cancel}=useAnalysisRequest(call,scrollToTop,authorize);
  useEffect(()=>{setFrom(start);setTo(end);reset();},[start,end,reset]);
  const {settingsRead,refresh}=useAnalysisRefresh({call,reset,translateUi,setSettings,setDetail,setShareMerchants,setError,preferencesRef,detailRef,merchantSharingRef,preferenceWriteRef,preferenceIntentRef});
  useAnalysisLifecycle({active,busy,expanded,cancel,refresh,settingsRead,setSettings,pending});
  const action=(work:()=>Promise<void>)=>runLockedAction({pending,setBusy,setError,work,fallback:translateUi("The request could not be completed. Check the settings and try again.")});
  const updateAnalysisPreferences=useAnalysisPreferences({call,refresh,reset,translateUi,setSettings,setDetail,setShareMerchants,setError,preferencesRef,detailRef,merchantSharingRef,preferenceWriteRef,preferenceIntentRef});
  const provider=resolveProvider({selected:selectedProvider,settings});
  const endpoint=endpoints[provider];
  const configuration=findConfiguration(settings,provider);
  const needsProvider=settings!==null&&!configuration;
  const selectProvider=(next:Provider)=>{setProvider(next);setModel('');setCredential('');reset();};
  const save=()=>void action(()=>saveProviderConfiguration({configuration,provider,endpoint,model,credential,localeState,call,pending,setCredential,reset,refresh}));
  const merchantPatterns:MerchantPatterns=shareMerchants?'share':'local';
  const selection={provider,from,to,detail,mode,comparePreviousMonth:true,usePreferredCurrency:true,merchantPatterns};
  const valid=validAnalysisPeriod(selection);
  const categoryLink=resolveCategoryLink(mode,onCategoryActivity,from,to);
  const verifiedResult=isVerifiedResult({result,configuration,settings});
  useVerifiedReset(settings,result,verifiedResult,reset);
  if(verifiedResult&&result) return <VerifiedAnalysisView dark={dark} result={result} categoryLink={categoryLink} error={error} call={call} onError={setError} onReset={reset} scrollToTop={scrollToTop}/>;
  const settingsModal=<ProviderSettingsModal dark={dark} expanded={expanded} busy={busy} error={error} settings={settings} provider={provider} endpoint={endpoint} model={model} credential={credential}
    onClose={()=>setExpanded(busy)} onProvider={selectProvider} onModel={setModel} onCredential={setCredential} onSave={save}
    onRemove={selected=>void action(removeProvider(call,selected,reset,refresh))}
    onSharing={enabled=>void action(toggleProviderSharing({call,enabled,setDetail,reset,refresh}))}/>;
  return <AnalysisSetupBody dark={dark} resolved={resolved} ask={ask} scoped={scoped} scope={scope} valid={valid} selection={selection}
    configuration={configuration} settings={settings} needsProvider={needsProvider} busy={busy} error={error} expanded={expanded}
    rememberSettings={rememberSettings} call={call} categoryLink={categoryLink} mode={mode} setMode={setMode} from={from} setFrom={setFrom}
    to={to} setTo={setTo} detail={detail} shareMerchants={shareMerchants} updatePreferences={updateAnalysisPreferences} reset={reset}
    onRun={config=>void action(()=>run(selection,config))} onOpenSettings={()=>setExpanded(true)} settingsModal={settingsModal}/>;
}
