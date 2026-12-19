import {matchesSelection,validChartSelection,type ChartSelection} from './chart-evidence';
import {matches} from './pulse-operations';
import {validDateRange} from '../src/domain/reporting';
import {budgetFacts,type BudgetReader} from './ask-budget';
import {compareCharts} from './chart-comparison';
import type {EvidenceScope,HomeNavigation} from './pulse-navigation';
import type {ReportEvidenceRow} from './report-evidence';
import {previousChartPeriod} from './spending-periods';
import type {ChartSeries} from './spending-series';

export type AskIdentity=NonNullable<HomeNavigation['identity']>;
export type AskReader=(selection:ChartSelection,signal?:AbortSignal)=>Promise<ChartSeries|null>;
type AskFacts=Awaited<ReturnType<typeof askFacts>>;
export type AskAnswer=ReturnType<typeof askAnswer>;

export type AskDefaults={accountIds:string[];currency:string|null;timeZone:string};
export function defaultAsk(identity:AskIdentity,defaults:AskDefaults,from:string,to:string):EvidenceScope{
  return {periodKey:from.endsWith('-01')?'month':'custom',selection:{
    from,to,ownerId:identity.userId,ledgerId:identity.ledgerId,accountIds:defaults.accountIds,timeZone:defaults.timeZone,
    reportingCurrency:defaults.currency,timeBasis:'accounting_date',lens:'confirmed',transferPolicy:'exclude',
    filters:{currency:null,category:null},
  }};
}

export function ownsSelection(identity:AskIdentity,scope:ChartSelection){
  return matches(scope,{ownerId:identity.userId,ledgerId:identity.ledgerId});
}

function validEvidence(identity:AskIdentity,scope:ChartSelection,day=scope.from){
  return validChartSelection(scope) && ownsSelection(identity,scope)
    && validDateRange(scope.from,day) && day<=scope.to;
}

export function askSelection(identity:AskIdentity,evidence:EvidenceScope){
  const {selection,day}=evidence;
  if(!selection || !validEvidence(identity,selection,day))throw Error('scope');
  if(evidence.budgetMode)checkBudgetSelection(evidence,selection);
  return selection;
}

function checkBudgetSelection(evidence:EvidenceScope,scope:ChartSelection){
  const month=scope.to.slice(0,7);
  const wholeCategory=scope.filters.category && !scope.filters.currency;
  const monthToDate=matches(scope,{lens:'confirmed',from:month+'-01'});
  const unfiltered=!evidence.paymentId && !evidence.day;
  if(![wholeCategory,monthToDate,unfiltered,Number.isSafeInteger(evidence.budgetRevision)].every(Boolean))throw Error('budget');
}

async function previousChart(selection:ChartSelection,evidence:EvidenceScope,read:AskReader,signal?:AbortSignal){
  if([evidence.day,evidence.paymentId,evidence.budgetMode].some(Boolean))return null;
  const window=previousChartPeriod(selection,evidence.periodKey??'custom');
  if(!window)return null;
  const prior={...selection,...window,revision:undefined,coverage:undefined};
  const chart=await read(prior,signal);
  if(chart && !matchesSelection(chart.scope,prior))throw Error('scope');
  return chart;
}

function coveredLane(current:ChartSeries){
  const lane=current.lanes.length===1?current.lanes[0]:null;
  if(!lane || lane.totalMinor===null)throw Error('coverage');
  return lane;
}

function selectedRows(current:ChartSeries,evidence:EvidenceScope){
  const lane=coveredLane(current);
  const day=evidence.day?lane.rows.filter(row=>row.date===evidence.day):lane.rows;
  if(!evidence.paymentId)return {rows:day,currency:lane.currency};
  const rows=day.filter(row=>row.id===evidence.paymentId);
  if(rows.length!==1)throw Error('scope');
  return {rows,currency:lane.currency};
}

type ReadOptions={signal?:AbortSignal;budget?:BudgetReader};

async function readPlan(evidence:EvidenceScope,rows:readonly ReportEvidenceRow[],options:ReadOptions){
  const {selection,budgetMode}=evidence;
  if(!budgetMode || !selection)return null;
  const view=await options.budget?.(selection.from.slice(0,7),budgetMode,options.signal);
  return budgetFacts(evidence,view,rows);
}

export async function askFacts(identity:AskIdentity,evidence:EvidenceScope,read:AskReader,options:ReadOptions={}){
  const {signal}=options;
  const selection=askSelection(identity,evidence);
  const current=await read(selection,signal);
  if(!current || !matchesSelection(current.scope,selection))throw Error('scope');
  if(signal?.aborted)throw Error('scope');
  const {rows,currency}=selectedRows(current,evidence);
  const budget=await readPlan(evidence,rows,options);
  const previous=await previousChart(current.scope,evidence,read,signal);
  const comparison=compareCharts(current,previous,evidence.periodKey??'custom');
  return {current,comparison,rows,previousRows:comparison?previous!.lanes[0].rows:[],currency,budget};
}

function excludedName(question:string,rows:readonly ReportEvidenceRow[]){
  const match=question.trim().match(/(?:\b(?:exclude|excluding|without|leave out|sans|sin|exclure|excluir)\s+|(?:排除|不含|除外)\s*)(.+?)\s*[?？.!。]*$/iu);
  if(!match)return null;
  const query=match[1].trim().toLowerCase();
  const names=[...new Set(rows.map(row=>row.merchant))];
  const exact=names.find(name=>name.toLowerCase()===query);
  if(exact)return exact;
  const matches=names.filter(name=>name.toLowerCase().split(/\s+/).includes(query));
  if(matches.length!==1)throw Error('merchant');
  return matches[0];
}

function safeAmount(amount:number){
  if(!Number.isSafeInteger(amount))throw Error('coverage');
  return amount;
}

function sum(rows:readonly ReportEvidenceRow[]){
  return safeAmount(Number(rows.reduce((total,row)=>total+BigInt(row.convertedMinorUnits??row.spendingMinorUnits),0n)));
}

function scenarioRows(facts:AskFacts,question:string,omit?:string){
  const all=[...facts.rows,...facts.previousRows];
  const scenario=omit??excludedName(question,all);
  if(scenario!==null && !all.some(row=>row.merchant===scenario))throw Error('merchant');
  const rows=facts.rows.filter(row=>row.merchant!==scenario);
  const previousRows=facts.previousRows.filter(row=>row.merchant!==scenario);
  return {scenario,rows,previousRows};
}

export function askAnswer(facts:AskFacts,question:string,omit?:string){
  const {comparison,currency}=facts;
  const {scenario,rows,previousRows}=scenarioRows(facts,question,omit);
  const total=sum(rows);
  const delta=comparison?safeAmount(total-sum(previousRows)):null;
  return {currency,total,delta,scenario,rows,previousRows,scope:facts.current.scope,comparison,budget:scenario?null:facts.budget};
}
