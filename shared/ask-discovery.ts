import {evidenceAmount} from './spending-series';
import {getReportWindows} from '../src/domain/reporting';
import type {AskContext} from './ask-thread';
import {shopKey,type ReportEvidenceRow} from './report-evidence';
import {sensitiveShop} from './public-shop';
import type {ChartSeries} from './spending-series';
import {ownsSelection} from './pulse-ask';
import {matches} from './pulse-operations';
import {matchesSelection,type ChartSelection} from './chart-evidence';

// A change detector only. Authority and evidence always come from the freshly validated report.
function fingerprint(value:unknown){
  const text=JSON.stringify(value);
  let hash=14695981039346656037n;
  for(let i=0;i<text.length;i++)hash=BigInt.asUintN(64,(hash^BigInt(text.charCodeAt(i)))*1099511628211n);
  return hash.toString(16).padStart(16,'0');
}

function zoneOffset(date:Date,timeZone:string){
  const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone,hour:'2-digit',hourCycle:'h23'}).format(date));
  return (hour>12?hour-24:hour)*3600;
}

function nextBoundary(from:string,period:'week'|'month',timeZone:string){
  const date=new Date(from+'T00:00:00Z');
  if(period==='month')date.setUTCMonth(date.getUTCMonth()+1);
  else date.setUTCDate(date.getUTCDate()+7);
  return date.getTime()/1000-zoneOffset(date,timeZone);
}

function currentWindow({from,to,timeZone:zone}:ChartSelection,period:'week'|'month'){
  if(zone!=='America/Toronto'&&zone!=='Asia/Shanghai')return false;
  const starts=new Date(from+'T12:00:00Z').getUTCDay()===0?'sunday':'monday';
  return getReportWindows(new Date(),zone,starts).some(item=>matches(item,{key:period,start:from,end:to}));
}

function eligibleSelection(identity:AskContext['identity'],selection:ChartSelection){
  return ownsSelection(identity,selection) && selection.lens==='confirmed'
    && matches(selection.filters,{category:null,currency:null});
}

function discoveryPeriod({day,paymentId,budgetMode,periodKey}:AskContext['evidence']){
  if([day,paymentId,budgetMode].some(Boolean))return;
  return (['week','month'] as const).find(period=>period===periodKey);
}

export function discoveryScope(context:AskContext){
  const {selection}=context.evidence;
  if(!selection||!eligibleSelection(context.identity,selection))return;
  const period=discoveryPeriod(context.evidence);
  if(!period||!currentWindow(selection,period))return;
  const {ownerId,ledgerId,accountIds,from,timeZone,reportingCurrency}=selection;
  const key=fingerprint([ownerId,ledgerId,accountIds,from,period,timeZone,reportingCurrency]);
  const expiresAt=nextBoundary(from,period,timeZone);
  return {selection,period,key,expiresAt} as const;
}

export type DiscoveryScope=NonNullable<ReturnType<typeof discoveryScope>>;
const everyday=new Set([
  'home','household','entertainment','groceries','travel','books','transport','dining','food','restaurants','cafes','coffee','shopping','hotels','taxi',
  '食品杂货','食品雜貨','杂货','雜貨','旅行','旅游','旅遊','交通','餐饮','餐飲','食料品','書籍','épicerie','voyages','supermercado','viajes',
]);
const markup=/[<>\u0000-\u001f]/u;
function safePayment(row:ReportEvidenceRow){
  return everyday.has(row.category.toLowerCase())&&!sensitiveShop.test(row.merchant)&&!markup.test(row.merchant)&&row.status==='confirmed';
}

export type Puzzle={kind:'sum'|'busiest';rows:ReportEvidenceRow[];key:string};
const spent=(row:ReportEvidenceRow)=>safePayment(row)&&row.kind==='expense'&&(evidenceAmount(row)??0)>0;
function differentShops(rows:ReportEvidenceRow[]){
  return new Set(rows.map(row=>shopKey(row.merchant))).size===rows.length;
}
function twoMakeThird(rows:ReportEvidenceRow[]){
  const byAmount=new Map(rows.map(row=>[evidenceAmount(row)!,row]));
  for(let i=0;i<rows.length;i++)for(const second of rows.slice(i+1)){
    const third=byAmount.get(evidenceAmount(rows[i])!+evidenceAmount(second)!);
    if(third&&differentShops([rows[i],second,third]))return [rows[i],second,third];
  }
}
function purchasesByDay(rows:readonly ReportEvidenceRow[]){
  const days=new Map<string,ReportEvidenceRow[]>();
  for(const row of rows)if(row.kind==='expense')days.set(row.date,[...days.get(row.date)??[],row]);
  return [...days.values()];
}
// Every purchase counts towards the busiest day. It stays unasked when that day holds a payment it may not show.
function busiestDay(all:readonly ReportEvidenceRow[]){
  const [first,second]=purchasesByDay(all).sort((a,b)=>b.length-a.length);
  if(!(first?.length>=2&&first.length>(second?.length??0)))return;
  if(first.every(spent))return first;
}
// Only everyday payments, only arithmetic, only on this device. The newest forty keep the search instant.
export function purchasePuzzle(all:readonly ReportEvidenceRow[]):Puzzle|undefined{
  const rows=all.filter(spent).slice(-40);
  const sum=twoMakeThird(rows),found=sum??busiestDay(all);
  return found&&{kind:sum?'sum':'busiest',rows:found,key:fingerprint(['puzzle',found.map(row=>[row.id,evidenceAmount(row)])])};
}

function categoryTotals(rows:readonly ReportEvidenceRow[]){
  const totals=new Map<string,bigint>();
  let purchases=0;
  for(const row of rows){
    if(!safePayment(row)||row.convertedMinorUnits===null)return;
    totals.set(row.category,(totals.get(row.category)??0n)+BigInt(row.convertedMinorUnits));
    if(row.kind==='expense'&&row.convertedMinorUnits>0)purchases++;
  }
  if(purchases<4)return;
  return totals;
}
function sortedCategories(rows:readonly ReportEvidenceRow[]){
  const totals=categoryTotals(rows);
  if(!totals)return [];
  const ordered=[...totals].map(([name,total])=>({name,amount:Number(total)})).sort((a,b)=>b.amount-a.amount);
  return ordered.every(item=>Number.isSafeInteger(item.amount))?ordered:[];
}

function ranking(rows:readonly ReportEvidenceRow[]){
  const [first,second,third]=sortedCategories(rows);
  if(!second||second.amount<=0)return;
  if([first.amount,third?.amount].includes(second.amount))return;
  return {first,second};
}

function hasRefund(rows:readonly ReportEvidenceRow[],{merchant}:ReportEvidenceRow){
  return rows.some(row=>row.convertedMinorUnits!<0&&shopKey(row.merchant)===shopKey(merchant));
}

function crossing(rows:readonly ReportEvidenceRow[],first:{name:string;amount:number},second:number){
  const purchase=rows.slice().reverse().find(row=>row.kind==='expense');
  if(purchase?.category!==first.name)return;
  // Without a refunded purchase, its refund would be gone too.
  if(hasRefund(rows,purchase))return;
  const without=first.amount-purchase.convertedMinorUnits!;
  if(without>=second||!Number.isSafeInteger(without))return;
  return {purchase,without};
}

function discoveryRevision(scope:DiscoveryScope,chart:ChartSeries,{first,second}:NonNullable<ReturnType<typeof ranking>>){
  const revision=fingerprint(chart.scope.revision);
  const outcome=fingerprint([first,second]);
  return {revision,outcome,watch:scope.key+revision+outcome};
}

export function discoveryResult(scope:DiscoveryScope,chart:ChartSeries|null){
  if(chart?.scope?.coverage!=='complete'||chart.totalMinor===null)return;
  if(!matchesSelection(chart.scope,scope.selection))return;
  const {rows,currency}=chart.lanes[0];
  const amounts=ranking(rows);
  if(!amounts)return;
  const {first,second}=amounts;
  const match=crossing(rows,first,second.amount);
  return {first,second,...match,currency,rows,...discoveryRevision(scope,chart,amounts)};
}
export type DiscoveryResult=NonNullable<ReturnType<typeof discoveryResult>>;
