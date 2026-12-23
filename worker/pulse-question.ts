import {matches,turnLimits,type PulseQuestion,type PulseText} from '../shared/pulse-operations';
import {fields,integer,invalidPreference,type PulseSettings} from '../shared/pulse-preferences';
import {askAnswer,askFacts,type AskReader} from '../shared/pulse-ask';
import {isAmount,validChartSelection,type ChartSelection} from '../shared/chart-evidence';
import {chartSeries} from '../shared/spending-series';
import type {Route} from './ai-http-common';
import {readableAmounts} from './ai-amounts';
import {askContext} from './ask-context';
import {askRules} from './ask-rules';
import {publicSearch} from './public-search';
import {analysisInputError} from './ai-input-error';
import {readLedgerReport} from './ledger-reports';
import {validateMode} from './budget-planning-store';
import {readTrackingView} from './budget-planning-view';
import {readBudgetView} from './budget-view';
import {settings} from './pulse-preferences';
import {financialAuthorityPredicate} from './financial-authority';
import {applyMerchantAliases,readMerchantAliases,resolveMerchantName} from './merchant-aliases';

function requiredText(value:unknown,limit=2000):string{
  if(typeof value!=='string'||!value.trim())invalidPreference();
  if(value.length>limit)invalidPreference();
  return value;
}

function optionalText(value:unknown,limit?:number){
  return value===undefined?undefined:requiredText(value,limit);
}

const validLenses=new Set<unknown>(['confirmed','with_provisional']);
const validCoverage=new Set<unknown>(['complete','original']);
type Period=Pick<ChartSelection,'from'|'to'>;
function validateBounds(scope:Record<string,unknown>,period:Period){
  if(!matches(scope,period))invalidPreference();
  if(scope.timeBasis!=='accounting_date'||scope.transferPolicy!=='exclude')invalidPreference();
  if(!validLenses.has(scope.lens)||!validCoverage.has(scope.coverage))invalidPreference();
}

function selection(input:unknown,period:Period){
  const scope=fields(input,['ownerId','ledgerId','accountIds','from','to','timeZone','timeBasis','lens','filters','transferPolicy','reportingCurrency','coverage','revision']);
  const filters=fields(scope.filters,['category','currency']);
  validateBounds(scope,period);
  if(!Array.isArray(scope.accountIds))invalidPreference();
  for(const value of [scope.ownerId,scope.ledgerId,scope.revision,...scope.accountIds])requiredText(value);
  if(filters.category!==null)requiredText(filters.category,120);
  const value=scope as ChartSelection;
  if(!validChartSelection(value))invalidPreference();
  return value;
}

function budgetScope({budgetMode,budgetRevision,budgetAmounts}:Record<string,unknown>){
  if([budgetMode,budgetRevision,budgetAmounts].every(value=>value===undefined))return;
  const {planned,remaining}=fields(budgetAmounts,['planned','remaining']);
  if(!isAmount(planned)||!isAmount(remaining))invalidPreference();
  validateMode(budgetMode);
  return {budgetMode,budgetRevision:integer(budgetRevision,0),budgetAmounts:{planned,remaining}};
}

function earlierTurns(input:unknown):Pick<PulseQuestion,'history'>{
  if(input===undefined)return {};
  if(!Array.isArray(input))invalidPreference();
  if(!input.length||input.length>turnLimits.turns)invalidPreference();
  return {history:input.map(value=>{
    const turn=fields(value,['question','answer']);
    return {question:requiredText(turn.question,turnLimits.question),answer:requiredText(turn.answer,turnLimits.answer)};
  })};
}

function reach({lookups,web}:Record<string,unknown>):Pick<PulseQuestion,'lookups'|'web'>{
  if(lookups!==undefined&&lookups!==true)invalidPreference();
  return {...(lookups?{lookups:true as const}:{}),...(web===undefined?{}:{web:publicSearch(web)??invalidPreference()})};
}

export function parseQuestion(input:unknown,from:string,to:string):PulseQuestion{
  const ask=fields(input,['selection','periodKey','question','merchantSummary','transactionDetails','day','throughDay','paymentId','budgetMode','budgetRevision','budgetAmounts','history','lookups','web']);
  const {merchantSummary,transactionDetails}=ask;
  const periodKey=(['today','week','month','custom'] as const).find(key=>key===ask.periodKey)??invalidPreference();
  if(typeof merchantSummary!=='boolean'||typeof transactionDetails!=='boolean')invalidPreference();
  const day=optionalText(ask.day,10),paymentId=optionalText(ask.paymentId),throughDay=optionalText(ask.throughDay,10);
  const extra=reach(ask);
  // The app compares this with what it asked for, field by field in the same order.
  return {selection:selection(ask.selection,{from,to}),periodKey,question:requiredText(ask.question),...extra,merchantSummary,transactionDetails,day,throughDay,paymentId,...budgetScope(ask),...earlierTurns(ask.history)};
}

async function checkedProfile(route:Route,ask:PulseQuestion,provider:PulseText['provider'],revision:string,current?:PulseSettings){
  const profile=current??await settings(route,financialAuthorityPredicate(route.context,'ledger:read'));
  const saved=profile.sharing.find(item=>item.provider===provider && item.configurationRevision===revision);
  if(ask.merchantSummary && !saved?.merchantSummary)invalidPreference();
  if(ask.transactionDetails && !saved?.transactionDetails)invalidPreference();
  return profile;
}

function reviewedRows(rows:ReturnType<typeof askAnswer>['rows'],ask:PulseQuestion,aliases:ReadonlyMap<string,string>){
  if(!ask.transactionDetails)return undefined;
  return rows.map(({date,merchant,category,currency,spendingMinorUnits,convertedMinorUnits,status})=>({
    date,merchant:ask.merchantSummary?resolveMerchantName(merchant,aliases):undefined,category,currency,spendingMinorUnits,convertedMinorUnits,status,
  }));
}

function reviewedMerchants(rows:ReturnType<typeof askAnswer>['rows'],ask:PulseQuestion,aliases:ReadonlyMap<string,string>){
  if(!ask.merchantSummary)return undefined;
  const groups=new Map<string,{merchant:string;total:number;count:number}>();
  for(const row of applyMerchantAliases(rows,aliases)){
    const entry=groups.get(row.merchant)??{merchant:row.merchant,total:0,count:0};
    entry.count++;
    entry.total+=row.convertedMinorUnits??row.spendingMinorUnits;
    if(!Number.isSafeInteger(entry.total))invalidPreference();
    groups.set(row.merchant,entry);
  }
  return [...groups.values()];
}

function scopedReader({db,context}:Route):AskReader{
  return async scope=>{
    const {from,to,timeZone,reportingCurrency,lens,filters}=scope;
    const report=await readLedgerReport(db,context,{from,to,timeZone,reportingCurrency,...filters,includeProvisional:lens==='with_provisional'});
    return chartSeries(report,scope);
  };
}

// A long list of payments is left out when the AI can look them up. The totals always stay.
function fitting(full:string,shorter?:()=>string){
  const fits=(text:string)=>new TextEncoder().encode(text).length<=48000;
  if(fits(full))return full;
  const short=shorter?.();
  if(!short||!fits(short))throw analysisInputError('Select a shorter period');
  return short;
}

export async function questionPrompt(route:Route,ask:PulseQuestion,provider:PulseText['provider'],revision:string,current?:PulseSettings){
  const profile=await checkedProfile(route,ask,provider,revision,current);
  // Canonicalize merchant names per saved aliases (e.g. Metro Inc -> Metro) before grouping.
  // Original transactions are untouched; this only affects the reviewed AI payload.
  const aliases=ask.merchantSummary?await readMerchantAliases(route.db,route.context):new Map<string,string>();
  const facts=await askFacts(route.context,ask,scopedReader(route),{
    budget:(month,mode)=>(mode==='tracking'?readTrackingView:readBudgetView)(route.db,route.context,month),
  }).catch(invalidPreference);
  const answer=askAnswer(facts,ask.question,undefined,false);
  const {from,to,timeZone,lens,filters,transferPolicy}=answer.scope;
  const prior=answer.comparison?.previousScope;
  const budget=answer.budget;
  if(ask.budgetAmounts&&(!budget||!matches(budget,ask.budgetAmounts)))invalidPreference();
  const known=await askContext(route,ask,{from,to,timeZone,currency:answer.currency},profile);
  const lists={merchants:known.shops?undefined:reviewedMerchants(answer.rows,ask,aliases),payments:reviewedRows(answer.rows,ask,aliases),
    previous:prior&&{from:prior.from,to:prior.to,merchants:reviewedMerchants(answer.previousRows,ask,aliases),payments:reviewedRows(answer.previousRows,ask,aliases)}};
  const written=(listed:object)=>JSON.stringify(readableAmounts({
    earlier:ask.history,
    question:ask.question,...known,from,to,timeZone,lens,filters,transferPolicy,day:ask.day,throughDay:ask.throughDay,singlePayment:Boolean(ask.paymentId),webSearch:ask.web,
    currency:answer.currency,budget:budget??undefined,total:answer.total,delta:answer.delta,scenario:Boolean(answer.scenario),...listed,
  },answer.currency));
  const prompt=fitting(written(lists),ask.lookups?()=>written({paymentsNotListed:answer.rows.length}):undefined);
  return {priorRevision:prior?.revision,prompt:askRules(Boolean(ask.lookups),provider==='openai')+'\n'+prompt};
}
