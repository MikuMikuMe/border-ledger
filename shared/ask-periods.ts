import {getReportWindows,type ReportingTimezone} from '../src/domain/reporting';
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
function monthEnd(day:string,offset:number){
  return new Date(Date.UTC(Number(day.slice(0,4)),Number(day.slice(5,7))-1+offset,0)).toISOString().slice(0,10);
}
export function askPeriods(evidence:EvidenceScope|undefined,choose:(value:ChosenPeriod)=>void):AskPeriod[]|undefined{
  const selection=evidence?.selection;
  if(!selection||!wholePeriod(evidence))return;
  const [,week,month]=getReportWindows(new Date(),selection.timeZone as ReportingTimezone),last=monthEnd(month.start,0);
  const choices:(ChosenPeriod&{label:AskPeriod['label']})[]=[{key:'week',label:'week',from:week.start,to:week.end},{key:'month',label:'month',from:month.start,to:month.end},
    {key:'month',label:'lastMonth',from:last.slice(0,8)+'01',to:last}];
  return choices.map(({label,...item})=>({key:label,label,selected:selection.from===item.from&&selection.to===item.to,onSelect:()=>choose(item)}));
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
  const {key,from,to}=chosen;
  return {returnKey:evidence.returnKey,periodKey:key,selection:{...evidence.selection,from,to,revision:undefined,coverage:undefined}};
}
