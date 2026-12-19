import {budgetSum} from '../src/domain/budget-tracking';
import {isRecord} from './chart-evidence';
import type {EvidenceScope} from './pulse-navigation';
import type {ReportEvidenceRow} from './report-evidence';

export type BudgetReader=(month:string,mode:'tracking'|'envelope',signal?:AbortSignal)=>Promise<unknown>;

function invalid():never{throw Error('budget');}
function amount(value:unknown){
  return typeof value==='number' && Number.isSafeInteger(value)?value:invalid();
}

function counted(item:Record<string,unknown>,month:string,category:string){
  if(typeof item.date!=='string')invalid();
  return item.category===category && item.kind!=='income' && item.date.startsWith(month+'-');
}

function activityTotal(activity:unknown[],rows:readonly ReportEvidenceRow[],month:string,category:string){
  const values=new Map(rows.map(row=>[row.id,row]));
  const payments:number[]=[];
  for(const item of activity){
    if(!isRecord(item))invalid();
    if(!counted(item,month,category))continue;
    if(typeof item.id!=='string')invalid();
    const row=values.get(item.id);
    if(!row||item.date!==row.date)invalid();
    if(item.activityMinor!==-amount(row.convertedMinorUnits))invalid();
    values.delete(row.id);
    payments.push(item.activityMinor);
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
  if(!budgetMode||!isRecord(view.settings))invalid();
  if((view.mode??'envelope')!==budgetMode||view.settings.preferredMode!==budgetMode)invalid();
  if(view.settings.revision!==amount(budgetRevision)||view.settings.currency!==selection?.reportingCurrency)invalid();
  return budgetMode;
}

function checkedCategory(evidence:EvidenceScope,month:unknown){
  const selection=evidence.selection,category=selection?.filters.category;
  if(!selection||!category)invalid();
  if(month!==selection.from.slice(0,7))invalid();
  return {month,category};
}

export function budgetFacts(evidence:EvidenceScope,input:unknown,rows:readonly ReportEvidenceRow[]){
  if(!isRecord(input)||!isRecord(input.summary))invalid();
  const mode=checkedMode(evidence,input);
  const {categories}=input.summary;
  const {month,category}=checkedCategory(evidence,input.summary.month);
  if(!Array.isArray(categories)||!Array.isArray(input.activity))invalid();
  const matches=categories.filter(row=>row.category===category && (mode==='envelope'||row.direction==='expense'));
  if(matches.length!==1)invalid();
  return budgetRow(mode,matches[0],activityTotal(input.activity,rows,month,category));
}
