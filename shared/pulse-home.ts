import {compareCharts} from './chart-comparison';
import {matches} from './pulse-operations';
import {matchesSelection,type ChartSelection} from './chart-evidence';
import type {HomeCopy} from './i18n/pulse-home';
import type {HomeNavigation,HomeState} from './pulse-navigation';
import type {PulsePreferenceSession} from './pulse-preference-session';
import {homeBuckets,previousChartPeriod,type PeriodKey} from './spending-periods';
import {evidenceAmount,type ChartSeries} from './spending-series';
export {originalLane} from './spending-series';
import {shopKey,type ReportEvidenceRow} from './report-evidence';

export type Lane=ChartSeries['lanes'][number];
export type Point=Lane['points'][number];
export type Comparison=NonNullable<ReturnType<typeof compareCharts>>;
export type HomeData=Readonly<{current:ChartSeries;previous:ChartSeries|null;comparison:Comparison|null;/** The earlier period exists but could not be read. */missed?:boolean}>;
type Read=(scope:ChartSelection)=>Promise<ChartSeries|null>;

export function homeIdentityKey({identity}:HomeNavigation){
  return identity?JSON.stringify([identity.userId,identity.ledgerId]):null;
}

export function homeSelection({identity,state}:HomeNavigation,accounts:readonly {id:string}[],
  from:string,to:string,timeZone:string,target:string|null):ChartSelection|null{
  if(!identity)return null;
  return {from,to,timeZone,ownerId:identity.userId,ledgerId:identity.ledgerId,
    accountIds:accounts.map(account=>account.id).sort(),timeBasis:'accounting_date',
    lens:state.includeProvisional?'with_provisional':'confirmed',transferPolicy:'exclude',
    reportingCurrency:state.original?null:target,filters:{currency:state.currency??null,category:null}};
}

function mayApplyDefault(home:HomeNavigation,owner:HomeNavigation['identity'],active:boolean){
  // A late read after the gate deadline must not overwrite an explicit
  // toggle or an already-applied default.
  if(!active)return false;
  if(!owner)return false;
  return !home.state.defaultApplied;
}

export function readDefault(home:HomeNavigation,session:PulsePreferenceSession){
  const owner=home.identity;
  let active=true;
  void session.read().then(value=>{
    if(!mayApplyDefault(home,owner,active))return;
    if(matches(value,{userId:owner!.userId,ledgerId:owner!.ledgerId}))
      home.update({mode:value.defaultScreen,defaultApplied:true});
  }).catch(()=>{ /* The chart remains usable offline. */ });
  return ()=>{active=false;session.close();};
}

function sameReports(current:ChartSeries,previous:ChartSeries|null,cached?:HomeData|null):cached is HomeData{
  if(!cached||!matchesSelection(current.scope,cached.current.scope))return false;
  if(!previous||!cached.previous)return previous===cached.previous;
  return matchesSelection(previous.scope,cached.previous.scope);
}

function canCompare(current:ChartSeries){
  return current.totalMinor!==null && current.lanes[0]?.rows.length;
}

// Starts the previous period beside the current one, so a comparison waits for one server trip instead of two.
export function readAhead(selection:ChartSelection,key:PeriodKey,read:Read):Read{
  // Original amounts pick their currency from the current period first.
  const chosen=selection.reportingCurrency||selection.filters.currency;
  const prior=chosen?previousChartPeriod(selection,key):null;
  if(!prior)return read;
  const {revision,coverage,...open}=selection;
  const previous=read({...open,...prior});
  previous.catch(()=>{ /* comparisonFor handles it, or the current period already failed. */ });
  return scope=>scope.from===prior.from&&scope.to===prior.to?previous:read(scope);
}

async function readPrevious(
  current:ChartSeries,key:PeriodKey,read:Read,
):Promise<{previous:ChartSeries|null;missed:boolean}>{
  const prior=previousChartPeriod(current.scope,key);
  if(!prior||!canCompare(current))return {previous:null,missed:false};
  const {revision,coverage,...selection}=current.scope;
  try{return {previous:await read({...selection,...prior}),missed:false};}
  catch{return {previous:null,missed:true};}
}

export async function comparisonFor(current:ChartSeries,key:PeriodKey,read:Read,cached?:HomeData|null):Promise<HomeData>{
  const {previous,missed}=await readPrevious(current,key,read);
  // Revalidate both periods before reusing the comparison. Remote edits need not emit a local event.
  if(sameReports(current,previous,cached))return cached;
  return {current,previous,comparison:compareCharts(current,previous,key),missed};
}

export type LaneTotals=Readonly<Record<string,number|null>>;
// Unconverted amounts have one total for each currency. Choosing one must not hide the others.
export async function laneTotals(selection:ChartSelection,first:Promise<ChartSeries|null>,read:Read):Promise<LaneTotals|null>{
  if(selection.reportingCurrency)return null;
  const {filters}=selection;
  const all=await (filters.currency?read({...selection,filters:{...filters,currency:null}}):first).catch(()=>null);
  return all&&Object.fromEntries(all.lanes.map(lane=>[lane.currency,lane.totalMinor]));
}

export function highestDay({rows,totalMinor}:Lane){
  // A payment without a rate could belong to the highest day.
  if(totalMinor===null)return null;
  const days=new Map<string,number>();
  for(const row of rows)days.set(row.date,(days.get(row.date)??0)+evidenceAmount(row)!);
  if(days.size<2)return null;
  const [date,amountMinor]=[...days].reduce((top,day)=>day[1]>top[1]?day:top);
  return amountMinor>0?{date,amountMinor}:null;
}

const dayMs=86400000;
const iso=(ms:number)=>new Date(ms).toISOString().slice(0,10);
export function homePoints(lane:Lane,group:HomeState['grouping'],day?:string){
  const first=lane.points[0].date,last=lane.points[lane.points.length-1].end;
  if(group==='daily'&&Date.parse(last)-Date.parse(first)<dayMs*31)return lane.points;
  return homeBuckets(first,last,group,day).map(({date,end})=>lane.range(date,end)!);
}

function containsDay(day:string){
  return ({date,end}:Pick<Point,'date'|'end'>)=>date<=day&&day<=end;
}

export function chartAsk({day,dayOnly,grouping}:HomeState,scope:ChartSelection|undefined,{text,period}:HomeCopy){
  const label=text('ask');
  if(dayOnly||grouping==='daily')return {day,throughDay:undefined,label};
  if(!scope||!day)return {day:undefined,throughDay:undefined,label};
  const bucket=homeBuckets(scope.from,scope.to,grouping,day).find(containsDay(day));
  if(!bucket)return {day:undefined,throughDay:undefined,label:label+' · '+period(scope.from,scope.to)};
  const {date,end}=bucket;
  return {day:date,throughDay:date===end?undefined:end,label:label+' · '+period(date,end)};
}

function chartPage(scope:ChartSelection,points:Point[]){
  const first=points[0].date,last=points[points.length-1].end;
  const earlier=first>scope.from?iso(Date.parse(first)-dayMs):undefined;
  const later=last<scope.to?iso(Date.parse(last)+dayMs):undefined;
  return {earlier,later,first,last};
}

function activityScope(selection:ChartSelection,point?:Point){
  if(!point)return {selection};
  if(point.date===point.end)return {selection,day:point.date};
  return {selection,day:point.date,throughDay:point.end};
}

type AxisFormat='dayNumber'|'shortDate'|'monthYear'|'dated';
function axisFormat(scope:ChartSelection,grouping:HomeState['grouping'],points:Point[]):AxisFormat{
  if(grouping!=='daily'&&scope.from.slice(0,4)!==scope.to.slice(0,4))
    return grouping==='monthly'?'monthYear':'dated';
  const sameMonth=points[0].date.slice(0,7)===points[points.length-1].end.slice(0,7);
  return grouping==='daily'&&sameMonth?'dayNumber':'shortDate';
}

export function selectedPoint(points:Point[],day?:string){
  const index=day?points.findIndex(containsDay(day)):-1;
  return index<0?points.length-1:index;
}

function rowsById(lane:Lane){
  return new Map(lane.rows.map(row=>[row.id,row]));
}

export function evidenceGroups(data:HomeData){
  if(!data.comparison||!data.previous)return [];
  const {changes,remainderMinor,remainderCurrentIds,remainderPreviousIds}=data.comparison.categories;
  const current=rowsById(data.current.lanes[0]);
  const previous=rowsById(data.previous.lanes[0]);
  const items=changes.map(({name,deltaMinor,currentIds,previousIds})=>({name,deltaMinor,currentIds,previousIds}));
  if(remainderCurrentIds.length||remainderPreviousIds.length)
    items.push({name:'',deltaMinor:remainderMinor,currentIds:remainderCurrentIds,previousIds:remainderPreviousIds});
  return items.map(({name,deltaMinor,currentIds,previousIds})=>({
    name,deltaMinor,current:currentIds.map(id=>current.get(id)!),previous:previousIds.map(id=>previous.get(id)!),
  }));
}

type Group=ReturnType<typeof evidenceGroups>[number];
// “METRO” and “Metro” are one shop, here as in every list.
const shops=(group:Group)=>new Map([...group.previous,...group.current].map(row=>[shopKey(row.merchant),row.merchant]));
const spent=(rows:readonly ReportEvidenceRow[])=>rows.reduce((sum,row)=>sum-amountForPayment(row),0);

/** The change that explains most of the difference, and what is left after it. Null when nothing named changed. */
export function mainChange(data:HomeData){
  const {comparison}=data;
  if(!comparison)return null;
  const groups=evidenceGroups(data),named=groups.filter(group=>group.name);
  const main=named.find(group=>Math.sign(group.deltaMinor)===Math.sign(comparison.deltaMinor))??named[0];
  if(!main)return null;
  const [[key,shop],...others]=shops(main);
  // A shop also paid in another category did not change by this much, so name the category.
  const whole=!others.length&&!groups.some(group=>group!==main&&shops(group).has(key));
  return {...main,category:main.name,name:whole?shop:main.name,
    currentMinor:spent(main.current),previousMinor:spent(main.previous),
    restMinor:comparison.deltaMinor-main.deltaMinor,rest:groups.filter(group=>group!==main)};
}
export type MainChange=NonNullable<ReturnType<typeof mainChange>>;

export function amountForPayment(row:ReportEvidenceRow){
  return -(evidenceAmount(row)??row.spendingMinorUnits);
}

export const chartInset=16;
export function pointIndex(x:number,width:number,count:number,inset=0){
  if(count<=1||width<=2*inset)return 0;
  const fraction=Math.max(0,Math.min(1,(x-inset)/(width-2*inset)));
  return Math.round(fraction*(count-1));
}

function chartPath(series:Point[],x:(index:number)=>number,y:(value:number)=>number){
  let d='',previous:number|null=null;
  for(const [i,point] of series.entries()){
    if(point.throughMinor===null){previous=null;continue;}
    const end=y(point.throughMinor);
    const mid=(x(i)+x(i-1))/2;
    d+=previous===null?'M'+x(i)+' '+end:'C'+mid+' '+previous+' '+mid+' '+end+' '+x(i)+' '+end;
    previous=end;
  }
  return d;
}
export function isPartial(series:Point[]){return series.some(point=>point.throughMinor===null)&&series.some(point=>point.throughMinor!==null);}

export function plot(points:Point[],prior:Point[],width:number,height:number){
  const partial=isPartial(points);
  const samples=[...points,...prior].map(p=>p.throughMinor).filter(value=>value!==null);
  const max=Math.max(0,...samples),min=Math.min(0,...samples);
  const y=(value:number)=>height-8-(height-24)*(value-min)/(max-min||1);
  const x=(i:number)=>points.length===1?width/2:chartInset+(width-2*chartInset)*i/(points.length-1);
  const current=partial?'':chartPath(points,x,y),last=points.filter(p=>p.throughMinor!==null).length-1;
  const fill=current?current+'L'+x(last)+' '+y(0)+'L'+x(0)+' '+y(0)+'Z':'';
  return {x,y,current,prior:partial?'':chartPath(prior,x,y),fill,baseline:y(0),partial};
}

function comparisonPoints(data:HomeData,points:Point[]){
  if(!data.comparison||!data.previous)return [];
  const offset=Date.parse(data.current.scope.from)-Date.parse(data.previous.scope.from);
  const previous=data.previous.lanes[0];
  return points.map(point=>previous.range(
    iso(Date.parse(point.date)-offset),iso(Date.parse(point.end)-offset),
  )!);
}

function preparePage(data:HomeData,grouping:HomeState['grouping'],date:string){
  const lane=data.current.lanes[0];
  const points=homePoints(lane,grouping,date);
  const prior=comparisonPoints(data,points);
  const pending=lane.rows.filter(row=>evidenceAmount(row)===null);
  const axis=axisFormat(data.current.scope,grouping,points);
  return {lane,points,axis,prior,pending,...chartPage(data.current.scope,points)};
}

// Keep one page per immutable report pair. A new read replaces both the evidence and its key.
const pages=new WeakMap<HomeData,{grouping:HomeState['grouping'];page:ReturnType<typeof preparePage>}>();
function pageFor(data:HomeData,grouping:HomeState['grouping'],date:string){
  const cached=pages.get(data);
  if(cached?.grouping===grouping&&date>=cached.page.first&&date<=cached.page.last)return cached.page;
  const page=preparePage(data,grouping,date);
  pages.set(data,{grouping,page});
  return page;
}

export function chartPresentation(data:HomeData,state:HomeState){
  const selected=state.day?data.current.lanes[0].select(state.day):null;
  const page=pageFor(data,state.grouping,selected?.date??data.current.scope.to);
  const {lane,points}=page;
  const index=selectedPoint(points,selected?.date);
  const day=selected&&state.dayOnly?selected:points[index];
  const activity=activityScope(data.current.scope,selected?day:undefined);
  const rows=selected?day.rows:lane.rows.slice(-5).reverse();
  return {...page,index,day,rows,activity};
}
