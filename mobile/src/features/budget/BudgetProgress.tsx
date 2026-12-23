import React,{createContext,useContext,useEffect,useMemo,useRef,useState} from 'react';
import {Text,View} from 'react-native';
import {beforeBudget,categoryProgress,canAsk,budgetQuestion,openBudgetQuestion,monthProgress,type BudgetContext,type PlanView,type commitments} from '../../../../shared/budget-pulse';
import {budgetCopy} from '../../../../shared/budget-pulse-copy';
import {activityCopy} from '../../../../shared/activity-copy';
import type {IconCategory} from '../../../../shared/category-symbols';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {pulseText} from '../../components/ui/typography';
import {palette} from '../../components/ui/palette';
import {dayLabel,formatReportAmount} from '../finance/model';
import {Action,Copy} from '../finance/FinanceViews';
import {CategoryTile} from '../finance/CategoryIcon';
import {useCategoryList} from '../finance/useCategoryChoices';
import {BudgetGuide} from './BudgetGuide';
import type {GuideSource} from '../../../../shared/budget-guidance';
import {budgetMoney} from './BudgetControls';

type Direction=Parameters<typeof categoryProgress>[0];
type Inputs={resume?:string;source?:GuideSource;question?:BudgetContext;expected?:ReturnType<typeof commitments>|null};
export const BudgetInputs=createContext<Inputs>({});
const Icons=createContext<Map<string,IconCategory>>(new Map());

export function BudgetSymbols({children}:{children:React.ReactNode}){
  const {categories}=useCategoryList();
  const icons=useMemo(()=>new Map(categories.map(item=>[item.name,item])),[categories]);
  return <Icons.Provider value={icons}>{children}</Icons.Provider>;
}
export function BudgetName({dark,name}:{dark:boolean;name:string}){
  const icons=useContext(Icons),category=icons.get(name)??{name};
  return <View style={{flexDirection:'row',alignItems:'center',gap:12}}>
    <CategoryTile dark={dark} category={category} parent={icons.get(category.parent??'')}/>
    <Text style={[pulseText.amount,{flexShrink:1,color:palette(dark).ink}]}>{name}</Text>
  </View>;
}

function Expected({dark,items}:{dark:boolean;items:Inputs['expected']}){
  const {language}=useMobileLanguage(),{text}=budgetCopy(language);
  const [all,setAll]=useState(false);
  if(items===null)return <Copy dark={dark} muted>{text('missing')}</Copy>;
  if(!items?.length)return null;
  return <View style={{gap:8}}>
    {items.length>1?<Action dark={dark} variant="disclosure" label={text('upcoming')} value={String(items.length)} expanded={all} onPress={()=>setAll(!all)}/>:<Copy dark={dark} muted>{text('upcoming')}</Copy>}
    {items.slice(0,all?items.length:1).map(item=><View key={item.id+item.date} style={{flexDirection:'row',flexWrap:'wrap',gap:8,justifyContent:'space-between'}}>
      <Copy dark={dark}>{item.merchant} · {dayLabel(item.date,language)}</Copy><Copy dark={dark}>{budgetMoney(item.amount,item.currency,language)}</Copy>
    </View>)}
  </View>;
}

function BudgetAsk({dark,name,context,busy}:{dark:boolean;name:string;context:BudgetContext;busy?:boolean}){
  const {language}=useMobileLanguage();
  const [state,setState]=useState<'idle'|'pending'|'error'>('idle');
  const current=useRef(0);
  useEffect(()=>{setState('idle');return ()=>{current.current++;};},[context,name,busy]);
  async function ask(){
    const token=++current.current;
    setState('pending');
    try{
      const answer=await budgetQuestion(context,name);
      if(current.current===token)openBudgetQuestion(context,answer);
    }catch{if(current.current===token)setState('error');}
  }
  return <>
    <Action dark={dark} label={activityCopy(language)('ask')} variant="disclosure" onPress={()=>void ask()} disabled={busy||!canAsk(context)||state==='pending'}/>
    {state==='error'&&<Copy dark={dark} error>{budgetCopy(language).text('failed')}</Copy>}
  </>;
}

function ProgressBar({dark,percent}:{dark:boolean;percent:number}){
  const colors=palette(dark);
  return <View style={{height:12,borderRadius:12,backgroundColor:colors.selection}}>
    <View style={{height:12,borderRadius:12,backgroundColor:colors.accent,width:`${percent}%`}}/>
  </View>;
}

type ProgressProps={category?:string;dark:boolean;currency:string;values:ReturnType<typeof monthProgress>};
function Progress({dark,currency,values,category}:ProgressProps){
  const {language,t}=useMobileLanguage(),colors=palette(dark);
  const {text,time,heading}=budgetCopy(language),period=useContext(BudgetInputs).question?.period;
  const {remaining,planned,spent,percent}=values;
  const amount=(n:number|null)=>n===null?t('Unavailable'):formatReportAmount(String(n),currency,language);
  return <View style={{gap:8}}>
    <Text style={[pulseText.support,{color:colors.muted}]}>{heading(remaining,category)}{period&&' · '+time(period)}</Text>
    <View style={{flexDirection:'row',alignItems:'baseline',gap:8,flexWrap:'wrap'}}>
      <Text style={[remaining===null?pulseText.page:pulseText.hero,{flexShrink:1,color:colors.ink}]}>{amount(remaining)}</Text>
      <Text style={[pulseText.section,{color:colors.muted}]}>{currency}</Text>
    </View>
    <View style={{flexDirection:'row',justifyContent:'space-between',flexWrap:'wrap',gap:8}}>
      <Text style={[pulseText.amount,{color:colors.ink}]}>{text('spent')} {amount(spent)}</Text>
      <Text style={[pulseText.support,{color:colors.muted}]}>{text('planned')} {amount(planned)}</Text>
    </View>
    {percent!==null&&<ProgressBar dark={dark} percent={percent}/>}
  </View>;
}

export function BudgetProgress({dark,view}:{dark:boolean;view:PlanView}){
  const {expected}=useContext(BudgetInputs);
  const {language}=useMobileLanguage();
  return <>{beforeBudget(view)&&'startMonth' in view?<Copy dark={dark}>{budgetCopy(language).starts(view.startMonth)}</Copy>
    :<Progress dark={dark} currency={view.settings.currency} values={monthProgress(view)}/>}<Expected dark={dark} items={expected}/></>;
}
function Funding({dark,available,currency}:{dark:boolean;available:number|null;currency:string}){
  const {language,t}=useMobileLanguage();
  return <Copy dark={dark}>{budgetCopy(language).text('funding')} · {available===null?t('Unavailable'):budgetMoney(available,currency,language)}</Copy>;
}
export function CategoryProgress({dark,currency,row,busy}:{dark:boolean;currency:string;row:Direction;busy:boolean}){
  const {question,source}=useContext(BudgetInputs);
  if('direction' in row&&row.direction==='income')return null;
  return <>
    <Progress category={row.category} dark={dark} currency={currency} values={categoryProgress(row)}/>
    {'availableMinor' in row&&<Funding dark={dark} available={row.availableMinor} currency={currency}/>}
    {question&&<>
      {source&&<BudgetGuide dark={dark} context={question} source={source} row={row} busy={busy}/>}
      <BudgetAsk dark={dark} name={row.category} context={question} busy={busy}/>
    </>}
  </>;
}
