import {createContext,useContext,useEffect,useMemo,useRef,useState,useLayoutEffect,type ReactNode} from 'react';
import {MessageCircle} from 'lucide-react';
import {activityCopy} from '../../shared/activity-copy';
import {budgetCopy} from '../../shared/budget-pulse-copy';
import {beforeBudget,budgetPeriod,budgetQuestion,budgetReturn,openBudgetQuestion,canAsk,categoryProgress,commitments,monthProgress,type BudgetContext,type PlanView} from '../../shared/budget-pulse';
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
  const {language}=useWebLanguage();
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
      {beforeBudget(view)&&'startMonth' in view?<p>{budgetCopy(language).starts(view.startMonth)}</p>
        :<Progress values={monthProgress(view)} currency={view.settings.currency} period={period}/>}
      {period&&period.today<=period.last&&<Expected api={api} period={period} view={view} key={view.summary.month+'-'+view.settings.revision}/>}
    </div>
    {children}
  </BudgetScope.Provider>;
}

async function readCalendar(api:LedgerApi,period:BudgetContext['period']){
  const [plans,calendar]=await Promise.all([api<{plans:RecurringPlan[]}>('/api/recurring-plans'),
    api<{occurrences:PlanOccurrence[]}>('/api/recurring-plans/occurrences?from='+period.from+'&to='+period.last)]);
  return {plans:plans.plans,occurrences:calendar.occurrences};
}

// A refresh brings a new view, and the bills it lists may have been paid.
function useExpected(api:LedgerApi,period:BudgetContext['period'],view:PlanView){
  const [items,setItems]=useState<ReturnType<typeof commitments>|null>();
  useEffect(()=>{
    let active=true;
    void readCalendar(api,period).then(({plans,occurrences})=>commitments(period,plans,occurrences)).catch(()=>null).then(rows=>{if(active)setItems(rows);});
    return ()=>{active=false;};
  },[api,period,view]);
  return items;
}
function ExpectedItem({item}:{item:ReturnType<typeof commitments>[number]}){
  const {formatMoney}=useWebFormats();
  return <div><span>{item.merchant}<small>{item.date}</small></span><strong>{formatMoney(item.amount,item.currency,{style:'decimal'})} {item.currency}</strong></div>;
}

function Expected({api,period,view}:{api:LedgerApi;period:BudgetContext['period'];view:PlanView}){
  const {text}=budgetCopy(useWebLanguage().language);
  const items=useExpected(api,period,view);
  if(items===null)return <p>{text('missing')}</p>;
  if(!items?.length)return null;
  return <details className="budget-expected" open={items.length<=2}>
    <summary>{text('upcoming')} · {items.length}</summary>
    {items.map(item=><ExpectedItem key={item.id+item.date} item={item}/>)}
  </details>;
}

function RemainingAmount({remaining,currency}:{remaining:number|null;currency:string}){
  const {formatMoney,unavailable}=useWebFormats();
  const value=remaining===null?unavailable:formatMoney(remaining,currency,{style:'decimal'});
  return <div className="budget-amount">{value} <small>{currency}</small></div>;
}

function Progress({values,currency,period,category}:{category?:string;values:ReturnType<typeof categoryProgress>;currency:string;period?:BudgetContext['period']}){
  const {text,time,heading}=budgetCopy(useWebLanguage().language);
  const {formatMoney,unavailable}=useWebFormats();
  const {remaining,planned,spent,percent}=values;
  return <div className="budget-progress">
    <div>{heading(remaining,category)}{period&&' · '+time(period)}</div>
    <RemainingAmount remaining={remaining} currency={currency}/>
    <div className="budget-progress-labels"><strong>{currency} {spent===null?unavailable:formatMoney(spent,currency,{style:'decimal'})} {text('spent').toLowerCase()}</strong><span>{currency} {planned===null?unavailable:formatMoney(planned,currency,{style:'decimal'})} {text('planned').toLowerCase()}</span></div>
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
function AskError({visible}:{visible:boolean}){
  const {language}=useWebLanguage();
  if(!visible)return null;
  return <p role="alert">{budgetCopy(language).text('failed')}</p>;
}

function AskBudget({category,busy}:{category:string;busy:boolean}){
  const context=useContext(BudgetScope)?.question;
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
    <AskError visible={state==='error'}/>
  </>;
}

function guideKey(context:BudgetContext,revision:number|undefined){
  return JSON.stringify([context.home.identity,context.accountIds,context.timeZone,revision]);
}

export function BudgetEvidence({row,busy}:{row:Row;busy:boolean}){
  const scope=useContext(BudgetScope);
  if(!scope)return null;
  const {view}=scope;
  const income='direction' in row&&row.direction==='income';
  const activity=categoryActivity(scope.activity,row.category,income);
  return <>
    {!income&&<><Progress category={row.category} values={categoryProgress(row)} currency={view.settings.currency} period={scope.question?.period}/>
      {scope.question&&!busy&&<BudgetGuide key={guideKey(scope.question,view.settings.revision)} row={row} context={scope.question} source={scope.source}/>}
      <AskBudget category={row.category} busy={busy}/></>}
    <BudgetTransactions activity={activity} currency={view.settings.currency} tracking={view.mode==='tracking'} category/>
  </>;
}
