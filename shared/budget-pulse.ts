import {parsePlanDate} from '../src/domain/recurring-plans';
import {getCurrencyMeta} from '../src/domain/currencies';
import {budgetSum} from '../src/domain/budget-tracking';
import type {BudgetViewData,TrackingViewData,SuggestedCategory,TrackingCategory} from '../src/components/BudgetTypes';
import type {ChartSelection} from './chart-evidence';
import type {HomeNavigation} from './pulse-navigation';
import type {AskReader} from './pulse-ask';
import {budgetFacts} from './ask-budget';

export type PlanView=BudgetViewData|TrackingViewData;
type PlanRow=SuggestedCategory|TrackingCategory;
type Amount=number|null;

function total(values:Amount[]){
  if(values.includes(null))return null;
  try{return budgetSum(values as number[]);}catch{return null;}
}
function spentPercent(planned:Amount,spent:Amount){
  if(planned===null)return null;
  if(planned<=0||spent===null)return null;
  return Math.min(100,Math.max(0,100*spent/planned));
}
function progress(planned:Amount,spent:Amount){
  const remaining=spent===null?null:total([planned,-spent]);
  return {planned,spent,remaining,percent:spentPercent(planned,spent)};
}
export function categoryProgress(row:PlanRow){
  if('plannedMinor' in row)return progress(row.plannedMinor,row.actualMinor);
  return progress(row.assignedMinor,row.activityMinor===null?null:-row.activityMinor);
}
export const beforeBudget=(view:PlanView)=>view.mode!=='tracking'&&view.startMonth>view.summary.month;
export function monthProgress(view:PlanView){
  if(view.mode==='tracking')return progress(view.summary.plannedExpenseMinor,view.summary.actualExpenseMinor);
  const rows=view.summary.categories.map(categoryProgress);
  return progress(total(rows.map(r=>r.planned)),total(rows.map(r=>r.spent)));
}

export function budgetPeriod(month:string,today:string){
  const from=month+'-01';
  const last=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).toISOString().slice(0,10);
  const through=today<from||today>last?last:today;
  const days=today<from?null:Number(last.slice(8))-Number(through.slice(8));
  return {from,last,through,days,today};
}
type Period=ReturnType<typeof budgetPeriod>;
type Plan={id:string;merchant:string;currency:string;amountMinor:string|number;direction:string;enabled:boolean};
type Occurrence={planId:string;status:string;date:string;candidateCount:number};

function isExpected(period:Period,row:Occurrence){
  if(row.status!=='expected'||row.candidateCount!==0)return false;
  parsePlanDate(row.date);
  return row.date>=period.today&&row.date>=period.from&&row.date<=period.last;
}
function recurringAmount(value:Plan['amountMinor']){
  if(!/^\d+$/.test(String(value)))throw Error('Invalid recurring amount');
  const amount=Number(value);
  if(!Number.isSafeInteger(amount)||amount<=0)throw Error('Invalid recurring amount');
  return amount;
}
function commitment(plan:Plan,date:string){
  const amount=recurringAmount(plan.amountMinor);
  if(!getCurrencyMeta(plan.currency))throw Error('Invalid recurring currency');
  return {id:plan.id,date,merchant:plan.merchant,currency:plan.currency,amount};
}

export function commitments(period:Period,plans:Plan[],occurrences:Occurrence[],direction:'expense'|'income'='expense'){
  const enabled=new Map(plans.filter(plan=>plan.enabled&&plan.direction===direction).map(plan=>[plan.id,plan]));
  return occurrences.flatMap(row=>{
    const plan=enabled.get(row.planId);
    return plan&&isExpected(period,row)?[commitment(plan,row.date)]:[];
  }).sort((a,b)=>a.date.localeCompare(b.date));
}

export type BudgetContext={
  entry?:object;home:HomeNavigation;accountIds:string[];timeZone:string;period:Period;view:PlanView;read:AskReader;
};
type ReturnPoint={owner:string;ledger:string;month:string;mode:PlanView['mode'];category:string};
const previous=new WeakMap<object,ReturnPoint>();
export function budgetReturn(entry?:object,home?:HomeNavigation){
  const saved=entry&&previous.get(entry);
  if(!saved)return;
  if(saved.owner!==home?.identity?.userId)return;
  if(saved.ledger===home.identity.ledgerId)return saved;
}

export function openBudgetQuestion(context:BudgetContext,answer:Awaited<ReturnType<typeof budgetQuestion>>){
  const {selection,evidence}=answer;
  if(context.entry)previous.set(context.entry,{owner:selection.ownerId,ledger:selection.ledgerId,month:selection.from.slice(0,7),
    mode:evidence.budgetMode,category:selection.filters.category!});
  context.home.ask(selection,evidence);
}

function matchesBudget(view:PlanView){
  return Number.isSafeInteger(view.settings.revision)&&view.settings.preferredMode===(view.mode??'envelope');
}
export function canAsk(context?:BudgetContext){
  if(!context)return false;
  const {home,view,period}=context;
  return Boolean(home.visible&&home.identity&&period.today>=period.from&&matchesBudget(view));
}

export function expenseScope({home,view,period,timeZone,accountIds}:BudgetContext,category:string):ChartSelection{
  const {userId:ownerId,ledgerId}=home.identity!;
  return {ownerId,ledgerId,accountIds:[...accountIds].sort(),from:period.from,to:period.through,
    timeZone,timeBasis:'accounting_date',lens:'confirmed',transferPolicy:'exclude',reportingCurrency:view.settings.currency,
    filters:{category,currency:null}};
}
export async function budgetQuestion(context:BudgetContext,category:string){
  if(!canAsk(context))throw Error('Budget unavailable');
  const {view,read}=context;
  const chart=await read(expenseScope(context,category));
  if(chart?.scope.coverage!=='complete'||chart.totalMinor===null)throw Error('Incomplete report');
  const evidence={budgetMode:view.settings.preferredMode,budgetRevision:view.settings.revision,periodKey:'month' as const};
  budgetFacts({...evidence,selection:chart.scope},view,chart.lanes[0].rows);
  return {selection:chart.scope,evidence};
}
