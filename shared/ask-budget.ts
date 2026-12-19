import {budgetSum} from '../src/domain/budget-tracking';
import {isAmount,isRecord} from './chart-evidence';
import {matches} from './pulse-operations';
import type {EvidenceScope} from './pulse-navigation';
import type {ReportEvidenceRow} from './report-evidence';

export type BudgetReader=(month:string,mode:'tracking'|'envelope',signal?:AbortSignal)=>Promise<unknown>;

function invalid():never{throw Error('budget');}
function amount(value:unknown){
  return isAmount(value)?value:invalid();
}

function record(value:unknown){
  return isRecord(value)?value:invalid();
}
function records(value:unknown){
  if(!Array.isArray(value)||!value.every(isRecord))invalid();
  return value;
}

function counted(item:Record<string,unknown>,month:string,category:string){
  if(typeof item.date!=='string')invalid();
  return item.category===category && item.kind!=='income' && item.date.startsWith(month+'-');
}

function checkedPayment(item:Record<string,unknown>,values:Map<string,ReportEvidenceRow>){
  if(typeof item.id!=='string')invalid();
  const row=values.get(item.id);
  if(!row)invalid();
  const activity=-amount(row.convertedMinorUnits);
  if(!matches(item,{date:row.date,activityMinor:activity}))invalid();
  values.delete(row.id);
  return activity;
}

function activityTotal(activity:Record<string,unknown>[],rows:readonly ReportEvidenceRow[],month:string,category:string){
  const values=new Map(rows.map(row=>[row.id,row]));
  const payments:number[]=[];
  for(const item of activity){
    if(!counted(item,month,category))continue;
    payments.push(checkedPayment(item,values));
  }
  if(values.size)invalid();
  return budgetSum(payments);
}

function budgetRow(mode:'tracking'|'envelope',row:Record<string,unknown>,activity:number){
  if(mode==='tracking'){
    const planned=amount(row.plannedMinor),remaining=amount(row.varianceMinor);
    if(row.actualMinor!==-activity || budgetSum([planned,activity])!==remaining)invalid();
    return {mode,planned,remaining};
  }
  const planned=amount(row.assignedMinor),remaining=amount(row.availableMinor);
  if(row.activityMinor!==activity || budgetSum([amount(row.openingMinor),planned,activity])!==remaining)invalid();
  return {mode,planned,remaining};
}

function checkedMode(evidence:EvidenceScope,view:Record<string,unknown>){
  const {budgetMode,selection,budgetRevision}=evidence;
  if(!budgetMode)invalid();
  if((view.mode??'envelope')!==budgetMode)invalid();
  if(!matches(record(view.settings),{preferredMode:budgetMode,revision:amount(budgetRevision),currency:selection?.reportingCurrency}))invalid();
  return budgetMode;
}

function checkedCategory(evidence:EvidenceScope,month:unknown){
  const selection=evidence.selection,category=selection?.filters.category;
  if(!selection||!category)invalid();
  if(month!==selection.from.slice(0,7))invalid();
  return {month,category};
}

function categoryRow(categories:Record<string,unknown>[],mode:'tracking'|'envelope',category:string){
  const eligible=categories.filter(row=>row.category===category && (mode==='envelope'||row.direction==='expense'));
  if(eligible.length!==1)invalid();
  return eligible[0];
}

export function budgetFacts(evidence:EvidenceScope,input:unknown,rows:readonly ReportEvidenceRow[]){
  const view=record(input);
  const mode=checkedMode(evidence,view);
  const summary=record(view.summary);
  const {month,category}=checkedCategory(evidence,summary.month);
  const row=categoryRow(records(summary.categories),mode,category);
  return budgetRow(mode,row,activityTotal(records(view.activity),rows,month,category));
}
