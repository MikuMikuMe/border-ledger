import {matchLocale, systemMessage, translatorFor} from '../../../../shared/i18n';
import type {ActivityQuery,Report,ReportQuery,Transaction,Reporting,Operation} from './contracts';
import currencies from '../../../../contracts/currencies.json';
import {reportConversionState, validDateRange} from '../../../../src/domain/reporting';
type Translate=ReturnType<typeof translatorFor>;
export function transactionStatusLabel(status:string,t:Translate) {
  if(status==='confirmed')return '';
  if(status==='provisional')return t('Provisional');
  if(status==='needs_review')return t('Needs review');
  return status.replaceAll('_',' ');
}
export function spendingRowLabels(item:Transaction,includeProvisional:boolean,t:Translate) {
  const status=transactionStatusLabel(item.status,t);
  if(item.kind==='transfer')return [status,t('Transfers are excluded from spending.')];
  if(item.kind==='income')return [status,t('Income is excluded from spending.')];
  if(item.status==='needs_review')return [t('Excluded from spending until reviewed.')];
  if(item.status==='provisional'&&!includeProvisional)return [t('Provisional spending is turned off.')];
  return [status];
}
export const recurringCurrencies=['CAD','CNY','USD','HKD',...currencies.map(c=>c.code).filter(c=>!['CAD','CNY','USD','HKD'].includes(c))];
export const reportingCurrencies=currencies.map(c=>c.code).sort();
export type Window = 'Today'|'Week'|'Month';
export type ReportQueryOptions={window:Window;now:Date;preferences:Reporting;includeProvisional:boolean;currency:string|null;reportingCurrency:string|null};
export function reportQuery({window,now,preferences:p,includeProvisional,currency,reportingCurrency}:ReportQueryOptions):ReportQuery {
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:p.reportingTimezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const part=(key:string)=>parts.find(v=>v.type===key)!.value;
  const endDate=`${part('year')}-${part('month')}-${part('day')}`,start=new Date(`${endDate}T12:00:00Z`);
  if(window==='Month')start.setUTCDate(1);
  if(window==='Week')start.setUTCDate(start.getUTCDate()-(start.getUTCDay()-p.weekStart+7)%7);
  return {startDate:start.toISOString().slice(0,10),endDate,includeProvisional,currency,reportingCurrency,timeZone:p.reportingTimezone};
}
export function previousReportQuery(query:ReportQuery):ReportQuery {
  const start=new Date(`${query.startDate}T00:00:00Z`),end=new Date(`${query.endDate}T00:00:00Z`);
  const days=Math.round((end.getTime()-start.getTime())/86400000)+1;
  const previousEnd=new Date(start.getTime()-86400000),previousStart=new Date(previousEnd.getTime()-(days-1)*86400000);
  return {...query,startDate:previousStart.toISOString().slice(0,10),endDate:previousEnd.toISOString().slice(0,10)};
}
type ReportFilter={include:boolean;source:string|null};
function comparisonDatesMatch(current:Report,previous:Report,{include,source}:ReportFilter) {
  if(![current.from,current.to,previous.from,previous.to].every(Boolean))return false;
  if(!current.from||!current.to)return false;
  const query={startDate:current.from,endDate:current.to,includeProvisional:include,currency:source,reportingCurrency:current.reportingCurrency,timeZone:current.timeZone??''};
  const expected=previousReportQuery(query);
  return Boolean(current.asOf&&previous.asOf&&previous.from===expected.startDate&&previous.to===expected.endDate);
}
function comparisonSettingsMatch(current:Report,previous:Report,{include}:ReportFilter) {
  const sources=(r:Report)=>r.sourceCoverage.map(v=>v.source).sort().join('|');
  const sameBasis=previous.timeZone===current.timeZone&&previous.timeBasis===current.timeBasis;
  const checks=[sameBasis,previous.includeProvisional===current.includeProvisional,previous.includeProvisional===include,previous.reportingCurrency===current.reportingCurrency,Boolean(sources(current)||sources(previous)),!sources(current)||!sources(previous)||sources(previous)===sources(current),!current.reportingCurrency||[current.fx.complete,previous.fx.complete].every(Boolean)];
  return checks.every(Boolean);
}
export function comparableTotals(current:Report,previous:Report,include:boolean,source:string|null) {
  const filter={include,source};
  if(!comparisonDatesMatch(current,previous,filter)||!comparisonSettingsMatch(current,previous,filter))return [];
  if(current.reportingCurrency&&!current.convertedTotals)return [];
  const prior=reportView(previous,include,source).totals;
  if(!prior.length)return [];
  const currentTotals=reportView(current,include,source).totals;
  const currencies=[...new Set([...currentTotals,...prior].map(value=>value.currency))].sort();
  return currencies.map(currency=>{
    const currentAmount=currentTotals.find(value=>value.currency===currency)?.amount??'0';
    const previousAmount=prior.find(value=>value.currency===currency)?.amount??'0';
    return {currency,previous:previousAmount,difference:(BigInt(currentAmount)-BigInt(previousAmount)).toString()};
  });
}
function exactAmount({value,digits}:{value:string;digits:number}) {
  const amount=BigInt(value);
  const negative=amount<0n;
  const absolute=(negative?-amount:amount).toString().padStart(digits+1,'0');
  const split=absolute.length-digits;
  return {negative,integer:absolute.slice(0,split),fraction:absolute.slice(split)};
}
function grouping(formatter:Intl.NumberFormat){
  const parts=formatter.formatToParts(1234567890123),groups=parts.filter(p=>p.type==='integer');
  return {separator:parts.find(p=>p.type==='group')?.value,primary:groups.at(-1)?.value.length??3,secondary:groups.at(-2)?.value.length??groups.at(-1)?.value.length??3};
}
function localDigits(formatter:Intl.NumberFormat){return Array.from({length:10},(_,n)=>formatter.formatToParts(n).find(p=>p.type==='integer')!.value);}
function localizeDigits({value,digits}:{value:string;digits:string[]}){return value.replace(/\d/g,d=>digits[Number(d)]);}
function groupInteger({value,separator,primary,secondary}:{value:string;separator:string|undefined;primary:number;secondary:number}){
  if(!separator || value.length<=primary)return value;
  const chunks:string[]=[];let size=primary;let whole=value;
  while(whole.length>size){chunks.unshift(whole.slice(-size));whole=whole.slice(0,-size);size=secondary;}
  chunks.unshift(whole);return chunks.join(separator);
}
type MoneyStyle={locale?:string;currency:string;currencyDisplay:'symbol'|'code';digits:number};
// Only reusable locale rules live here, never account values or rendered balances.
function moneyPattern({locale,currency,currencyDisplay,digits}:MoneyStyle) {
  const formatter=new Intl.NumberFormat(locale,{style:'currency',currency,currencyDisplay,minimumFractionDigits:digits,maximumFractionDigits:digits});
  const numbers=localDigits(formatter);
  return {
    shape:grouping(formatter),
    digits:numbers.join('')==='0123456789' ? null : numbers,
    positive:formatter.formatToParts(1),
    negative:formatter.formatToParts(-1),
  };
}
const moneyPatterns=new Map<string,ReturnType<typeof moneyPattern>>();
const currencyByCode=new Map(currencies.map(meta=>[meta.code,meta] as const));

function cachedMoneyPattern(style:MoneyStyle) {
  const {locale,currency,currencyDisplay}=style;
  if (!locale) return moneyPattern(style);
  const key=locale+':'+currency+':'+currencyDisplay;
  const cached=moneyPatterns.get(key);
  if (cached) return cached;
  const pattern=moneyPattern(style);
  if (moneyPatterns.size>=64) moneyPatterns.clear();
  moneyPatterns.set(key,pattern);
  return pattern;
}

function formatExactMoney(money:MoneyStyle&{value:string}){
  const {value,digits}=money,pattern=cachedMoneyPattern(money);
  const amount=exactAmount({value,digits});
  const grouped=groupInteger({value:amount.integer,...pattern.shape});
  const whole=pattern.digits?localizeDigits({value:grouped,digits:pattern.digits}):grouped;
  const fraction=pattern.digits?localizeDigits({value:amount.fraction,digits:pattern.digits}):amount.fraction;
  const parts=amount.negative?pattern.negative:pattern.positive;
  let result='';
  for (const part of parts) {
    result+=part.type==='fraction'?fraction:part.type==='integer'?whole:part.value;
  }
  return result;
}
// Without the number of decimals 12345 could be 123.45 or 12345. A dash is honest, a wrong amount is not.
const unknownAmount=({currency}:MinorAmount)=>currency+'\u00a0—';
function decimalsOf({raw,currency}:MinorAmount):number|null{
  return /^-?\d+$/.test(raw)?currencyByCode.get(currency)?.minorUnitDigits??null:null;
}
export function formatMoney(value:string,currency:string,currencyDisplay:'symbol'|'code'='symbol', locale?: string):string {
  const amount={raw:value,currency},digits=decimalsOf(amount);
  return digits===null?unknownAmount(amount):formatExactMoney({value,currency,digits,currencyDisplay,locale});
}
export function formatReportAmount(amount:string,currency:string, locale?: string) {
  return formatMoney(amount,currency,'code', locale).replace(currency,'').trim().replace(/^([-−])\s+/,'$1');
}

/** One amount style for a screen: 20.00 CAD, as on Home. */
export function amountWithCode(value:string,currency:string,locale?:string){
  return formatReportAmount(value,currency,locale)+'\u00a0'+currency;
}
/** The agreed signed form, as formatSigned writes it, from exact minor-unit text. */
export function signedAmount(value:string,currency:string,locale?:string){
  const amount={raw:value,currency};
  if(decimalsOf(amount)===null)return unknownAmount(amount);
  const minor=BigInt(value),sign=minor>0n?'+':minor<0n?'−':'';
  return sign+currency+'\u00a0'+formatReportAmount(String(minor<0n?-minor:minor),currency,locale);
}
export function monthLabel(month:string,locale?:string){
  const date=new Date(month+'-01T12:00:00Z');
  return Number.isNaN(date.getTime())?month:new Intl.DateTimeFormat(locale,{month:'long',year:'numeric',timeZone:'UTC'}).format(date);
}
export function dayLabel(value:string,locale?:string){
  return typeof value==='string'?shortDate(value.slice(0,10),locale)??value:String(value??'');
}

/** The server names a rhythm in capitals: MONTHLY reads as Monthly. */
export function frequencyLabel(value:string,t:Translate){
  const text=systemMessage(t,value.replaceAll('_',' '));
  return text===text.toUpperCase()?text.charAt(0)+text.slice(1).toLowerCase():text;
}

export type DetailAmount={
  originalAmount:string;
  originalCurrency:string;
  reportingAmount:string|null;
  reportingCurrency:string|null;
  rateUnavailable:boolean;
  /** True when the authoritative evidence is a manual row, so callers keep manual/refund wording distinct. */
  manual:boolean;
};

/** The one signed-minor formatter shared by the Activity row and the detail receipt. */
export function displayTransactionAmount(transaction:Transaction,locale?:string):string {
  return displayMinor({raw:rawMinorOf(transaction),currency:transaction.currency},locale);
}

type MinorAmount={raw:string;currency:string};
function displayMinor({raw,currency}:MinorAmount,locale?:string):string {
  return signedAmount(raw,currency,locale);
}

function rawMinorOf(transaction:Transaction):string {
  return transaction.sourceAmountMinor??(['expense','fee'].includes(transaction.kind)?'-':'')+transaction.signedMinorUnits.replace(/^-/,'');
}

// Unscoped Activity has no evidence row. Only show its original amount.
type DetailEvidence=Pick<import('../../../../shared/report-evidence').ReportEvidenceRow,'convertedMinorUnits'|'reason'|'effectiveDate'|'requestedDate'|'snapshotDigest'|'currency'|'source'>;

// The original amount, labelled with the reporting currency, is right only when no conversion was needed.
function reportingAmountFor(evidence:DetailEvidence,unconverted:MinorAmount):{amount:MinorAmount|null;rateUnavailable:boolean}{
  switch(evidence.reason){
    case 'identity':return {amount:unconverted.currency===evidence.currency?unconverted:null,rateUnavailable:false};
    case 'snapshot_unavailable':case 'rate_unavailable':return {amount:null,rateUnavailable:true};
    case 'converted':break;
    default:return {amount:null,rateUnavailable:false};
  }
  if(evidence.convertedMinorUnits===null||!hasSnapshot(evidence))return {amount:null,rateUnavailable:true};
  // Evidence amounts carry the spending sign (expense positive, refund negative);
  // detail shows the transaction sign, so negate to match the original amount.
  return {amount:{raw:String(-evidence.convertedMinorUnits),currency:unconverted.currency},rateUnavailable:false};
}

function reportingLabels(amount:MinorAmount|null,locale?:string) {
  if(!amount)return {reportingAmount:null,reportingCurrency:null,reportingText:null};
  return {reportingAmount:amount.raw,reportingCurrency:amount.currency,reportingText:displayMinor(amount,locale)};
}

export function detailAmounts(
  transaction:Transaction,
  evidence:DetailEvidence|undefined,
  reportingCurrency:string|null|undefined,
  locale?:string,
):DetailAmount&{originalText:string;reportingText:string|null} {
  const raw=rawMinorOf(transaction);
  const target=reportingCurrency;
  const {amount:converted,rateUnavailable}=target&&evidence?.currency===transaction.currency
    ?reportingAmountFor(evidence,{raw,currency:target}):{amount:null,rateUnavailable:false};
  return {
    originalAmount:raw,originalCurrency:transaction.currency,
    ...reportingLabels(converted,locale),rateUnavailable,
    manual:transaction.sourceLabel==='manual'||evidence?.source==='manual',
    originalText:displayMinor({raw,currency:transaction.currency},locale),
  };
}

function hasSnapshot(evidence:{effectiveDate:string|null;requestedDate:string;snapshotDigest:string|null}):boolean{
  return Boolean(evidence.effectiveDate&&validDateRange(evidence.effectiveDate,evidence.requestedDate)&&evidence.snapshotDigest&&/^[a-f0-9]{64}$/.test(evidence.snapshotDigest));
}

const shortDateFormatters=new Map<string|undefined,Intl.DateTimeFormat>();
function shortDateFormatter(locale?:string) {
  let formatter=shortDateFormatters.get(locale);
  if(!formatter){
    formatter=new Intl.DateTimeFormat(locale,{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
    shortDateFormatters.set(locale,formatter);
  }
  return formatter;
}
export function shortDate(value:string|null, locale?: string) {
  if(!value)return null;
  const date=new Date(`${value}T12:00:00Z`);
  return Number.isNaN(date.getTime())?value:shortDateFormatter(locale).format(date);
}
export function periodDate(from:string|null,to:string|null, locale?: string) {
  const t = translatorFor('mobile', matchLocale([locale ?? 'en']));
  return from&&from===to?shortDate(from, locale)??from:`${shortDate(from, locale)??t('Full history')} – ${shortDate(to, locale)??t('today')}`;
}

export function sourceScope(source:string|null) {
  return source?`${source} transactions only`:null;
}

const sum=({confirmed,provisional,include}:{confirmed:string;provisional:string;include:boolean})=>(BigInt(confirmed)+(include?BigInt(provisional):0n)).toString();
const moneyTotal=({confirmedMinorUnits,provisionalMinorUnits,include}:{confirmedMinorUnits:string;provisionalMinorUnits:string;include:boolean})=>sum({confirmed:confirmedMinorUnits,provisional:provisionalMinorUnits,include});
function hasSourceSpending(total:Report['currencyTotals'][number],include:boolean) {
  const confirmed=total.confirmedCount>0||BigInt(total.confirmedMinorUnits)!==0n;
  const provisional=total.provisionalCount>0||BigInt(total.provisionalMinorUnits)!==0n;
  return confirmed||(include&&provisional);
}
export function sourceTotals({report,include,source}:{report:Report;include:boolean;source:string|null}) {
  return report.currencyTotals.filter(total=>(!source||source===total.currency)&&hasSourceSpending(total,include))
    .map(total=>({currency:total.currency,amount:moneyTotal({...total,include})})).sort((a,b)=>a.currency.localeCompare(b.currency));
}
function dailyTotals(report:Report,sourceValues:ReturnType<typeof sourceTotals>) {
  const target=report.reportingCurrency;
  if(target)return report.convertedDailyTotals.map(daily=>({...daily,currency:target}));
  const currencies=new Set(sourceValues.map(total=>total.currency));
  return report.dailyTotals.filter(daily=>currencies.has(daily.currency));
}
const laneRank=new Map([['CAD',0],['CNY',1]]);
function reportLanes({daily,include}:{daily:Report['dailyTotals'];include:boolean}){
  const currencies=[...new Set(daily.map(value=>value.currency))].sort((a,b)=>(laneRank.get(a)??2)-(laneRank.get(b)??2)||a.localeCompare(b));
  return currencies.map(currency=>({currency,points:daily.filter(value=>value.currency===currency).sort((a,b)=>a.date.localeCompare(b.date)).map(value=>({date:value.date,amount:moneyTotal({...value,include}),confirmed:value.confirmedMinorUnits,provisional:value.provisionalMinorUnits}))}));
}
export function reportCalendarDays(from:string|null,to:string|null) {
  if(!from||!to)return [];
  const start=new Date(`${from}T00:00:00Z`),end=new Date(`${to}T00:00:00Z`),count=(end.getTime()-start.getTime())/86400000+1;
  if(!Number.isInteger(count))return [];
  if(count<1)return [];
  if(count>31)return [];
  return Array.from({length:count},(_,index)=>new Date(start.getTime()+index*86400000).toISOString().slice(0,10));
}
function datesWithPossiblyMissingRates(report:Report) {
  if(!report.reportingCurrency||report.fx.complete)return new Set<string>();
  const currencies=new Set(report.fx.unavailableSourceCurrencies);
  return new Set(report.dailyTotals
    .filter(day=>!currencies.size||currencies.has(day.currency))
    .map(day=>day.date));
}
export type ChartLane={currency:string;points:{date:string;amount:string|null;confirmed:string|null;provisional:string|null}[]};
export function fillReportDays(lane:ChartLane,days:string[],missingRates:ReadonlySet<string>):ChartLane {
  if(!days.length)return lane;
  const points=new Map(lane.points.map(point=>[point.date,point]));
  return {...lane,points:days.map(date=>{
    const emptyAmount=missingRates.has(date)?null:'0';
    return points.get(date)??{date,amount:emptyAmount,confirmed:emptyAmount,provisional:emptyAmount};
  })};
}
function convertedTotals({report,include}:{report:Report;include:boolean}){const target=report.reportingCurrency;return target&&report.convertedTotals?[{currency:target,amount:moneyTotal({...report.convertedTotals,include})}]:[];}
function spendingNotice({conversion,source,hasSourceTotals,hasTotals}:{conversion:ReturnType<typeof reportConversionState>;source:string|null;hasSourceTotals:boolean;hasTotals:boolean}) {
  if(conversion==='unavailable')return {message:'Converted total unavailable',error:true};
  if(!hasSourceTotals)return {message:source?`No ${source} spending in this period`:'No spending in this period',error:false};
  if(!hasTotals)return {message:'Spending total unavailable',error:true};
  if(conversion==='partial')return {message:'Partial conversion',error:true};
  return null;
}
export function reportView(report:Report,include:boolean,source:string|null) {
  const sourceValues=sourceTotals({report,include,source});
  const conversion=reportConversionState(report,include);
  const unavailable=conversion==='unavailable';
  const hasSpending=!unavailable&&sourceValues.length>0;
  const totals=report.reportingCurrency?(hasSpending?convertedTotals({report,include}):[]):sourceValues;
  return {
    totals,
    sourceTotals:sourceValues,
    lanes:totals.length?reportLanes({daily:dailyTotals(report,sourceValues),include}):[],
    unavailable,
    notice:spendingNotice({conversion,source,hasSourceTotals:sourceValues.length>0,hasTotals:totals.length>0}),
    activeFilters:totals.length?[sourceScope(source),include&&'Includes provisional activity'].filter(Boolean).join(' · '):'',
  };
}
export function reportChartLanes(report:Report,lanes:ReturnType<typeof reportLanes>) {
  const days=reportCalendarDays(report.from,report.to);
  const missingRates=datesWithPossiblyMissingRates(report);
  return {lanes:lanes.map(lane=>fillReportDays(lane,days,missingRates)),recordedOnly:days.length===0,missingRates};
}
export function matchesAccount(transaction:Transaction,accountId?:string|null){return accountId==null||transaction.accountId===accountId;}
function matchesFacets(transaction:Transaction,q:Partial<ActivityQuery>){return (!q.currency||transaction.currency===q.currency)&&(!q.category||transaction.category===q.category)&&(!q.status||transaction.status===q.status)&&(!q.source||transaction.sourceLabel===q.source);}
function searchableValues(transaction:Transaction){return [transaction.merchant,transaction.accountLabel,transaction.status,transaction.sourceLabel,transaction.category,transaction.note];}
function matchesSearch({transaction,search}:{transaction:Transaction;search:string|undefined}){return !search||searchableValues(transaction).some(value=>value?.toLocaleLowerCase().includes(search));}
export function filterActivity(rows:Transaction[],q:Partial<ActivityQuery>):Transaction[] {
  const search=q.query?.trim().toLocaleLowerCase();
  return rows.filter(transaction=>matchesAccount(transaction,q.accountId)&&matchesFacets(transaction,q)&&matchesSearch({transaction,search}));
}
export function mergeRows<T extends {id:string;revision:number}>(previous:T[],next:T[]):T[] {
  const map=new Map(previous.map(t=>[t.id,t]));next.forEach(t=>{if(!map.has(t.id)||map.get(t.id)!.revision<=t.revision)map.set(t.id,t);});return [...map.values()];
}
export function recurringMessage(state:string):string {
  return ({waiting:'Recurring history is still being prepared.',incomplete:'Recurring history is incomplete; estimates are limited to observed coverage.',stale:'Showing the last good recurring result; the source is stale.',unavailable:'The recurring product is unavailable for this connection.',error:'The recurring source reported an error.'} as Record<string,string>)[state]??'No recurring streams match these filters.';
}
export type LoadState<T>={phase:'loading'|'ready'|'offline'|'error'|'locked';data:T|null;message:string|null};
/** New data is on its way and the old data is still on screen. */
export const reloading=(state:{phase:string;data:unknown})=>state.phase==='loading'&&state.data!==null;
/** The screen has data to work with: a ready page or a reload of one. Controls look and work the same in both. */
export const usable=(state:{phase:string;data:unknown})=>state.phase==='ready'||reloading(state);
const OWNER_SESSION_CODES = new Set(['unauthorized', 'not_signed_in', 'wealth_scope_required']);
export function errorState(error:unknown):{phase:'offline'|'error'|'locked';message:string} {
  const code=(error as {code?:string})?.code;
  if(OWNER_SESSION_CODES.has(code ?? ''))return {phase:'locked',message:'Renew your owner session to continue.'};
  if(code==='offline')return {phase:'offline',message:'Unavailable offline. Showing cached results where available; refresh when online.'};
  return {phase:'error',message:'The native service could not load this view. Try again.'};
}
export class Resource<T> {
  revision=0;
  private state:LoadState<T>={phase:'loading',data:null,message:null};private sequence=0;private disposed=false;
  private pending:Promise<void>=Promise.resolve();
  constructor(private changed:()=>void=()=>{}){}
  current=()=>this.state;
  /** Waits for the read running now, so an action pressed during a reload starts on the data that arrived. */
  whenSettled(){return this.pending;}
  seed(data:T,replace=false){if(this.disposed)return;if(!replace&&this.state.data!==null)return;this.state={...this.state,data};this.changed();}
  reset(){if(!this.disposed){this.sequence++;this.pending=Promise.resolve();this.state={phase:'loading',data:null,message:null};this.changed();}}
  lock(){if(!this.disposed){this.sequence++;this.pending=Promise.resolve();this.state={phase:'locked',data:null,message:'Renew your owner session to continue.'};this.changed();}}
  async load(read:()=>Promise<T>,retain=true) {
    if(this.disposed)return;const request=++this.sequence;
    this.state={phase:'loading',data:retain?this.state.data:null,message:null};this.changed();
    const run=this.readInto(request,read);this.pending=run;await run;
  }
  private async readInto(request:number,read:()=>Promise<T>){
    try {const data=await read();if(request===this.sequence&&!this.disposed){this.revision++;this.state={phase:'ready',data,message:null};this.changed();}}
    catch(error){if(request===this.sequence&&!this.disposed){const failure=errorState(error);this.state={...failure,data:failure.phase==='locked'?null:this.state.data};this.changed();}}
  }
  dispose(){this.disposed=true;this.sequence++;this.pending=Promise.resolve();}
}
export class MutationGate {
  private state={blocked:true,status:'checking'};
  private epoch=0;
  constructor(private changed:()=>void=()=>{}){}
  current=()=>this.state;
  private update(blocked:boolean,status:string){this.state={blocked,status};this.changed();}
  async recover(read:(offset:number,limit:number)=>Promise<Operation[]>) {
    if(this.state.status==='saving')return;
    const epoch=++this.epoch;
    this.update(true,'checking');
    try {let offset=0;let pending=false;let page:Operation[];
      do {page=await read(offset,100);if(epoch!==this.epoch)return;pending ||=page.some(op=>!['completed','revision_conflict','canceled','failed_local','rejected'].includes(op.status));offset+=page.length;}while(page.length===100);
      if(epoch===this.epoch)this.update(pending,pending?'reconciliation_required':'ready');
    }catch{if(epoch===this.epoch)this.update(true,'reconciliation_required');}
  }
  async submit(id:string,write:()=>Promise<Operation>,query:(id:string)=>Promise<Operation|null>) {
    if(this.state.blocked)return;++this.epoch;this.update(true,'saving');let result:Operation|null=null;
    try{result=await write();}catch{try{result=await query(id);}catch{/* Never replay a submitted write. */}}
    const status=result?.status??'reconciliation_required';this.update(!['completed','revision_conflict','canceled','failed_local','rejected'].includes(status),status);
    return result;
  }
}
