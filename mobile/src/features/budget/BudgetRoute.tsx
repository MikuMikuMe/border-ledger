import React,{useEffect,useState} from 'react';
import type {HomeNavigation} from '../../../../shared/pulse-navigation';
import {budgetPeriod,budgetReturn,commitments,type PlanView} from '../../../../shared/budget-pulse';
import {getReportWindows} from '../../../../src/domain/reporting';
import NativePreferences from '../../native/specs/NativePreferences';
import NativeLedger from '../../native/specs/NativeLedger';
import NativeBudget from '../../native/specs/NativeBudget';
import {decodeBudgetView} from './decodeBudget';
import NativeRecurring from '../../native/specs/NativeRecurring';
import {readMobileChart} from '../finance/spendingGroups';
import {BudgetInputs,BudgetSymbols} from './BudgetProgress';
import {BudgetScreen} from '../../screens/BudgetScreen';

async function readScope(view:PlanView){
  const [prefs,ledger]=await Promise.all([NativePreferences.readReporting(),NativeLedger.getSnapshot()]);
  const timeZone=prefs.reportingTimezone;
  if(!ledger)throw Error('Missing ledger');
  if(timeZone!=='America/Toronto'&&timeZone!=='Asia/Shanghai')throw Error('Invalid budget scope');
  const today=getReportWindows(new Date(view.asOf),timeZone)[0].end;
  return {view,timeZone,accountIds:ledger.accounts.map(row=>row.id),period:budgetPeriod(view.summary.month,today)};
}
type Scope=Awaited<ReturnType<typeof readScope>>;
async function calendar({period}:Scope){
  const [plans,rows]=await Promise.all([NativeRecurring.readPlans(),NativeRecurring.readPlanOccurrences({startDate:period.from,endDate:period.last})]);
  return {plans,occurrences:rows};
}
async function upcoming(scope:Scope){
  if(scope.period.today>scope.period.last)return [];
  const {plans,occurrences}=await calendar(scope);
  return commitments(scope.period,plans,occurrences);
}

function useBudgetScope(home:HomeNavigation,view:PlanView){
  const [scope,setScope]=useState<Scope>();
  const [items,setItems]=useState<ReturnType<typeof commitments>|null>();
  useEffect(()=>{
    let active=true;
    setScope(undefined);setItems(undefined);
    if(home.visible&&home.identity)void readScope(view).then(async value=>{
      if(!active)return;
      setScope(value);
      const next=await upcoming(value);
      if(active)setItems(next);
    }).catch(()=>{if(active)setItems(null);});
    return ()=>{active=false;};
  },[view,home.identity?.ledgerId,home.identity?.userId,home.visible]);
  return {scope,items};
}

type Route={home:HomeNavigation;entry:object};
function BudgetSession({home,entry,view,children}:Route&{view:PlanView;children:React.ReactNode}){
  const {scope,items}=useBudgetScope(home,view);
  const question=scope?.view===view?{...scope,entry,home,read:(selection:Parameters<typeof readMobileChart>[1])=>readMobileChart(NativeLedger,selection)}:undefined;
  const saved=budgetReturn(entry,home);
  const resume=saved?.month===view.summary.month&&saved.mode===view.settings.preferredMode?saved.category:undefined;
  const source=scope&&{
    plan:async()=>decodeBudgetView(await NativeBudget.readModeView({month:view.summary.month,mode:view.mode??'envelope'})),
    calendar:()=>calendar(scope),
  };
  return <BudgetInputs.Provider value={{question,expected:items,resume,source}}>{children}</BudgetInputs.Provider>;
}

export function BudgetRoute({dark,home,entry}:Route&{dark:boolean}){
  return <BudgetSymbols key={JSON.stringify(home.identity)}><BudgetScreen dark={dark} refreshLedger={()=>NativeLedger.refreshSnapshot()} initialMonth={budgetReturn(entry,home)?.month} renderPlan={(view,body)=><BudgetSession entry={entry} home={home} view={view}>{body}</BudgetSession>}/></BudgetSymbols>;
}
