import type {AnalysisRun} from '../../../../shared/analysis-report';
import type {MerchantPatterns} from '../../../../shared/merchant-patterns';
import {AnalysisContext} from './AnalysisContext';
import {useAccessibilityReturnFocus} from '../finance/accessibilityFocus';
import React,{useCallback,useEffect,useRef,useState} from 'react';
import {Switch,View} from 'react-native';
import {AnalysisInput as Input,AnalysisSettingsView,type AnalysisSettings,type Provider} from './AnalysisSettingsView';
import {AnalysisReview,AnalysisError,type AnalysisPreview} from './AnalysisReview';
import {AnalysisResult,SpendingChanges} from './AnalysisReport';
import {Action,Copy,DetailModal} from '../finance/FinanceViews';
import NativeAnalysis from '../../native/specs/NativeAnalysis';
type Settings=AnalysisSettings;
type Preview=AnalysisPreview;
const endpoints={openai:'https://api.openai.com/v1/chat/completions',anthropic:'https://api.anthropic.com/v1/messages',deepseek:'https://api.deepseek.com/chat/completions'};
const scopeLabels={ledger:'Full ledger',budget:'Budget'};
const alternateScope={ledger:'budget',budget:'ledger'} as const;
function monthEnd(month:string) {
  return new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).toISOString().slice(0,10);
}
type AnalysisCall = <T>(action:string,body:unknown)=>Promise<T>;
type Selection = Pick<Preview,'provider'|'from'|'to'|'detail'|'mode'> & {comparePreviousMonth:boolean;usePreferredCurrency:boolean;merchantPatterns:MerchantPatterns};

function useAnalysisRequest(call:AnalysisCall,scrollToTop:()=>void) {
  const requestVersion=useRef(0);
  const [preview,setPreview]=useState<Preview|null>(null);
  const [answer,setAnswer]=useState('');
  const reset=useCallback(()=>{
    requestVersion.current++;
    setPreview(null);
    setAnswer('');
  },[]);
  async function review(selection:Selection) {
    const version=++requestVersion.current;
    const result=await call<Preview>('preview',selection);
    if(version===requestVersion.current) setPreview(result);
  }
  async function run(request:Preview) {
    const {provider,from,to,detail,mode,configurationRevision,comparison,reportingCurrency,merchantPatterns}=request;
    const version=++requestVersion.current;
    const selection={provider,from,to,detail,mode,configurationRevision};
    const result=await call<AnalysisRun>('run',{
      ...selection,comparePreviousMonth:Boolean(comparison),usePreferredCurrency:true,reportingCurrency,merchantPatterns,confirmed:true,
    });
    if(version!==requestVersion.current) return;
    setPreview({...request,...result});
    setAnswer(result.analysis);
    scrollToTop();
  }
  return {preview,answer,reset,review,run};
}

function requestControls(settings:Settings|null,provider:Provider,busy:boolean) {
  return {
    canReview:!busy && settings?.configurations.some(item=>item.provider===provider)===true,
    detailsDisabled:!settings?.detailedTransactions,
  };
}

function MerchantSharing({dark,enabled,onChange}:{dark:boolean;enabled:boolean;onChange:(value:boolean)=>void}) {
  return <View style={{flexDirection:'row',alignItems:'center',gap:12,minHeight:48}}>
    <View style={{flex:1}}><Copy dark={dark}>Share merchant summaries with AI</Copy><Copy dark={dark}>Names, totals and payment counts for this request.</Copy></View>
    <Switch accessibilityLabel="Share merchant summaries with AI" accessibilityHint="Shares names, totals and payment counts for this request" value={enabled} onValueChange={onChange}/>
  </View>;
}

export function AnalysisContent({dark,month,through=monthEnd(month),scrollToTop=()=>{},execute=NativeAnalysis.execute}:{dark:boolean;month:string;through?:string;scrollToTop?():void;execute?:(action:string,body:string)=>Promise<string>}) {
  const [settings,setSettings]=useState<Settings|null>(null),[provider,setProvider]=useState<Provider>('openai'),[endpoint,setEndpoint]=useState(endpoints.openai),[model,setModel]=useState(''),[credential,setCredential]=useState('');
  const [from,setFrom]=useState(month+'-01'),[to,setTo]=useState(()=>through);
  const [shareMerchants,setShareMerchants]=useState(false);
  const [detail,setDetail]=useState(false),[mode,setMode]=useState<'budget'|'ledger'>('ledger'),[error,setError]=useState(''),[busy,setBusy]=useState(false),[expanded,setExpanded]=useState(false);
  const {remember:rememberSettings}=useAccessibilityReturnFocus(expanded);
  const call=async<T=unknown>(action:string,body:unknown={}):Promise<T>=>JSON.parse(await execute(action,JSON.stringify(body))) as T;
  const {preview,answer,reset,review,run}=useAnalysisRequest(call,scrollToTop);
  useEffect(()=>{setFrom(month+'-01');setTo(through);reset();},[month,through,reset]);
  const refresh=async()=>setSettings(await call('settings') as Settings);
  useEffect(()=>{void refresh().catch(()=>setError('Analysis settings are unavailable.'));},[]);
  const action=async(work:()=>Promise<void>)=>{setBusy(true);setError('');try{await work();}catch(error){setError(error instanceof Error ? error.message : 'The request could not be completed. Check the settings and try again.');}finally{setBusy(false);}};
  const selectProvider=(next:Provider)=>{setProvider(next);setEndpoint(endpoints[next]);setModel('');setCredential('');reset();};
  const merchantPatterns:MerchantPatterns=shareMerchants?'share':'local';
  const selection={provider,from,to,detail,mode,comparePreviousMonth:true,usePreferredCurrency:true,merchantPatterns};
  const {canReview,detailsDisabled}=requestControls(settings,provider,busy);
  if(answer) return <View style={{gap:20}}>
    <SpendingChanges dark={dark} preview={preview}/>
    <AnalysisContext dark={dark} preview={preview}/>
    <AnalysisResult dark={dark} answer={answer}/>
    <Action dark={dark} label="New analysis" variant="primary" onPress={()=>{setShareMerchants(false);reset();}}/>
  </View>;
  return <View style={{gap:12,marginTop:20}}><Copy dark={dark}>Compare confirmed spending with the previous month and get a short AI explanation. Your provider may charge for requests.</Copy>
    <AnalysisError dark={dark} message={error}/><Action dark={dark} label="Show provider and privacy settings" onActivate={rememberSettings} text="Provider and privacy settings" onPress={()=>setExpanded(true)}/>
    {expanded?<DetailModal dark={dark} title="Provider and privacy settings" onClose={()=>setExpanded(busy)} dismissOutside compactClose closeLabel="Close provider and privacy settings"><AnalysisError dark={dark} message={error}/><AnalysisSettingsView expanded={expanded} dark={dark} settings={settings} provider={provider} endpoint={endpoint} model={model} credential={credential} busy={busy} onProvider={selectProvider} onModel={setModel} onCredential={setCredential} onSave={()=>void action(async()=>{await call('configuration',{provider,endpoint,model,credential});setCredential('');reset();await refresh();})} onRemove={selected=>void action(async()=>{await call('remove',{provider:selected});reset();await refresh();})} onSharing={enabled=>void action(async()=>{await call('sharing',{enabled});setDetail(false);reset();await refresh();})}/></DetailModal>:null}
    <Copy dark={dark}>Analysis: {scopeLabels[mode]}</Copy><Action dark={dark} label={'Switch to '+scopeLabels[alternateScope[mode]].toLowerCase()} onPress={()=>{setMode(alternateScope[mode]);reset();}}/><Input dark={dark} label="From (YYYY-MM-DD)" value={from} onChange={value=>{setFrom(value);reset();}}/><Input dark={dark} label="To (YYYY-MM-DD)" value={to} onChange={value=>{setTo(value);reset();}}/><View style={{flexDirection:'row',alignItems:'center',gap:12}}><View style={{flex:1}}><Copy dark={dark}>Include transaction details</Copy></View><Switch accessibilityLabel="Include transaction details" value={detail} disabled={detailsDisabled} onValueChange={value=>{setDetail(value);reset();}}/></View>
    <MerchantSharing dark={dark} enabled={shareMerchants} onChange={value=>{setShareMerchants(value);reset();}}/>
    <Action dark={dark} label="Review request" disabled={!canReview} onPress={()=>void action(()=>review(selection))}/>
    <SpendingChanges dark={dark} preview={preview}/>
    <AnalysisContext dark={dark} preview={preview}/>
    <AnalysisReview dark={dark} preview={preview} busy={busy} onSend={request=>void action(()=>run(request))}/>
  </View>;
}
