import { useWebLanguage } from '../i18n/web-language';
import {useCallback,useEffect,useId,useRef,useState} from 'react';
import { DateField } from './DateField';
import type {AnalysisRun} from '../../shared/analysis-report';
import {providerSharingNotice,transactionDetailFields} from '../../shared/analysis-review';
import type {MerchantPatterns} from '../../shared/merchant-patterns';
import {AnalysisContext} from './AnalysisContext';
import type {LedgerApi} from '../domain/api';
import {AnalysisError,AnalysisResult,SpendingChanges,type AnalysisPreview} from './AnalysisReview';
type Provider='openai'|'anthropic'|'deepseek';
type Config={provider:Provider;endpoint:string;model:string;revision:string;sharingConfirmed:boolean};
type Settings={configurations:Config[];detailedTransactions:boolean};
type Preview=AnalysisPreview;
const focusResult=(node:HTMLElement|null)=>node?.focus();
const endpoints:Record<Provider,string>={openai:'https://api.openai.com/v1/chat/completions',anthropic:'https://api.anthropic.com/v1/messages',deepseek:'https://api.deepseek.com/chat/completions'};
const send=(api:LedgerApi,path:string,method:string,body?:unknown)=>api<unknown>(`/api/analysis${path}`,{method,body:JSON.stringify(body)});
type ConfirmProvider = (provider: Provider) => boolean;
function monthEnd(month:string) {
  return new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).toISOString().slice(0,10);
}
type AnalysisSelection=Pick<Preview,'provider'|'from'|'to'|'detail'|'mode'> & {
  comparePreviousMonth:boolean;usePreferredCurrency:boolean;merchantPatterns:MerchantPatterns;
};

async function approveProvider(confirmProvider:ConfirmProvider,api:LedgerApi,configuration:Config,onConsent:(configuration:Config)=>void) {
  if(configuration.sharingConfirmed)return true;
  if(!confirmProvider(configuration.provider))return false;
  await send(api,'/consent','POST',{provider:configuration.provider,configurationRevision:configuration.revision});
  onConsent(configuration);
  return true;
}

function providerRunBody(request:Preview,revision:string) {
  const {provider,from,to,detail,mode,comparison,reportingCurrency,merchantPatterns,configurationRevision}=request;
  if(configurationRevision!==revision)throw new Error('Provider settings changed. Refresh and try again.');
  return {
    provider,from,to,detail,mode,comparePreviousMonth:Boolean(comparison),usePreferredCurrency:true,
    reportingCurrency,merchantPatterns,configurationRevision,confirmed:true,consentMode:'provider',
  };
}

function useAnalysisRequest(api:LedgerApi,confirmProvider:ConfirmProvider) {
  const requestVersion=useRef(0);
  useEffect(()=>()=>{requestVersion.current++;},[api]);
  const [preview,setPreview]=useState<Preview|null>(null);
  const [answer,setAnswer]=useState('');
  const invalidate=useCallback(()=>{
    requestVersion.current++;
    setPreview(null);
    setAnswer('');
  },[]);
  async function run(selection:AnalysisSelection,configuration:Config|undefined,onConsent:(configuration:Config)=>void) {
    if(!configuration)return;
    const version=++requestVersion.current;
    const current=()=>version===requestVersion.current;
    try {
      const authorized=await approveProvider(confirmProvider,api,configuration,onConsent);
      if(!authorized||!current())return;
      const request=await send(api,'/preview','POST',selection) as Preview;
      if(!current())return;
      const result=await send(api,'/run','POST',providerRunBody(request,configuration.revision)) as AnalysisRun;
      if(!current())return;
      setAnswer(result.analysis);
      setPreview({...request,...result});
    } catch(error) {
      if(current())throw error;
    }
  }
  return {preview,answer,invalidate,run};
}

function providerControls(settings:Settings|null,provider:Provider,busy:boolean) {
  const {configurations,detailedTransactions}=settings??{configurations:[],detailedTransactions:false};
  const configuration=configurations.find(item=>item.provider===provider);
  return {
    configurations,
    configuration,
    canRun:!busy&&Boolean(configuration),
    detailsAllowed:detailedTransactions,
    sharingDisabled:busy||!settings,
  };
}

async function saveProviderKey(confirmProvider:ConfirmProvider,api:LedgerApi,input:{provider:Provider;endpoint:string;model:string;credential:string},configuration?:Config) {
  const needsConsent=!configuration?.sharingConfirmed;
  if(needsConsent&&!confirmProvider(input.provider))return false;
  await send(api,'/configuration','PUT',{...input,sharingConfirmed:needsConsent||undefined});
  return true;
}

function useAnalysisAction() {
  const [error,setError]=useState('');
  const [operation,setOperation]=useState<'settings'|'analysis'|null>(null);
  const inFlight=useRef(false);
  async function action(work:()=>Promise<void>,kind:'settings'|'analysis'='settings') {
    if(inFlight.current)return;
    inFlight.current=true;
    setOperation(kind);setError('');
    try{await work();}catch(error){setError(error instanceof Error ? error.message : 'The request could not be completed. Check the settings and try again.');}
    finally{inFlight.current=false;setOperation(null);}
  }
  return {operation,error,setError,action};
}

function useAnalysisSettings(api:LedgerApi,onError:(message:string)=>void) {
  const [settings,setSettings]=useState<Settings|null>(null);
  useEffect(()=>{
    let active=true;
    api<Settings>('/api/analysis').then(value=>{if(active)setSettings(value);})
      .catch(()=>{if(active)onError('Analysis settings are unavailable.');});
    return()=>{active=false;};
  },[api,onError]);
  const refresh=async()=>setSettings(await api<Settings>('/api/analysis'));
  function rememberConsent(confirmed:Config) {
    setSettings(current=>current&&({...current,configurations:current.configurations.map(item=>
      item.provider===confirmed.provider&&item.revision===confirmed.revision?{...item,sharingConfirmed:true}:item)}));
  }
  return {settings,refresh,rememberConsent};
}

function AnalysisResults({preview,answer,onNew}:{preview:Preview|null;answer:string;onNew:()=>void}) {
  const { t } = useWebLanguage();
  return <section className="budget-section" ref={focusResult} tabIndex={-1} aria-label={t("Analysis results")}>
    <AnalysisResult answer={answer}/>
    <SpendingChanges preview={preview}/>
    <AnalysisContext preview={preview}/>
    <button type="button" onClick={onNew}>{t("New analysis")}</button>
  </section>;
}

export function AnalysisPanel({api,month,through=monthEnd(month)}:{api:LedgerApi;month:string;through?:string}) {
  const { t, language } = useWebLanguage();
  const confirmProvider:ConfirmProvider = provider => window.confirm(`${t('Allow AI analysis?')}\n\n${providerSharingNotice(provider, language)}`);
  const sharingDescription=useId();
  const merchantDescription=useId();
  const {preview,answer,invalidate,run}=useAnalysisRequest(api,confirmProvider);
  const {operation,error,setError,action}=useAnalysisAction();
  const {settings,refresh,rememberConsent}=useAnalysisSettings(api,setError);
  const [provider,setProvider]=useState<Provider>('openai');
  const endpoint=endpoints[provider];
  const [model,setModel]=useState(''),[credential,setCredential]=useState('');
  const [from,setFrom]=useState(month+'-01'),[to,setTo]=useState(()=>through);
  const [shareMerchants,setShareMerchants]=useState(false);
  const [detail,setDetail]=useState(false),[mode,setMode]=useState<'budget'|'ledger'>('ledger');
  const busy=operation!==null;
  const {configurations,configuration,canRun,detailsAllowed,sharingDisabled}=providerControls(settings,provider,busy);
  useEffect(()=>{setFrom(month+'-01');setTo(through);invalidate();},[month,through,invalidate]);
  const save=()=>void action(async()=>{
    if(!await saveProviderKey(confirmProvider,api,{provider,endpoint,model,credential},configuration))return;
    setCredential(current=>current===credential?'':current);
    invalidate();await refresh();
  });
  const sharing=(enabled:boolean)=>void action(async()=>{await send(api,'/sharing','PUT',{enabled});setDetail(false);invalidate();await refresh();});
  const merchantPatterns:MerchantPatterns=shareMerchants?'share':'local';
  const selection={provider,from,to,detail,mode,comparePreviousMonth:true,usePreferredCurrency:true,merchantPatterns};
  const newAnalysis=()=>{setShareMerchants(false);invalidate();};
  if(answer)return <AnalysisResults preview={preview} answer={answer} onNew={newAnalysis}/>;
  return <section className="budget-section analysis-setup"><h2>{t("Prepare an analysis")}</h2><p>{t("Compare confirmed spending with the previous month. Your provider may charge for requests.")}</p>
    <AnalysisError message={error}/>
    <details><summary>{t("Provider setup and privacy")}</summary><div className="budget-form">
      <label>{t("Provider")}<select value={provider} onChange={e=>{const next=e.target.value as Provider;setProvider(next);setModel('');setCredential('');invalidate();}}><option value="openai">OpenAI</option><option value="anthropic">Anthropic</option><option value="deepseek">DeepSeek</option></select></label>
      <p style={{overflowWrap:'anywhere'}}>{t("Official endpoint:")} {endpoint}</p><label>{t("Model")}<input value={model} onChange={e=>setModel(e.target.value)}/></label><label>{t("API key")}<input type="password" value={credential} onChange={e=>setCredential(e.target.value)} autoComplete="off"/></label><button type="button" disabled={busy||!credential||!model} onClick={save}>{t("Save or replace key")}</button>
      {configurations.map(item=><div className="budget-balance" key={item.provider}><span>{item.provider} · {item.model}</span><button type="button" disabled={busy} onClick={()=>void action(async()=>{await send(api,`/configuration/${item.provider}`,'DELETE');invalidate();await refresh();})}>{t("Remove key")}</button></div>)}
      <label className="analysis-check"><input type="checkbox" checked={detailsAllowed} disabled={sharingDisabled} aria-describedby={sharingDescription} onChange={e=>sharing(e.target.checked)}/> {t("Allow transaction details")}</label>
      <p id={sharingDescription}>{t("Choose whether to include them for each request.")}<br/>{t(transactionDetailFields)}</p>
    </div></details>
    <div className="budget-form"><label>{t("Analysis")}<select value={mode} onChange={e=>{setMode(e.target.value as 'budget'|'ledger');invalidate();}}><option value="budget">{t("Budget")}</option><option value="ledger">{t("Full ledger")}</option></select></label><DateField label={t("From")} value={from} onValueChange={value=>{setFrom(value);invalidate();}}/><DateField label={t("To")} value={to} onValueChange={value=>{setTo(value);invalidate();}}/><label className="analysis-check"><input type="checkbox" checked={detail} disabled={!detailsAllowed} onChange={e=>{setDetail(e.target.checked);invalidate();}}/> {t("Include transaction details")}</label><label className="analysis-check"><input type="checkbox" checked={shareMerchants} disabled={busy} aria-describedby={merchantDescription} onChange={e=>{setShareMerchants(e.target.checked);invalidate();}}/> {t("Share merchant summaries with AI")}</label><p id={merchantDescription}>{t("Merchant names, totals and payment counts for this request.")}</p><button type="button" disabled={!canRun} onClick={()=>void action(()=>run(selection,configuration,rememberConsent),'analysis')}>{t("Run analysis")}</button></div>
    {operation==='analysis'&&<p role="status">{t("Running analysis…")}</p>}
  </section>;
}
