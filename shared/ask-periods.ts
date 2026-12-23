import {getReportWindows,type ReportingTimezone} from '../src/domain/reporting';
import {addPlanDays} from '../src/domain/recurring-plans';
import type {When} from './i18n/ask-when';
import type {EvidenceScope} from './pulse-navigation';
import type {PeriodKey} from './spending-periods';

export type ChosenPeriod={key:PeriodKey;from:string;to:string};
export type AskPeriod={key:string;label:'week'|'month'|'lastMonth';selected:boolean;onSelect():void};

// A question about one day, payment, category or plan keeps its own dates.
export function wholePeriod(evidence?:EvidenceScope){
  if(!evidence?.selection)return true;
  const {day,paymentId,budgetMode,selection}=evidence;
  return ![day,paymentId,budgetMode,selection.filters.category].some(Boolean);
}
/** The dates of a day, week or month right now, in the time zone of the page. */
export function datesOf(when:When,timeZone:string):ChosenPeriod{
  const [{end:today},week,month]=getReportWindows(new Date(),timeZone as ReportingTimezone),day=addPlanDays(today,-1),last=addPlanDays(month.start,-1);
  const periods:Record<When,ChosenPeriod>={
    today:{key:'today',from:today,to:today},yesterday:{key:'custom',from:day,to:day},
    week:{key:'week',from:week.start,to:today},lastWeek:{key:'custom',from:addPlanDays(week.start,-7),to:addPlanDays(week.start,-1)},
    month:{key:'month',from:month.start,to:today},lastMonth:{key:'month',from:last.slice(0,8)+'01',to:last},
  };
  return periods[when];
}
export function askPeriods(evidence:EvidenceScope|undefined,choose:(value:ChosenPeriod)=>void):AskPeriod[]|undefined{
  const selection=evidence?.selection;
  if(!selection||!wholePeriod(evidence))return;
  return (['week','month','lastMonth'] as const).map(label=>{
    const item=datesOf(label,selection.timeZone);
    return {key:label,label,selected:selection.from===item.from&&selection.to===item.to,onSelect:()=>choose(item)};
  });
}
/** What Back needs to open Ask again as it was left. */
export type AskVisit={evidence:EvidenceScope;chosen:ChosenPeriod|null};
// Ask stores its return point under the scope object, so an equal scope must stay the same object.
export function scopeKeeper(first?:EvidenceScope){
  const kept=new Map<string,EvidenceScope>();
  const keep=(scope?:EvidenceScope)=>{
    if(!scope)return;
    const key=JSON.stringify(scope);
    if(!kept.has(key))kept.set(key,scope);
    return kept.get(key);
  };
  keep(first);
  return keep;
}
export function withPeriod(evidence:EvidenceScope|undefined,chosen:ChosenPeriod|null){
  if(!evidence?.selection||!chosen)return evidence;
  if(!wholePeriod(evidence))return evidence;
  return onDates(evidence,evidence.selection,chosen);
}
/** The same page for other dates. A day, a payment or a plan belongs to the old ones; a category stays. */
export function onDates(evidence:EvidenceScope,selection:NonNullable<EvidenceScope['selection']>,{key,from,to}:ChosenPeriod):EvidenceScope{
  return {returnKey:evidence.returnKey,periodKey:key,selection:{...selection,from,to,revision:undefined,coverage:undefined}};
}
