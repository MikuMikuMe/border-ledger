import {invalidPreference,preferenceChange,pulseProvider} from '../shared/pulse-preferences';
import {fields,parseProof} from '../shared/pulse-operations';
import {applyPreference,preferenceGuard,preparePreference,settings} from './pulse-preferences';
import {offerGuard} from './public-offers';
import {iconGuard} from './icon-approval';
import {parsePulseTool,preparePulseTool,sendPulseTool} from './pulse-tools';
import {housekeepingOperation} from './housekeeping';
import type {PulseChange,PulseProof,PulseResponse,PulseSettings,PulseText} from '../shared/pulse-operations';
import {signGatewayBody} from './ai-egress-auth';
import {json,type Route} from './ai-http-common';
import {hashBytes} from './mobile-auth';
import {LedgerAccessError} from './tenant-context';
import {financialAuthorityPredicate} from './financial-authority';
import {merchantFragment} from '../shared/purchase-description';
import {parseQuestion} from './pulse-question';
import {preparePulseText,providerGuard,sendPulseAsk,sendPulseText} from './pulse-text';

type Fields = Record<string,unknown>;
type Guard = ReturnType<typeof financialAuthorityPredicate>;
const stale = (code='preview_changed') => json({code,message:'This change was not accepted. Refresh, check the details, then try again.'},409);
const digest = (value:string) => hashBytes(new TextEncoder().encode(value));

type TextWithPurchase={kind:'text';provider:Extract<PulseText,{purchase:string}>['provider'];purchase:string};
type TextWithPeriod={kind:'text';provider:Extract<PulseText,{from:string}>['provider'];from:string;to:string;ask?:PulseText extends {ask:unknown}?never:never};
function hasPurchase(value:Fields){
  return value.purchase!==undefined;
}
function parsePurchaseText(value:unknown):TextWithPurchase {
  const {provider,purchase}=fields(value,['kind','provider','purchase']);
  if(provider!=='openai'||!merchantFragment(purchase))invalidPreference();
  return {kind:'text',provider,purchase};
}
function optionalAsk(ask:unknown,from:string,to:string){
  return ask===undefined?{}:{ask:parseQuestion(ask,from,to)};
}
function chatProvider(provider:unknown){
  const chat=pulseProvider(provider);
  if(chat==='azure')invalidPreference();
  return chat;
}
function stringField(value:unknown){
  if(typeof value!=='string')invalidPreference();
  return value;
}
function parseChatText(value:unknown):PulseText {
  const {provider,from,to,ask}=fields(value,['kind','provider','from','to','ask']);
  const fromText=stringField(from);
  const toText=stringField(to);
  const chat=chatProvider(provider);
  return {kind:'text',provider:chat,from:fromText,to:toText,...optionalAsk(ask,fromText,toText)};
}
function parseText(value:unknown):PulseText {
  return hasPurchase(value as Fields)?parsePurchaseText(value):parseChatText(value);
}
const changeParsers:Record<string,(value:unknown)=>PulseChange>={
  tool:parsePulseTool,
  text:parseText,
  edit:preferenceChange,
  forget:preferenceChange,
};
function parseChange(value:unknown):PulseChange {
  const kind=(value as Fields)?.kind;
  if(typeof kind!=='string' || !Object.hasOwn(changeParsers,kind)) invalidPreference();
  return changeParsers[kind](value);
}
function approval(body:Fields,change:PulseChange) {
  if(body.operation==='preview'){
    fields(body,['version','operation','change']);
    return null;
  }
  fields(body,['version','operation','change','proof','consent']);
  if(body.operation!==(change.kind==='text'||change.kind==='tool'?'confirm':change.kind)) invalidPreference();
  if(body.consent!==true) invalidPreference();
  return parseProof(body.proof);
}

function identityGuard({context,web}:Route):Guard {
  if('credentialType' in context){
    return {sql:'EXISTS (SELECT 1 FROM owner_session_families WHERE id=? AND device_id IS ?)',bindings:[context.familyId,context.deviceId]};
  }
  if(!web) throw new LedgerAccessError();
  return {sql:'EXISTS (SELECT 1 FROM user_identities WHERE user_id=? AND issuer=? AND subject=? AND (? IS NULL OR unixepoch()<?))',
    bindings:[context.userId,web.issuer,web.subject,web.expiresAt??null,web.expiresAt??null]};
}

type WriteAuthority='ledger:review'|'preferences:write';
function writeAuthority(operation:unknown):WriteAuthority{
  return operation==='confirm'?'ledger:review':'preferences:write';
}
function combineGuards(left:Guard,right:Guard):Guard{
  return {sql:`${left.sql} AND ${right.sql}`,bindings:[...left.bindings,...right.bindings]};
}
function isReadOrPreview(operation:unknown){
  return operation==='read'||operation==='preview';
}
function authority(route:Route,operation:unknown):Guard {
  const {context}=route;
  const read=financialAuthorityPredicate(context,'ledger:read');
  const identity=identityGuard(route);
  const guard=combineGuards(read,identity);
  if(isReadOrPreview(operation)) return guard;
  const write=financialAuthorityPredicate(context,writeAuthority(operation));
  return combineGuards(guard,write);
}

async function prepare(route:Route,change:PulseChange,current:PulseSettings) {
  if(change.kind==='tool'){
    const tool=await preparePulseTool(route,change,current);
    return tool?{kind:change.kind,...tool} as const:null;
  }
  if(change.kind==='text') return {kind:change.kind,...await preparePulseText(route,change,current)} as const;
  return preparePreference(route,change,current);
}
type Decision=NonNullable<Awaited<ReturnType<typeof prepare>>>;

type DecisionReview={decision:Decision;current:PulseSettings;expiresAt:number};
function snapshotSql(guardSql:string){
  return `${guardSql} AND unixepoch()<? AND EXISTS (
    SELECT 1 FROM (SELECT 1) LEFT JOIN pulse_settings ON ledger_id=? AND user_id=?
    WHERE COALESCE(revision,1)=? AND COALESCE(forget_generation,0)=?)`;
}
function snapshotGuard(route:Route,guard:Guard,review:DecisionReview):Guard{
  const {current,expiresAt}=review;
  const {ledgerId,userId}=route.context;
  return {sql:snapshotSql(guard.sql),bindings:[...guard.bindings,expiresAt,ledgerId,userId,current.revision,current.forgetGeneration]};
}
function toolGuard(route:Route,provider:Guard,decision:Extract<Decision,{kind:'tool'}>):Guard{
  const {ledgerId}=route.context;
  const {target,offer}=decision.fingerprint;
  return offerGuard(iconGuard(provider,ledgerId,target),ledgerId,offer);
}
function isLocalDecision(decision:Decision){
  return decision.kind==='local';
}
function isToolDecision(decision:Decision){
  return decision.kind==='tool';
}
function decisionGuard(route:Route,guard:Guard,review:DecisionReview):Guard {
  const {decision}=review;
  const snapshot=snapshotGuard(route,guard,review);
  if(isLocalDecision(decision))return preferenceGuard(route,decision,snapshot);
  const provider=providerGuard(route,decision,snapshot);
  return isToolDecision(decision)?toolGuard(route,provider,decision):provider;
}

async function sign(request:Request,{context,sessionKey}:Route,binding:{current:PulseSettings;decision:Decision;nonce:string;expiresAt:number}) {
  const session=request.headers.get('credentialType' in context?'authorization':'Cf-Access-Jwt-Assertion');
  if(!session || !sessionKey) throw new LedgerAccessError();
  const key=await digest('pulse-decision-v1:'+sessionKey);
  const payload=[context,await digest(session),binding];
  return signGatewayBody(key,String(binding.expiresAt),JSON.stringify(payload));
}

// An Android app from before notes and switched-off puzzles rejects its whole settings when it meets one.
// It would then have no way to withdraw sharing, so it gets the settings that it can read.
function readableSettings({context}:Route,request:Request,saved:PulseSettings):PulseSettings{
  if(!('credentialType' in context)||request.headers.get('X-Pulse-Memory')==='2')return saved;
  return {...saved,memory:saved.memory.filter(({value})=>value.type!=='note'&&!(value.type==='discoveries'&&value.mode==='off'))};
}

function success(result:PulseResponse){return json(result);}
type Review={decision:Decision;proof:PulseProof;guard:Guard;request:Request;current:PulseSettings};
async function applyTool(route:Route,decision:Extract<Decision,{kind:'tool'}>,{proof,guard,request,current}:Review){
  const result=await sendPulseTool(route,decision,{proof,guard,request,settingsRevision:current.revision});
  return result===null?stale():success({version:1,operation:'confirm',result});
}
async function applyAsk(route:Route,decision:Extract<Decision,{kind:'text'}>,{proof,guard}:Review){
  const reply=await sendPulseAsk(route,decision,proof,guard);
  return reply?success({version:1,operation:'confirm',analysis:reply.answer,reply}):stale();
}
async function applyText(route:Route,decision:Extract<Decision,{kind:'text'}>,review:Review){
  if(decision.disclosure.ask)return applyAsk(route,decision,review);
  const {proof,guard}=review;
  const analysis=await sendPulseText(route,decision,proof,guard);
  return analysis===null?stale():success({version:1,operation:'confirm',analysis});
}
async function apply(route:Route,review:Review) {
  const {decision,guard,request}=review;
  if(decision.kind==='tool')return applyTool(route,decision,review);
  if(decision.kind==='text')return applyText(route,decision,review);
  const result=await applyPreference(route,decision.disclosure,guard);
  if(!result) return stale();
  return success({version:1,operation:decision.disclosure.kind,settings:readableSettings(route,request,await settings(route,authority(route,decision.disclosure.kind)))});
}

function reviewAuthority(route:Route,change:PulseChange,operation:unknown){
  const search=change.kind==='tool'&&change.tool==='web_search';
  return authority(route,search?'confirm':operation);
}

function isAskChange(change:PulseChange){
  return change.kind==='text'&&!!change.ask;
}
function standardConfirmation(){
  return {rejection:'preview_changed',prepareDecision:prepare};
}
function askConfirmation(){
  return {rejection:'ask_not_sent',prepareDecision:prepareAskConfirmation};
}
async function prepareAskConfirmation(route:Route,change:PulseChange,current:PulseSettings){
  try{return await prepare(route,change,current);}
  catch(error){
    if(error instanceof RangeError)return null;
    throw error;
  }
}

function confirmationPolicy(change:PulseChange,proof:PulseProof|null){
  return proof&&isAskChange(change)?askConfirmation():standardConfirmation();
}

type DecisionBinding={current:PulseSettings;decision:Decision;nonce:string;expiresAt:number};
type ProofDeadline={nonce:string;expiresAt:number};
type DecisionContext={request:Request;route:Route;binding:DecisionBinding;snapshot:Guard;previewHash:string;now:number};
type ConfirmationContext=DecisionContext&{proof:PulseProof;rejection:string};
function proofDeadline(proof:PulseProof|null,now:number):ProofDeadline{
  const {expiresAt=now+300,nonce=crypto.randomUUID()}=proof??{};
  return {expiresAt,nonce};
}
function bindingFor(current:PulseSettings,decision:Decision,deadline:ProofDeadline):DecisionBinding{
  return {current,decision,nonce:deadline.nonce,expiresAt:deadline.expiresAt};
}
function previewResponse(route:Route,deadline:ProofDeadline,previewHash:string,decision:Decision){
  return success({version:1,operation:'preview',userId:route.context.userId,ledgerId:route.context.ledgerId,proof:{nonce:deadline.nonce,expiresAt:deadline.expiresAt,previewHash},disclosure:decision.disclosure});
}
async function activeSnapshot(route:Route,snapshot:Guard){
  return route.db.prepare(`SELECT 1 WHERE ${snapshot.sql}`).bind(...snapshot.bindings).first();
}
async function previewDecision(context:DecisionContext){
  const {route,binding,snapshot,previewHash,now}=context;
  if(binding.expiresAt<=now) return stale();
  if(!await activeSnapshot(route,snapshot)) return stale();
  return previewResponse(route,binding,previewHash,binding.decision);
}
async function confirmDecision(context:ConfirmationContext){
  const {request,binding,snapshot,proof,previewHash,rejection}=context;
  if(proof.previewHash!==previewHash) return stale(rejection);
  return apply(context.route,{decision:binding.decision,proof,guard:snapshot,request,current:binding.current});
}
async function decide(request:Request,route:Route,body:Fields) {
  const change=parseChange(body.change);
  const proof=approval(body,change);
  const {rejection,prepareDecision}=confirmationPolicy(change,proof);
  const now=Math.floor(Date.now()/1000);
  const deadline=proofDeadline(proof,now);
  if(deadline.expiresAt<=now) return stale(rejection);
  const guard=reviewAuthority(route,change,body.operation);
  const current=await settings(route,guard);
  const decision=await prepareDecision(route,change,current);
  if(!decision) return stale(rejection);
  const binding=bindingFor(current,decision,deadline);
  const previewHash=await sign(request,route,binding);
  const snapshot=decisionGuard(route,guard,binding);
  const context={request,route,binding,snapshot,previewHash,now};
  return proof?confirmDecision({...context,proof,rejection}):previewDecision(context);
}

const reviewedOperations=new Set<unknown>(['preview','edit','forget','confirm']);
export async function pulseOperation(request:Request,route:Route,body:Fields) {
  if(body.version!==1) invalidPreference();
  if(body.operation==='housekeeping') return housekeepingOperation(request,route,body,authority(route,'read'));
  if(body.operation==='read'){
    fields(body,['version','operation']);
    return success({version:1,operation:'read',settings:readableSettings(route,request,await settings(route,authority(route,'read')))});
  }
  if(reviewedOperations.has(body.operation)) return decide(request,route,body);
  return json({code:'unsupported_operation',message:'This operation is unavailable.'},404);
}
