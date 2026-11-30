import {useCallback,useEffect,useRef,useState} from 'react';
import type {AnalysisRun} from '../../shared/analysis-report';
import type {MerchantPatterns} from '../../shared/merchant-patterns';
import {AnalysisContext} from './AnalysisContext';
import type {LedgerApi} from '../domain/api';
import {AnalysisReview,AnalysisError,AnalysisResult,SpendingChanges,type AnalysisPreview} from './AnalysisReview';
type Provider='openai'|'anthropic'|'deepseek';
type Config={provider:Provider;endpoint:string;model:string;revision:string};
type Settings={configurations:Config[];detailedTransactions:boolean};
type Preview=AnalysisPreview;
const focusResult=(node:HTMLElement|null)=>node?.focus();
const endpoints:Record<Provider,string>={openai:'https://api.openai.com/v1/chat/completions',anthropic:'https://api.anthropic.com/v1/messages',deepseek:'https://api.deepseek.com/chat/completions'};
const send=(api:LedgerApi,path:string,method:string,body?:unknown)=>api<unknown>(`/api/analysis${path}`,{method,...(body===undefined?{}:{body:JSON.stringify(body)})});
function monthEnd(month:string) {
  return new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).toISOString().slice(0,10);
}
type AnalysisSelection=Pick<Preview,'provider'|'from'|'to'|'detail'|'mode'> & {
  comparePreviousMonth:boolean;usePreferredCurrency:boolean;merchantPatterns:MerchantPatterns;
};

function useAnalysisRequest(api:LedgerApi) {
  const requestVersion=useRef(0);
  const [preview,setPreview]=useState<Preview|null>(null);
  const [answer,setAnswer]=useState('');
  const invalidate=useCallback(()=>{
    requestVersion.current++;
    setPreview(null);
    setAnswer('');
  },[]);
  async function review(selection:AnalysisSelection) {
    const version=++requestVersion.current;
    const result=await send(api,'/preview','POST',selection) as Preview;
    if(version===requestVersion.current)setPreview(result);
  }
  async function run(request:Preview) {
    const version=++requestVersion.current;
    const {provider,from,to,detail,mode,comparison,reportingCurrency,merchantPatterns,configurationRevision}=request;
    const result=await send(api,'/run','POST',{
      provider,from,to,detail,mode,comparePreviousMonth:Boolean(comparison),usePreferredCurrency:true,
      reportingCurrency,merchantPatterns,configurationRevision,confirmed:true,
    }) as AnalysisRun;
    if(version!==requestVersion.current)return;
    setAnswer(result.analysis);
    setPreview({...request,...result});
  }
  return {preview,answer,invalidate,review,run};
}

function providerControls(settings:Settings|null,provider:Provider,busy:boolean) {
  const configurations=settings?.configurations??[];
  return {
    configurations,
    canReview:!busy && configurations.some(item=>item.provider===provider),
    detailsAllowed:settings?.detailedTransactions??false,
    sharingDisabled:busy||!settings,
  };
}

export function AnalysisPanel({api,month,through=monthEnd(month)}:{api:LedgerApi;month:string;through?:string}) {
  const {preview,answer,invalidate,review,run}=useAnalysisRequest(api);
  const [settings,setSettings]=useState<Settings|null>(null),[provider,setProvider]=useState<Provider>('openai');
  const [endpoint,setEndpoint]=useState(endpoints.openai),[model,setModel]=useState(''),[credential,setCredential]=useState('');
  const [from,setFrom]=useState(month+'-01'),[to,setTo]=useState(()=>through);
  const [shareMerchants,setShareMerchants]=useState(false);
  const [detail,setDetail]=useState(false),[mode,setMode]=useState<'budget'|'ledger'>('ledger'),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>{setFrom(month+'-01');setTo(through);invalidate();},[month,through,invalidate]);
  const refresh=async()=>setSettings(await api<Settings>('/api/analysis'));
  useEffect(()=>{let active=true;api<Settings>('/api/analysis').then(value=>{if(active)setSettings(value);}).catch(()=>{if(active)setError('Analysis settings are unavailable.');});return()=>{active=false;};},[api]);
  const action=async(work:()=>Promise<void>)=>{setBusy(true);setError('');try{await work();}catch(error){setError(error instanceof Error ? error.message : 'The request could not be completed. Check the settings and try again.');}finally{setBusy(false);}};
  const save=()=>void action(async()=>{await send(api,'/configuration','PUT',{provider,endpoint,model,credential});setCredential('');invalidate();await refresh();});
  const sharing=(enabled:boolean)=>void action(async()=>{await send(api,'/sharing','PUT',{enabled});setDetail(false);invalidate();await refresh();});
  const merchantPatterns:MerchantPatterns=shareMerchants?'share':'local';
  const selection={provider,from,to,detail,mode,comparePreviousMonth:true,usePreferredCurrency:true,merchantPatterns};
  const {configurations,canReview,detailsAllowed,sharingDisabled}=providerControls(settings,provider,busy);
  const newAnalysis=()=>{setShareMerchants(false);invalidate();};
  if(answer) return <section className="budget-section" ref={focusResult} tabIndex={-1} aria-label="Analysis results">
    <SpendingChanges preview={preview}/>
    <AnalysisContext preview={preview}/>
    <AnalysisResult answer={answer}/>
    <button type="button" onClick={newAnalysis}>New analysis</button>
  </section>;
  return <section className="budget-section"><p>Compare confirmed spending with the previous month and get a short AI explanation. Your provider may charge for requests.</p>
    <AnalysisError message={error}/>
    <details><summary>Provider and privacy settings</summary><div className="budget-form">
      <label>Provider<select value={provider} onChange={e=>{const next=e.target.value as Provider;setProvider(next);setEndpoint(endpoints[next]);setModel('');setCredential('');invalidate();}}><option value="openai">OpenAI</option><option value="anthropic">Anthropic</option><option value="deepseek">DeepSeek</option></select></label>
      <p>Requests use the selected provider’s official endpoint.</p><p>Endpoint: {endpoint}</p><label>Model<input value={model} onChange={e=>setModel(e.target.value)}/></label><label>API key<input type="password" value={credential} onChange={e=>setCredential(e.target.value)} autoComplete="off"/></label><button type="button" disabled={busy||!credential||!model} onClick={save}>Save or replace key</button>
      {configurations.map(item=><div className="budget-balance" key={item.provider}><span>{item.provider} · {item.model}</span><button type="button" disabled={busy} onClick={()=>void action(async()=>{await send(api,`/configuration/${item.provider}`,'DELETE');invalidate();await refresh();})}>Remove key</button></div>)}
      <label className="analysis-check"><input type="checkbox" checked={detailsAllowed} disabled={sharingDisabled} onChange={e=>sharing(e.target.checked)}/> Allow transaction details to be sent when selected</label><p>Details include dates, merchants, amounts, categories, accounts, notes, and sources. This is off by default.</p>
    </div></details>
    <div className="budget-form"><label>Analysis<select value={mode} onChange={e=>{setMode(e.target.value as 'budget'|'ledger');invalidate();}}><option value="budget">Budget</option><option value="ledger">Full ledger</option></select></label><label>From<input type="date" value={from} onChange={e=>{setFrom(e.target.value);invalidate();}}/></label><label>To<input type="date" value={to} onChange={e=>{setTo(e.target.value);invalidate();}}/></label><label className="analysis-check"><input type="checkbox" checked={detail} disabled={!detailsAllowed} onChange={e=>{setDetail(e.target.checked);invalidate();}}/> Include transaction details</label><label className="analysis-check"><input type="checkbox" checked={shareMerchants} disabled={busy} onChange={e=>{setShareMerchants(e.target.checked);invalidate();}}/> Share merchant summaries with AI</label><p>Share merchant names, totals and payment counts for this request.</p><button type="button" disabled={!canReview} onClick={()=>void action(()=>review(selection))}>Review request</button></div>
    <SpendingChanges preview={preview}/>
    <AnalysisContext preview={preview}/>
    <AnalysisReview preview={preview} busy={busy} onSend={request=>void action(()=>run(request))}/>
  </section>;
}
