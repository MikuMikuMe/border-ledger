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

function validAnalysisPeriod(from:string,to:string) {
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

function providerRunBody(request:Preview,revision:string,selection:Selection) {
  const {provider,from,to,detail,mode,configurationRevision,comparison,reportingCurrency,merchantPatterns}=request;
  if(configurationRevision!==revision) throw new Error('Provider settings changed. Reopen analysis and try again.');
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
      const analysis=await call<AnalysisRun>('run',providerRunBody(request,configuration.revision,selection));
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
function conversation(analysis:string,history:ChatMessage[],question:string):ChatMessage[]{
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
    messages:conversation(request.analysis,messages,message),
  });
  if(!reply?.analysis)throw new Error(emptyReply);
  return reply.analysis;
}
function AnalysisChat({dark,call,request,onError}:{dark:boolean;call:AnalysisCall;request:Preview & AnalysisRun;onError(message:string):void}) {
  const {t:translateUi}=useMobileLanguage();
  const [draft,setDraft]=useState('');
  const [messages,setMessages]=useState<ChatMessage[]>([]);
  const [busy,setBusy]=useState(false);
  const send=async()=>{
    const message=draft.trim();
    if(!message||busy)return;
    const history=messages;
    setDraft('');
    setBusy(true);
    onError('');
    try {
      const answer=await askAnalysisChat({call,request,messages:history,message,emptyReply:translateUi('The AI reply was empty.')});
      const nextMessages:ChatMessage[]=[...history,{role:'user',content:message},{role:'assistant',content:answer}];
      setMessages(nextMessages.slice(-12));
      onError('');
    } catch(error) {
      setDraft(message);
      onError(error instanceof Error?error.message:translateUi('The conversation could not be completed.'));
    } finally {setBusy(false);}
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

export function AnalysisContent({dark,ask,scoped,month,through=monthEnd(month),scope,onCategoryActivity,active=true,scrollToTop=()=>{},execute=NativeAnalysis.execute}:ContextProps & {dark:boolean;active?:boolean;month:string;through?:string;scrollToTop?():void;execute?:(action:string,body:string)=>Promise<string>}) {
  const localeState=useMobileLanguage(), {t:translateUi}=localeState;

  const [resolved,setSettings]=useState<AnalysisSettings|null>(),[selectedProvider,setProvider]=useState<Provider|null>(null),[model,setModel]=useState(''),[credential,setCredential]=useState('');
  const settings=resolved??null;
  const start=scope?.from??month+'-01', end=scope?.to??through;
  const [from,setFrom]=useState(start),[to,setTo]=useState(end);
  const [shareMerchants,setShareMerchants]=useState(false);
  const [detail,setDetail]=useState(false),[mode,setMode]=useState<'budget'|'ledger'>('ledger'),[error,setError]=useState(''),[busy,setBusy]=useState(false),[expanded,setExpanded]=useState(false);
  const detailRef=useRef(false),merchantSharingRef=useRef(false);
  const preferencesRef=useRef<AnalysisPreferences|null>(null),preferenceWriteRef=useRef(Promise.resolve()),preferenceIntentRef=useRef(0);
  const pending=useRef(false);
  const {remember:rememberSettings}=useAccessibilityReturnFocus(expanded);
  const call=useCallback(async<T=unknown,>(action:string,body:unknown={}):Promise<T>=>JSON.parse(await execute(action,JSON.stringify(body))) as T,[execute]);
  const {result,reset,run,cancel}=useAnalysisRequest(call,scrollToTop,authorize);
  useEffect(()=>{setFrom(start);setTo(end);reset();},[start,end,reset]);
  const settingsRead=useRef(0);
  const refresh=useCallback(async(preferenceIntentAtStart?:number,retainEditor=false)=>{
    const generation=++settingsRead.current;
    const isCurrent=()=>generation===settingsRead.current&&(preferenceIntentAtStart===undefined||preferenceIntentAtStart===preferenceIntentRef.current);
    if(preferenceIntentAtStart===undefined){
      if(!retainEditor)setSettings(undefined);
      await preferenceWriteRef.current;
      if(generation!==settingsRead.current)return;
    }
    try {
      const value=await call<AnalysisSettings>('settings');
      if(!isCurrent())return;
      applyLoadedSettings(value,{setSettings,setDetail,setShareMerchants,preferencesRef,detailRef,merchantSharingRef});
      setError('');
    } catch(error) {
      if(!isCurrent())return;
      reset();
      setSettings(null);
      setError(translateUi('Analysis settings are unavailable.'));
      throw error;
    }
  },[call,reset,translateUi]);
  useLayoutEffect(()=>{
    if(active)void refresh().catch(()=>{});
    return ()=>{
      settingsRead.current++;
      cancel();
      setSettings(undefined);
    };
  },[active,cancel,refresh]);
  useRouteRefresh(active && !busy && !expanded ? ()=>refresh(undefined,true) : undefined);
  useEffect(()=>()=>{pending.current=false;},[]);
  const action=async(work:()=>Promise<void>)=>{
    if(pending.current) return;
    pending.current=true;
    setBusy(true);
    setError('');
    try {await work();}
    catch(error) {setError(error instanceof Error ? error.message : translateUi("The request could not be completed. Check the settings and try again."));}
    finally {pending.current=false;setBusy(false);}
  };
  const persistAnalysisPreferences=useCallback(async(intent:number)=>{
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
  },[call]);
  const recoverAnalysisPreferences=useCallback(async(intent:number)=>{
    if(intent!==preferenceIntentRef.current)return;
    const message=translateUi('Analysis preferences could not be saved.');
    try {await refresh(intent);} catch {}
    if(intent===preferenceIntentRef.current)setError(message);
  },[refresh,translateUi]);
  const updateAnalysisPreferences=(detailValue:boolean,merchantSummaryValue:boolean)=>{
    const intent=++preferenceIntentRef.current;
    detailRef.current=detailValue;
    merchantSharingRef.current=merchantSummaryValue;
    setDetail(detailValue);
    setShareMerchants(merchantSummaryValue);
    setError('');
    reset();
    if(!preferencesRef.current)return;
    preferenceWriteRef.current=preferenceWriteRef.current.catch(()=>undefined)
      .then(()=>persistAnalysisPreferences(intent)).catch(()=>recoverAnalysisPreferences(intent));
  };
  const provider=selectedProvider
    ??settings?.configurations.find(item=>item.provider==='openai')?.provider
    ??settings?.configurations[0]?.provider
    ??'openai';
  const endpoint=endpoints[provider];
  const configuration=settings?.configurations.find(item=>item.provider===provider);
  const needsProvider=settings!==null&&!configuration;
  const selectProvider=(next:Provider)=>{setProvider(next);setModel('');setCredential('');reset();};
  const save=()=>void action(async()=>{
    const needsConsent=!configuration?.sharingConfirmed;
    if(needsConsent) {
      if(!await confirmProviderSharing(provider,localeState)) return;
      if(!pending.current) return;
    }
    await call('configuration',{provider,endpoint,model,credential,...(needsConsent?{sharingConfirmed:true}:{})});
    setCredential(current=>current===credential?'':current);
    reset();
    await refresh();
  });
  async function authorize({provider,revision}:AnalysisConfiguration,current:()=>boolean) {
    if(!await confirmProviderSharing(provider,localeState) || !current()) return false;
    await call('consent',{provider,configurationRevision:revision});
    if(!current())return false;
    setSettings(settings=>settings&&{
      ...settings,configurations:settings.configurations.map(item=>item.provider===provider&&item.revision===revision?{...item,sharingConfirmed:true}:item),
    });
    return true;
  }
  const merchantPatterns:MerchantPatterns=shareMerchants?'share':'local';
  const selection={provider,from,to,detail,mode,comparePreviousMonth:true,usePreferredCurrency:true,merchantPatterns};
  const valid=validAnalysisPeriod(from,to);
  const previewKey=JSON.stringify([configuration?.provider,configuration?.revision,from,to]);
  const categoryLink=mode==='ledger'&&onCategoryActivity?(category:string)=>onCategoryActivity({category,from,to}):undefined;
  const verifiedResult=result && configuration?.sharingConfirmed && configuration.revision===result.configurationRevision &&
    configuration.provider===result.provider && (!result.detail || settings?.detailedTransactions);
  useLayoutEffect(()=>{
    if(settings && result && !verifiedResult)reset();
  },[settings,result,verifiedResult,reset]);
  if(verifiedResult) return <View style={{gap:20}}>
    <SpendingChanges dark={dark} preview={result} onCategory={categoryLink}/>
    <AnalysisContext dark={dark} preview={result}/>
    <AnalysisResult dark={dark} answer={result.analysis}/>
    <AnalysisError dark={dark} message={error}/>
    <AnalysisChat dark={dark} call={call} request={result} onError={setError}/>
    <Action dark={dark} label={translateUi("New analysis")} variant="primary" onPress={()=>{reset();setError('');scrollToTop();}}/>
  </View>;
  return <View style={{gap:12,marginTop:20}}>
    {resolved===undefined?<Copy dark={dark}>{translateUi('Loading analysis…')}</Copy>:ask?.(configuration,Boolean(settings?.detailedTransactions))}
    {!scoped&&<><Copy dark={dark}>{translateUi("Compare confirmed spending with the previous month and get a short AI explanation. Your provider may charge for requests.")}</Copy>
    {scope?.widerScope&&<Copy dark={dark}>{translateUi("Analysis includes confirmed activity across all categories and source currencies.")}</Copy>}
    {valid&&<Copy dark={dark}>{analysisPeriodLabel(from,to,localeState.language)}</Copy>}
    {configuration&&<Copy dark={dark}>{translateUi("Provider:")} {configuration.provider} · {configuration.model} · {translateUi(detail?"Transaction details":"Transaction summaries")}</Copy>}
    {!valid&&<Copy dark={dark} error>{translateUi("Choose a valid period of up to one year.")}</Copy>}
    {scope&&valid&&configuration&&mode==='ledger'&&<SpendingPreview key={previewKey} dark={dark} call={call} configuration={configuration}
      period={{from,to}} onCategory={categoryLink}/>}</>}
    <AnalysisError dark={dark} message={error}/>
    {!scoped&&configuration&&<Action dark={dark} label={translateUi("Run analysis")} variant="primary" disabled={busy||!valid} onPress={()=>valid&&void action(()=>run(selection,configuration))}/>}
    <Action dark={dark}
      label={needsProvider?translateUi("Set up an AI provider"):translateUi("Show provider and privacy settings")}
      text={needsProvider?translateUi("Set up an AI provider"):translateUi("Provider and privacy settings")}
      variant={scoped?'disclosure':needsProvider?'primary':undefined}
      onActivate={rememberSettings} disabled={busy} onPress={()=>setExpanded(true)}/>
    {expanded?<DetailModal dark={dark} title={translateUi("Provider and privacy settings")} onClose={()=>setExpanded(busy)} dismissOutside compactClose closeLabel="Close provider and privacy settings"><AnalysisError dark={dark} message={error}/><AnalysisSettingsView expanded={expanded} dark={dark} settings={settings} provider={provider} endpoint={endpoint} model={model} credential={credential} busy={busy} onProvider={selectProvider} onModel={setModel} onCredential={setCredential} onSave={save} onRemove={selected=>void action(async()=>{await call('remove',{provider:selected});reset();await refresh();})} onSharing={enabled=>void action(async()=>{await call('sharing',{enabled});setDetail(false);reset();await refresh();})}/></DetailModal>:null}
    {!scoped&&configuration&&<>
      <MerchantAlignment dark={dark} configuration={configuration} call={call} onChanged={reset}/>
      <Copy dark={dark}>{translateUi("Analysis:")} {translateUi(scopeLabels[mode])}</Copy>
      <Action dark={dark} label={translateUi("Switch to ")+translateUi(scopeLabels[alternateScope[mode]]).toLocaleLowerCase(localeState.language)} onPress={()=>{setMode(alternateScope[mode]);reset();}}/>
      <DateField dark={dark} label={translateUi("From (YYYY-MM-DD)")} title={translateUi("Choose analysis start date")} value={from} onChange={value=>{setFrom(value);reset();}}/>
      <DateField dark={dark} label={translateUi("To (YYYY-MM-DD)")} title={translateUi("Choose analysis end date")} value={to} onChange={value=>{setTo(value);reset();}}/>
      <View style={{flexDirection:'row',alignItems:'center',gap:12}}>
        <View style={{flex:1}}><Copy dark={dark}>{translateUi("Include transaction details")}</Copy></View>
        <Switch accessibilityLabel={translateUi("Include transaction details")} value={detail} disabled={!settings?.detailedTransactions} onValueChange={value=>updateAnalysisPreferences(value,merchantSharingRef.current)}/>
      </View>
      <MerchantSharing dark={dark} enabled={shareMerchants} onChange={value=>updateAnalysisPreferences(detailRef.current,value)}/>
    </>}
    {busy&&!expanded&&<View accessibilityLiveRegion="polite"><Copy dark={dark}>{translateUi("Preparing analysis…")}</Copy></View>}
  </View>;
}
