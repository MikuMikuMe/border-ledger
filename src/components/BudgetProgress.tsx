import {createContext,useContext,useEffect,useMemo,useRef,useState,useLayoutEffect,type ReactNode} from 'react';
import {MessageCircle} from 'lucide-react';
import {activityCopy} from '../../shared/activity-copy';
import {budgetCopy} from '../../shared/budget-pulse-copy';
import {budgetPeriod,budgetQuestion,budgetReturn,openBudgetQuestion,canAsk,categoryProgress,commitments,monthProgress,type BudgetContext,type PlanView} from '../../shared/budget-pulse';
import type {IconCategory} from '../../shared/category-symbols';
import type {HomeNavigation} from '../../shared/pulse-navigation';
import type {LedgerApi} from '../domain/api';
import type {PlanOccurrence,RecurringPlan} from '../domain/recurring-plans';
import {useWebLanguage} from '../i18n/web-language';
import {useWebFormats} from '../i18n/web-formats';
import {readWebChart} from '../workspace-report-chart';
import {BudgetGuide} from './BudgetGuide';
import type {GuideSource} from '../../shared/budget-guidance';
import {BudgetTransactions,monthlyActivity,categoryActivity} from './BudgetTransactions';
import {CategoryTile} from './CategoryIcon';
import {useCategorySnapshot} from './useCategorySnapshot';
import type {BudgetActivity,SuggestedCategory,TrackingCategory} from './BudgetTypes';
import './budget-progress.css';

export type BudgetScopeProps={entry?:object}&(
  {home:HomeNavigation;accountIds:string[];reportingTimezone:string;through:string}
  |{home?:undefined;accountIds?:never;reportingTimezone?:never;through?:never}
);
type Props=BudgetScopeProps&{api:LedgerApi;view:PlanView;children:ReactNode};
type Row=SuggestedCategory|TrackingCategory;
type Context={source:GuideSource;icons:Map<string,IconCategory>;question?:BudgetContext;view:PlanView;activity:Map<string,BudgetActivity[]>};
const BudgetScope=createContext<Context|null>(null);

function askContext({api,home,entry,accountIds,reportingTimezone,view}:Props,period?:BudgetContext['period']):BudgetContext|undefined{
  if(!home||!period)return;
  return {home,entry,accountIds,timeZone:reportingTimezone,period,view,read:selection=>readWebChart(api,selection)};
}

export function BudgetPlan(props:Props){
  const {api,view,through,children}=props;
  const {snapshot}=useCategorySnapshot(api);
  const icons=useMemo(()=>new Map(snapshot?.categories.map(item=>[item.name,item])),[snapshot]);
  const activity=useMemo(()=>monthlyActivity(view),[view]);
  const period=useMemo(()=>through?budgetPeriod(view.summary.month,through):undefined,[view.summary.month,through]);
  const {home,entry,accountIds,reportingTimezone}=props;
  const question=useMemo(()=>askContext(props,period),[api,view,home,entry,accountIds,reportingTimezone,period]);
  const source:GuideSource={
    plan:()=>api('/api/budget/view?month='+view.summary.month+'&mode='+(view.mode??'envelope')),
    calendar:()=>readCalendar(api,period!),
  };
  return <BudgetScope.Provider value={{icons,question,view,activity,source}}>
    <div className="budget-lead">
      <Progress values={monthProgress(view)} currency={view.settings.currency} period={period}/>
      {period&&period.today<=period.last&&<Expected api={api} period={period} key={view.summary.month+'-'+view.settings.revision}/>}
    </div>
    {children}
  </BudgetScope.Provider>;
}

async function readCalendar(api:LedgerApi,period:BudgetContext['period']){
  const [plans,calendar]=await Promise.all([api<{plans:RecurringPlan[]}>('/api/recurring-plans'),
    api<{occurrences:PlanOccurrence[]}>('/api/recurring-plans/occurrences?from='+period.from+'&to='+period.last)]);
  return {plans:plans.plans,occurrences:calendar.occurrences};
}

function useExpected(api:LedgerApi,period:BudgetContext['period']){
  const [items,setItems]=useState<ReturnType<typeof commitments>|null>();
  useEffect(()=>{
    let active=true;
    void readCalendar(api,period).then(({plans,occurrences})=>commitments(period,plans,occurrences)).catch(()=>null).then(rows=>{if(active)setItems(rows);});
    return ()=>{active=false;};
  },[api,period]);
  return items;
}
function Expected({api,period}:{api:LedgerApi;period:BudgetContext['period']}){
  const {text}=budgetCopy(useWebLanguage().language);
  const {formatMoney}=useWebFormats();
  const items=useExpected(api,period);
  if(items===null)return <p>{text('missing')}</p>;
  if(!items?.length)return null;
  return <details className="budget-expected" open={items.length<=2}>
    <summary>{text('upcoming')} · {items.length}</summary>
    {items.map(item=><div key={item.id+item.date}>
      <span>{item.merchant}<small>{item.date}</small></span><strong>{formatMoney(item.amount,item.currency,{style:'decimal'})} {item.currency}</strong>
    </div>)}
  </details>;
}

function Progress({values,currency,period,category}:{category?:string;values:ReturnType<typeof categoryProgress>;currency:string;period?:BudgetContext['period']}){
  const {text,time,heading}=budgetCopy(useWebLanguage().language);
  const {money,formatMoney,unavailable}=useWebFormats();
  const {remaining,planned,spent,percent}=values;
  return <div className="budget-progress">
    <div>{heading(remaining,category)}{period&&' · '+time(period)}</div>
    <div className="budget-amount">{remaining===null?unavailable:formatMoney(remaining,currency,{style:'decimal'})} <small>{currency}</small></div>
    <div className="budget-progress-labels"><strong>{text('spent')} {money(spent,currency)}</strong><span>{text('planned')} {money(planned,currency)}</span></div>
    {percent!==null&&<div className="budget-meter" aria-hidden="true"><div style={{width:percent+'%'}}/></div>}
  </div>;
}

function categoryIcon(icons:Context['icons']|undefined,name:string){
  const category=icons?.get(name)??{name};
  return <CategoryTile category={category} parent={icons?.get(category.parent??'')}/>;
}
export function BudgetName({name,children}:{name:string;children?:ReactNode}){
  const icons=useContext(BudgetScope)?.icons;
  return <span className="budget-row-name">{categoryIcon(icons,name)}<span>{name}{children}</span></span>;
}

function returningToCategory(context:BudgetContext,category:string){
  const saved=budgetReturn(context.entry,context.home);
  if(saved?.category!==category)return false;
  return saved.month===context.view.summary.month&&saved.mode===context.view.settings.preferredMode;
}
function useReturnFocus(context:BudgetContext|undefined,category:string){
  const ref=useRef<HTMLButtonElement>(null);
  useLayoutEffect(()=>{
    const button=ref.current;
    return ()=>{
      if(document.activeElement===button)document.getElementById('workspace')?.focus();
    };
  },[]);
  // The shell restores the workspace in its layout effect on a cached Back.
  useEffect(()=>{
    if(!context||!ref.current)return;
    if(!returningToCategory(context,category))return;
    ref.current.closest('details')?.setAttribute('open','');
    ref.current.focus();
  },[]);
  return ref;
}

function BudgetQuestionButton({trigger,disabled,pending,ask}:{trigger:React.RefObject<HTMLButtonElement|null>;disabled:boolean;pending:boolean;ask():void}){
  const {language}=useWebLanguage();
  return <button ref={trigger} className="budget-ask" type="button" disabled={disabled||pending}
      aria-busy={pending} onClick={ask}>
    <MessageCircle size={20} aria-hidden="true"/>{activityCopy(language)('ask')}
  </button>;
}
function AskBudget({category,busy}:{category:string;busy:boolean}){
  const context=useContext(BudgetScope)?.question;
  const {language}=useWebLanguage();
  const [state,setState]=useState<'idle'|'pending'|'error'>('idle');
  const current=useRef(0),trigger=useReturnFocus(context,category);
  useEffect(()=>{setState('idle');return ()=>{current.current++;};},[context,category,busy]);
  async function ask(){
    if(!context)return;
    const token=++current.current;
    setState('pending');
    try{
      const answer=await budgetQuestion(context,category);
      if(current.current===token)openBudgetQuestion(context,answer);
    }catch{if(current.current===token)setState('error');}
  }
  return <>
    <BudgetQuestionButton trigger={trigger} pending={state==='pending'} disabled={busy||!canAsk(context)} ask={()=>void ask()}/>
    {state==='error'&&<p role="alert">{budgetCopy(language).text('failed')}</p>}
  </>;
}

export function BudgetEvidence({row,busy}:{row:Row;busy:boolean}){
  const scope=useContext(BudgetScope);
  if(!scope)return null;
  const {view}=scope;
  const income='direction' in row&&row.direction==='income';
  const activity=categoryActivity(scope.activity,row.category,income);
  return <>
    {!income&&<><Progress category={row.category} values={categoryProgress(row)} currency={view.settings.currency} period={scope.question?.period}/>
      {scope.question&&!busy&&<BudgetGuide key={JSON.stringify([scope.question.home.identity,scope.question.accountIds,scope.question.timeZone,view.settings.revision])} row={row} context={scope.question} source={scope.source}/>}
      <AskBudget category={row.category} busy={busy}/></>}
    <BudgetTransactions activity={activity} currency={view.settings.currency} tracking={view.mode==='tracking'} category/>
  </>;
}
