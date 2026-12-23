import {addPlanDays} from '../src/domain/recurring-plans';
import {getReportWindows,type ReportingTimezone} from '../src/domain/reporting';
import type {PulseQuestion} from '../shared/pulse-operations';
import type {PulseSettings} from '../shared/pulse-preferences';
import {shopKey,type ReportEvidenceRow} from '../shared/report-evidence';
import type {Route} from './ai-http-common';
import {readBudgetState} from './budget-planning-store';
import {readTrackingView} from './budget-planning-view';
import {readBudgetView} from './budget-view';
import {notSupersededAlertTransactionPredicate,readLedgerReport} from './ledger-reports';
import {readPlanOccurrences} from './recurring-plan-projection';
import {listPlans} from './recurring-plans';
import {readRecurringSummary} from './recurring-store';
import {readIncome,weekdayName,wholeLedgerAllowed} from './ask-tools';

// Leave out what is empty, so the person reviewing the request reads only what is really sent.
function filled(value:unknown):unknown{
  if(Array.isArray(value))return value.map(filled);
  if(!value||typeof value!=='object')return value;
  return Object.fromEntries(Object.entries(value).filter(([,item])=>item!==null&&item!==undefined&&item!==false&&!(Array.isArray(item)&&!item.length)).map(([key,item])=>[key,filled(item)]));
}

// What a person who knows this ledger would know before answering. The ledger does every sum here.
type Scope={from:string;to:string;timeZone:string;currency:string};
const amountOf=(row:ReportEvidenceRow)=>row.convertedMinorUnits??row.spendingMinorUnits;
const sum=(rows:readonly ReportEvidenceRow[])=>rows.reduce((total,row)=>total+amountOf(row),0);
const within=(rows:readonly ReportEvidenceRow[],from:string,to:string)=>rows.filter(row=>row.date>=from&&row.date<=to);

function monthsBefore(day:string,count:number){
  const year=Number(day.slice(0,4)),month=Number(day.slice(5,7))-1;
  return Array.from({length:count},(_,i)=>new Date(Date.UTC(year,month-count+i,1)).toISOString().slice(0,7));
}
function usual(rows:readonly ReportEvidenceRow[],months:readonly string[]){
  return months.length<2?null:Math.round(sum(rows.filter(row=>months.includes(row.date.slice(0,7))))/months.length);
}
function middle(values:number[]){return values.sort((a,b)=>a-b)[Math.floor(values.length/2)];}

type Known={rows:readonly ReportEvidenceRow[];months:readonly string[];today:string;/** Whether amounts of single payments may be told. */singles:boolean};
function groups(current:readonly ReportEvidenceRow[],{rows:all,months,today,singles}:Known,name:(row:ReportEvidenceRow)=>string){
  const keys=new Map(current.map(row=>[shopKey(name(row)),name(row)]));
  return [...keys].map(([key,label])=>{
    const now=current.filter(row=>shopKey(name(row))===key),before=all.filter(row=>shopKey(name(row))===key&&months.includes(row.date.slice(0,7)));
    const paid=now.filter(row=>amountOf(row)>0).map(amountOf);
    return {name:label,totalMinor:sum(now),payments:now.length,largestMinor:singles&&paid.length?Math.max(...paid):null,
      last7DaysMinor:sum(within(all.filter(row=>shopKey(name(row))===key),addPlanDays(today,-6),today)),usualMonthMinor:usual(before,months),usualPaymentMinor:singles&&before.length>2?middle(before.map(amountOf)):null,firstTime:months.length>1&&!before.length};
  }).sort((a,b)=>b.totalMinor-a.totalMinor).slice(0,20);
}

const unread={unavailable:'This could not be read just now.'};
type PlanView=Awaited<ReturnType<typeof readTrackingView>>|Awaited<ReturnType<typeof readBudgetView>>;
function planCategories(view:PlanView,category:string|null){
  const mine=(name:string)=>!category||shopKey(name)===shopKey(category);
  if('mode' in view)return view.summary.categories.filter(row=>row.direction==='expense'&&row.plannedMinor>0&&mine(row.category))
    .map(row=>({name:row.category,plannedMinor:row.plannedMinor,spentMinor:row.actualMinor,leftMinor:row.varianceMinor}));
  return view.summary.categories.filter(row=>(row.assignedMinor>0||row.availableMinor!==0)&&mine(row.category))
    .map(row=>({name:row.category,plannedMinor:row.assignedMinor,spentMinor:row.activityMinor===null?null:-row.activityMinor,leftMinor:row.availableMinor}));
}

export async function readPlan({db,context}:Route,today:string,category:string|null){
  try{
    const {preferredMode}=await readBudgetState(db,context);
    // A missing exchange rate must not start a lookup while somebody reads a preview.
    const local={fetcher:async()=>new Response(null,{status:503})},month=today.slice(0,7);
    const view=preferredMode==='tracking'?await readTrackingView(db,context,month,local):await readBudgetView(db,context,month,local);
    if(view.settings.startMonth>month)return;
    const last=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).toISOString().slice(0,10);
    const categories=planCategories(view,category);
    if(!categories.length)return;
    return {kind:preferredMode==='tracking'?'a monthly plan, not money in the bank':'money already set aside',month,daysLeft:Number(last.slice(8))-Number(today.slice(8)),currency:view.settings.currency,categories};
    // No budget was ever set up. Any other failure is not the same as “none set”.
  }catch(error){return error instanceof RangeError?undefined:unread;}
}

type Due={shop:string;date:string;currency:string;amountMinor:number;direction:string};
// A bill can be planned by the person and also be seen by their bank. That is one bill, not two.
function sameBill(a:Due,b:Due){
  return shopKey(a.shop)===shopKey(b.shop)&&a.currency===b.currency&&a.amountMinor===b.amountMinor&&a.direction===b.direction
    &&addPlanDays(a.date,-7)<=b.date&&b.date<=addPlanDays(a.date,7);
}
type Occurrences=Awaited<ReturnType<typeof readPlanOccurrences>>;
type Recurring=Awaited<ReturnType<typeof readRecurringSummary>>;
function plannedDues(plans:Awaited<ReturnType<typeof listPlans>>,occurrences:Occurrences):Due[]{
  return occurrences.filter(row=>row.status==='expected').flatMap(row=>{
    const plan=plans.find(item=>item.id===row.planId&&item.enabled);
    return plan?[{shop:plan.merchant,date:row.date,currency:plan.currency,amountMinor:plan.amountMinor,direction:plan.direction}]:[];
  });
}
function detectedDues({upcoming}:Recurring):Due[]{
  return upcoming.filter(item=>item.nextExpectedAmountMinor!==null)
    .map(item=>({shop:item.merchantName??'',date:item.predictedNextDate!,currency:item.currency,amountMinor:Math.abs(item.nextExpectedAmountMinor!),direction:'expense'}));
}
// A refund is not a new price.
const paidKinds=new Set<string|undefined>([undefined,'expense','fee']);
function priceChanges({latestPaymentChanges}:Recurring){
  return latestPaymentChanges.slice(0,8).map(item=>{
    const paid=item.memberships.filter(row=>row.status!=='pending'&&row.currency===item.currency&&paidKinds.has(row.kind)).sort((a,b)=>a.date.localeCompare(b.date)).slice(-2);
    return {name:item.merchantName,currency:item.currency,beforeMinor:Math.abs(paid[0]?.amountMinor??0),nowMinor:Math.abs(paid[1]?.amountMinor??0)};
  });
}
export async function readBills({db,context}:Route,today:string,named:boolean){
  try{
    const to=addPlanDays(today,35);
    const [plans,occurrences,summary]=await Promise.all([listPlans(db,context),readPlanOccurrences(db,context,{from:today,to,today}),
      readRecurringSummary(db,context,{startDate:today,endDate:to,today})]);
    const planned=plannedDues(plans,occurrences),seen=detectedDues(summary).filter(item=>!planned.some(plan=>sameBill(plan,item)));
    const all=[...planned,...seen].sort((a,b)=>a.date.localeCompare(b.date));
    const told=(direction:string,count:number)=>all.filter(row=>row.direction===direction).slice(0,count)
      .map(({shop,date,currency,amountMinor})=>({name:named&&shop?shop:undefined,date,currency,amountMinor}));
    return {bills:told('expense',15),income:told('income',3),changes:named?priceChanges(summary):[]};
    // Say so. An empty list would read as “no bills”.
  }catch{return unread;}
}

export function remembered(profile:Pick<PulseSettings,'memory'>){
  const now=Date.now()/1000;
  return profile.memory.filter(item=>item.expiresAt>now).flatMap(({value})=>{
    if(value.type==='note')return [value.text];
    if(value.type==='summary')return ['Prefers '+value.frequency+' summaries'];
    if(value.type==='trend')return ['Wants to follow '+value.topic];
    return value.type==='skip_deals'?['Does not want offers for '+value.topic]:[];
  });
}

// A month counts for every category when the whole ledger has a payment in it, whatever category is asked about.
async function payingMonths(route:Route,selection:PulseQuestion['selection'],from:string,to:string){
  const {filters,lens}=selection,provisional=lens==='with_provisional';
  const sql=`SELECT DISTINCT substr(t.date,1,7) AS month FROM effective_transactions t WHERE t.ledger_id=?
    AND t.kind IN ('expense','refund','fee') AND (t.status='confirmed'${provisional?" OR t.status='provisional'":''})
    AND t.date>=? AND t.date<=?${filters.currency?' AND t.currency=?':''} AND ${notSupersededAlertTransactionPredicate('t')} ORDER BY month`;
  const bindings=[route.context.ledgerId,from,to,...(filters.currency?[filters.currency]:[])];
  const {results}=await route.db.prepare(sql).bind(...bindings).all<{month:string}>();
  return results.map(row=>row.month);
}
async function knownRows(route:Route,{selection,transactionDetails}:PulseQuestion,{from,to,timeZone,currency}:Scope,today:string){
  const {reportingCurrency,filters}=selection,earlier=monthsBefore(today,3);
  const start=[earlier[0]+'-01',from].sort()[0],end=[today,to].sort()[1];
  const [report,paying]=await Promise.all([
    readLedgerReport(route.db,route.context,{from:start,to:end,timeZone,reportingCurrency,currency:filters.currency,category:filters.category,includeProvisional:selection.lens==='with_provisional'}),
    payingMonths(route,selection,earlier[0]+'-01',today),
  ]);
  const all=report.rows??[],rows=all.filter(row=>row.currency===currency||row.convertedMinorUnits!==null);
  return {rows,today,singles:transactionDetails,missing:all.length-rows.length||undefined,months:earlier.filter(month=>paying.includes(month))};
}
function monthTotals({rows,months,today}:Known){
  const now=today.slice(0,7);
  return [...months,now].map(month=>({month,totalMinor:sum(rows.filter(row=>row.date.startsWith(month))),unfinished:month===now||undefined}));
}
// Single payments and single days get no picture of the whole month.
function breadth({day,paymentId,selection}:PulseQuestion){
  const narrow=Boolean(paymentId||day);
  return {narrow,wide:!selection.filters.category&&!narrow};
}
function askedRows({day,throughDay=day}:PulseQuestion,rows:readonly ReportEvidenceRow[],{from,to}:Scope){
  return within(rows,day??from,throughDay??to);
}

function billFacts(bills?:Awaited<ReturnType<typeof readBills>>){
  return bills&&('unavailable' in bills?{bills:bills.unavailable,income:undefined}:bills);
}

function knownIncome(income:Awaited<ReturnType<typeof readIncome>>|undefined,expected:unknown){
  return income||expected?{...income,expected}:undefined;
}

function groupFacts({paymentId,merchantSummary}:PulseQuestion,current:readonly ReportEvidenceRow[],known:Known){
  if(paymentId)return;
  return {categories:groups(current,known,row=>row.category),shops:merchantSummary?groups(current,known,row=>row.merchant):undefined};
}

async function wholeLedgerFacts(route:Route,today:string,currency:string,named:boolean){
  const [bills,income]=await Promise.all([readBills(route,today,named),readIncome(route,today,currency)]);
  return {bills,income};
}

function moneyFacts(whole?:Awaited<ReturnType<typeof wholeLedgerFacts>>){
  if(!whole)return;
  const due=billFacts(whole.bills);
  return {...due,income:knownIncome(whole.income,due?.income)};
}
// Only a question that a plan could answer hears that there is none.
function noPlan(relevant:boolean){return relevant?'none set':undefined;}
function moreLooks(offered:boolean){return offered?['cash balances','income','bills']:undefined;}

export async function askContext(route:Route,ask:PulseQuestion,scope:Scope,profile:PulseSettings){
  const {currency}=scope,{category}=ask.selection.filters,{narrow,wide}=breadth(ask);
  const today=getReportWindows(new Date(),scope.timeZone as ReportingTimezone)[0].end;
  const known=await knownRows(route,ask,scope,today),current=askedRows(ask,known.rows,scope);
  const [plan,whole]=await Promise.all([readPlan(route,today,category),wide?wholeLedgerFacts(route,today,currency,ask.merchantSummary):undefined]);
  return filled({
    today,weekday:weekdayName(today),currency,ratesMissing:known.missing,
    months:narrow?undefined:monthTotals(known),
    ...groupFacts(ask,current,known),
    plan:plan??noPlan(wide||Boolean(category)),canAlsoLookUp:moreLooks(Boolean(ask.lookups)&&(wide||wholeLedgerAllowed(ask))),...moneyFacts(whole),
    aboutThem:remembered(profile),
  }) as Record<string,unknown>;
}
