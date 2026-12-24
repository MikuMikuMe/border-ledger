import {useEffect,useMemo,useRef,useState} from 'react';
import {BarChart3,MessageCircle,Settings2} from 'lucide-react';
import type {HomeNavigation} from '../shared/pulse-navigation';
import {comparisonFor,chartAsk,homeIdentityKey,homeSelection,laneTotals,originalLane,readAhead,readDefault,type HomeData,type LaneTotals} from '../shared/pulse-home';
import {homeCopy} from '../shared/i18n/pulse-home';
import {systemMessage} from '../shared/i18n';
import {isRecord,type ChartSelection} from '../shared/chart-evidence';
import type {View} from './workspace-navigation';
import {useWebLanguage} from './i18n/web-language';
import {CategorySpending} from './components/CategorySpending';
import {ChartRangePicker} from './components/ChartRangePicker';
import {CustomWindowPicker} from './components/CustomWindowPicker';
import {SourceConversionNote} from './components/SourceConversionNote';
import type {LedgerApi} from './domain/api';
import type {ReportingTimezone} from './domain/reporting';
import type {ReportWindow,Transaction} from './domain/types';
import type {AppAccount} from './workspace-records';
import {mapApiReport,reportRequestPath,type OverviewReport} from './workspace-report';
import {orderedCurrencies,readWebChart} from './workspace-report-chart';
import {webPulsePreferences} from './pulse-preferences';
import {ChineseBankBandView,OverviewSpendingTotals,OverviewTrend} from './HomeReport';
import {PulseOverview} from './PulseOverview';
import {useRouteRevision} from './workspace-refresh';
import './pulse-home.css';

type Props={
  home:HomeNavigation;ledgerApi:LedgerApi;reportingWindows:ReportWindow[];monthWindow:ReportWindow;
  preferredCurrency:string|null;reportingTimezone:ReportingTimezone;
  transactions:Transaction[];accounts:AppAccount[];
  workspaceStatus:'loading'|'ready'|'error';workspaceError:string|null;
  refreshWorkspace(throwOnFailure?:boolean):Promise<void>;onNavigate(view:View):void;
};
type Report={totals?:LaneTotals|null;data:HomeData|null;summary:OverviewReport|null;month:OverviewReport|null;currencies:string[]};

function containsEvidence(value:unknown){
  return isRecord(value)&&('scope' in value||'rows' in value);
}

function legacyReport(raw:unknown,scope:ChartSelection){
  if(!isRecord(raw))throw Error();
  if([raw,raw.report].some(containsEvidence))throw Error();
  const summary=mapApiReport(raw);
  if(summary?.ledgerId!==scope.ledgerId)throw Error();
  return summary;
}

async function summaryOnly(raw:unknown,scope:ChartSelection,api:LedgerApi,{window,month}:{window:ReportWindow;month:ReportWindow}):Promise<Report>{
  const summary=legacyReport(raw,scope);
  const monthly=window.key==='month'?summary:mapApiReport(await api(reportRequestPath(month,summary.includeProvisional,scope.timeZone as ReportingTimezone,scope.reportingCurrency)));
  return {data:null,summary,month:monthly?.ledgerId===scope.ledgerId?monthly:null,currencies:[]};
}

async function loadReport(api:LedgerApi,scope:ChartSelection,window:ReportWindow,month:ReportWindow):Promise<Report>{
  let raw:unknown;
  const first=readWebChart(async path=>raw=await api(path),scope);
  const read=readAhead(scope,window.key,selection=>readWebChart(async path=>api(path),selection));
  const totals=laneTotals(scope,first,read);
  let current=await first;
  if(!current)return summaryOnly(raw,scope,api,{window,month});
  const summary=mapApiReport(raw);
  const currencies=current.lanes.map(l=>l.currency);
  const currency=originalLane(current);
  if(currency&&currencies.length>1){
    current=await read({...scope,filters:{...scope.filters,currency}});
    if(!current)throw Error();
  }
  return {data:await comparisonFor(current,window.key,read),totals:await totals,summary,month:null,currencies};
}

function useSavedMode(home:HomeNavigation,api:LedgerApi){
  const [settledFor,setSettledFor]=useState<string|null>(null);
  const identityKey=homeIdentityKey(home);
  const fresh=home.visible&&!home.state.defaultApplied;
  useEffect(()=>{
    if(!fresh||!identityKey)return;
    let active=true;
    const session=webPulsePreferences(api);
    const read=session.read.bind(session);
    // readDefault swallows failures without setting defaultApplied, so settle
    // here on any outcome (success, owner mismatch, or offline failure).
    session.read=async()=>{try{return await read();}finally{if(active)setSettledFor(identityKey);}};
    const cleanup=readDefault(home,session);
    return ()=>{active=false;cleanup();};
  },[fresh,identityKey,api]);
  return settledFor===identityKey;
}

type ReportRead={key:string;report:Report|null;time:string;failed?:boolean};
function failedReport(key:string,old?:ReportRead){
  if(old?.key===key&&old.report)return {...old,failed:true};
  return {key,report:null,time:''};
}

function useReports(props:Props,window:ReportWindow){
  const {home,ledgerApi,accounts,workspaceStatus,reportingTimezone,preferredCurrency,monthWindow}=props;
  const selection=homeSelection(home,accounts,window.start,window.end,reportingTimezone,preferredCurrency);
  const key=JSON.stringify([selection,window.key]);
  const [result,set]=useState<ReportRead>();
  const [reload,retry]=useState(0);
  const [busy,setBusy]=useState(false);
  useRouteRevision(busy && home.visible);
  const settledMode=useSavedMode(home,ledgerApi);
  useEffect(()=>{
    if(!selection)return;
    if(workspaceStatus!=='ready'||!home.visible)return;
    let cancelled=false;
    setBusy(true);
    void loadReport(ledgerApi,selection,window,monthWindow).then(report=>{
      if(!cancelled)set({key,report,time:new Date().toLocaleTimeString()});
    },()=>{if(!cancelled)set(old=>failedReport(key,old));}).finally(()=>{if(!cancelled)setBusy(false);});
    return ()=>{cancelled=true;};
  },[key,workspaceStatus,home.visible,ledgerApi,reload,accounts]);
  return {result:result?.key===key?result:undefined,busy,settledMode,refresh:()=>retry(n=>n+1)};
}

function HomeModeButton({mode,text,onToggle}:{mode:HomeNavigation['state']['mode'];text:ReturnType<typeof homeCopy>['text'];onToggle():void}){
  const next=mode==='chart'?'quick':'chart';
  const current=mode==='chart'?'chart':'quick';
  // Visible text names where the press goes; the accessible name starts with it, so voice users hear the target and the view they are leaving.
  return <button type="button" className="home-mode" data-focus="home-mode" aria-label={text(next)+' · '+text(current)} onClick={onToggle}>
    <span data-alternate={text(current)}>{text(next)}</span>
  </button>;
}

function HomeTools({home,reportingWindows,window,scope}:Props&{window:ReportWindow;scope?:ChartSelection}){
  const {mode}=home.state;
  const {t,language}=useWebLanguage();
  const copy=homeCopy(language),{text}=copy;
  const title=text('spending')+' · '+copy.compactPeriod(window.start,window.end);
  const {day,throughDay,label}=chartAsk(home.state,scope,copy);
  return (
    <div className="home-tools">
      <div className="home-period">
        <h1 className="shell-sr">{title}</h1>
        <CustomWindowPicker triggerLabel={title} windows={reportingWindows} selectedWindow={window}
          onPreset={preset=>home.update({preset,day:undefined})}
          onApply={(start,end)=>home.update({preset:'custom',custom:{key:'custom',label:t('Custom'),start,end},day:undefined})}/>
      </div>
      <div className="home-actions">
        <HomeModeButton mode={mode} text={text} onToggle={()=>home.update({mode:mode==='chart'?'quick_look':'chart',defaultApplied:true})}/>
        {/* Quick look keeps its place, so the row breaks alike in both modes and the button beside it stays under the finger. */}
        <button type="button" data-focus="home-ask" className={mode==='chart'?undefined:'home-ask-place'} disabled={!scope||mode!=='chart'} onClick={()=>scope&&home.ask(scope,{periodKey:window.key,day,throughDay})}>
          {label} <MessageCircle size={18}/>
        </button>
      </div>
    </div>
  );
}

function reportCurrencyList(report?:Report|null){
  const summary=report?.summary?.currencyTotals.map(row=>row.currency)??[];
  return [...(report?.currencies??[]),...summary];
}

function useCurrencies({accounts,transactions}:Props,report?:Report|null){
  return useMemo(()=>orderedCurrencies([
    ...accounts.flatMap(a=>a.currencies??[a.currency]),
    ...transactions.map(row=>row.currency),
    ...reportCurrencyList(report),
  ].filter(Boolean)),[accounts,transactions,report]);
}

function SourceCurrencySelect({value,currencies,text,onChange}:{
  value?:string;currencies:string[];text:ReturnType<typeof homeCopy>['text'];onChange(currency:string|undefined):void;
}){
  return <label>{text('source')}<select value={value??''} onChange={e=>onChange(e.target.value||undefined)}>
    <option value="">{text('any')}</option>{currencies.map(unit=><option key={unit}>{unit}</option>)}</select></label>;
}

function RefreshStatus({busy,time,text,retry}:{busy:boolean;time?:string;text:ReturnType<typeof homeCopy>['text'];retry():void}){
  const label=busy?text('loading'):time&&text('updated',time);
  return <div className="home-refresh">
    <small role="status">{label}</small>
    <button type="button" className="home-refresh-button" onClick={retry} disabled={busy} aria-label={text('refresh')}>
      {text('refresh')}
    </button>
  </div>;
}

function filterSummaryParts(state:HomeNavigation['state'],text:ReturnType<typeof homeCopy>['text']){
  const {currency,includeProvisional,grouping}=state;
  return [text('filters'),currency,includeProvisional&&text('pending'),grouping!=='daily'&&text(grouping)].filter(Boolean).join(' · ');
}

function OriginalToggle({preferredCurrency,original,text,onToggle}:{
  preferredCurrency:string|null;original?:boolean;text:ReturnType<typeof homeCopy>['text'];onToggle():void;
}){
  if(!preferredCurrency)return null;
  return <button onClick={onToggle}>{original?text('convert',preferredCurrency):text('original')}</button>;
}

function ReportOptions(props:Props&{hasChart:boolean;currencies:string[];busy:boolean;retry():void;time?:string}){
  const {home,currencies,busy,retry,time,preferredCurrency}=props;
  const {includeProvisional,grouping}=home.state;
  const {text}=homeCopy(useWebLanguage().language);
  return <div className="home-options">
    <details>
      <summary>{filterSummaryParts(home.state,text)}</summary>
      <div className="home-controls">
      <label><input type="checkbox" checked={includeProvisional}
        onChange={event=>home.update({includeProvisional:event.target.checked,day:undefined})}/>{text('provisional')}</label>
      <small>{text('provisionalHelp')}</small>
      <SourceCurrencySelect value={home.state.currency} currencies={currencies} text={text} onChange={currency=>home.update({currency,day:undefined})}/>
      <OriginalToggle preferredCurrency={preferredCurrency} original={home.state.original} text={text} onToggle={()=>home.update({original:!home.state.original,day:undefined})}/>
      {props.hasChart&&<ChartRangePicker range={grouping} onChange={next=>home.update({grouping:next,day:undefined})}/>}
      </div>
    </details>
    <RefreshStatus busy={busy} time={time} text={text} retry={retry}/>
  </div>;
}

function HomeSkeleton(){
  return <div className="home-layout" aria-hidden="true">
    <div className="home-primary">
      <div className="home-skeleton home-sk-hero"/>
      <div className="home-skeleton home-sk-delta"/>
      <div className="home-skeleton home-sk-chart"/>
      <div className="home-skeleton home-sk-axis"/>
      <div className="home-skeleton home-sk-reason"/>
    </div>
    <div className="home-evidence">
      <div className="home-skeleton home-sk-subhead"/>
      {[0,1,2].map(index=><div className="home-sk-row" key={index}>
        <div className="home-skeleton home-sk-tile"/>
        <div className="home-sk-lines">
          <div className="home-skeleton home-sk-line-strong"/>
          <div className="home-skeleton home-sk-line-small"/>
        </div>
        <div className="home-skeleton home-sk-amount"/>
      </div>)}
    </div>
  </div>;
}

function HomeError({workspaceStatus,workspaceError,retry}:Pick<Props,'workspaceStatus'|'workspaceError'>&{retry():void}){
  const {t,language}=useWebLanguage(),{text}=homeCopy(language);
  return <div role="alert">{text('error')} {workspaceStatus==='error'&&workspaceError&&systemMessage(t,workspaceError)} <button onClick={retry}>{text('retry')}</button></div>;
}

function hasPayments(data?:HomeData|null){
  return !!data?.current.lanes[0]?.rows.length;
}

function HomeBody(props:Props&{explanation:boolean;explain(open:boolean):void;currencies:string[];window:ReportWindow;report?:Report|null;retry():void;awaitingDefault?:boolean}){
  const {home,report,window,retry}=props;
  const {text}=homeCopy(useWebLanguage().language);
  if(props.workspaceStatus==='error'||report===null)return <HomeError {...props} retry={retry}/>;
  if(!report||props.awaitingDefault)return <div className="home-wait" role="status" aria-label={text('loading')} aria-busy="true">
    <span className="shell-sr">{text('loading')}</span>
    <HomeSkeleton/></div>;
  if(!report.data)return <SummaryOnly {...props} window={window} report={report}/>;
  if(!props.accounts.length&&!hasPayments(report.data))return <FirstUse onNavigate={props.onNavigate}/>;
  return <PulseOverview home={home} totals={report.totals} data={report.data} api={props.ledgerApi} refresh={retry}
    currencies={props.currencies}
    explanation={props.explanation} explain={props.explain} target={props.preferredCurrency}
    onChanged={()=>props.refreshWorkspace(true)}/>;
}

function FirstUse({onNavigate}:{onNavigate:Props['onNavigate']}){
  const {t}=useWebLanguage();
  return <section className="home-empty">
    <h2>{t('No confirmed activity yet')}</h2>
    <p>{t('Your private workspace is connected, but there are no ledger records to summarize. Connect a source or import a statement to begin.')}</p>
    <button onClick={()=>onNavigate('accounts')}>{t('Accounts & settings')}</button>
    <button onClick={()=>onNavigate('imports')}>{t('Import & review')}</button>
  </section>;
}

function periodWindow({home,reportingWindows,monthWindow}:Props){
  const {preset,custom}=home.state;
  return (preset==='custom'?custom:reportingWindows.find(item=>item.key===preset))??monthWindow;
}

function RefreshFailure({result,busy,retry}:{result?:ReportRead;busy:boolean;retry:()=>void}){
  const {t}=useWebLanguage();
  if(!result?.failed||busy)return null;
  return <div role="alert">{t('Refresh failed. Try again.')} <button type="button" onClick={retry}>{t('Retry')}</button></div>;
}

function HomeFooterLinks({onNavigate}:{onNavigate:Props['onNavigate']}){
  const {t}=useWebLanguage();
  return <div className="home-controls">
    <button onClick={()=>onNavigate('wealth')}>{t('Open Wealth')} <BarChart3 size={16}/></button>
    <button onClick={()=>onNavigate('accounts')}>{t('Currency and dates')} <Settings2 size={16}/></button>
  </div>;
}

function retryHome({workspaceStatus,refreshWorkspace}:Props,refresh:()=>void,result?:ReportRead){
  const shown=result?.report&&!result.failed;
  // A report can fail because an account was added elsewhere, so the account list is read again too.
  if(workspaceStatus==='error'||!shown)void refreshWorkspace();
  if(workspaceStatus!=='error')refresh();
}

/** Returning from one of its payments opens the explanation again. */
function useExplanation(home:HomeNavigation){
  const [open,set]=useState(()=>home.state.focus?.startsWith('comparison-')??false);
  const closed=useRef(false);
  const explain=(next:boolean)=>{
    closed.current=!next;
    if(!next)home.update({focus:undefined});
    set(next);
  };
  // The button that opened the explanation exists again only after the overview returns.
  useEffect(()=>{if(closed.current)document.querySelector<HTMLElement>('[data-focus="home-comparison"]')?.focus();},[open]);
  return [open,explain] as const;
}

// Quick look answers one question. The chart keeps every detail and filter.
function quickLook({state}:HomeNavigation,data?:HomeData|null){
  return state.mode==='quick_look'&&hasPayments(data);
}
function hasFilter({currency,includeProvisional,original}:HomeNavigation['state']){
  return !!currency||includeProvisional||!!original;
}
// An explanation or a finished visit stands alone.
function standsAlone({state}:HomeNavigation,data:HomeData|null|undefined,explanation:boolean){
  return state.done||explanation&&!!data?.comparison;
}
// What stands beside the overview.
// A filter changes the total, so Quick look must say that one is on.
function homeParts(home:HomeNavigation,data:HomeData|null|undefined,explanation:boolean,settledMode:boolean){
  const {state}=home;
  const alone=standsAlone(home,data,explanation);
  const quick=quickLook(home,data);
  return {scope:data?.current.scope,tools:!alone,options:!alone&&(!quick||hasFilter(state)),details:!alone&&!quick,awaitingDefault:!state.defaultApplied&&!settledMode};
}

export function HomeOutlet(props:Props){
  const {home}=props;
  const window=periodWindow(props);
  const {result,busy,settledMode,refresh}=useReports(props,window);
  const report=result?.report;
  const currencies=useCurrencies(props,report);
  const [explanation,explain]=useExplanation(home);
  if(!home.visible||!home.identity)return null;
  const retry=()=>retryHome(props,refresh,result);
  const {scope,tools,options,details,awaitingDefault}=homeParts(home,report?.data,explanation,settledMode);
  return <div className="home-pulse">
    {tools&&<HomeTools {...props} window={window} scope={scope}/>}
    <RefreshFailure result={result} busy={busy} retry={retry}/>
    <HomeBody {...props} currencies={currencies} window={window} report={report} retry={retry} awaitingDefault={awaitingDefault} explanation={explanation} explain={explain}/>
    {options&&<ReportOptions {...props} hasChart={!!scope} currencies={currencies} busy={busy} retry={retry} time={result?.time}/>}
    {details&&<><Breakdown {...props} report={report} scope={scope}/>
    <HomeFooterLinks onNavigate={props.onNavigate}/></>}
  </div>;
}

function Breakdown({report,home,accounts,scope,ledgerApi,refreshWorkspace}:Props&{report?:Report|null;scope?:ChartSelection}){
  return <>
    {report?.summary&&<ReportNotes report={report.summary} home={home} showCoverage={!!scope}/>}
    {scope&&<CategorySpending api={ledgerApi} accounts={accounts} from={scope.from} to={scope.to} currency={scope.filters.currency}
      timeZone={scope.timeZone} includeProvisional={home.state.includeProvisional} reportingCurrency={scope.reportingCurrency} refreshVersion={report}
      onChanged={()=>refreshWorkspace(true)}/>}
  </>;
}

function ReviewCallout({count,onClick}:{count:number;onClick():void}){
  const {t}=useWebLanguage();
  if(count<=0)return null;
  return <button className="outline-button review-callout" onClick={onClick}>
    {t(count===1?'{count} record needs review':'{count} records need review',{count})}</button>;
}

function CoverageNote({report,includeProvisional,show}:{report:OverviewReport;includeProvisional:boolean;show:boolean}){
  const {t}=useWebLanguage();
  if(!show||!report.reportingCurrency)return null;
  return <details><summary>{t('Rate coverage')}</summary>
    <SourceConversionNote report={report} includeProvisional={includeProvisional}/>
    <p>{t('Frankfurter daily rates locked to purchase dates.')}</p></details>;
}

function ReportNotes({report,home,showCoverage}:{report:OverviewReport;home:HomeNavigation;showCoverage:boolean}){
  const {t}=useWebLanguage();
  return <>
    {showCoverage&&<p className="spending-basis"><strong>{t(home.state.includeProvisional?'Confirmed + provisional':'Confirmed only')}</strong><span>{t('Transfers excluded, refunds netted')}</span></p>}
    <ReviewCallout count={report.reviewCount} onClick={home.review}/>
    {report.fx.chineseBankBand&&<ChineseBankBandView band={report.fx.chineseBankBand}/>}
    <CoverageNote report={report} includeProvisional={home.state.includeProvisional} show={showCoverage}/>
  </>;
}

function SummaryOnly({home,window,report,preferredCurrency,accounts,reportingTimezone}:Props&{window:ReportWindow;report:Report}){
  if(!report.summary)return null;
  const selection=homeSelection(home,accounts,window.start,window.end,reportingTimezone,preferredCurrency);
  if(!selection)return null;
  const options={report:report.summary,selectedWindow:window,preferredCurrency,includeProvisional:home.state.includeProvisional};
  return <>
    <OverviewSpendingTotals {...options} monthReport={report.month??report.summary}/>
    <OverviewTrend {...options} home={home} showDay={(day,currency)=>home.openActivity({day,periodKey:window.key,selection:selection.reportingCurrency?selection:{...selection,filters:{...selection.filters,currency}}})}/>
  </>;
}
