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

function parseText(value:unknown):PulseText {
  if((value as Fields).purchase!==undefined){
    const {provider,purchase}=fields(value,['kind','provider','purchase']);
    if(provider!=='openai'||!merchantFragment(purchase))invalidPreference();
    return {kind:'text',provider,purchase};
  }
  const {provider,from,to,ask}=fields(value,['kind','provider','from','to','ask']);
  if(typeof from!=='string')invalidPreference();
  if(typeof to!=='string')invalidPreference();
  const chat=pulseProvider(provider);
  if(chat==='azure')invalidPreference();
  return {kind:'text',provider:chat,from,to,...(ask===undefined?{}:{ask:parseQuestion(ask,from,to)})};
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

function authority(route:Route,operation:unknown):Guard {
  const {context}=route;
  const read=financialAuthorityPredicate(context,'ledger:read');
  const identity=identityGuard(route);
  const guard={sql:`${read.sql} AND ${identity.sql}`,bindings:[...read.bindings,...identity.bindings]};
  if(operation==='read' || operation==='preview') return guard;
  const write=financialAuthorityPredicate(context,operation==='confirm'?'ledger:review':'preferences:write');
  return {sql:guard.sql+' AND '+write.sql,bindings:[...guard.bindings,...write.bindings]};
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

function decisionGuard(route:Route,guard:Guard,review:{decision:Decision;current:PulseSettings;expiresAt:number}):Guard {
  const {decision,current,expiresAt}=review;
  const {ledgerId,userId}=route.context;
  const sql=`${guard.sql} AND unixepoch()<? AND EXISTS (
    SELECT 1 FROM (SELECT 1) LEFT JOIN pulse_settings ON ledger_id=? AND user_id=?
    WHERE COALESCE(revision,1)=? AND COALESCE(forget_generation,0)=?)`;
  const snapshot={sql,bindings:[...guard.bindings,expiresAt,ledgerId,userId,current.revision,current.forgetGeneration]};
  if(decision.kind==='local')return preferenceGuard(route,decision,snapshot);
  const provider=providerGuard(route,decision,snapshot);
  if(decision.kind!=='tool')return provider;
  const {target,offer}=decision.fingerprint;
  return offerGuard(iconGuard(provider,ledgerId,target),ledgerId,offer);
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

async function prepareAskConfirmation(route:Route,change:PulseChange,current:PulseSettings){
  try{return await prepare(route,change,current);}
  catch(error){
    if(error instanceof RangeError)return null;
    throw error;
  }
}

function confirmationPolicy(change:PulseChange,proof:PulseProof|null){
  const question=change.kind==='text' && change.ask;
  if(proof && question){
    return {rejection:'ask_not_sent',prepareDecision:prepareAskConfirmation};
  }
  return {rejection:'preview_changed',prepareDecision:prepare};
}

async function decide(request:Request,route:Route,body:Fields) {
  const change=parseChange(body.change);
  const proof=approval(body,change);
  const {rejection,prepareDecision}=confirmationPolicy(change,proof);
  const now=Math.floor(Date.now()/1000);
  const {expiresAt=now+300,nonce=crypto.randomUUID()}=proof??{};
  if(expiresAt<=now) return stale(rejection);
  const guard=reviewAuthority(route,change,body.operation);
  const current=await settings(route,guard);
  const decision=await prepareDecision(route,change,current);
  if(!decision) return stale(rejection);
  const binding={current,decision,nonce,expiresAt};
  const previewHash=await sign(request,route,binding);
  const snapshot=decisionGuard(route,guard,binding);
  if(!proof){
    const active=await route.db.prepare(`SELECT 1 WHERE ${snapshot.sql}`).bind(...snapshot.bindings).first();
    if(!active) return stale();
    return success({version:1,operation:'preview',userId:route.context.userId,ledgerId:route.context.ledgerId,proof:{nonce,expiresAt,previewHash},disclosure:decision.disclosure});
  }
  if(proof.previewHash!==previewHash) return stale(rejection);
  return apply(route,{decision,proof,guard:snapshot,request,current});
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
