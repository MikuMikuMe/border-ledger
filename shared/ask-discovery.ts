import {getReportWindows} from '../src/domain/reporting';
import type {AskContext} from './ask-thread';
import type {ReportEvidenceRow} from './report-evidence';
import type {ChartSeries} from './spending-series';
import {matchesSelection} from './chart-evidence';

// A change detector only. Authority and evidence always come from the freshly validated report.
function fingerprint(value:unknown){
  const text=JSON.stringify(value);
  let hash=14695981039346656037n;
  for(let i=0;i<text.length;i++)hash=BigInt.asUintN(64,(hash^BigInt(text.charCodeAt(i)))*1099511628211n);
  return hash.toString(16).padStart(16,'0');
}

function nextBoundary(from:string,period:'week'|'month',timeZone:string){
  const date=new Date(from+'T00:00:00Z');
  if(period==='month')date.setUTCMonth(date.getUTCMonth()+1);
  else date.setUTCDate(date.getUTCDate()+7);
  const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone,hour:'2-digit',hourCycle:'h23'}).format(date));
  return date.getTime()/1000-(hour>12?hour-24:hour)*3600;
}

function currentWindow(from:string,to:string,period:'week'|'month',zone:string){
  if(zone!=='America/Toronto'&&zone!=='Asia/Shanghai')return false;
  const starts=new Date(from+'T12:00:00Z').getUTCDay()===0?'sunday':'monday';
  return getReportWindows(new Date(),zone,starts).some(item=>item.key===period&&item.start===from&&item.end===to);
}

function eligibleSelection({identity,evidence}:AskContext){
  const selection=evidence.selection;
  if(!selection)return false;
  const {ownerId,ledgerId,filters,reportingCurrency,lens}=selection;
  if(ownerId!==identity.userId||ledgerId!==identity.ledgerId)return false;
  if(!reportingCurrency||lens!=='confirmed')return false;
  return filters.category===null&&filters.currency===null;
}
export function discoveryScope(context:AskContext){
  const {evidence}=context;
  const {selection,periodKey:period}=evidence;
  if(!selection||[evidence.day,evidence.paymentId,evidence.budgetMode].some(Boolean))return;
  if(period!=='week'&&period!=='month')return;
  if(!eligibleSelection(context))return;
  const {ownerId,ledgerId,accountIds,from,to,timeZone,reportingCurrency}=selection;
  if(!currentWindow(from,to,period,timeZone))return;
  const key=fingerprint([ownerId,ledgerId,accountIds,from,period,timeZone,reportingCurrency]);
  const expiresAt=nextBoundary(from,period,timeZone);
  return {selection,period,key,expiresAt} as const;
}

export type DiscoveryScope=NonNullable<ReturnType<typeof discoveryScope>>;
const everyday=new Set([
  'groceries','travel','books','transport','dining','food','restaurants','cafes','coffee','shopping','hotels','taxi',
  '食品杂货','食品雜貨','杂货','雜貨','旅行','旅游','旅遊','交通','餐饮','餐飲','食料品','書籍','épicerie','voyages','supermercado','viajes',
]);
const sensitive=/pharma|clinic|hospital|medical|therapy|health|cancer|fertility|abortion|rehab|religio|politic|药|藥|医|醫|診|诊|病院|farmacia|clínica|santé|[<>\u0000-\u001f]/iu;
function safePayment(row:ReportEvidenceRow){
  return everyday.has(row.category.toLowerCase())&&!sensitive.test(row.merchant)&&row.status==='confirmed';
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
function ranking(rows:readonly ReportEvidenceRow[]){
  const totals=categoryTotals(rows);
  if(!totals)return;
  const ordered=[...totals].map(([name,total])=>({name,amount:Number(total)})).sort((a,b)=>b.amount-a.amount);
  if(!ordered.every(item=>Number.isSafeInteger(item.amount)))return;
  const [first,second,third]=ordered;
  if(!second||second.amount<=0)return;
  if(first.amount===second.amount||second.amount===third?.amount)return;
  return {first,second};
}

function crossing(rows:readonly ReportEvidenceRow[],first:{name:string;amount:number},second:number){
  const purchase=rows.slice().reverse().find(row=>row.kind==='expense');
  if(!purchase||purchase.category!==first.name)return;
  const without=first.amount-purchase.convertedMinorUnits!;
  if(without>=second||!Number.isSafeInteger(without))return;
  return {purchase,without};
}

export function discoveryResult(scope:DiscoveryScope,chart:ChartSeries|null){
  if(!chart||!matchesSelection(chart.scope,scope.selection))return;
  if(chart.scope.coverage!=='complete'||chart.totalMinor===null)return;
  const {rows,currency}=chart.lanes[0];
  const amounts=ranking(rows);
  if(!amounts)return;
  const {first,second}=amounts;
  const match=crossing(rows,first,second.amount);
  const revision=fingerprint(chart.scope.revision);
  const outcome=fingerprint([first,second]);
  return {first,second,...match,currency,rows,revision,outcome,watch:scope.key+revision+outcome};
}
export type DiscoveryResult=NonNullable<ReturnType<typeof discoveryResult>>;
