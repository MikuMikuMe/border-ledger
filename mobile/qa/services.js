import {captureProbe} from './capture-pulse';
import {resetReminderProbe} from './reminder-pulse';
import {housekeepingProbe} from './housekeeping-pulse';
import {createPublicProbe} from './public-pulse';
import {iconProbe} from './icon-pulse';
import {reviewProbe} from './review-pulse';
import {connectionProbe} from './connections-pulse';
import {filesProbe} from './files-pulse';
import {receiptProbe,resetReceiptScan} from './receipt-scan';
import {wealthProbe} from './wealth-pulse';
import {recurringProbe} from './recurring-pulse';
import {comparisonBudget,pilotBudget,rentBudget as createRentBudget} from './budget-pulse';
import {activityService} from './activity-service';
import {homeOwner,homeReport} from './home-evidence.mjs';
import {settingsPulse,resetSettingsPulse,createReportingProbe} from './settings-pulse';
import {createProbeIdentifier,probeAnalysis,resetProbeAnalysis} from './secondary-services';
import {categoryStore} from './categoryStore';
import {aggregateReportTransactions} from '../../src/domain/reporting';

import {fixture} from '../src/dev/toolsFixtures';
import {account,alert,connection,detail,link} from '../src/dev/detailsFixtures';
import {report,reportDetailSnapshot,stream} from '../src/dev/financeFixtures';


let seed, categories, reviewItems, recurringStream, timingRevision, publicProbe;
const {ports} = fixture();
const now = () => new Date().toISOString();
const subscription = () => ({remove(){}});
const complete = (operationId,kind) => ({operationId,kind,status:'completed',updatedAt:now(),resultId:null});
const unsupported = async () => {throw Error('Unsupported probe operation');};
// Conditions a tester can switch while the app runs. Everything stays in memory.
const calm={network:'online',provider:'answers'};
let conditions=calm,owner=homeOwner,unsent=null;
export function setConditions(next){conditions={...conditions,...next};}
async function network(){
  if(conditions.network==='slow')await new Promise(resolve=>setTimeout(resolve,4000));
  if(conditions.network==='offline')throw Object.assign(Error('offline'),{code:'offline'});
}
const unsentOperation=()=>({operationId:unsent.id,kind:'manual_'+unsent.action,status:'reconciliation_required',updatedAt:now(),resultId:null});
function manualWrites({startManualWrite}){
  return {
    async startManualWrite(id,action,body){
      try{await network();}catch(error){unsent={id,action,body};throw error;}
      return startManualWrite(id,action,body);
    },
    async resumeManualWrite(id){
      if(unsent?.id!==id)throw Error('Unknown operation');
      await network();
      const {action,body}=unsent;
      unsent=null;
      return startManualWrite(id,action,body);
    },
  };
}
export function initialize(data,timing=false,identity=homeOwner) {
  conditions=calm;owner=identity;unsent=null;
  timingRevision=timing?0:null;
  resetReminderProbe(data.missing===true);
  publicProbe=data.id.startsWith('comparison-')?createPublicProbe(data):undefined;
  reporting.reset(data.id.startsWith('comparison-'));
  initializeServices(data);
}
function initializeServices(data){
  seed=data;resetReceiptScan();resetProbeAnalysis();resetSettingsPulse(owner);
  const activity=activityService(seed,complete);Object.assign(Ledger,activity,manualWrites(activity));
  Object.assign(CaptureDevices,data.id.startsWith('comparison-')?captureProbe(data,ports.capture):baselineCapture);
  Object.assign(Accounts,data.id.startsWith('comparison-')?connectionProbe(complete):baselineAccounts);
  Object.assign(Files,data.id.startsWith('comparison-')?filesProbe(data,complete):baselineFiles);
  categories=categoryStore(data);
  if(data.id.startsWith('comparison-'))categories=iconProbe(data,categories,settingsPulse);
  wealthService=data.id.startsWith('comparison-')?{...baselineWealth,...wealthProbe(data,complete)}:baselineWealth;
  recurringStream={...stream,...data.recurringDates};
  initializeBudget(data);
  initializeReview(data);
}
function initializeBudget(data){
  const pilot=data.guide===true;
  Budget=pilot?pilotBudget(data,complete):data.id.startsWith('comparison-')?comparisonBudget(data,complete):createRentBudget(data,complete);
  recurringService=data.id.startsWith('comparison-')?recurringProbe(data,complete):baselineRecurring;
  if(pilot)recurringService={...baselineRecurring,readPlans:Budget.guidePlans,readPlanOccurrences:Budget.guideOccurrences};
}
function initializeReview(data){
  reviewItems=[alert];
  Object.assign(Review,data.id.startsWith('comparison-')?reviewProbe(data,complete,reviewItems):baselineReview);
}
function refreshSnapshot() {
  seed.addDiscoveryPayment?.();
  if(timingRevision!==null){
    const revision=++timingRevision, amount=325+revision;
    console.info('PX_REQUEST '+JSON.stringify({revision}));
    seed.transactions[0]={...seed.transactions[0],merchant:'Bakery r'+revision,currency:'CAD',
      signedMinorUnits:String(amount),sourceAmountMinor:String(-amount),revision:revision+1};
    recurringStream={...recurringStream,merchantName:'Monthly r'+revision,revision:stream.revision+revision};
  }
  return snapshot();
}
function timingResult(route,expected) {
  if(timingRevision!==null)console.info('PX_RESULT '+JSON.stringify({route,revision:timingRevision,expected}));
}
const cad=minor=>'CAD '+(Number(minor)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const snapshot = async () => ({...reportDetailSnapshot,snapshotAt:now(),accounts:[{id:'everyday',displayName:'Everyday',institution:'Example Bank',instrument:null,currencies:['CAD','CNY'],lastSuccessfulSyncAt:null}],transactions:seed.transactions.slice(0,50)});
const categoryMatches = (row,category) => !category || row.category===category || seed.categories.some(item=>item.name===row.category && item.parent===category);
function dateMatches(date,query) {
  return (!query.from || date>=query.from) && (!query.to || date<=query.to);
}
function searchMatches(row,query) {
  return !query || [row.id,row.merchant,row.category].some(value=>value.toLowerCase().includes(query.toLowerCase()));
}
function activityRows(query) {
  const fields={accountId:'accountId',currency:'currency',status:'status',source:'sourceLabel'};
  return seed.transactions.filter(row=>Object.entries(fields).every(([key,field])=>!query[key] || row[field]===query[key])
    && categoryMatches(row,query.category) && dateMatches(row.occurredAt.slice(0,10),query)
    && searchMatches(row,query.query));
}
function readReport(query) {
  if(seed.id.startsWith('comparison-')){
    const raw=homeReport(seed,query);
    const wire=entry=>({...entry,confirmedMinorUnits:String(entry.confirmedMinorUnits),provisionalMinorUnits:String(entry.provisionalMinorUnits)});
    return {...raw,asOf:now(),currencyTotals:raw.currencyTotals.map(wire),dailyTotals:raw.dailyTotals.map(wire),
      convertedTotals:raw.convertedTotals&&wire(raw.convertedTotals),convertedDailyTotals:raw.convertedDailyTotals.map(wire),
      fx:{...raw.fx,earliest:null,latest:null},sourceCoverage:[{source:'manual',count:raw.rows.length}]};
  }
  const inputs=seed.transactions.filter(row=>categoryMatches(row,query.category)).map(row=>({
    date:row.occurredAt.slice(0,10),currency:row.currency,amountMinor:Number(row.signedMinorUnits),kind:row.kind,status:row.status,source:row.sourceLabel,
  }));
  const result=aggregateReportTransactions(inputs,{from:query.startDate,to:query.endDate,includeProvisional:query.includeProvisional,currency:query.currency});
  const wire=row=>({...row,confirmedMinorUnits:String(row.confirmedMinorUnits),provisionalMinorUnits:String(row.provisionalMinorUnits)});
  const totals=result.currencyTotals.map(wire),daily=result.dailyTotals.map(wire);
  const converted=totals.find(row=>row.currency==='CAD');
  const missing=totals.filter(row=>row.currency!=='CAD').map(row=>row.currency);
  const fx={provider:'Synthetic daily rates',complete:missing.length===0,unavailableSourceCurrencies:missing,lockedDateCount:0,earliest:null,latest:null,chineseBankBand:null};
  return {...report,...result,reviewCount:reviewItems.filter(item=>item.state==='needs_review').length,currencyTotals:totals,dailyTotals:daily,
    reportingCurrency:'CAD',convertedTotals:converted??null,convertedDailyTotals:daily.filter(row=>row.currency==='CAD'),fx,
    asOf:now(),sourceCoverage:Object.entries(result.sourceCoverage).map(([source,count])=>({source,count}))};
}
function isTimingOverview(report) {
  if(report.reportingCurrency!=='CAD' || !report.fx.complete)return false;
  if(report.includeProvisional)return false;
  if(report.scope.filters.category || report.scope.filters.currency)return false;
  const day=seed.transactions[0].occurredAt.slice(0,10);
  return report.from<=day && day<=report.to;
}
function readReportEvidence(query) {
  const report=homeReport(seed,query,owner);
  if(timingRevision!==null && isTimingOverview(report))timingResult('spending',cad(report.convertedTotals.confirmedMinorUnits));
  return JSON.stringify({report});
}
function counted(name,read) {
  return async query=>{
    console.info('UX_PROBE_READ '+JSON.stringify({name,query:query??null}));
    if(conditions.network!=='online')await network();
    return read(query);
  };
}
export const Ledger = {
  getSnapshot:counted('getSnapshot',snapshot),refreshSnapshot:counted('refreshSnapshot',refreshSnapshot),onChanged:subscription,readReport:counted('readReport',readReport),
  readReportEvidence:counted('readReportEvidence',readReportEvidence),
  readTransactions:counted('readTransactions',query=>{
    const rows=activityRows(query), start=Number(query.cursor??0), end=start+query.limit;
    if(!start && rows[0]?.currency==='CAD')timingResult('activity','Open activity: '+rows[0].merchant+' · '+cad(rows[0].signedMinorUnits));
    return {items:rows.slice(start,end),limit:query.limit,nextCursor:end<rows.length?String(end):null};
  }),
  readCategories:()=>categories.readCategories(),createCategory:name=>categories.createCategory(name),categoryAction:(...args)=>categories.categoryAction(...args),
  readDeletedTransactions:async()=>'{"items":[]}',readManualMatches:async()=>'{"matches":[]}',
};
export const Session={readOperations:async()=>unsent?[unsentOperation()]:[],queryOperation:async({operationId})=>unsent?.id===operationId?unsentOperation():null};
const reporting=createReportingProbe();
let display={appearanceMode:'System',filter:'All',reducedMotion:false};
const displayListeners=new Set();
let storedDisplay;
// The host passes the real native module, so display settings survive a restart.
export function useStoredDisplay(module){storedDisplay=module;}
export const Preferences={...ports.preferences,getSnapshot:async()=>storedDisplay?storedDisplay.getSnapshot():display,
  updateDisplay:async value=>{
    if(storedDisplay)return storedDisplay.updateDisplay(value);
    display=value;for(const listener of displayListeners)listener(value);return value;},
  onChanged:listener=>{
    if(storedDisplay)return storedDisplay.onChanged(listener);
    displayListeners.add(listener);return {remove(){displayListeners.delete(listener);}};},
  readReporting:reporting.readReporting,startUpdateReporting:reporting.startUpdateReporting,
  getConstants:()=>({versionName:'0.2.0 probe',versionCode:'1000'})};
const baselineCapture={...ports.capture,selectSource:({sourceProfileId,currency})=>ports.capture.selectSource(sourceProfileId,currency),
  startAuthorizeCapture:unsupported,startRevokeDevice:unsupported};
export const CaptureDevices={...baselineCapture};
function withPreviewExpiry(snapshot) {
  const reference=Date.parse(seed.recurringDates.sourceUpdatedAt);
  return {...snapshot,expiresAt:new Date(reference+24*60*60*1000).toISOString()};
}
const baselineFiles={...ports.files,getSnapshot:async()=>withPreviewExpiry(await ports.files.getSnapshot()),
  readImportRows:({offset,limit})=>ports.files.readImportRows(offset,limit),
  setRowSelected:async({rowId,selected})=>withPreviewExpiry(await ports.files.setRowSelected(rowId,selected)),
  startPickImport:unsupported,startDecideDuplicate:unsupported,startCommitImport:unsupported,startCancelImport:unsupported,startExport:unsupported};
export const Files={...baselineFiles};
const lunchFlowConnection={userId:'ux-user',ledgerId:'ux-ledger',connectionId:null,generation:null,adapter:'platform',configured:false,connected:false,
  reconnectRequired:false,canReconnect:false,remoteRevocation:'not_requested',reason:'configuration_required',retryable:false};
const baselineAccounts={startDisconnect:unsupported,getSnapshot:async()=>link,readAccounts:async()=>({accounts:[account],nextCursor:null,limit:50}),readConnections:async()=>[connection],
  readLunchFlowConnection:async()=>lunchFlowConnection,onStateChanged:subscription,onLunchFlowChanged:subscription};
export const Accounts={...baselineAccounts};
const baselineReview={onChanged:subscription,readAlerts:async()=>({items:reviewItems,nextCursor:null,limit:50}),startReview:async({operationId})=>{reviewItems=[];return complete(operationId,'review');}};
export const Review={...baselineReview};
const money=[{currency:'CAD',amountMinor:stream.lastAmountMinor}];
async function readRecurringDetail() {
  const {lastDate:date,lastAmountMinor:amountMinor}=recurringStream;
  const history=detail.history.map(row=>({...row,date,amountMinor}));
  return {...detail,stream:recurringStream,history,nextCursor:null};
}
const baselineRecurring={readPage:async()=>{
    timingResult('recurring','Open recurring: '+recurringStream.merchantName+' · '+cad(recurringStream.lastAmountMinor));
    return {items:[recurringStream],nextCursor:null,limit:50,state:'ready',checkedAt:now(),coverageWarnings:[]};
  },
  readPlans:async()=>[],readPlanOccurrences:async()=>[],readDetail:readRecurringDetail,
  readSummary:async()=>({monthlyByCurrency:money,yearlyByCurrency:money,subscriptionByCurrency:money,actualCostByCurrency:money,upcoming:[{stream:recurringStream,nextExpectedAmountMinor:recurringStream.predictedAmountMinor}],
    latestPaymentChanges:[],streamCount:1,state:'ready',coverageWarnings:[],checkedAt:now()})};

let recurringService=baselineRecurring;
const recurringPort=name=>(...args)=>recurringService[name](...args);
export const Recurring={onChanged:subscription,readPage:recurringPort('readPage'),readPlans:recurringPort('readPlans'),
  readPlanOccurrences:recurringPort('readPlanOccurrences'),readDetail:recurringPort('readDetail'),readSummary:recurringPort('readSummary'),
  startSavePlan:recurringPort('startSavePlan'),startClassify:recurringPort('startClassify')};

// A reviewed question can be sent once, and only exactly as reviewed.
let reviewedAsk;
function askPreview({version,operation,change}){
  const issued={previewHash:'a'.repeat(64),nonce:createProbeIdentifier(),expiresAt:Math.floor(Date.now()/1000)+300};
  reviewedAsk=JSON.stringify([change,issued]);
  return JSON.stringify({version,operation,userId:owner.userId,ledgerId:owner.ledgerId,proof:issued,disclosure:{...change,
    endpoint:'https://example.org',model:'sample-model',configurationRevision:'synthetic-revision',prompt:'Synthetic rules\n'+JSON.stringify({question:change.ask?.question,months:[],shops:[],plan:{},bills:[],aboutThem:[]})}});
}
// A made-up reply in the shape of a real one. It shows how the page treats an answer, not how good an AI is.
function askReply({web}){
  const answer='You have CAD 150.00 left in this month’s entertainment plan. Your CAD 20.00 cinema pass is due Dec 28, so setting that aside leaves CAD 130.00.';
  return {answer,next:['How am I doing on dining?','What bills are coming up?'],remember:'You are saving for a trip to Japan in spring.',unchecked:[],steps:[{what:'spending',about:'Dining'},{what:'cash'},{what:'bills'}],search:web?null:'cinema ticket price Toronto',sources:web?[{title:'Ticket prices',url:'https://example.org/prices'}]:[]};
}
function askProbe(request){
  const {version,operation,change,proof}=request;
  if(operation==='preview')return askPreview(request);
  const reviewed=reviewedAsk;
  reviewedAsk=undefined;
  if(operation!=='confirm'||JSON.stringify([change,proof])!==reviewed)throw Error('Review needed');
  if(conditions.provider==='refuses')throw Object.assign(Error('Provider refused'),{code:'provider_authentication'});
  const reply=askReply(change.ask);
  return JSON.stringify({version,operation,analysis:reply.answer,reply});
}
const comparesHousekeeping=request=>request.operation==='housekeeping'&&seed.id.startsWith('comparison-');
function executePulse(body){
  const request=JSON.parse(body);
  if(request.change?.kind==='text')return Promise.resolve(body).then(()=>askProbe(request));
  if(publicProbe&&request.change?.tool==='web_search')return publicProbe(body);
  if(comparesHousekeeping(request))return housekeepingProbe(request,seed);
  return (categories?.executePulse??settingsPulse)(body);
}
export const Analysis={execute:(action,body)=>receiptProbe(action,body,probeAnalysis),executePulse};
export let Budget;
const history=[{date:'2026-10-10',totals:{CAD:120000},complete:true},{date:'2026-11-10',totals:{CAD:147000},complete:true}];
const baselineWealth={createIdentifier:createProbeIdentifier,onStateChanged:subscription,readSnapshot:async()=>JSON.stringify({asOf:history[1].date,revision:1,totalByCurrency:history[1].totals,history,accounts:[],positions:[],cash:[],missingData:[]}),
  readQuoteSettings:async()=>'{}',readEvents:async()=>'{"events":[]}',readValuations:async()=>'{"valuations":[]}'};
let wealthService=baselineWealth;
export const Wealth={...baselineWealth,
  readSnapshot:query=>wealthService.readSnapshot(query),readValuations:query=>wealthService.readValuations(query),
  startCsvImport:id=>(wealthService.startCsvImport??unsupported)(id),readCsvPreview:id=>(wealthService.readCsvPreview??unsupported)(id)};
let update={phase:'idle',versionName:'',versionCode:'',downloadedBytes:0,totalBytes:0,message:''};
export const AppUpdate={getSnapshot:async()=>update,onChanged:subscription,check:async()=>{
  update={...update,phase:'current'};
  return update;
}};
