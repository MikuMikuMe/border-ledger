import {useEffect,useMemo,useRef,type ReactNode} from 'react';
import {ArrowLeft,ChevronRight,MessageCircle} from 'lucide-react';
import {mainChange,plot,type chartPresentation,type HomeData,type MainChange} from '../shared/pulse-home';
import type {HomeCopy} from '../shared/i18n/pulse-home';
import type {HomeNavigation} from '../shared/pulse-navigation';
import type {IconCategory} from '../shared/category-symbols';
import type {LedgerApi} from './domain/api';
import {Money} from './components/PulseControls';
import {CategoryTile} from './components/CategoryIcon';
import {lazyView} from './lazy-view';
import {useCategorySnapshot} from './components/useCategorySnapshot';
import {Payments,type Rows} from './PulseOverview';
import './main-change.css';

const OneCategory=lazyView(async()=>(await import('./components/OneCategory')).OneCategory);

type Base={home:HomeNavigation;copy:HomeCopy};
type Props=Base&{data:HomeData;explain(open:boolean):void;api:LedgerApi;onChanged():Promise<void>};

function Refile({data,api,onChanged}:Props){
  return data.comparison&&<OneCategory api={api} moved={data.comparison.moved} onChanged={onChanged}/>;
}

const spark={width:92,height:52};
export function Sparkline({series:{points}}:{series:ReturnType<typeof chartPresentation>}){
  const graph=useMemo(()=>plot(points,[],spark.width,spark.height),[points]);
  const last=points.filter(point=>point.throughMinor!==null).length-1;
  return <svg className="home-spark" aria-hidden="true" {...spark} viewBox={'0 0 '+spark.width+' '+spark.height}>
    <path d={graph.current}/>
    {last>=0&&<circle cx={graph.x(last)} cy={graph.y(points[last].throughMinor!)} r="4"/>}
  </svg>;
}

function Bar({label,amount,share,prior=false}:{label:string;amount:string;share:number;prior?:boolean}){
  return <span className={prior?'change-bar is-prior':'change-bar'}>
    <span>{label}</span><bdi>{amount}</bdi>
    <span className="change-track" aria-hidden="true"><span style={{width:share*100+'%'}}/></span>
  </span>;
}

function useWords({data,copy}:Pick<Props,'data'|'copy'>){
  const {currency,currentScope,previousScope}=data.comparison!;
  return {currency,now:copy.compactPeriod(currentScope.from,currentScope.to),before:copy.compactPeriod(previousScope.from,previousScope.to),
    amount:(value:number)=>currency+' '+copy.amount(value,currency)};
}

// Chinese keeps its words together, so mark where the headline may turn: before the amount.
function Headline({text,currency}:{text:string;currency:string}){
  const at=text.indexOf(currency);
  return <>{text.slice(0,at)}<wbr/>{text.slice(at)}</>;
}

function ChangeCard({change,categories,...props}:Props&{change:MainChange;categories:IconCategory[]}){
  const {copy,explain}=props,{now,before,amount,currency}=useWords(props);
  const category=categories.find(item=>item.name===change.category)??{name:change.category};
  const most=Math.max(change.currentMinor,change.previousMinor,1);
  const share=(value:number)=>Math.max(0,value)/most;
  return <button type="button" className="change-card" data-focus="home-comparison" onClick={()=>explain(true)}>
    <span className="change-name"><CategoryTile category={category} parent={categories.find(item=>item.name===category.parent)}/>{change.name}</span>
    <strong><Headline text={copy.headline(change,currency)} currency={currency}/></strong>
    <Bar label={now} amount={amount(change.currentMinor)} share={share(change.currentMinor)}/>
    <Bar prior label={before} amount={amount(change.previousMinor)} share={share(change.previousMinor)}/>
    <small>{copy.others(change.restMinor,currency)}</small>
    <span className="change-see">{copy.text('see')} <ChevronRight size={16} aria-hidden="true"/></span>
  </button>;
}

/** The period in one look: the change that mattered, a question about it, and a way to finish. */
export function QuickLook(props:Props&{change:MainChange|null;categories:IconCategory[];children?:ReactNode}){
  const {change,home,copy,data,children}=props;
  return <>
    {change&&<ChangeCard {...props} change={change}/>}
    {children}
    <div className="change-end">
      <button type="button" data-focus="home-ask" onClick={()=>home.ask(data.current.scope,{periodKey:home.state.preset})}>
        {copy.text('askAbout')} <MessageCircle size={18} aria-hidden="true"/></button>
      <button type="button" className="change-done" onClick={()=>home.update({done:true})}>{copy.text('done')}</button>
    </div>
    <Refile {...props}/>
  </>;
}

export function DoneForNow({home,copy}:Base){
  const heading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>heading.current?.focus(),[]);
  return <section className="home-done">
    <h2 ref={heading} tabIndex={-1}>{copy.text('hidden')}</h2>
    <p>{copy.text('unchanged')}</p>
    <button type="button" onClick={()=>{home.update({done:false});requestAnimationFrame(()=>document.querySelector<HTMLElement>('[data-focus="home-mode"]')?.focus());}}>{copy.text('show')}</button>
  </section>;
}

function Pair({change,scopes,...rows}:Omit<Rows,'rows'|'scope'|'comparison'>&{change:Pick<MainChange,'current'|'previous'>;scopes:Rows['scope'][]}){
  const newest=(items:Rows['rows'])=>[...items].sort((a,b)=>b.date.localeCompare(a.date));
  return <>
    <Payments {...rows} comparison scope={scopes[0]} rows={newest(change.current)}/>
    <Payments {...rows} comparison scope={scopes[1]} rows={newest(change.previous)}/>
  </>;
}

/** One change explained by its own payments, then the sum that leads from the earlier total to this one. */
export function WhatChanged(props:Props){
  const {data,copy,home,explain,api}=props;
  const {text,signed}=copy,{currency,now,before,amount}=useWords(props);
  const {currentMinor,previousMinor,deltaMinor,currentScope,previousScope}=data.comparison!;
  const {snapshot}=useCategorySnapshot(api);
  const change=useMemo(()=>mainChange(data),[data]);
  const heading=useRef<HTMLHeadingElement>(null);
  const focused=(row:{id:string})=>home.state.focus==='comparison-'+row.id;
  const returning=home.state.focus?.startsWith('comparison-');
  useEffect(()=>{if(!returning)heading.current?.focus();},[]);
  const rows={home,copy,categories:snapshot?.categories??[],scopes:[currentScope,previousScope]};
  return <section className="home-changed" onKeyDown={event=>{if(event.key==='Escape')explain(false);}}>
    <header><button type="button" aria-label={text('back')} onClick={()=>explain(false)}><ArrowLeft size={22} aria-hidden="true"/></button>
      <h2 ref={heading} tabIndex={-1}>{text('whatChanged')}</h2></header>
    <small>{text('included')} · {now}</small>
    <Money hero amount={copy.amount(currentMinor,currency)} currency={currency}/>
    <div className="home-delta"><strong>{signed(deltaMinor,currency)}</strong><span className="home-prior"><span aria-hidden="true"/>{text('previous',before)}</span></div>
    {change&&<div className="change-proof">
      <h3><Headline text={copy.headline(change,currency)} currency={currency}/></h3>
      <small>{text('compareBelow')}</small>
      <Pair {...rows} change={change}/>
    </div>}
    <div className="change-sum"><span>{before}</span><bdi>{amount(previousMinor)}</bdi></div>
    {change&&<div className="change-sum"><span>{text('difference',change.name)}</span><bdi>{signed(change.deltaMinor,currency)}</bdi></div>}
    {change?.rest.map(group=><details key={group.name} open={group.current.some(focused)||group.previous.some(focused)}>
      <summary className="change-sum"><span>{group.name?text('difference',group.name):text('other')} <ChevronRight size={16} aria-hidden="true"/></span><bdi>{signed(group.deltaMinor,currency)}</bdi></summary>
      <Pair {...rows} change={group}/>
    </details>)}
    <div className="change-sum is-total"><span>{now}</span><bdi>{amount(currentMinor)}</bdi></div>
    <Refile {...props}/>
    <button type="button" data-focus="comparison-ask" onClick={()=>home.ask(currentScope,{periodKey:home.state.preset})}>
      {text('followUp')} <MessageCircle size={18} aria-hidden="true"/></button>
  </section>;
}
