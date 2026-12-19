import type {PulseSettings} from '../shared/pulse-preferences';
import type {PulseTool} from '../shared/pulse-tools';
import type {Route} from './ai-http-common';
import type {Guard} from './pulse-text';
import {readBudgetState} from './budget-planning-store';
import {currentBudgetMonth,readTrackingView} from './budget-planning-view';
import {readBudgetView} from './budget-view';
import {ToolFailure} from './pulse-tool-error';

type OfficialPage={name:string;region:string;url:string;category:string};
type OfferScope={category:string;url:string;revision:number;month:string};
function unavailable():never{throw new ToolFailure('invalid_result');}

function officialPage(raw:string|undefined,name:string,region:string):OfficialPage{
  try{
    const directory:OfficialPage[]=JSON.parse(raw??'[]');
    const matches=directory.filter(row=>row.name===name&&row.region===region);
    if(matches.length!==1||!matches[0].category.trim())unavailable();
    if(!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\/[a-z0-9/_.~-]*$/i.test(matches[0].url))unavailable();
    return matches[0];
  }catch{return unavailable();}
}

function planned(summary:Awaited<ReturnType<typeof readTrackingView>>['summary'],category:string){
  if(summary.actualSavingsMinor===null||summary.plannedSavingsMinor<0)return false;
  if(summary.actualSavingsMinor<=summary.plannedSavingsMinor)return false;
  const expenses=summary.categories.filter(item=>item.direction==='expense');
  if(expenses.some(item=>item.varianceMinor===null||item.varianceMinor<0))return false;
  return expenses.some(item=>item.category===category&&item.plannedMinor>0&&item.varianceMinor!>0);
}
function funded(summary:Awaited<ReturnType<typeof readBudgetView>>['summary'],category:string){
  if(summary.unassignedMinor===null||summary.unassignedMinor<0)return false;
  if(summary.categories.some(item=>item.availableMinor===null||item.availableMinor<(item.targetMinor??0)))return false;
  return summary.categories.some(item=>item.category===category&&item.availableMinor!>(item.targetMinor??0));
}

async function budgetScope({db,context}:Route,category:string){
  const month=await currentBudgetMonth(db,context,new Date());
  const {preferredMode,revision}=await readBudgetState(db,context);
  // Never fetch a missing exchange rate as a side effect of previewing a public search.
  const local={fetcher:async()=>new Response(null,{status:503})};
  const view=preferredMode==='tracking'?await readTrackingView(db,context,month,local):await readBudgetView(db,context,month,local);
  if(view.settings.startMonth>month||view.settings.revision!==revision)unavailable();
  const eligible='mode' in view?planned(view.summary,category):funded(view.summary,category);
  if(!eligible)unavailable();
  return {revision,month};
}

export async function offerScope(route:Route,change:PulseTool,settings:PulseSettings){
  if(change.tool!=='web_search'||change.topic!=='offers')return;
  if(settings.memory.some(item=>item.value.type==='skip_deals'))unavailable();
  const {url,category}=officialPage(route.env.merchantSources,change.name,change.region);
  try{return {url,category,...await budgetScope(route,category)};}
  catch{return unavailable();}
}

export async function stillEligible(route:Route,scope:OfferScope){
  try{
    const next=await budgetScope(route,scope.category);
    return next.month===scope.month&&next.revision===scope.revision;
  }catch{return false;}
}

export function offerGuard(guard:Guard,ledgerId:string,scope?:OfferScope){
  if(!scope)return guard;
  return {sql:guard.sql+` AND EXISTS(SELECT 1 FROM budget_planning_state WHERE ledger_id=? AND revision=?)
    AND NOT EXISTS(SELECT 1 FROM effective_transactions WHERE ledger_id=? AND status='provisional' AND substr(date,1,7)=?)
    AND NOT EXISTS(SELECT 1 FROM recurring_plans WHERE ledger_id=? AND enabled=1 AND direction='expense'
      AND substr(start_date,1,7)<=? AND (end_date IS NULL OR substr(end_date,1,7)>=?))`,
    bindings:[...guard.bindings,ledgerId,scope.revision,ledgerId,scope.month,ledgerId,scope.month,scope.month]};
}
