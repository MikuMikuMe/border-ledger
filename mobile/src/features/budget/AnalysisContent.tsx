import {systemMessage} from '../../i18n/system-message';
import {useMobileLanguage} from '../../i18n/mobile-language';
import type {AnalysisReportData,AnalysisRun} from '../../../../shared/analysis-report';
import {providerSharingNotice} from '../../../../shared/analysis-review';
import type {MerchantPatterns} from '../../../../shared/merchant-patterns';
import {AnalysisContext} from './AnalysisContext';
import {useAccessibilityReturnFocus} from '../finance/accessibilityFocus';
import React,{useCallback,useEffect,useRef,useState} from 'react';
import {Alert,Switch,View} from 'react-native';
import {DateField} from '../../components/ui/DatePicker';
import {AnalysisSettingsView,type AnalysisConfiguration,type AnalysisSettings,type Provider} from './AnalysisSettingsView';
import {AnalysisResult,SpendingChanges} from './AnalysisReport';
import {Action,Copy,DetailModal} from '../finance/FinanceViews';
import NativeAnalysis from '../../native/specs/NativeAnalysis';
const endpoints={openai:'https://api.openai.com/v1/chat/completions',anthropic:'https://api.anthropic.com/v1/messages',deepseek:'https://api.deepseek.com/chat/completions'};
const scopeLabels={ledger:'Full ledger',budget:'Budget'} as const;
const alternateScope={ledger:'budget',budget:'ledger'} as const;
function monthEnd(month:string) {
  return new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).toISOString().slice(0,10);
}
type AnalysisCall = <T>(action:string,body:unknown)=>Promise<T>;
type AnalysisScope={provider:Provider;from:string;to:string;detail:boolean;mode:'budget'|'ledger'};
type Selection=AnalysisScope & {comparePreviousMonth:boolean;usePreferredCurrency:boolean;merchantPatterns:MerchantPatterns};
type Preview=AnalysisScope & AnalysisReportData & {configurationRevision:string};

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

function providerRunBody(request:Preview,revision:string) {
  const {provider,from,to,detail,mode,configurationRevision,comparison,reportingCurrency,merchantPatterns}=request;
  if(configurationRevision!==revision) throw new Error('Provider settings changed. Reopen analysis and try again.');
  return {
    provider,from,to,detail,mode,configurationRevision,comparePreviousMonth:Boolean(comparison),
    usePreferredCurrency:true,reportingCurrency,merchantPatterns,confirmed:true,consentMode:'provider',
  };
}

function useAnalysisRequest(call:AnalysisCall,scrollToTop:()=>void,authorize:(configuration:AnalysisConfiguration,current:()=>boolean)=>Promise<boolean>) {
  const requestVersion=useRef(0);
  const [result,setResult]=useState<(Preview & AnalysisRun)|null>(null);
  const reset=useCallback(()=>{
    requestVersion.current++;
    setResult(null);
  },[]);
  useEffect(()=>()=>{requestVersion.current++;},[]);
  async function run(selection:Selection,configuration:AnalysisConfiguration) {
    const version=++requestVersion.current;
    const current=()=>version===requestVersion.current;
    try {
      const authorized=configuration.sharingConfirmed||await authorize(configuration,current);
      if(!authorized||!current()) return;
      const request=await call<Preview>('preview',selection);
      if(!current()) return;
      const analysis=await call<AnalysisRun>('run',providerRunBody(request,configuration.revision));
      if(!current()) return;
      setResult({...request,...analysis});
      scrollToTop();
    } catch(error) {
      if(current()) throw error;
    }
  }
  return {result,reset,run};
}

function MerchantSharing({dark,enabled,onChange}:{dark:boolean;enabled:boolean;onChange:(value:boolean)=>void}) {
  const {t:translateUi}=useMobileLanguage();

  return <View style={{flexDirection:'row',alignItems:'center',gap:12,minHeight:48}}>
    <View style={{flex:1}}><Copy dark={dark}>{translateUi("Share merchant summaries with AI")}</Copy><Copy dark={dark}>{translateUi("Names, totals and payment counts for this request.")}</Copy></View>
    <Switch accessibilityLabel={translateUi("Share merchant summaries with AI")} accessibilityHint={translateUi("Shares names, totals and payment counts for this request")} value={enabled} onValueChange={onChange}/>
  </View>;
}

export function AnalysisContent({dark,month,through=monthEnd(month),scrollToTop=()=>{},execute=NativeAnalysis.execute}:{dark:boolean;month:string;through?:string;scrollToTop?():void;execute?:(action:string,body:string)=>Promise<string>}) {
  const localeState=useMobileLanguage(), {t:translateUi}=localeState;

  const [settings,setSettings]=useState<AnalysisSettings|null>(null),[selectedProvider,setProvider]=useState<Provider|null>(null),[model,setModel]=useState(''),[credential,setCredential]=useState('');
  const [from,setFrom]=useState(month+'-01'),[to,setTo]=useState(()=>through);
  const [shareMerchants,setShareMerchants]=useState(false);
  const [detail,setDetail]=useState(false),[mode,setMode]=useState<'budget'|'ledger'>('ledger'),[error,setError]=useState(''),[busy,setBusy]=useState(false),[expanded,setExpanded]=useState(false);
  const pending=useRef(false);
  const {remember:rememberSettings}=useAccessibilityReturnFocus(expanded);
  const call=async<T=unknown>(action:string,body:unknown={}):Promise<T>=>JSON.parse(await execute(action,JSON.stringify(body))) as T;
  const {result,reset,run}=useAnalysisRequest(call,scrollToTop,authorize);
  useEffect(()=>{setFrom(month+'-01');setTo(through);reset();},[month,through,reset]);
  const refresh=async()=>setSettings(await call<AnalysisSettings>('settings'));
  useEffect(()=>{
    void refresh().catch(()=>setError(translateUi("Analysis settings are unavailable.")));
    return()=>{pending.current=false;};
  },[]);
  const action=async(work:()=>Promise<void>)=>{
    if(pending.current) return;
    pending.current=true;
    setBusy(true);
    setError('');
    try {await work();}
    catch(error) {setError(error instanceof Error ? error.message : translateUi("The request could not be completed. Check the settings and try again."));}
    finally {pending.current=false;setBusy(false);}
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
    setSettings(settings=>settings&&{
      ...settings,configurations:settings.configurations.map(item=>item.provider===provider&&item.revision===revision?{...item,sharingConfirmed:true}:item),
    });
    return true;
  }
  const merchantPatterns:MerchantPatterns=shareMerchants?'share':'local';
  const selection={provider,from,to,detail,mode,comparePreviousMonth:true,usePreferredCurrency:true,merchantPatterns};
  if(result) return <View style={{gap:20}}>
    <SpendingChanges dark={dark} preview={result}/>
    <AnalysisContext dark={dark} preview={result}/>
    <AnalysisResult dark={dark} answer={result.analysis}/>
    <Action dark={dark} label={translateUi("New analysis")} variant="primary" onPress={()=>{setShareMerchants(false);reset();scrollToTop();}}/>
  </View>;
  return <View style={{gap:12,marginTop:20}}><Copy dark={dark}>{translateUi("Compare confirmed spending with the previous month and get a short AI explanation. Your provider may charge for requests.")}</Copy>
    <AnalysisError dark={dark} message={error}/>
    {configuration&&<Action dark={dark} label={translateUi("Run analysis")} variant="primary" disabled={busy} onPress={()=>void action(()=>run(selection,configuration))}/>}
    <Action dark={dark}
      label={needsProvider?translateUi("Set up an AI provider"):translateUi("Show provider and privacy settings")}
      text={needsProvider?translateUi("Set up an AI provider"):translateUi("Provider and privacy settings")}
      variant={needsProvider?'primary':undefined}
      onActivate={rememberSettings} disabled={busy} onPress={()=>setExpanded(true)}/>
    {expanded?<DetailModal dark={dark} title={translateUi("Provider and privacy settings")} onClose={()=>setExpanded(busy)} dismissOutside compactClose closeLabel="Close provider and privacy settings"><AnalysisError dark={dark} message={error}/><AnalysisSettingsView expanded={expanded} dark={dark} settings={settings} provider={provider} endpoint={endpoint} model={model} credential={credential} busy={busy} onProvider={selectProvider} onModel={setModel} onCredential={setCredential} onSave={save} onRemove={selected=>void action(async()=>{await call('remove',{provider:selected});reset();await refresh();})} onSharing={enabled=>void action(async()=>{await call('sharing',{enabled});setDetail(false);reset();await refresh();})}/></DetailModal>:null}
    {configuration&&<>
      <Copy dark={dark}>{translateUi("Analysis:")} {translateUi(scopeLabels[mode])}</Copy>
      <Action dark={dark} label={translateUi("Switch to ")+translateUi(scopeLabels[alternateScope[mode]]).toLocaleLowerCase(localeState.language)} onPress={()=>{setMode(alternateScope[mode]);reset();}}/>
      <DateField dark={dark} label={translateUi("From (YYYY-MM-DD)")} title={translateUi("Choose analysis start date")} value={from} onChange={value=>{setFrom(value);reset();}}/>
      <DateField dark={dark} label={translateUi("To (YYYY-MM-DD)")} title={translateUi("Choose analysis end date")} value={to} onChange={value=>{setTo(value);reset();}}/>
      <View style={{flexDirection:'row',alignItems:'center',gap:12}}>
        <View style={{flex:1}}><Copy dark={dark}>{translateUi("Include transaction details")}</Copy></View>
        <Switch accessibilityLabel={translateUi("Include transaction details")} value={detail} disabled={!settings?.detailedTransactions} onValueChange={value=>{setDetail(value);reset();}}/>
      </View>
      <MerchantSharing dark={dark} enabled={shareMerchants} onChange={value=>{setShareMerchants(value);reset();}}/>
    </>}
    {busy&&!expanded&&<View accessibilityLiveRegion="polite"><Copy dark={dark}>{translateUi("Preparing analysis…")}</Copy></View>}
  </View>;
}
