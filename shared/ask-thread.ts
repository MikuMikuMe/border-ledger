import {isRecord} from './chart-evidence';
import {askAnswer,puzzleAnswer,askFacts,ownsSelection,type AskAnswer,type AskFacts,type AskIdentity,type AskReader} from './pulse-ask';
import type {EvidenceScope} from './pulse-navigation';
import {isPreview,matches,parseProof,turnLimits,type AskReply,type PulseBridgeResponse,type PulseProof,type PulseRequest,type PulseText,type PulseTurn} from './pulse-operations';
import type {PulseSettings,PulseSharing} from './pulse-preferences';
import {aiAllowed,createAiConsentStore} from './ai-consent';
import {datesOf,onDates} from './ask-periods';
import {askedTotal} from './i18n/ask-when';
import {PulsePreferenceSession} from './pulse-preference-session';
import {understands} from './i18n/ask';
import {discoveryScope} from './ask-discovery';
import {AskDiscoveries} from './ask-discovery-session';

type Provider={provider:Exclude<PulseSharing['provider'],'azure'>;revision:string;model:string};
type Send=(body:PulseRequest,signal:AbortSignal)=>Promise<PulseBridgeResponse>;
export type AskContext={identity:AskIdentity;evidence:EvidenceScope;config?:Provider};
export type AskServices={read:AskReader;send:Send;budget?:import('./ask-budget').BudgetReader};
/** `evidence` is there when the question named its own period, so the answer is not about the dates of the page. */
export type Turn={question:string;answer:AskAnswer;evidence?:EvidenceScope;explanation?:string;reply?:AskReply;memory?:'saving'|'saved'|'failed'|'declined';searched?:boolean;shared?:{provider:PulseSharing['provider'];revision:string}};
// A question for the AI. `turn` is the answer whose suggested search it carries out.
type Request={question:string;web?:string;turn?:Turn};
export type AskProvider=Provider;
type Read={omit?:string;ai?:boolean;page?:AskFacts};
type Review={change:PulseText;proof:PulseProof};
export type AskStatus='reading'|'waiting'|'stopped'|'scope'|'merchant'|'coverage'|'budget'|'settings'|'failed'|'provider'|'unknown'|'notSent'|'unanswered'|'done';
type ProviderNotice='providerAuth'|'providerLimit'|'provider';
const notSent=(error:unknown)=>isRecord(error)&&error.code==='ask_not_sent';
const providerCodeNotices={provider_authentication:'providerAuth',provider_rate_limit:'providerLimit'} as const;
function providerStatusNotice(error:Record<string,unknown>):ProviderNotice{
  if(error.status===422)return 'providerAuth';
  if(error.status===429)return 'providerLimit';
  return 'provider';
}
function providerNotice(error:unknown):ProviderNotice|null{
  if(!isRecord(error))return null;
  const byCode=providerCodeNotices[error.code as keyof typeof providerCodeNotices];
  if(byCode)return byCode;
  if(error.code!=='provider_error')return null;
  return providerStatusNotice(error);
}
const ownReasons=['scope','budget','coverage','merchant','unanswered','settings'] as const;
// The words fit a question the device knows, but not these records. An AI may still understand it.
function isOwnReason(error:unknown):error is Error&{message:typeof ownReasons[number]}{
  return error instanceof Error&&ownReasons.includes(error.message as typeof ownReasons[number]);
}
const unsure=(error:unknown)=>error instanceof Error&&(error.message==='merchant'||error.message==='unanswered');
function failureStatus(error:unknown,waiting:boolean):AskStatus{
  if(isOwnReason(error))return error.message;
  if(!waiting)return 'failed';
  if(notSent(error))return 'notSent';
  return providerNotice(error)?'provider':'unknown';
}
// Everything a question can need. An app from before the one consent sent its two switches here.
const consented={merchantSummary:true,transactionDetails:true};

export function askContext(identity:AskIdentity|null|undefined,evidence:EvidenceScope|undefined,config:Provider|undefined):AskContext|null{
  if(!identity || !evidence?.selection)return null;
  if(!ownsSelection(identity,evidence.selection))return null;
  return {identity,evidence,config};
}

function authorizedPreview(result:PulseBridgeResponse,{userId,ledgerId}:AskIdentity){
  if(!isPreview(result))throw Error('failed');
  if(!matches(result,{userId,ledgerId}))throw Error('scope');
  return result;
}

type TextDisclosure=Extract<Extract<PulseBridgeResponse,{operation:'preview'}>['disclosure'],PulseText&{endpoint:string;model:string;configurationRevision:string;prompt:string}>;
function configMatchesDisclosure(config:Provider,disclosure:TextDisclosure){
  const {configurationRevision,model}=disclosure;
  return matches({provider:disclosure.provider,model,configurationRevision},{provider:config.provider,model:config.model,configurationRevision:config.revision});
}
function reviewedChangeMatches(change:PulseText,disclosure:TextDisclosure){
  const {configurationRevision,model,endpoint,prompt,...reviewed}=disclosure;
  void configurationRevision;void model;void endpoint;void prompt;
  return JSON.stringify(change)===JSON.stringify(reviewed);
}
function checkedReview(result:PulseBridgeResponse,context:AskContext,change:PulseText):Review{
  const {disclosure,proof}=authorizedPreview(result,context.identity);
  const {config}=context;
  if(!config || disclosure.kind!=='text')throw Error('scope');
  if(!configMatchesDisclosure(config,disclosure))throw Error('scope');
  if(!reviewedChangeMatches(change,disclosure))throw Error('scope');
  checkDestination(disclosure.endpoint,disclosure.prompt);
  return {change,proof:parseProof(proof)};
}

function checkDestination(endpoint:string,prompt:string){
  if(!prompt || !endpoint.startsWith('https://'))throw Error('scope');
}

function checkedAnalysis(reply:PulseBridgeResponse){
  if(reply.version!==1||reply.operation!=='confirm')throw Error('unknown');
  if(!('analysis' in reply)||!reply.analysis?.trim())throw Error('unknown');
  return {explanation:reply.analysis,reply:reply.reply};
}

function budgetDisclosure(evidence:EvidenceScope,answer:AskAnswer){
  const {budgetMode,budgetRevision}=evidence;
  if(!budgetMode)return undefined;
  if(!answer.budget)throw Error('budget');
  const {planned,remaining}=answer.budget;
  return {budgetMode,budgetRevision,budgetAmounts:{planned,remaining}};
}

const cut=(text:string,limit:number)=>text.length<=limit?text:Array.from(text.slice(0,limit-1)).slice(0,-1).join('')+'…';
const bytes=(value:unknown)=>encodeURIComponent(JSON.stringify(value)).replace(/%../g,'-').length;
// One request holds 16 KB, and the next question may need 6 KB of it.
const historyBytes=8000;
// Only what this provider already received.
const received=({explanation,shared}:Turn,{provider,revision}:Provider)=>Boolean(explanation)&&matches({...shared},{provider,revision});
function earlierTurn(turn:Turn,history:PulseTurn[]){
  return [{question:cut(turn.question,turnLimits.question),answer:cut(turn.explanation!,turnLimits.answer)},...history];
}
function earlierTurns(turns:readonly Turn[],config:Provider){
  const history:PulseTurn[]=[];
  for(const turn of turns.filter(item=>received(item,config)).reverse()){
    const next=earlierTurn(turn,history);
    if(next.length>turnLimits.turns)break;
    if(bytes(next)>historyBytes)break;
    history.splice(0,history.length,...next);
  }
  return history.length?{history}:{};
}

const preferenceVersion=({revision,forgetGeneration}:PulseSettings)=>revision+'.'+forgetGeneration;

function kept({memory}:Turn){
  return memory==='saving'||memory==='saved';
}

// A declined note is set aside for this conversation only. Case, spaces and a final full stop do not make it new.
export function declinedNote(text:string){
  return text.trim().replace(/\s+/g,' ').replace(/\.+$/,'').toLocaleLowerCase();
}
function wasDeclined(turns:readonly Turn[],text:string|null|undefined){
  if(!text)return false;
  return turns.some(item=>item.memory==='declined'&&item.reply?.remember&&declinedNote(item.reply.remember)===declinedNote(text));
}

function scopeKey(answer:AskAnswer){
  return JSON.stringify([answer.scope,answer.comparison?.previousScope]);
}

type ReturnPoint={draft:string;scope:string;turns:{question:string;omit?:string;ai:boolean}[];index:number;paymentId:string};
// The route object lives only in the authorized shell. Recalculate instead of caching answers or approvals.
const returns=new WeakMap<EvidenceScope,ReturnPoint>();

// A second tap this soon after the first belongs to it. It must not stop the question that it just sent.
const doubleTap=600;

export class AskThread {
  discoveries?:AskDiscoveries;
  returned?:Pick<ReturnPoint,'index'|'paymentId'>;
  draft='';
  /** The question that is on its way. It has left the field, and comes back when there is no answer. */
  outgoing='';
  turns:Turn[]=[];
  /** The one-time question whether AI may answer. It holds the question that waits for it. */
  card:(Request&{failed?:true})|null=null;
  status:AskStatus|null=null;
  notice:ProviderNotice|null=null;
  private allowed=false;
  private sentAt=0;
  private seen='';
  private pending?:AbortController;
  private profile?:AbortController;
  private prefs?:PulsePreferenceSession;
  private reading?:Promise<PulseSettings>;
  constructor(readonly context:AskContext,private services:AskServices,private render:()=>void){}
  get busy(){return Boolean(this.pending);}
  /** Nothing new can be asked while a question is on its way or waits for the one-time card. */
  get locked(){return this.busy||Boolean(this.card);}
  remember(turn:Turn,paymentId:string){
    returns.set(this.context.evidence,{
      draft:this.draft||this.outgoing,scope:scopeKey(turn.answer),index:this.turns.indexOf(turn),paymentId,
      turns:this.turns.map(({question,answer,explanation})=>({question,omit:answer.scenario??undefined,ai:Boolean(explanation)})),
    });
  }
  private async restore(point:ReturnPoint){
    await this.run(async signal=>{
      const {identity,evidence}=this.context;
      const page=await askFacts(identity,evidence,this.services.read,{signal,budget:this.services.budget});
      const turns:Turn[]=[];
      // The ledger alone may not know what a question for the AI meant.
      for(const {question,omit,ai} of point.turns)turns.push({question,...await this.read(question,signal,{omit,ai,page})});
      if(signal.aborted)return;
      if(scopeKey(turns[point.index].answer)!==point.scope)throw Error('scope');
      this.turns=turns;
      this.returned={index:point.index,paymentId:point.paymentId};
      if(!this.draft)this.draft=point.draft;
    });
  }
  private get session(){
    const {signal}=this.profile??=new AbortController();
    return this.prefs??=new PulsePreferenceSession(body=>this.services.send(body,signal));
  }
  private adopt(profile:PulseSettings){
    const {identity,config}=this.context;
    if(!matches(profile,{userId:identity.userId,ledgerId:identity.ledgerId}))throw Error('scope');
    this.seen=preferenceVersion(profile);
    this.allowed=Boolean(config)&&aiAllowed(profile,config!);
    return profile;
  }
  // Two reads at once would cancel each other, so a second one waits for the first.
  private readSettings(){
    return this.reading??=this.session.read().then(profile=>this.adopt(profile)).finally(()=>{this.reading=undefined;});
  }
  private async mayAsk(){
    if(this.allowed)return true;
    await this.readSettings().catch(error=>{throw failureStatus(error,false)==='scope'?error:Error('settings');});
    return this.allowed;
  }
  private async discover(profile:PulseSettings,signal:AbortSignal){
    const scope=discoveryScope(this.context);
    if(!scope||signal.aborted)return;
    this.discoveries=new AskDiscoveries(scope,profile,this.session,this.services.read,this.render,signal);
    await this.discoveries.open();
  }
  private get rechecks(){return Boolean(this.prefs)&&!this.locked&&!this.discoveries?.busy;}
  // Showing a saved update changes the settings too. That is our own change, not another window's.
  private knows(version:string,seen:string){return version===seen||Boolean(this.discoveries)&&version===preferenceVersion(this.discoveries!.settings);}
  // Another window can forget a preference or withdraw the consent.
  async recheck(){
    const signal=this.profile?.signal,{seen}=this;
    if(!signal||!this.rechecks)return;
    try{
      // A read is already running (a held refresh): wait for it instead of reading again.
      if(this.reading)await this.reading;
      const current=await this.readSettings();
      if(signal.aborted||this.knows(preferenceVersion(current),seen))return;
      this.discoveries?.close();
      await this.discover(current,signal);
      this.render();
    }catch{/* Offline: keep what is shown. The server checks the consent again before anything is sent. */}
  }
  async open(){
    const {signal}=this.profile=new AbortController();
    this.prefs=undefined;
    const point=returns.get(this.context.evidence);
    if(point)await this.restore(point);
    if(!this.context.config&&!discoveryScope(this.context))return;
    if(signal.aborted)return;
    try{await this.discover(await this.readSettings(),signal);}
    catch{/* Offline: the next question for the AI reads the settings again. */}
  }
  close(){
    this.discoveries?.close();
    this.profile?.abort();
    this.pending?.abort();
    this.pending=undefined;
    this.card=null;
    this.giveBack();
  }
  // Never over a next question that was typed meanwhile. The unanswered one then stays above the field.
  // If the field already holds this same question, the bubble above it would say it twice.
  private giveBack(){
    if(!this.outgoing)return;
    if(this.draft===this.outgoing)this.outgoing='';
    else if(!this.draft){this.draft=this.outgoing;this.outgoing='';}
  }
  edit(value:string){
    returns.delete(this.context.evidence);
    this.draft=value;
    this.render();
  }
  stop(){
    const waiting=this.status==='waiting';
    this.pending?.abort();
    this.pending=undefined;
    this.status=waiting?'stopped':null;
    this.card=null;
    this.giveBack();
    this.render();
  }
  private failed(error:unknown){
    this.status=failureStatus(error,this.status==='waiting');
    this.notice=this.status==='provider'?providerNotice(error):null;
    this.card=null;
    // The consent may be gone, or the key new. Read the settings again before the next question.
    this.allowed=false;
    this.giveBack();
    if(this.status==='scope'){
      this.turns=[];
      this.discoveries?.close();
      this.discoveries=undefined;
    }
  }
  private async run(work:(signal:AbortSignal)=>Promise<void>,outgoing=''){
    if(this.busy)return;
    this.outgoing=outgoing;
    if(this.draft===outgoing)this.draft='';
    this.sentAt=Date.now();
    const controller=this.pending=new AbortController();
    this.status='reading';
    this.render();
    try{await work(controller.signal);}
    catch(error){
      if(controller.signal.aborted)return;
      this.failed(error);
    }finally{
      if(this.pending===controller){
        this.pending=undefined;
        if(this.status==='reading')this.status=null;
        this.render();
      }
    }
  }
  private async read(question:string,signal:AbortSignal,{omit,ai,page}:Read={}){
    const {identity,evidence}=this.context,{selection}=evidence;
    const when=omit||ai?null:askedTotal(question)?.when;
    const own=when&&selection?onDates(evidence,selection,datesOf(when,selection.timeZone)):undefined;
    const facts=!own&&page||await askFacts(identity,own??evidence,this.services.read,{signal,budget:this.services.budget});
    return {answer:askAnswer(facts,own?'':question,omit,!ai),evidence:own};
  }
  private async facts(question:string,signal:AbortSignal,about:Read={}){
    const found=await this.read(question,signal,about),first=this.turns.find(turn=>!turn.evidence);
    if(first&&!found.evidence&&scopeKey(first.answer)!==scopeKey(found.answer))throw Error('scope');
    return found;
  }
  private publish(turn:Turn){
    returns.delete(this.context.evidence);
    if(turn.reply&&wasDeclined(this.turns,turn.reply.remember))turn.reply={...turn.reply,remember:null};
    this.turns=[...this.turns,turn].slice(-12);
    this.outgoing='';
    this.status='done';
  }
  private refuse(){
    this.status='unanswered';
    this.render();
  }
  /** Answers on this device, or not at all. */
  ask(question=this.draft,omit?:string){
    if(!question.trim()||this.locked)return;
    if(!omit&&!understands(question,this.context.evidence))return this.refuse();
    return this.run(async signal=>{
      const found=await this.facts(question,signal,{omit});
      if(!signal.aborted)this.publish({question,...found});
    },question);
  }
  solve(question:string){
    if(this.locked)return;
    const puzzle=this.discoveries?.solve();
    if(!puzzle)return;
    const {identity,evidence}=this.context;
    return this.run(async signal=>{
      const facts=await askFacts(identity,evidence,this.services.read,{signal});
      if(!signal.aborted)this.publish({question,answer:puzzleAnswer(facts,puzzle)});
    });
  }
  /** The one button beside the field. It sends, and while a question is on its way it stops it. */
  press(){
    if(!this.busy)return this.send();
    if(Date.now()-this.sentAt>doubleTap)this.stop();
  }
  /** The ledger answers what it can by itself. Anything else goes to the AI. */
  send(question=this.draft){
    if(!question.trim()||this.locked)return;
    const known=understands(question,this.context.evidence);
    if(!known&&!this.context.config)return this.refuse();
    return this.run(async signal=>{
      if(!known||!await this.answersAlone(question,signal))await this.askAi({question},signal);
    },question);
  }
  private async answersAlone(question:string,signal:AbortSignal){
    try{
      const found=await this.facts(question,signal);
      if(!signal.aborted)this.publish({question,...found});
      return true;
    }catch(error){
      if(this.context.config&&unsure(error))return false;
      throw error;
    }
  }
  /** Always the AI, also for a question that the ledger just answered with a number. */
  explain(question:string){
    if(this.locked)return;
    return this.run(signal=>this.askAi({question},signal),question);
  }
  search(turn:Turn){
    const web=turn.reply?.search;
    if(!web||turn.searched)return;
    if(this.locked)return;
    return this.run(signal=>this.askAi({question:turn.question,web,turn},signal));
  }
  private async askAi(request:Request,signal:AbortSignal){
    const allowed=await this.mayAsk();
    if(signal.aborted)return;
    if(allowed)return this.consult(request,signal);
    this.card=request;
  }
  allow(){
    const request=this.card;
    if(!request||this.busy)return;
    return this.run(async signal=>{
      const saved=await this.saveConsent();
      if(signal.aborted)return;
      this.card=saved?null:{...request,failed:true};
      if(saved)await this.consult(request,signal);
    },this.outgoing);
  }
  private async saveConsent(){
    const {provider,revision}=this.context.config!;
    try{
      await this.readSettings();
      if(!this.allowed)this.adopt(await createAiConsentStore(this.session).save({provider,revision}));
      return this.allowed;
    }catch(error){
      if(failureStatus(error,false)==='scope')throw error;
      return false;
    }
  }
  decline(){
    if(this.busy)return;
    this.card=null;
    this.giveBack();
    this.render();
  }
  private changeFor({question,web}:Request,answer:AskAnswer,config:Provider):PulseText{
    const {evidence}=this.context,{from,to}=answer.scope;
    return {kind:'text',provider:config.provider,from,to,ask:{
      selection:answer.scope,periodKey:evidence.periodKey??'custom',question,lookups:true,...(web?{web}:{}),...consented,
      day:evidence.day,throughDay:evidence.throughDay,paymentId:evidence.paymentId,
      ...budgetDisclosure(evidence,answer),...earlierTurns(this.turns,config),
    }};
  }
  // The server first shows what it would send and signs it, then sends exactly that, once. Both steps run without a stop in between.
  private async consult(request:Request,signal:AbortSignal){
    const {question}=request,config=this.context.config!;
    const {answer}=await this.facts(question,signal,{ai:true});
    if(signal.aborted)return;
    const change=this.changeFor(request,answer,config);
    const review=checkedReview(await this.services.send({version:1,operation:'preview',change},signal),this.context,change);
    if(signal.aborted)return;
    const spoken=checkedAnalysis(await this.confirm(review,request,signal));
    if(signal.aborted)return;
    const fresh=await this.facts(question,signal,{ai:true});
    if(scopeKey(answer)!==scopeKey(fresh.answer))throw Error('scope');
    if(!signal.aborted)this.publish({question,...fresh,...spoken,shared:{provider:config.provider,revision:config.revision}});
  }
  // Only from here on can the provider charge, so this is never repeated by itself. A search that was not sent can be tapped again.
  private async confirm({proof,change}:Review,{turn}:Request,signal:AbortSignal){
    if(proof.expiresAt*1000<=Date.now())throw Error('scope');
    if(turn)turn.searched=true;
    this.status='waiting';
    this.render();
    try{return await this.services.send({version:1,operation:'confirm',change,proof,consent:true},signal);}
    catch(error){
      if(turn)turn.searched=!notSent(error);
      throw error;
    }
  }
  // The card shows the exact sentence. Saving it is that person's decision, one sentence at a time.
  async keep(turn:Turn,yes:boolean){
    const text=turn.reply?.remember;
    // Saving changes the settings, and the server drops an answer when they change while it is on its way.
    if(!text||this.busy)return;
    if(kept(turn))return;
    if(!yes){turn.memory='declined';this.render();return;}
    turn.memory='saving';
    this.render();
    turn.memory=await this.saveNote(text);
    this.render();
  }
  private async saveNote(text:string){
    try{
      const pending=await this.session.review({remember:{value:{type:'note',text},origin:'approved',expiresAt:Math.floor(Date.now()/1000)+365*86400}});
      this.adopt(await pending.approve());
      return 'saved';
    }catch{return 'failed';}
  }
}
