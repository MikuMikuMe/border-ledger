import {askCopy} from '../../shared/i18n/ask';
import {askPeriods,scopeKeeper,withPeriod,type AskPeriod,type AskVisit,type ChosenPeriod} from '../../shared/ask-periods';
import {defaultAsk} from '../../shared/pulse-ask';
import {askContext} from '../../shared/ask-thread';
import {ChevronRight} from 'lucide-react';
import {PulseSheet} from './PulseControls';
import {AskLedger} from './AskLedger';
import type {HomeNavigation,EvidenceScope} from '../../shared/pulse-navigation';
import { useWebLanguage } from '../i18n/web-language';
import {useCallback,useEffect,useId,useRef,useState} from 'react';
import { DateField } from './DateField';
import type {AnalysisRun} from '../../shared/analysis-report';
import {mayAnalyze,requireBudgetPreview} from '../../shared/analysis-compatibility';
import type {MerchantPatterns} from '../../shared/merchant-patterns';
import {AnalysisContext} from './AnalysisContext';
import type {LedgerApi} from '../domain/api';
import {AnalysisError,AnalysisResult,SpendingChanges,type AnalysisPreview} from './AnalysisReview';
import {AnalysisSettings,type Config,type Provider} from './AnalysisSettings';
import {useRouteRevision} from '../workspace-refresh';
import {webPulsePreferences} from '../pulse-preferences';
import {createAiConsentStore,aiConsentMessage} from '../../shared/ai-consent';
import {ensureAiConsent} from '../../shared/ai-consent-ui';
type Settings={configurations:Config[]};
type Preview=AnalysisPreview & {budgetRevision?:number};
const focusResult=(node:HTMLElement|null)=>node?.focus();
const send=(api:LedgerApi,path:string,method:string,body?:unknown)=>api<unknown>(`/api/analysis${path}`,{method,body:JSON.stringify(body)});
type ConfirmProvider = (provider: Provider) => boolean;
function monthEnd(month:string) {
  return new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).toISOString().slice(0,10);
}
type AnalysisSelection=Pick<Preview,'provider'|'from'|'to'|'detail'|'mode'> & {
  comparePreviousMonth:boolean;usePreferredCurrency:boolean;merchantPatterns:MerchantPatterns;
};

async function approveProvider(api:LedgerApi,{configuration,detail}:{configuration:Config;detail:boolean},onConsent:(configuration:Config)=>void,prompt:ConfirmProvider) {
  if(mayAnalyze(configuration,detail))return true;
  const allowed=await ensureAiConsent(createAiConsentStore(webPulsePreferences(api)),{provider:configuration.provider,revision:configuration.revision},async question=>prompt(configuration.provider),{title:'Allow AI?',message:aiConsentMessage(configuration.provider,'en'),allow:'Allow',cancel:'Cancel'}).catch(()=>false);
  if(!allowed)return false;
  await send(api,'/consent','POST',{provider:configuration.provider,configurationRevision:configuration.revision});
  onConsent(configuration);
  return true;
}

function providerSettingsChanged(request:Preview,revision:string,selection:AnalysisSelection) {
  const fields=['provider','from','to','detail','mode','merchantPatterns'] as const;
  return request.configurationRevision!==revision||fields.some(key=>request[key]!==selection[key]);
}

function providerRunBody(request:Preview,revision:string,selection:AnalysisSelection) {
  const {provider,from,to,detail,mode,comparison,reportingCurrency,merchantPatterns,configurationRevision}=request;
  if(providerSettingsChanged(request,revision,selection))throw new Error('Provider settings changed. Refresh and try again.');
  requireBudgetPreview(mode,request);
  return {
    provider,from,to,detail,mode,comparePreviousMonth:Boolean(comparison),usePreferredCurrency:true,
    reportingCurrency,merchantPatterns,configurationRevision,budgetRevision:request.budgetRevision,confirmed:true,consentMode:'provider',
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
      const authorized=await approveProvider(api,{configuration,detail:selection.detail},onConsent,confirmProvider);
      if(!authorized||!current())return;
      const request=await send(api,'/preview','POST',selection) as Preview;
      if(!current())return;
      const result=await send(api,'/run','POST',providerRunBody(request,configuration.revision,selection)) as AnalysisRun;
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
  const {configurations}=settings??{configurations:[]};
  const configuration=configurations.find(item=>item.provider===provider);
  return {
    configurations,
    configuration,
    canRun:!busy&&Boolean(configuration),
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
  return {operation,error,action};
}

function settingsError(error:string,unavailable:boolean){
  if(error)return error;
  return unavailable?'Analysis settings are unavailable.':'';
}

function useAnalysisSettings(api:LedgerApi) {
  const [resolved,setSettings]=useState<Settings|null>();
  const [reading,setReading]=useState(true);
  const revision=useRouteRevision(reading);
  const sequence=useRef(0);
  const refresh=useCallback(async()=>{
    const current=++sequence.current;
    setReading(true);
    try{
      const value=await api<Settings>('/api/analysis');
      if(current===sequence.current)setSettings(value);
    }catch{
      if(current===sequence.current)setSettings(null);
    }finally{
      if(current===sequence.current)setReading(false);
    }
  },[api]);
  useEffect(()=>{
    void refresh();
    return()=>{sequence.current++;};
  },[refresh,revision]);
  function rememberConsent(confirmed:Config) {
    setSettings(current=>current&&({...current,configurations:current.configurations.map(item=>
      item.provider===confirmed.provider&&item.revision===confirmed.revision?{...item,sharingConfirmed:true,detailsAllowed:true}:item)}));
  }
  return {settings:resolved??null,pending:resolved===undefined,unavailable:resolved===null,refresh,rememberConsent};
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

type PanelProps={
  api:LedgerApi;month:string;through?:string;period?:{from:string;to:string};
  identity?:HomeNavigation['identity'];evidence?:EvidenceScope;visit?:AskVisit;onEvidence?:(scope:EvidenceScope,visit:AskVisit)=>void;
  reportingTimezone?:string;preferredCurrency?:string|null;accountIds?:string[];
};
function askScope({evidence,identity,accountIds,reportingTimezone,preferredCurrency}:PanelProps,from:string,to:string,pending:boolean){
  if(pending)return;
  if(evidence?.selection)return evidence;
  if(!identity || !accountIds)return;
  if(reportingTimezone)return defaultAsk(identity,{accountIds,timeZone:reportingTimezone,currency:preferredCurrency??null},from,to);
}

function useAskScope(props:PanelProps,{start,end}:ReturnType<typeof periodBounds>,pending:boolean){
  const {visit,onEvidence}=props;
  const [chosen,setChosen]=useState<ChosenPeriod|null>(visit?.chosen??null);
  const [keep]=useState(()=>scopeKeeper(visit?.evidence));
  const scope=keep(withPeriod(askScope(props,start,end,pending),chosen));
  const open=onEvidence&&scope&&((target:EvidenceScope)=>onEvidence(target,{evidence:scope,chosen}));
  return {scope,setChosen,open};
}

function AnalysisIntro(){
  const { t } = useWebLanguage();
  return <><h2>{t("Prepare an analysis")}</h2><p>{t("Compare confirmed spending with the previous month.")}</p></>;
}

function MerchantSharing({checked,busy,onChange}:{checked:boolean;busy:boolean;onChange(value:boolean):void}){
  const {t}=useWebLanguage();
  const description=useId();
  return <>
    <label className="analysis-check"><input type="checkbox" checked={checked} disabled={busy} aria-describedby={description} onChange={e=>onChange(e.target.checked)}/> {t("Share merchant summaries with AI")}</label>
    <p id={description}>{t("Merchant names, totals and payment counts for this request.")}</p>
  </>;
}

function periodBounds(month:string,period?:PanelProps['period'],through=monthEnd(month)){
  return {start:period?.from??month+'-01',end:period?.to??through};
}

function AnalysisSetupBody({context,onEvidence,api,periods}:{periods?:AskPeriod[];
  context:ReturnType<typeof askContext>;onEvidence?:(scope:EvidenceScope)=>void;api:LedgerApi;
}){
  return <>
    {context&&<AskLedger key={JSON.stringify([context.identity,context.evidence])} api={api} context={context} onEvidence={onEvidence} periods={periods}/>}
  </>;
}

export function AnalysisPanel(props:PanelProps) {
  const {api,month,through,period,identity,evidence}=props;
  const { t, language } = useWebLanguage();
  const confirmProvider:ConfirmProvider = provider => window.confirm(`${t('Allow AI?')}\n\n${aiConsentMessage(provider,language)}`);
  const {start,end}=periodBounds(month,period,through);
  const {preview,answer,invalidate,run}=useAnalysisRequest(api,confirmProvider);
  const {operation,error,action}=useAnalysisAction();
  const {settings,pending,unavailable,refresh,rememberConsent}=useAnalysisSettings(api);
  const [provider,setProvider]=useState<Provider>('openai');
  const [from,setFrom]=useState(start),[to,setTo]=useState(end);
  const [shareMerchants,setShareMerchants]=useState(false);
  const [detail,setDetail]=useState(false),[mode,setMode]=useState<'budget'|'ledger'>('ledger'),[monthlyOpen,setMonthlyOpen]=useState(false);
  const {scope,setChosen,open}=useAskScope(props,{start,end},pending);
  const busy=operation!==null;
  const {configurations,configuration,canRun}=providerControls(settings,provider,busy);
  useEffect(()=>{setFrom(start);setTo(end);invalidate();},[start,end,invalidate]);
  const merchantPatterns:MerchantPatterns=shareMerchants?'share':'local';
  const selection={provider,from,to,detail,mode,comparePreviousMonth:true,usePreferredCurrency:true,merchantPatterns};
  const newAnalysis=()=>{setShareMerchants(false);invalidate();};
  if(answer)return <AnalysisResults preview={preview} answer={answer} onNew={newAnalysis}/>;
  const context=askContext(identity,scope,configuration);
  const hasSelection=Boolean(evidence?.selection);
  return <section className="budget-section analysis-setup">
    <AnalysisSetupBody context={context} onEvidence={open} api={api} periods={askPeriods(scope,setChosen)}/>
    <AnalysisError message={settingsError(error,unavailable)}/>
    <AnalysisSettings provider={provider} setProvider={next=>{setProvider(next);invalidate();}} configurations={configurations}
      busy={busy}
      onSave={(input,clear)=>void action(async()=>{
        if(!await saveProviderKey(confirmProvider,api,input,configuration))return;
        clear();invalidate();await refresh();
      })}
      onRemove={name=>void action(async()=>{await send(api,'/configuration/'+name,'DELETE');invalidate();await refresh();})}/>
    {!hasSelection&&<button type="button" className="analysis-monthly-trigger" aria-haspopup="dialog" onClick={()=>setMonthlyOpen(true)}>
      {askCopy(language).t('monthly')}<ChevronRight size={20} aria-hidden="true"/>
    </button>}
    {monthlyOpen&&!hasSelection&&<PulseSheet label={askCopy(language).t('monthly')} onClose={()=>setMonthlyOpen(false)}>
      <AnalysisIntro/><div className="budget-form">
        <label>{t("Analysis")}<select value={mode} onChange={e=>{setMode(e.target.value as 'budget'|'ledger');invalidate();}}><option value="budget">{t("Budget")}</option><option value="ledger">{t("Full ledger")}</option></select></label>
        <DateField label={t("From")} value={from} onValueChange={value=>{setFrom(value);invalidate();}}/>
        <DateField label={t("To")} value={to} onValueChange={value=>{setTo(value);invalidate();}}/>
        <label className="analysis-check"><input type="checkbox" checked={detail} disabled={busy} onChange={e=>{setDetail(e.target.checked);invalidate();}}/> {t("Include transaction details")}</label>
        <MerchantSharing checked={shareMerchants} busy={busy} onChange={value=>{setShareMerchants(value);invalidate();}}/>
        <button type="button" disabled={!canRun} onClick={()=>void action(()=>run(selection,configuration,rememberConsent),'analysis')}>{t("Run analysis")}</button>
      </div>
    </PulseSheet>}
    {operation==='analysis'&&<p role="status">{t("Running analysis…")}</p>}
  </section>;
}
