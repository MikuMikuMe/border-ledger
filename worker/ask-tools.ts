import {reportingDateForInstant} from '../src/domain/alert-lifecycle';
import {addPlanDays} from '../src/domain/recurring-plans';
import type {PulseQuestion} from '../shared/pulse-operations';
import {shopKey,type ReportEvidenceRow} from '../shared/report-evidence';
import type {Route} from './ai-http-common';
import {readBills,readPlan} from './ask-context';
import {fundingInputs,readCashAccounts} from './budget-funding';
import {listManualCash} from './budget-inputs';
import {notSupersededAlertTransactionPredicate,readLedgerReport} from './ledger-reports';
import {readLunchFlowBalances} from './lunchflow-balance-store';
import {validDate} from './recurring-plan-validation';

// Read-only questions the AI may put to this ledger before it answers. Nothing here writes, and nothing leaves the ledger's own scope.
export type Look={what:'spending'|'payments'|'income'|'bills'|'cash'|'plan';from?:string;to?:string;by?:Grouping;category?:string;shop?:string;month?:string};
export type LookScope={ask:PulseQuestion;today:string;timeZone:string;currency:string};
const kinds=['spending','payments','income','bills','cash','plan'] as const;
const groupings=['month','week','day','weekday','category','shop'] as const;
type Grouping=typeof groupings[number];
const weekdays=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];

function name(value:unknown){return typeof value==='string'&&value.trim()&&value.length<=120?value.trim():undefined;}
function monthOf(value:unknown){return typeof value==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(value)?{month:value}:{};}
function record(value:unknown){return value&&typeof value==='object'?value as Record<string,unknown>:{};}
function parseLook(item:unknown):Look[]{
  const value=record(item),what=kinds.find(kind=>kind===value.what);
  if(!what)return [];
  const {from,to}=value;
  return [{what,...(validDate(from)?{from}:{}),...(validDate(to)?{to}:{}),by:groupings.find(kind=>kind===value.by),category:name(value.category),shop:name(value.shop),...monthOf(value.month)}];
}
export function parseLooks(input:unknown):Look[]{
  return Array.isArray(input)?input.slice(0,4).flatMap(parseLook):[];
}

// A day as YYYY-MM-DD, in the person's own time zone.
type Day=string;
function range({from,to}:Look,today:Day){
  const end=to&&to<today?to:today,first=from&&from<=end?from:addPlanDays(end,-90);
  const limit=addPlanDays(end,-400);
  return {from:first<limit?limit:first,to:end};
}
const amountOf=(row:ReportEvidenceRow)=>row.convertedMinorUnits??row.spendingMinorUnits;
function weekday(date:Day){return new Date(date+'T00:00:00Z').getUTCDay();}
export const weekdayName=(date:Day)=>weekdays[weekday(date)];
function weekStart(date:Day){return addPlanDays(date,-((weekday(date)+6)%7));}
function monthEnd(date:Day){return addPlanDays(addPlanDays(date.slice(0,7)+'-28',4).slice(0,7)+'-01',-1);}
const labels:Record<Grouping,(row:ReportEvidenceRow)=>string>={
  month:row=>row.date.slice(0,7),
  week:row=>'week of '+weekStart(row.date),
  day:row=>row.date,
  weekday:row=>weekdayName(row.date),
  category:row=>row.category,
  shop:row=>row.merchant,
};
function sameName(value:string,wanted?:string|null){return !wanted||shopKey(value)===shopKey(wanted);}

/** A period as YYYY-MM-DD, in UTC calendar arithmetic so no DST boundary is crossed. */
type Period={from:string;to:string};
// One day, or a few, can hold a single purchase. That is what the switch for single payments is about.
function showsSingles({from,to}:Period,by?:Grouping){
  return by==='day'||addPlanDays(from,by==='weekday'?13:6)>to;
}
// A month or week group cut at an end could hold only one day. Read the whole group instead, never after today.
const groupKind=(by:Grouping|undefined)=>by==='week'?'week':by==='month'||!by?'month':null;
const groupStart=(date:string,kind:Grouping)=>kind==='week'?weekStart(date):date.slice(0,7)+'-01';
const groupEnd=(date:string,kind:Grouping)=>kind==='week'?addPlanDays(weekStart(date),6):monthEnd(date);
function wholeGroups({from,to}:Period,by:Grouping|undefined,today:Day){
  const kind=groupKind(by);
  if(!kind)return {from,to};
  const end=[groupEnd(to,kind),today].sort()[0],limit=addPlanDays(end,-400);
  return {from:[groupStart(from,kind),limit].sort()[1],to:end};
}

/** The one consent covers the whole ledger. An app from before it still sends its two old switches. */
export function wholeLedgerAllowed({merchantSummary,transactionDetails}:Pick<PulseQuestion,'merchantSummary'|'transactionDetails'>){
  return merchantSummary&&transactionDetails;
}
// A category that the AI names wins over the page's, and a list of categories needs them all.
function categoryFor(look:Look,ask:PulseQuestion){
  const page=ask.selection.filters.category;
  if(!wholeLedgerAllowed(ask))return page??look.category;
  return look.category??(look.by==='category'?null:page);
}
async function matching(route:Route,look:Look,{ask,today,timeZone,currency}:LookScope){
  const period=range(look,today),{filters,reportingCurrency}=ask.selection;
  const category=categoryFor(look,ask),includeProvisional=ask.selection.lens==='with_provisional';
  const report=await readLedgerReport(route.db,route.context,{...period,timeZone,reportingCurrency,currency:filters.currency,includeProvisional});
  const usable=(report.rows??[]).filter(row=>row.currency===currency||row.convertedMinorUnits!==null);
  const rows=usable.filter(row=>sameName(row.category,category)&&sameName(row.merchant,look.shop));
  return {period,category,rows,missing:(report.rows??[]).length-usable.length};
}
// Only an app from before the one consent can meet these. Its switches are under Preview fields.
const noSingles={unavailable:'They have not allowed single payments, so ask for a week or longer, for two weeks or longer by weekday, and not by day. They can switch it on under Preview fields.'};
const noShops={unavailable:'They have not allowed shop names. They can switch it on under Preview fields.'};
const largestFirst=new Set<Grouping>(['shop','category','weekday']);
function grouped(rows:readonly ReportEvidenceRow[],by:Grouping){
  const groups=new Map<string,{label:string;totalMinor:number;payments:number}>();
  for(const row of rows){
    const label=labels[by](row),key=shopKey(label),group=groups.get(key)??{label,totalMinor:0,payments:0};
    group.totalMinor+=amountOf(row);group.payments++;groups.set(key,group);
  }
  return [...groups.values()].sort((a,b)=>largestFirst.has(by)?b.totalMinor-a.totalMinor:a.label.localeCompare(b.label));
}
// A long list loses its oldest or its smallest groups, and says how many.
function shownGroups(rows:readonly ReportEvidenceRow[],by:Grouping){
  const all=grouped(rows,by),left=all.length-40;
  if(left<=0)return {groups:all};
  return largestFirst.has(by)?{groups:all.slice(0,40),smallerGroupsNotShown:left}:{groups:all.slice(-40),olderGroupsNotShown:left};
}
function periodFor(look:Look,{ask,today}:LookScope){
  const raw=range(look,today),single=!ask.transactionDetails;
  const period=single?wholeGroups(raw,look.by,today):raw;
  return single&&showsSingles(period,look.by)?null:period;
}
async function spending(route:Route,look:Look,scope:LookScope){
  const named=look.by==='shop'||look.shop;
  if(named&&!scope.ask.merchantSummary)return noShops;
  const period=periodFor(look,scope);
  if(!period)return noSingles;
  const {category,rows,missing}=await matching(route,{...look,...period},scope);
  return {...period,...(category?{category}:{}),totalMinor:rows.reduce((sum,row)=>sum+amountOf(row),0),payments:rows.length,...shownGroups(rows,look.by??'month'),...(missing?{paymentsWithoutRate:missing}:{})};
}
async function payments(route:Route,look:Look,scope:LookScope){
  if(!scope.ask.transactionDetails)return noSingles;
  if(look.shop&&!scope.ask.merchantSummary)return noShops;
  const {period,rows}=await matching(route,look,scope);
  const listed=[...rows].sort((a,b)=>look.by==='day'?b.date.localeCompare(a.date):amountOf(b)-amountOf(a)).slice(0,15);
  return {...period,payments:listed.map(row=>({date:row.date,category:row.category,...(scope.ask.merchantSummary?{shop:row.merchant}:{}),amountMinor:amountOf(row)}))};
}

// The usual gap between pay days says when the next pay will probably come.
function nextPay(days:readonly Day[],today:Day){
  const gaps=days.slice(1).map((day,i)=>(Date.parse(day)-Date.parse(days[i]))/86400000).sort((a,b)=>a-b);
  const gap=gaps.length>1?gaps[Math.floor(gaps.length/2)]:null,next=gap&&gap>=6?addPlanDays(days.at(-1)!,Math.round(gap)):null;
  return next&&next>today?{nextPayProbably:next}:{};
}
// Every month and pay day, summed by the database, so more rows than one page still add up.
async function incomeMonths({db,context}:Pick<Route,'db'|'context'>,today:string,currency:string,from:string){
  const where=`t.ledger_id=? AND t.kind='income' AND t.status='confirmed' AND t.currency=? AND t.date>=? AND t.date<=? AND ${notSupersededAlertTransactionPredicate('t')}`;
  const [months,days]=await Promise.all([
    db.prepare(`SELECT substr(t.date,1,7) AS month,SUM(ABS(t.amount_minor)) AS totalMinor FROM effective_transactions t WHERE ${where} GROUP BY month ORDER BY month`).bind(context.ledgerId,currency,from,today).all<{month:string;totalMinor:number}>(),
    db.prepare(`SELECT DISTINCT t.date FROM effective_transactions t WHERE ${where} ORDER BY t.date`).bind(context.ledgerId,currency,from,today).all<{date:string}>(),
  ]);
  return {received:months.results,days:days.results.map(row=>row.date)};
}
export async function readIncome({db,context}:Route,today:string,currency:string){
  // Whole months only. A month cut in half would look like a smaller pay.
  const from=addPlanDays(today,-190).slice(0,7)+'-01';
  // Pay in another currency is not in these totals. Say so, or it reads as no income.
  const {results:others}=await db.prepare(`SELECT DISTINCT t.currency FROM effective_transactions t WHERE t.ledger_id=? AND t.kind='income' AND t.status='confirmed'
    AND t.currency<>? AND t.date>=? AND t.date<=? AND ${notSupersededAlertTransactionPredicate('t')} ORDER BY t.currency`).bind(context.ledgerId,currency,from,today).all<{currency:string}>();
  const elsewhere=others.length?{alsoReceivedButNotCountedIn:others.map(row=>row.currency)}:{};
  const {received,days}=await incomeMonths({db,context},today,currency,from);
  if(!received.length)return {received:[],...elsewhere};
  return {received,lastPaid:days.at(-1),...nextPay(days,today),...elsewhere};
}
function dayInZone(instant:string,timeZone:string){
  try{return reportingDateForInstant(instant,timeZone);}catch{return instant.slice(0,10);}
}
async function cash({db,context}:Route,now:Date,timeZone:string){
  const [manual,synced,accounts]=await Promise.all([listManualCash(db,context),readLunchFlowBalances(db,context),readCashAccounts(db,context)]);
  // Count each account once, and no credit card, exactly as the budget does.
  const balances=fundingInputs(accounts,manual,synced,now).flatMap(row=>row.sourceMinor===null||row.source==='excluded'?[]:[{currency:row.sourceCurrency,amountMinor:row.sourceMinor,
    source:row.source==='manual'?'typed in by them, may be old':'their bank, seen '+dayInZone(row.observedAt!,timeZone)}]);
  return balances.length?{balances}:{unavailable:'No current cash balance is recorded.'};
}

// The day that says how much of the asked month is left.
function dayIn(month:string|undefined,today:Day){
  const current=today.slice(0,7);
  if(!month||month===current)return today;
  return month<current?monthEnd(month+'-01'):month+'-01';
}

const readers:Record<Look['what'],(route:Route,look:Look,scope:LookScope)=>Promise<unknown>>={
  spending,payments,
  income:(route,_look,{today,currency})=>readIncome(route,today,currency),
  bills:(route,_look,{today,ask})=>readBills(route,today,ask.merchantSummary),
  cash:(route,_look,{timeZone})=>cash(route,new Date(),timeZone),
  plan:async(route,{month,category},{today,ask})=>await readPlan(route,dayIn(month,today),wholeLedgerAllowed(ask)?category??null:ask.selection.filters.category)??{unavailable:'No plan is set for that month.'},
};
const wholeLedger=new Set<Look['what']>(['cash','income','bills']);
// What the question is about, when this look-up would leave it.
function onlyAbout(look:Look,{selection,day,paymentId}:PulseQuestion){
  const inside=selection.filters.category,wide=wholeLedger.has(look.what);
  if(inside){
    const other=look.category&&shopKey(look.category)!==shopKey(inside);
    return wide||other?inside:null;
  }
  if(!wide)return null;
  if(paymentId)return 'one payment';
  return day?'the chosen days':null;
}
async function one(route:Route,look:Look,scope:LookScope):Promise<unknown>{
  const only=wholeLedgerAllowed(scope.ask)?null:onlyAbout(look,scope.ask);
  if(only)return {unavailable:'This question is only about '+only+'.'};
  return readers[look.what](route,look,scope);
}
export async function runLooks(route:Route,looks:readonly Look[],scope:LookScope){
  return Promise.all(looks.map(async look=>{
    const found=await one(route,look,scope).catch(()=>({unavailable:'This could not be read just now.'}));
    return {asked:look,found,refused:Object.hasOwn(Object(found),'unavailable')};
  }));
}
