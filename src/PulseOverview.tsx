import {evidenceAmount} from '../shared/spending-series';
import {useId,useMemo,useState} from 'react';
import {ChartNoAxesCombined,ChevronRight} from 'lucide-react';
import {amountForPayment,chartInset,chartPresentation,evidenceGroups,plot,type HomeData} from '../shared/pulse-home';
import {homeCopy,type HomeCopy} from '../shared/i18n/pulse-home';
import type {HomeNavigation} from '../shared/pulse-navigation';
import type {ReportEvidenceRow} from '../shared/report-evidence';
import type {ChartSelection as Scope} from '../shared/chart-evidence';
import type {IconCategory} from '../shared/category-symbols';
import type {LedgerApi} from './domain/api';
import {DateField} from './components/DateField';
import {ChartSelection,Money} from './components/PulseControls';
import {CategoryTile} from './components/CategoryIcon';
import {useWebLanguage} from './i18n/web-language';
import {useCategorySnapshot} from './components/useCategorySnapshot';

type Props={home:HomeNavigation;data:HomeData;api:LedgerApi;refresh():void;target:string|null;currencies:string[];
  explanation:boolean;explain(open:boolean):void};
type Series=ReturnType<typeof chartPresentation>;
type Rows={comparison?:boolean;scope:Scope;rows:readonly ReportEvidenceRow[];home:HomeNavigation;copy:HomeCopy;categories:IconCategory[]};

export function PulseOverview(props:Props){
  const {data,home,api}=props;
  const {language,t}=useWebLanguage();
  const copy=homeCopy(language,data.current.scope);
  const {snapshot}=useCategorySnapshot(api);
  const scope=data.current.scope;
  if(!data.current.lanes[0]?.rows.length)return <section className="home-empty">
    <h2>{copy.text('empty')}</h2><button onClick={home.add}>{t('Add transaction')}</button></section>;
  const series=chartPresentation(data,home.state);
  const rows={scope,home,copy,categories:snapshot?.categories??[],rows:series.rows};
  const chart=home.state.mode==='chart';
  return <div className="home-layout">
    <section className="home-primary" aria-label={t('Spending summary')}>
      <HomeTotal {...props} series={series} copy={copy}/>
      {!scope.reportingCurrency&&<div className="home-lanes">
        {props.currencies.map(currency=><button key={currency} aria-pressed={series.lane.currency===currency}
          onClick={()=>home.update({currency,day:undefined})}>{currency}</button>)}
      </div>}
      {chart?<HomeChart series={series} copy={copy} home={home}/>:<Trace series={series} copy={copy} index={series.index} compact/>}
      <ChartDates home={home} series={series} copy={copy}/>
      {series.activity.day&&<div className="home-point" aria-live="polite">
        {copy.summary(series.day,series.lane.currency).map(label=><span key={label}>{label}</span>)}
        <button data-focus="day-activity" onClick={()=>home.openActivity(series.activity)}>
          {copy.text('activity')} <ChevronRight size={16}/></button>
      </div>}
      <Explanation {...props} payments={rows}/>
    </section>
    <aside className="home-evidence">
      <Recent {...rows} series={series}/>
    </aside>
    <ChartTable series={series} copy={copy} home={home}/>
  </div>;
}

function Recent(props:Rows&{series:Series}){
  const {home,series,copy}=props;
  return <>
    <div className="home-subhead">
      <h2>{series.activity.day?copy.period(series.day.date,series.day.end):copy.text('latest')}</h2>
      <button data-focus="home-all" onClick={()=>home.openActivity(series.activity)}>{copy.text('all')}</button>
    </div>
    <Payments {...props}/>
    {series.activity.day&&<button onClick={()=>home.update({day:undefined})}>{copy.text('latest')}</button>}
  </>;
}

function HomeTotal({series,copy,data,home,refresh,target}:Props&{series:Series;copy:HomeCopy}){
  const {lane,pending}=series;
  const {text,signed,amount,compactPeriod,money}=copy;
  const comparison=data.comparison;
  const total=lane.coveredMinor;
  return <>
    {total!==null&&<Money hero amount={amount(total,lane.currency)} currency={lane.currency}/>}
    {lane.totalMinor===null&&<div className="home-missing" role="alert">
      <strong>{text(total===null?'unavailable':'partial')}</strong>
      {pending.slice(0,5).map(row=><button key={row.id} onClick={()=>home.openActivity({selection:data.current.scope,paymentId:row.id})}>
        {row.merchant} · {money(row.spendingMinorUnits,row.currency)} · {text('gap')}</button>)}
      {pending.length>5&&<button onClick={()=>home.openActivity({selection:data.current.scope})}>{text('all')}</button>}
      {target&&<button onClick={()=>home.update({original:true,currency:pending[0]?.currency})}>{text('original')}</button>}
      <button onClick={refresh}>{text('retry')}</button>
    </div>}
    <div className="home-delta">{comparison?<><strong>{signed(comparison.deltaMinor,lane.currency)}</strong>
      <span className="home-prior"><span aria-hidden="true"/>{text('previous',compactPeriod(comparison.previousScope.from,comparison.previousScope.to))}</span>
    </>:text('noComparison')}</div>
  </>;
}

function Trace({series,index,copy,compact=false}:{series:Series;index:number;copy:HomeCopy;compact?:boolean}){
  const id=useId();
  const {points,prior}=series;
  const height=compact?64:150;
  const graph=useMemo(()=>plot(points,prior,360,height),[points,prior,height]);
  const value=points[index]?.throughMinor;

  return <div className={compact?'home-plot is-compact':'home-plot'} aria-hidden="true">
    <div className="home-surface">
    <svg viewBox={'0 0 360 '+height} preserveAspectRatio="none">
      <defs><linearGradient id={id} x2="0%" y2="100%">
        <stop stopColor="var(--accent)" stopOpacity=".16"/><stop offset="1" stopColor="var(--accent)" stopOpacity="0"/>
      </linearGradient></defs>
      {[.25,.6,1].map(ratio=><line key={ratio} className="home-grid" x1="0" x2="360" y1={ratio*(height-8)} y2={ratio*(height-8)}/>)}
      {graph.fill&&<path d={graph.fill} fill={'url(#'+id+')'}/>}
      {graph.prior&&<path data-trace="prior" d={graph.prior} stroke="var(--comparison)" strokeDasharray="5 6"/>}
      {graph.current&&<path data-trace="current" d={graph.current} stroke="var(--accent)"/>}
      {value!=null&&<line x1={graph.x(index)} x2={graph.x(index)} y1={graph.y(value)} y2={height-8} stroke="var(--accent)" opacity=".4"/>}
    </svg>
    <Marker {...{graph,points,index,height}}/>
    </div>
    {!compact&&<Axis {...{graph,series,index,copy}}/>}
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

function Axis({series,graph,index,copy}:{series:Series;graph:ReturnType<typeof plot>;index:number;copy:HomeCopy}){
  const {points,axis}=series;
  const stride=Math.ceil(points.length/{dayNumber:7,shortDate:3,monthYear:2,dated:2}[axis]);
  return <div className={'home-axis '+axis}>{points.map((point,i)=>{
    const hidden=i%stride!==0||Math.abs(i-index)<stride;
    if(i!==index&&hidden)return null;
    return <span key={point.end} className={i===index?'is-active':''} style={{left:'clamp(var(--inset), '+graph.x(i)/3.6+'%, 100% - var(--inset))'}}>
      {copy[axis](point.end)}</span>;
  })}</div>;
}

type ChartProps={series:Series;copy:HomeCopy;home:HomeNavigation};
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

function HomeChart({series,copy,home}:ChartProps){
  const {points,lane,index}=series;
  return <ChartSelection insetRatio={chartInset/360} allowReselect index={index} label={copy.text('spending')} points={points.map(point=>copy.summary(point,lane.currency).join(', '))}
    onSelect={i=>home.update({day:points[i].end,dayOnly:false})}>
    {preview=><Trace series={series} index={preview} copy={copy}/>}
  </ChartSelection>;
}

function ChartTable({series,copy,home}:ChartProps){
  const {points,lane,prior}=series;
  const {text,money,period}=copy;
  return <details className="home-table"><summary>{text('table')}</summary>
    <table><thead><tr><th>{text('period')}</th><th>{text('amount')}</th><th>{text('total')}</th>
      {prior.length>0&&<th>{text('previous','')}</th>}</tr></thead>
      <tbody>{points.map((point,i)=><tr key={point.date}>
        <th scope="row"><button aria-pressed={series.activity.day===point.date&&series.day.end===point.end} onClick={()=>home.update({day:point.end,dayOnly:false})}>
          {period(point.date,point.end)}</button></th>
        <td>{money(point.amountMinor,lane.currency)}</td><td>{money(point.throughMinor,lane.currency)}</td>
        {prior.length>0&&<td>{money(prior[i].throughMinor,lane.currency)}</td>}
      </tr>)}</tbody>
    </table>
  </details>;
}

function Explanation({payments,data,explanation,explain,home}:Props&{payments:Rows}){
  const {comparison}=data;
  const {text,amount,signed}=payments.copy;
  if(!comparison)return null;
  const {deltaMinor:delta,currency}=comparison;
  const focused=(row:ReportEvidenceRow)=>home.state.focus==='comparison-'+row.id;
  const title=delta?text(delta>0?'increase':'decrease',currency+' '+amount(Math.abs(delta),currency)):text('compare');
  return <div className="home-reason" onKeyDown={event=>{if(event.key==='Escape')explain(false);}}>
    <button data-focus="home-comparison" aria-expanded={explanation} onClick={()=>explain(!explanation)}>
      <ChartNoAxesCombined size={22}/><span><strong>{title}</strong>
        {delta!==0&&<small>{text('compare')}</small>}</span><ChevronRight size={20}/>
    </button>
    {explanation&&<div className="home-contributors">
      {evidenceGroups(data).map(group=><details key={group.name} open={group.current.some(focused)||group.previous.some(focused)}>
        <summary>{group.name||text('other')} · {signed(group.deltaMinor,currency)}</summary>
        <Payments {...payments} comparison rows={group.current}/>
        <Payments {...payments} comparison scope={comparison.previousScope} rows={group.previous}/>
      </details>)}
      <button data-focus="comparison-ask" onClick={()=>home.ask(comparison.currentScope,{periodKey:home.state.preset})}>{text('ask')}</button>
    </div>}
  </div>;
}

function paymentStatus(row:ReportEvidenceRow,copy:HomeCopy){
  if(row.status==='provisional')return ' · '+copy.text('pending');
  return row.kind==='refund'?' · '+copy.text('refund'):null;
}

function Payments({scope,home,copy,rows,categories,comparison}:Rows){
  const {prefix,period}=comparison
    ?{prefix:'comparison-',period:copy.period(scope.from,scope.to)+' · '}
    :{prefix:'payment-',period:''};
  const [limit,show]=useState(()=>Math.max(8,rows.findIndex(row=>prefix+row.id===home.state.focus)+1));
  const {money,text,date}=copy;
  if(!rows.length)return <p>{period}{text('noPayment')}</p>;
  return <>
    {rows.slice(0,limit).map(row=>{
      const category=categories.find(item=>item.name===row.category)??{name:row.category};
      const converted=row.reason==='converted'&&evidenceAmount(row)!==null;
      return <button key={row.id} className="home-payment" data-focus={prefix+row.id}
        onClick={()=>home.openActivity({selection:scope,paymentId:row.id,periodKey:home.state.preset})}>
        <CategoryTile category={category} parent={categories.find(item=>item.name===category.parent)}/>
        <span><strong>{row.merchant}</strong><small>{row.category} · <time dateTime={row.date}>{date(row.date)}</time>{paymentStatus(row,copy)}</small></span>
        <span><bdi>{money(amountForPayment(row),converted?scope.reportingCurrency!:row.currency)}</bdi>
          {converted&&<small>{money(Math.abs(row.sourceMinorUnits),row.currency)}</small>}</span>
      </button>;
    })}
    {rows.length>limit&&<button onClick={()=>show(limit+20)}>{text('more')}</button>}
  </>;
}
