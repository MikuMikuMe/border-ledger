import {evidenceAmount} from '../shared/spending-series';
import {useId,useMemo,useState} from 'react';
import {ChartNoAxesCombined,ChevronRight} from 'lucide-react';
import {amountForPayment,chartInset,chartPresentation,highestDay,mainChange,plot,type HomeData,type LaneTotals} from '../shared/pulse-home';
import {homeCopy,type HomeCopy} from '../shared/i18n/pulse-home';
import type {HomeNavigation} from '../shared/pulse-navigation';
import type {ReportEvidenceRow} from '../shared/report-evidence';
import type {ChartSelection as Scope} from '../shared/chart-evidence';
import type {IconCategory} from '../shared/category-symbols';
import type {LedgerApi} from './domain/api';
import {DoneForNow,QuickLook,Sparkline,WhatChanged} from './MainChange';
import {DateField} from './components/DateField';
import {ChartSelection,Money} from './components/PulseControls';
import {CategoryTile} from './components/CategoryIcon';
import {useWebLanguage} from './i18n/web-language';
import {useCategorySnapshot} from './components/useCategorySnapshot';
import {ArrivalAnnouncement,useRowArrivals} from './components/RowArrivals';

type Props={totals?:LaneTotals|null;home:HomeNavigation;data:HomeData;api:LedgerApi;refresh():void;target:string|null;currencies:string[];
  explanation:boolean;explain(open:boolean):void;onChanged():Promise<void>};
type Series=ReturnType<typeof chartPresentation>;
export type Rows={comparison?:boolean;scope:Scope;rows:readonly ReportEvidenceRow[];home:HomeNavigation;copy:HomeCopy;categories:IconCategory[]};

function CurrencyLanes({home,data,totals,currencies,active,copy}:Pick<Props,'home'|'data'|'totals'|'currencies'>&{active?:string|null;copy:HomeCopy}){
  if(data.current.scope.reportingCurrency||!currencies.length)return null;
  return <div className="home-lanes">
    {currencies.filter(currency=>currency===active||totals?.[currency]!==0).map(currency=><button key={currency} aria-pressed={active===currency}
      onClick={()=>home.update({currency,day:undefined})}>{copy.lane(currency,totals)}</button>)}
  </div>;
}

function PointSummary({series,copy,home}:{series:Series;copy:HomeCopy;home:HomeNavigation}){
  if(!series.activity.day)return null;
  return <div className="home-point" aria-live="polite">
    {copy.summary(series.day,series.lane.currency).map(label=><span key={label}>{label}</span>)}
    <button data-focus="day-activity" onClick={()=>home.openActivity(series.activity)}>
      {copy.text('activity')} <ChevronRight size={16}/></button>
  </div>;
}

function previewActivity(selection:Series['activity']['selection'],point:Series['points'][number]):Series['activity']{
  if(point.date===point.end)return {selection,day:point.date};
  return {selection,day:point.date,throughDay:point.end};
}

/** Presentation series for the scrubbed point, or the committed series when not scrubbing. */
function shownSeries(series:Series,previewIndex:number|null):Series{
  if(previewIndex===null)return series;
  const point=series.points[previewIndex];
  if(!point)return series;
  return {...series,index:previewIndex,day:point,rows:point.rows,
    activity:previewActivity(series.activity.selection,point)};
}

export function PulseOverview(props:Props){
  const {data,home}=props;
  const {language,t}=useWebLanguage();
  const copy=homeCopy(language,data.current.scope);
  if(!data.current.lanes[0]?.rows.length)return <section className="home-empty">
    <h2>{copy.text('empty')}</h2><CurrencyLanes {...props} copy={copy} active={data.current.scope.filters.currency}/><button onClick={home.add}>{t('Add transaction')}</button></section>;
  if(home.state.done)return <DoneForNow home={home} copy={copy}/>;
  if(props.explanation&&data.comparison)return <WhatChanged {...props} copy={copy}/>;
  const series=chartPresentation(data,home.state);
  if(home.state.mode==='quick_look')return <QuickOverview {...props} series={series} copy={copy}/>;
  return <div className="home-layout">
    <OverviewPreview {...props} series={series} copy={copy}/>
    <ChartTable series={series} copy={copy} home={home}/>
  </div>;
}

function QuickOverview(props:Props&{series:Series;copy:HomeCopy}){
  const {data,series,copy,home,api}=props;
  const {t}=useWebLanguage();
  const {snapshot}=useCategorySnapshot(api);
  const change=useMemo(()=>mainChange(data),[data]);
  const categories=snapshot?.categories??[];
  return <section className="home-quick" aria-label={t('Spending summary')}>
    <div className="home-quick-total"><HomeTotal {...props}/><Sparkline series={series}/></div>
    <CurrencyLanes {...props} active={series.lane.currency}/>
    <QuickLook {...props} change={change} categories={categories}>
      {!change&&<Recent rows={series.rows} scope={data.current.scope} home={home} copy={copy} categories={categories} series={series}/>}
    </QuickLook>
  </section>;
}

function OverviewPreview(props:Props & {series:Series;copy:HomeCopy}){
  const {data,home,api,series,copy}=props;
  const {t}=useWebLanguage();
  const {snapshot}=useCategorySnapshot(api);
  const [previewIndex,setPreviewIndex]=useState<number|null>(null);
  const scope=data.current.scope;
  const shown=shownSeries(series,previewIndex);
  const rows={scope,home,copy,categories:snapshot?.categories??[],rows:shown.rows};
  return <>
    <section className="home-primary" aria-label={t('Spending summary')}>
      <HomeTotal {...props}/>
      <CurrencyLanes {...props} active={series.lane.currency}/>
      <HomeChart series={series} copy={copy} home={home} onPreview={setPreviewIndex}/>
      <ChartDates home={home} series={series} copy={copy}/>
      <PointSummary series={shown} copy={copy} home={home}/>
      <WhyRow {...props}/>
    </section>
    <aside className="home-evidence">
      <Recent {...rows} series={shown}/>
    </aside>
  </>;
}

function Recent(props:Rows&{series:Series}){
  const {home,series,copy}=props;
  return <>
    <div className="home-subhead">
      <h2>{series.activity.day?copy.period(series.day.date,series.day.end):copy.text('latest')}</h2>
      <button data-focus="home-all" onClick={()=>home.openActivity(series.activity)}>{copy.text('all')}</button>
    </div>
    <Payments {...props}/>
    {series.activity.day&&<button onClick={()=>home.update({day:undefined})}>{copy.text('latest')} <ChevronRight size={16}/></button>}
  </>;
}

function MissingPayments({pending,many,open,copy,scope,home}:Pick<Series,'pending'>&{many:boolean;open:boolean;copy:HomeCopy;scope:Scope;home:HomeNavigation}){
  const {text,signed}=copy;
  if(many&&!open)return null;
  return <>
    {pending.slice(0,5).map(row=><button key={row.id} onClick={()=>home.openActivity({selection:scope,paymentId:row.id})}>
      {row.merchant} · {signed(amountForPayment(row),row.currency)}{many?'':' · '+text('gap')}</button>)}
    {open&&pending.length>5&&<button onClick={()=>home.openActivity({selection:scope})}>{text('all')}</button>}
  </>;
}

function MissingRatesAlert({series,copy,scope,home,target,refresh}:{
  series:Series;copy:HomeCopy;scope:Scope;home:HomeNavigation;target:string|null;refresh():void;
}){
  const {lane,pending}=series;
  const {text}=copy;
  const [open,setOpen]=useState(false),many=pending.length>2;
  if(lane.totalMinor!==null)return null;
  const title=text(lane.coveredMinor===null?'unavailable':'partial');
  return <div className="home-missing" role="alert">
    <strong>{title}</strong>
    {many&&<button aria-expanded={open} onClick={()=>setOpen(!open)}>{text('gap')} · {pending.length} <ChevronRight size={16} aria-hidden="true"/></button>}
    <MissingPayments pending={pending} many={many} open={open} copy={copy} scope={scope} home={home}/>
    <div>
      {target&&<button onClick={()=>home.update({original:true,currency:pending[0]?.currency})}>{text('original')}</button>}
      <button onClick={refresh}>{text('retry')}</button>
    </div>
  </div>;
}

function ComparisonDelta({comparison,missed,currency,copy}:Pick<HomeData,'comparison'|'missed'>&{currency:string;copy:HomeCopy}){
  const {text,signed,compactPeriod}=copy;
  if(!comparison)return <div className="home-delta">{text(missed?'missedComparison':'noComparison')}</div>;
  return <div className="home-delta">
    <strong>{signed(comparison.deltaMinor,currency)}</strong>
    <span className="home-prior"><span aria-hidden="true"/>{text('previous',compactPeriod(comparison.previousScope.from,comparison.previousScope.to))}</span>
  </div>;
}

function HomeTotal({series,copy,data,home,refresh,target}:Props&{series:Series;copy:HomeCopy}){
  const {lane}=series;
  const total=lane.coveredMinor;
  return <>
    {total!==null&&<Money hero amount={copy.amount(total,lane.currency)} currency={lane.currency}/>}
    <MissingRatesAlert series={series} copy={copy} scope={data.current.scope} home={home} target={target} refresh={refresh}/>
    <ComparisonDelta comparison={data.comparison} missed={data.missed} currency={lane.currency} copy={copy}/>
  </>;
}

function TraceSvg({id,graph,height,index,value}:{
  id:string;graph:ReturnType<typeof plot>;height:number;index:number;value:number|null|undefined;
}){
  return <svg viewBox={'0 0 360 '+height} preserveAspectRatio="none">
    <defs><linearGradient id={id} x2="0%" y2="100%">
      <stop stopColor="var(--accent)" stopOpacity=".16"/><stop offset="1" stopColor="var(--accent)" stopOpacity="0"/>
    </linearGradient></defs>
    {[.25,.6,1].map(ratio=><line key={ratio} className="home-grid" x1="0" x2="360" y1={ratio*(height-8)} y2={ratio*(height-8)}/>)}
    {graph.fill&&<path d={graph.fill} fill={'url(#'+id+')'}/>}
    {graph.prior&&<path data-trace="prior" d={graph.prior} stroke="var(--comparison)" strokeDasharray="5 6"/>}
    {graph.current&&<path data-trace="current" d={graph.current} stroke="var(--accent)"/>}
    {value!=null&&<line x1={graph.x(index)} x2={graph.x(index)} y1={graph.y(value)} y2={height-8} stroke="var(--accent)" opacity=".4"/>}
  </svg>;
}

function Trace({series,index,copy}:{series:Series;index:number;copy:HomeCopy}){
  const id=useId();
  const {points,prior}=series;
  const height=150;
  const graph=useMemo(()=>plot(points,prior,360,height),[points,prior,height]);
  const value=points[index]?.throughMinor;
  return <div className="home-plot" aria-hidden="true">
    <div className="home-surface">
      <TraceSvg id={id} graph={graph} height={height} index={index} value={value}/>
      <Marker {...{graph,points,index,height}}/>
    </div>
    <Axis {...{graph,series,index,copy}}/>
  </div>;
}

function Marker({graph,points,index,height}:{graph:ReturnType<typeof plot>;points:Series['points'];index:number;height:number}){
  const missing=points[index]?.throughMinor==null;
  const position=missing?points.findIndex(point=>point.throughMinor===null)-1:index;
  const value=points[position]?.throughMinor;
  if(value==null)return null;
  return <span className={missing?'home-covered-point':'home-marker'}
    style={{left:graph.x(position)/3.6+'%',top:graph.y(value)/height*100+'%'}}/>;
}

function AxisTick({isActive,left,label}:{isActive:boolean;left:number;label:string|number}){
  return <span className={isActive?'is-active':''} style={{left:'clamp(var(--inset), '+left+'%, 100% - var(--inset))'}}>
    {label}</span>;
}

const AXIS_DIVISORS = {dayNumber:10,shortDate:3,monthYear:2,dated:2} as const;
function Axis({series,graph,index,copy}:{series:Series;graph:ReturnType<typeof plot>;index:number;copy:HomeCopy}){
  const {points,axis}=series;
  const stride=Math.ceil(points.length/AXIS_DIVISORS[axis]);
  return <div className={'home-axis '+axis} data-ticks={points.length}>{points.map((point,i)=>{
    const hidden=i%stride!==0||Math.abs(i-index)<stride;
    if(i!==index&&hidden)return null;
    return <AxisTick key={point.end} isActive={i===index} left={graph.x(i)/3.6} label={copy[axis](point.end)}/>;
  })}</div>;
}

type ChartProps={series:Series;copy:HomeCopy;home:HomeNavigation;onPreview?(index:number|null):void};
function ChartDates({series,copy,home}:ChartProps){
  const {lane,earlier,later,first,last,activity}=series;
  const paged=earlier||later;
  if(!paged&&home.state.grouping==='daily')return null;
  return <>
    {paged&&<div className="home-point">
      {earlier&&<button onClick={()=>home.update({day:earlier,dayOnly:false})}>{copy.text('earlier')}</button>}
      <span>{copy.dated(first)} – {copy.dated(last)}</span>
      {later&&<button onClick={()=>home.update({day:later,dayOnly:false})}>{copy.text('later')}</button>}
    </div>}
    <DateField label={copy.text('daily')} value={activity.throughDay?'':activity.day??''}
      min={activity.selection.from} max={activity.selection.to}
      onValueChange={day=>{if(lane.select(day))home.update({day,dayOnly:true});}}/>
  </>;
}

function HomeChart({series,copy,home,onPreview}:ChartProps){
  const {points,lane,index}=series;
  return <ChartSelection insetRatio={chartInset/360} allowReselect index={index} label={copy.text('spending')} points={points.map(point=>()=>copy.summary(point,lane.currency).join(', '))}
    onPreview={onPreview}
    onSelect={i=>home.update({day:points[i].end,dayOnly:false})}>
    {preview=><Trace series={series} index={preview} copy={copy}/>}
  </ChartSelection>;
}

function ChartTableRow({point,priorPoint,currency,pressed,copy,onSelect}:{
  point:Series['points'][number];priorPoint?:Series['points'][number];currency:string;pressed:boolean;copy:HomeCopy;onSelect():void;
}){
  const {money,period}=copy;
  return <tr>
    <th scope="row"><button aria-pressed={pressed} onClick={onSelect}>{period(point.date,point.end)}</button></th>
    <td>{money(point.amountMinor,currency)}</td><td>{money(point.throughMinor,currency)}</td>
    {priorPoint&&<td>{money(priorPoint.throughMinor,currency)}</td>}
  </tr>;
}

function ChartTable({series,copy,home}:ChartProps){
  const {points,lane,prior}=series;
  const {text}=copy;
  const highest=highestDay(lane);
  return <div className="home-days">
    {highest&&<button data-focus="home-highest" onClick={()=>home.update({day:highest.date,dayOnly:true})}>{copy.highest(highest,lane.currency)}</button>}
    <details className="home-table"><summary>{text('table')}</summary>
    <table><thead><tr><th>{text('period')}</th><th>{text('amount')}</th><th>{text('total')}</th>
      {prior.length>0&&<th>{text('priorTotal')}</th>}</tr></thead>
      <tbody>{points.map((point,i)=><ChartTableRow key={point.date} point={point} priorPoint={prior[i]} currency={lane.currency}
        pressed={series.activity.day===point.date&&series.day.end===point.end} copy={copy}
        onSelect={()=>home.update({day:point.end,dayOnly:false})}/>)}</tbody>
    </table>
    </details>
  </div>;
}

function comparisonTitle(delta:number,currency:string,copy:HomeCopy){
  if(!delta)return copy.text('compare');
  return copy.text(delta>0?'increase':'decrease',currency+' '+copy.headlineAmount(Math.abs(delta),currency));
}

function WhyRow({data,explain,home,copy}:Props&{copy:HomeCopy}){
  const {comparison}=data;
  if(!comparison)return null;
  return <div className="home-reason">
    <button data-focus="home-comparison" onClick={()=>explain(true)}>
      <ChartNoAxesCombined size={22}/><span><strong>{comparisonTitle(comparison.deltaMinor,comparison.currency,copy)}</strong>
        {comparison.deltaMinor!==0&&<small>{copy.text(home.state.preset==='week'?'compareWeek':'compare')}</small>}</span><ChevronRight size={20}/>
    </button>
  </div>;
}

function paymentStatus(row:ReportEvidenceRow,copy:HomeCopy){
  if(row.status==='provisional')return ' · '+copy.text('pending');
  return row.kind==='refund'?' · '+copy.text('refund'):null;
}

function paymentPrefixInfo(comparison:boolean|undefined,scope:Scope,copy:HomeCopy){
  return comparison
    ?{prefix:'comparison-',period:copy.period(scope.from,scope.to)+' · '}
    :{prefix:'payment-',period:''};
}

function initialLimit(comparison:boolean|undefined,prefix:string,rows:Rows['rows'],home:HomeNavigation){
  return Math.max(comparison?3:8,rows.findIndex(row=>prefix+row.id===home.state.focus)+1);
}

function sameEvidenceRow(a:ReportEvidenceRow,b:ReportEvidenceRow){
  return a.spendingMinorUnits===b.spendingMinorUnits
    &&a.sourceMinorUnits===b.sourceMinorUnits
    &&a.category===b.category
    &&a.status===b.status
    &&a.date===b.date;
}

type PaymentsArrivalInfo={
  comparison?:boolean;
  scope:Scope;
  limit:number;
  shown:Rows['rows'][number][];
  locale:ReturnType<typeof useWebLanguage>['language'];
};
function paymentsArrivalOptions({comparison,scope,limit,shown,locale}:PaymentsArrivalInfo){
  const reason: 'initial'|'refresh' = comparison ? 'initial' : 'refresh';
  return {
    rows:comparison?[]:shown,
    viewKey:comparison?'comparison':JSON.stringify([scope,limit]),
    reason,
    locale,
    same:sameEvidenceRow,
  };
}

function PaymentRow({row,scope,home,copy,categories,prefix}:{
  row:ReportEvidenceRow;scope:Scope;home:HomeNavigation;copy:HomeCopy;categories:IconCategory[];prefix:string;
}){
  const category=categories.find(item=>item.name===row.category)??{name:row.category};
  const converted=row.reason==='converted'&&evidenceAmount(row)!==null;
  const currency=converted?scope.reportingCurrency!:row.currency;
  return <button className="home-payment" data-focus={prefix+row.id} data-row-id={row.id}
    onClick={()=>home.openActivity({selection:scope,paymentId:row.id,periodKey:home.state.preset})}>
    <CategoryTile category={category} parent={categories.find(item=>item.name===category.parent)}/>
    <span><strong>{row.merchant}</strong><small>{row.category} · <time dateTime={row.date}>{copy.date(row.date)}</time>{paymentStatus(row,copy)}</small></span>
    <span><bdi>{copy.signed(amountForPayment(row),currency)}</bdi>
      {converted&&<small>{row.currency+'\u00a0'+copy.amount(Math.abs(row.sourceMinorUnits),row.currency)}</small>}</span>
  </button>;
}

export function Payments({scope,home,copy,rows,categories,comparison}:Rows){
  const {prefix,period}=paymentPrefixInfo(comparison,scope,copy);
  const [limit,show]=useState(()=>initialLimit(comparison,prefix,rows,home));
  const {language}=useWebLanguage();
  const shown=useMemo(()=>rows.slice(0,limit),[rows,limit]);
  // Only the latest payments on the home page open new rows; an explanation keeps its two fixed lists.
  const arrivals=useRowArrivals(paymentsArrivalOptions({comparison,scope,limit,shown,locale:language}));
  const list=comparison?shown:arrivals.rows;
  if(!rows.length)return <p>{period}{copy.text('noPayment')}</p>;
  return <div ref={arrivals.hostRef as React.RefObject<HTMLDivElement>} className="home-payments">
    {comparison?null:<ArrivalAnnouncement announcement={arrivals.announcement}/>}
    {list.map(row=><PaymentRow key={row.id} row={row} scope={scope} home={home} copy={copy} categories={categories} prefix={prefix}/>)}
    {rows.length>limit&&<button onClick={()=>show(limit+20)}>{copy.text('more')}</button>}
  </div>;
}


