import {matchesSelection,validChartSelection,type ChartSelection} from './chart-evidence';
import {matches} from './pulse-operations';
import {validDateRange} from '../src/domain/reporting';
import {budgetFacts,type BudgetReader} from './ask-budget';
import {compareCharts} from './chart-comparison';
import type {EvidenceScope,HomeNavigation} from './pulse-navigation';
import {shopKey,type ReportEvidenceRow} from './report-evidence';
import {evidenceAmount,originalLane} from './spending-series';
import {previousChartPeriod} from './spending-periods';
import type {ChartSeries} from './spending-series';

export type AskIdentity=NonNullable<HomeNavigation['identity']>;
export type AskReader=(selection:ChartSelection,signal?:AbortSignal)=>Promise<ChartSeries|null>;
export type AskFacts=Awaited<ReturnType<typeof askFacts>>;
export type AskAnswer=ReturnType<typeof askAnswer>;

export type AskDefaults={accountIds:string[];currency:string|null;timeZone:string};
export function defaultAsk(identity:AskIdentity,defaults:AskDefaults,from:string,to:string):EvidenceScope{
  return {periodKey:from.endsWith('-01')?'month':'custom',selection:{
    from,to,ownerId:identity.userId,ledgerId:identity.ledgerId,accountIds:defaults.accountIds,timeZone:defaults.timeZone,
    reportingCurrency:defaults.currency,timeBasis:'accounting_date',lens:'confirmed',transferPolicy:'exclude',
    filters:{currency:null,category:null},
  }};
}

export function ownsSelection(identity:AskIdentity,scope:ChartSelection){
  return matches(scope,{ownerId:identity.userId,ledgerId:identity.ledgerId});
}

function checkInterval(scope:ChartSelection,{day,throughDay}:EvidenceScope){
  if(throughDay&&!day)throw Error('scope');
  const start=day??scope.from;
  const end=throughDay||start;
  if(![start>=scope.from,end<=scope.to,validDateRange(start,end)].every(Boolean))throw Error('scope');
}

export function askSelection(identity:AskIdentity,evidence:EvidenceScope){
  const {selection}=evidence;
  if(!selection||!validChartSelection(selection))throw Error('scope');
  if(!ownsSelection(identity,selection))throw Error('scope');
  checkInterval(selection,evidence);
  if(evidence.budgetMode)checkBudgetSelection(evidence,selection);
  return selection;
}

function checkBudgetSelection(evidence:EvidenceScope,scope:ChartSelection){
  const month=scope.to.slice(0,7);
  const wholeCategory=scope.filters.category && !scope.filters.currency;
  const monthToDate=matches(scope,{lens:'confirmed',from:month+'-01'});
  const unfiltered=!evidence.paymentId && !evidence.day;
  if(![wholeCategory,monthToDate,unfiltered,Number.isSafeInteger(evidence.budgetRevision)].every(Boolean))throw Error('budget');
}

async function readChart(selection:ChartSelection,read:AskReader,signal?:AbortSignal){
  const chart=await read(selection,signal);
  if(chart&&!matchesSelection(chart.scope,selection))throw Error('scope');
  return chart;
}

async function requiredChart(selection:ChartSelection,read:AskReader,signal?:AbortSignal){
  const chart=await readChart(selection,read,signal);
  if(!chart||signal?.aborted)throw Error('scope');
  return chart;
}

async function currentChart(selection:ChartSelection,evidence:EvidenceScope,read:AskReader,signal?:AbortSignal){
  const all=await requiredChart(selection,read,signal);
  const others=all.lanes.map(({currency,totalMinor})=>({currency,total:totalMinor}));
  if(all.lanes.length===1)return {current:all,others:[]};
  // Without a currency for totals, answer in the one that Overview shows first. A period with no payments takes it from the period before.
  const known=all.lanes.length?all:await previousChart(selection,evidence,read,signal);
  const only=(known&&originalLane(known))??'CAD';
  const current=await requiredChart({...selection,revision:undefined,coverage:undefined,filters:{...selection.filters,currency:only}},read,signal);
  return {current,others:others.filter(lane=>lane.currency!==only)};
}

async function previousChart(selection:ChartSelection,evidence:EvidenceScope,read:AskReader,signal?:AbortSignal){
  if([evidence.day,evidence.paymentId,evidence.budgetMode].some(Boolean))return null;
  const window=previousChartPeriod(selection,evidence.periodKey??'custom');
  if(!window)return null;
  const prior={...selection,...window,revision:undefined,coverage:undefined};
  return readChart(prior,read,signal);
}

function coveredLane(current:ChartSeries){
  const [lane]=current.lanes;
  if(current.lanes.length!==1||lane.totalMinor===null)throw Error('coverage');
  return lane;
}

function selectedRows(current:ChartSeries,evidence:EvidenceScope){
  const lane=coveredLane(current);
  const {day,throughDay=day,paymentId}=evidence;
  const interval=day?lane.rows.filter(row=>row.date>=day&&row.date<=throughDay!):lane.rows;
  if(!paymentId)return {rows:interval,currency:lane.currency};
  const rows=interval.filter(row=>row.id===paymentId);
  if(rows.length!==1)throw Error('scope');
  return {rows,currency:lane.currency};
}

type ReadOptions={signal?:AbortSignal;budget?:BudgetReader};

async function readPlan(evidence:EvidenceScope,selection:ChartSelection,rows:readonly ReportEvidenceRow[],{budget,signal}:ReadOptions){
  if(!evidence.budgetMode)return null;
  const view=await budget?.(selection.from.slice(0,7),evidence.budgetMode,signal);
  return budgetFacts(evidence,view,rows);
}

export async function askFacts(identity:AskIdentity,evidence:EvidenceScope,read:AskReader,options:ReadOptions={}){
  const {signal}=options;
  const selection=askSelection(identity,evidence);
  const {current,others}=await currentChart(selection,evidence,read,signal);
  const {rows,currency}=selectedRows(current,evidence);
  const budget=await readPlan(evidence,selection,rows,options);
  const previous=await previousChart(current.scope,evidence,read,signal);
  const comparison=compareCharts(current,previous,evidence.periodKey??'custom');
  return {current,comparison,rows,previousRows:comparison?previous!.lanes[0].rows:[],currency,budget,
    // Only a whole period has these totals. One day or payment of it does not.
    others:evidence.day||evidence.paymentId?[]:others};
}

// The whole question must be the exclusion. Anything else in it, such as a category or a year, would be ignored.
const exclusion=/^(?:(?:and|what (?:if|about)(?: (?:i|we))?|how much(?: did (?:i|we) spend)?|spending|total|et|et si|y|y si|如果|那)[\s,]+)?(?:(?:exclude|excluding|without|leave out|sans|sin|exclure|excluir)\s+|(?:排除|不含|除外)\s*)(.+?)\s*[?？.!。]*$/iu;
export const isExclusion=(question:string)=>exclusion.test(question.trim());

function excludedName(question:string,rows:readonly ReportEvidenceRow[]){
  const match=question.trim().match(exclusion);
  if(!match)return null;
  const query=shopKey(match[1]);
  const names=[...new Set(rows.map(row=>row.merchant))];
  const exact=names.find(name=>shopKey(name)===query);
  if(exact)return exact;
  const matches=names.filter(name=>shopKey(name).split(' ').includes(query));
  // A category is more than one shop, and this answer can only leave out a shop.
  const category=rows.some(row=>shopKey(row.category)===query);
  if(category||new Set(matches.map(shopKey)).size!==1)throw Error('merchant');
  return matches[0];
}

// "How much at Metro?" and "Which category was highest?" name one part of the records on screen.
const highest=new Set(['which category was highest','最高的是哪个类别','最高的是哪個類別','一番多いカテゴリーは','quelle catégorie était la plus élevée','qué categoría fue la más alta']);
const parts=[
  /^(?:how much|what)(?: did (?:i|we) spend| went| have (?:i|we) spent)?(?: money)? (?:at|on|to|with) (.+)$/u,
  /^(?:我)?在(.+?)(?:一共|总共|總共)?花了多少(?:钱|錢)?$/u,/^(.+?)でいくら使った(?:か)?$/u,
  /^combien (?:ai-je dépensé |avons-nous dépensé )?(?:chez|pour|en) (.+)$/u,/^cuánto (?:gasté|gastamos|he gastado )?\s*(?:en|con) (.+)$/u,
];
const asked=(question:string)=>question.normalize('NFKC').toLowerCase().replace(/^[\s¿¡]+|[\s?!.。]+$/gu,'').replace(/\s+/g,' ');
const partOf=(question:string)=>parts.map(pattern=>asked(question).match(pattern)?.[1]).find(Boolean);
export const isPart=(question:string)=>highest.has(asked(question))||Boolean(partOf(question));

function categoryTotals(rows:readonly ReportEvidenceRow[]){
  const names=[...new Set(rows.map(row=>row.category))];
  return names.map(name=>({name,amount:sum(rows.filter(row=>row.category===name))})).sort((a,b)=>b.amount-a.amount);
}
export type AskFocus={kind:'highest'|'category'|'shop'|'sum'|'busiest';name:string;ranking?:{name:string;amount:number}[]};
function highestFocus(rows:readonly ReportEvidenceRow[]):AskFocus{
  const ranking=categoryTotals(rows),[first,second]=ranking;
  // A tie or a list of refunds has no highest category.
  if(!first||first.amount<=0)throw Error('unanswered');
  if(first.amount===second?.amount)throw Error('unanswered');
  return {kind:'highest',name:first.name,ranking:ranking.slice(0,3)};
}
function focusOf(question:string,rows:readonly ReportEvidenceRow[],all:readonly ReportEvidenceRow[]):AskFocus|null{
  if(highest.has(asked(question)))return highestFocus(rows);
  const part=partOf(question);
  if(!part)return null;
  const same=(name:string)=>shopKey(name)===shopKey(part);
  const category=all.find(row=>same(row.category)),shop=all.find(row=>same(row.merchant));
  // One word can be both. Guessing would show the wrong amount.
  if(Boolean(category)===Boolean(shop))throw Error('unanswered');
  return category?{kind:'category',name:category.category}:{kind:'shop',name:shop!.merchant};
}
function focused(focus:AskFocus|null,rows:readonly ReportEvidenceRow[]){
  if(!focus)return rows;
  const key=shopKey(focus.name);
  return rows.filter(row=>shopKey(focus.kind==='shop'?row.merchant:row.category)===key);
}

function safeAmount(amount:number){
  if(!Number.isSafeInteger(amount))throw Error('coverage');
  return amount;
}

function sum(rows:readonly ReportEvidenceRow[]){
  return safeAmount(Number(rows.reduce((total,row)=>total+BigInt(row.convertedMinorUnits??row.spendingMinorUnits),0n)));
}

function scenarioRows(facts:AskFacts,question:string,omit?:string){
  const all=[...facts.rows,...facts.previousRows];
  const scenario=omit??excludedName(question,all);
  if(scenario===null)return {scenario,rows:facts.rows,previousRows:facts.previousRows};
  const left=(row:ReportEvidenceRow)=>shopKey(row.merchant)!==shopKey(scenario);
  if(all.every(left))throw Error('merchant');
  const rows=facts.rows.filter(left),previousRows=facts.previousRows.filter(left);
  return {scenario,rows,previousRows};
}

/** The payments behind an answer, newest first and one period after the other. A puzzle keeps its own order. */
export function answerPayments({rows,previousRows,scope,comparison,focus}:AskAnswer){
  const puzzle=focus?.kind==='sum'||focus?.kind==='busiest';
  const newest=(items:readonly ReportEvidenceRow[])=>puzzle?items:[...items].sort((a,b)=>b.date.localeCompare(a.date));
  const listed=[...newest(rows).map(row=>({row,scope})),...newest(previousRows).map(row=>({row,scope:comparison!.previousScope}))];
  // A heading is needed only when two periods share the list.
  return listed.map((item,index)=>({...item,heading:previousRows.length>0&&(index===0||item.scope!==listed[index-1].scope)}));
}

// A puzzle already chose its payments, and they are checked again against the records just read.
export function puzzleAnswer(facts:AskFacts,puzzle:{kind:'sum'|'busiest';rows:readonly ReportEvidenceRow[]}){
  const rows=puzzle.rows.map(known=>facts.rows.find(row=>row.id===known.id&&evidenceAmount(row)===evidenceAmount(known)));
  if(rows.some(row=>!row))throw Error('scope');
  const checked=rows as ReportEvidenceRow[],focus:AskFocus={kind:puzzle.kind,name:checked[0].date};
  const total=puzzle.kind==='sum'?evidenceAmount(checked[2])!:sum(checked);
  return {currency:facts.currency,others:[],total,delta:null,scenario:null,focus,rows:checked,previousRows:[],scope:facts.current.scope,comparison:null,budget:null};
}
// "And without that dinner?" can name no single shop. A provider still gets the totals and the conversation.
function knownScenario(facts:AskFacts,question:string){
  try{return scenarioRows(facts,question);}
  catch{return {scenario:null,rows:facts.rows,previousRows:facts.previousRows};}
}
// A plan and the other currencies belong to the whole total, not to a part of it.
const wholeFacts=({others,budget}:AskFacts,part:boolean)=>part?{others:[],budget:null}:{others,budget};
// The server sends whole totals to a provider. Only an answer on this device narrows them to one shop or category.
export function askAnswer(facts:AskFacts,question:string,omit?:string,onDevice=true){
  const {comparison,currency}=facts;
  const chosen=onDevice?scenarioRows(facts,question,omit):knownScenario(facts,question),{scenario}=chosen;
  const focus=onDevice&&scenario===null?focusOf(question,chosen.rows,[...chosen.rows,...chosen.previousRows]):null;
  const rows=focused(focus,chosen.rows),previousRows=focused(focus,chosen.previousRows);
  const total=sum(rows);
  const delta=comparison?safeAmount(total-sum(previousRows)):null;
  return {currency,...wholeFacts(facts,Boolean(scenario??focus)),total,delta,scenario,focus,rows,previousRows,scope:facts.current.scope,comparison};
}
