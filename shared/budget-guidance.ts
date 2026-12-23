import {budgetSum} from '../src/domain/budget-tracking';
import {addPlanDays} from '../src/domain/recurring-plans';
import {getReportWindows} from '../src/domain/reporting';
import {budgetFacts} from './ask-budget';
import {canAsk,categoryProgress,commitments,expenseScope,type BudgetContext,type PlanView} from './budget-pulse';
import {matchesSelection} from './chart-evidence';
import {shopKey,type ReportEvidenceRow} from './report-evidence';
import {evidenceAmount} from './spending-series';

type Row=Parameters<typeof categoryProgress>[0];
type Rows=readonly ReportEvidenceRow[];
type Calendar={plans:Parameters<typeof commitments>[1];occurrences:Parameters<typeof commitments>[2]};
export type GuideSource={plan:()=>Promise<PlanView>;calendar:()=>Promise<Calendar>};
type Option={key:string;merchant:string;date:string;amount:number;kind:'reserve'|'omit'};
export type Guide=Awaited<ReturnType<typeof readGuide>>;

function sum(rows:Rows){
  return budgetSum(rows.map(row=>{
    const amount=evidenceAmount(row);
    if(amount===null)throw Error('Missing conversion');
    return amount;
  }));
}

function previousMonths(start:string){
  const date=new Date(start+'T00:00:00Z');
  return [3,2,1].map(offset=>new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()-offset,1)).toISOString().slice(0,7));
}

function completeMonths(months:string[],rows:Rows){
  const periods=months.map(month=>{
    const entries=rows.filter(row=>row.date.startsWith(month+'-'));
    if(!entries.length)return null;
    if(entries.some(row=>row.status!=='confirmed'||evidenceAmount(row)===null))return null;
    const largest=entries.reduce((a,b)=>a.convertedMinorUnits!>b.convertedMinorUnits!?a:b);
    return {month,amount:sum(entries),largest};
  });
  return periods.filter(period=>period!==null);
}

function accountingDay(asOf:string,zone:string){
  if(zone!=='America/Toronto'&&zone!=='Asia/Shanghai')throw Error('Reporting zone');
  return getReportWindows(new Date(asOf),zone)[0].end;
}
function checkedDates({timeZone,period,view}:BudgetContext,next:PlanView){
  const day=accountingDay(next.asOf,timeZone);
  if(day!==period.today)throw Error('Changed day');
  const months=[next.currentMonth,view.currentMonth,view.summary.month];
  if(months.some(month=>month!==day.slice(0,7)))throw Error('Current month only');
}

function verifiedPlan(context:BudgetContext,category:string,next:PlanView,rows:Rows){
  checkedDates(context,next);
  const {view}=context;
  const evidence={budgetMode:view.settings.preferredMode,budgetRevision:view.settings.revision,selection:expenseScope(context,category)};
  const before=budgetFacts(evidence,view,rows),fresh=budgetFacts(evidence,next,rows);
  if(before.planned!==fresh.planned||before.remaining!==fresh.remaining)throw Error('Changed plan');
  return fresh;
}

function option(key:string,kind:Option['kind'],merchant:string,date:string,amount:number):Option{
  return {key:JSON.stringify([kind,key,merchant,date,amount]),kind,merchant,date,amount};
}
function options(rows:Rows,bills:ReturnType<typeof commitments>,currency:string){
  const choices=bills.filter(bill=>bill.currency===currency)
    .map(bill=>option(bill.id,'reserve',bill.merchant,bill.date,bill.amount));
  // A refund already gave this money back. Leaving the purchase out as well would count it twice.
  const refunded=new Set(rows.filter(row=>row.convertedMinorUnits!<0).map(row=>shopKey(row.merchant)));
  const last=rows.filter(row=>row.kind==='expense'&&row.convertedMinorUnits!>0&&!refunded.has(shopKey(row.merchant))).at(-1);
  if(last)choices.push(option(last.id,'omit',last.merchant,last.date,last.convertedMinorUnits!));
  return choices;
}
function scenario(choices:Option[],key:string|undefined,remaining:number){
  if(!key)return null;
  const chosen=choices.find(item=>item.key===key);
  if(!chosen)throw Error('Payment changed');
  return {chosen,after:budgetSum([remaining,chosen.kind==='reserve'?-chosen.amount:chosen.amount])};
}

function unique(keys:string[]){
  return new Set(keys).size===keys.length;
}
function calendarFacts(context:BudgetContext,calendar:Calendar){
  const {plans,occurrences}=calendar;
  const keys=occurrences.map(row=>JSON.stringify([row.planId,row.date]));
  if(!unique(keys)||!unique(plans.map(p=>p.id)))throw Error('Ambiguous bill');
  const bills=commitments(context.period,plans,occurrences);
  const income=commitments(context.period,plans,occurrences,'income')[0];
  const uncertain=occurrences.some(row=>['pending','ambiguous','not_assessable','potentially_missing'].includes(row.status));
  return {bills,income,uncertain};
}

function recentActivity(rows:Rows,period:BudgetContext['period']){
  const start=addPlanDays(period.today,-7);
  const from=start<period.from?period.from:start,to=addPlanDays(period.today,-1);
  const recent=rows.filter(row=>row.date>=from&&row.date<=to);
  return recent.length?{from,to,amount:sum(recent)}:null;
}

async function readSources(context:BudgetContext,row:Row,source:GuideSource,from:string){
  const query={...expenseScope(context,row.category),from,lens:'with_provisional' as const};
  const [report,next,calendar]=await Promise.all([context.read(query),source.plan(),source.calendar()]);
  if(!report||!matchesSelection(report.scope,query))throw Error('Unverified activity');
  return {all:report.lanes[0].rows,next,calendar};
}

export async function readGuide(context:BudgetContext,row:Row,source:GuideSource,choice?:string){
  if(!canAsk(context))throw Error('Budget unavailable');
  const {period,view}=context,months=previousMonths(period.from);
  const {all,next,calendar}=await readSources(context,row,source,months[0]+'-01');
  const current=all.filter(item=>item.date>=period.from);
  const confirmed=current.filter(item=>item.status==='confirmed');
  const plan=verifiedPlan(context,row.category,next,confirmed);
  const planLeft=budgetSum([plan.planned,-sum(confirmed)]);
  // An envelope also holds, or owes, what earlier months left behind.
  const remaining=plan.mode==='envelope'?plan.remaining:planLeft;
  const {bills,income,uncertain}=calendarFacts(context,calendar);
  const currency=view.settings.currency;
  const choices=plan.planned>0?options(confirmed,bills,currency):[];
  return {plan,currency,remaining,planLeft,income,uncertain,choices,scenario:scenario(choices,choice,remaining),
    from:period.from,to:period.through,zone:context.timeZone,recent:recentActivity(confirmed,period),
    history:completeMonths(months,all),refunds:-sum(confirmed.filter(item=>item.kind==='refund')),
    pending:current.filter(item=>item.status==='provisional').length,
    foreign:bills.filter(bill=>bill.currency!==currency),cash:next.mode==='tracking'?undefined:next.summary.cashMinor};
}
