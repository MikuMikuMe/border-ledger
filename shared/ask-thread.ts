import {isRecord} from './chart-evidence';
import {askAnswer,puzzleAnswer,askFacts,ownsSelection,type AskAnswer,type AskIdentity,type AskReader} from './pulse-ask';
import type {EvidenceScope} from './pulse-navigation';
import {isPreview,matches,parseProof,turnLimits,type AskReply,type PulseBridgeResponse,type PulseProof,type PulseRequest,type PulseText,type PulseTurn} from './pulse-operations';
import type {PulseSettings,PulseSharing} from './pulse-preferences';
import {PulsePreferenceSession} from './pulse-preference-session';
import {understands} from './i18n/ask';
import {discoveryScope} from './ask-discovery';
import {AskDiscoveries} from './ask-discovery-session';

type Provider={provider:PulseSharing['provider'];revision:string;model:string};
type Send=(body:PulseRequest,signal:AbortSignal)=>Promise<PulseBridgeResponse>;
export type AskContext={identity:AskIdentity;evidence:EvidenceScope;config?:Provider;detailsAllowed:boolean};
export type AskServices={read:AskReader;send:Send;budget?:import('./ask-budget').BudgetReader};
type Shared={provider:PulseSharing['provider'];revision:string;merchantSummary:boolean;transactionDetails:boolean};
export type Turn={question:string;answer:AskAnswer;explanation?:string;reply?:AskReply;memory?:'saving'|'saved'|'failed'|'declined';searched?:boolean;shared?:Shared};
type Review={change:PulseText;proof:PulseProof;endpoint:string;model:string;prompt:string;answer:AskAnswer};
export type AskStatus='reading'|'waiting'|'stopped'|'scope'|'merchant'|'coverage'|'budget'|'failed'|'provider'|'unknown'|'notSent'|'unanswered'|'done';
type ProviderNotice='providerAuth'|'providerLimit'|'provider';
const notSent=(error:unknown)=>isRecord(error)&&error.code==='ask_not_sent';
function providerNotice(error:unknown):ProviderNotice|null{
  if(!isRecord(error))return null;
  if(error.code==='provider_authentication')return 'providerAuth';
  if(error.code==='provider_rate_limit')return 'providerLimit';
  if(error.code!=='provider_error')return null;
  if(error.status===422)return 'providerAuth';
  return error.status===429?'providerLimit':'provider';
}
const ownReasons=['scope','budget','coverage','merchant','unanswered'] as const;
function failureStatus(error:unknown,waiting:boolean):AskStatus{
  const known=ownReasons.find(code=>error instanceof Error&&code===error.message);
  if(known)return known;
  if(!waiting)return 'failed';
  if(notSent(error))return 'notSent';
  return providerNotice(error)?'provider':'unknown';
}
const disabled={merchantSummary:false,transactionDetails:false};

export function askContext(identity:AskIdentity|null|undefined,evidence:EvidenceScope|undefined,config:Provider|undefined,detailsAllowed:boolean):AskContext|null{
  if(!identity || !evidence?.selection)return null;
  if(!ownsSelection(identity,evidence.selection))return null;
  return {identity,evidence,config,detailsAllowed};
}

function authorizedPreview(result:PulseBridgeResponse,{userId,ledgerId}:AskIdentity){
  if(!isPreview(result))throw Error('failed');
  if(!matches(result,{userId,ledgerId}))throw Error('scope');
  return result;
}

function checkedReview(result:PulseBridgeResponse,context:AskContext,change:PulseText,answer:AskAnswer):Review{
  const {disclosure,proof}=authorizedPreview(result,context.identity);
  const {config}=context;
  if(!config || disclosure.kind!=='text')throw Error('scope');
  const {configurationRevision,model,endpoint,prompt,...reviewed}=disclosure;
  if(!matches(disclosure,{provider:config.provider,model:config.model,configurationRevision:config.revision}))throw Error('scope');
  if(JSON.stringify(change)!==JSON.stringify(reviewed))throw Error('scope');
  checkDestination(endpoint,prompt);
  return {change,proof:parseProof(proof),endpoint,model,prompt,answer};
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
  if(!budgetMode)return;
  if(!answer.budget)throw Error('budget');
  const {planned,remaining}=answer.budget;
  return {budgetMode,budgetRevision,budgetAmounts:{planned,remaining}};
}

const cut=(text:string,limit:number)=>text.length<=limit?text:Array.from(text.slice(0,limit-1)).slice(0,-1).join('')+'…';
const bytes=(value:unknown)=>encodeURIComponent(JSON.stringify(value)).replace(/%../g,'-').length;
// One request holds 16 KB, and the next question may need 6 KB of it.
const historyBytes=8000;
function withdrawn(shared:typeof disabled,fields:typeof disabled){
  return shared.merchantSummary&&!fields.merchantSummary||shared.transactionDetails&&!fields.transactionDetails;
}
// Only what this provider already received, and nothing the user has since stopped sharing.
function earlierTurns(turns:readonly Turn[],{provider,revision}:Provider,fields:typeof disabled){
  const history:PulseTurn[]=[];
  for(const {question,explanation,shared} of [...turns].reverse()){
    if(!explanation||!shared||!matches(shared,{provider,revision}))continue;
    if(withdrawn(shared,fields))continue;
    const next=[{question:cut(question,turnLimits.question),answer:cut(explanation,turnLimits.answer)},...history];
    if(next.length>turnLimits.turns||bytes(next)>historyBytes)break;
    history.splice(0,history.length,...next);
  }
  return history.length?{history}:{};
}

const preferenceVersion=({revision,forgetGeneration}:PulseSettings)=>revision+'.'+forgetGeneration;

type Fields=typeof disabled;
const both=(a:Fields,b:Fields):Fields=>({merchantSummary:a.merchantSummary&&b.merchantSummary,transactionDetails:a.transactionDetails&&b.transactionDetails});

const sharedFields=({shared}:Turn):Fields=>({merchantSummary:!!shared?.merchantSummary,transactionDetails:!!shared?.transactionDetails});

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

export class AskThread {
  discoveries?:AskDiscoveries;
  returned?:Pick<ReturnPoint,'index'|'paymentId'>;
  draft='';
  /** The approved question that is on its way. It has left the field, and comes back when there is no answer. */
  outgoing='';
  turns:Turn[]=[];
  review:Review|null=null;
  saved=disabled;
  fields=disabled;
  shareBudget=false;
  sharingReview?:{field:keyof typeof disabled;disclosure:PulseSharing;approve:()=>Promise<PulseSettings>};
  status:AskStatus|null=null;
  notice:ProviderNotice|null=null;
  private pending?:AbortController;
  private profile?:AbortController;
  constructor(readonly context:AskContext,private services:AskServices,private render:()=>void){}
  get busy(){return Boolean(this.pending);}
  get sharingLocked(){return this.busy||Boolean(this.sharingReview);}
  remember(turn:Turn,paymentId:string){
    returns.set(this.context.evidence,{
      draft:this.draft||this.outgoing,scope:scopeKey(turn.answer),index:this.turns.indexOf(turn),paymentId,
      turns:this.turns.map(({question,answer,explanation})=>({question,omit:answer.scenario??undefined,ai:Boolean(explanation)})),
    });
  }
  private async restore(point:ReturnPoint){
    const {identity,evidence}=this.context;
    await this.run('reading',async signal=>{
      const facts=await askFacts(identity,evidence,this.services.read,{signal,budget:this.services.budget});
      if(signal.aborted)return;
      // The ledger alone may not know what a question for the AI meant.
      const turns=point.turns.map(({question,omit,ai})=>({question,answer:askAnswer(facts,question,omit,!ai)}));
      if(scopeKey(turns[0].answer)!==point.scope)throw Error('scope');
      this.turns=turns;
      this.returned={index:point.index,paymentId:point.paymentId};
      if(!this.draft)this.draft=point.draft;
    });
  }
  private savedSharing(profile:PulseSettings,config:Provider){
    const row=profile.sharing.find(item=>matches(item,{provider:config.provider,configurationRevision:config.revision}));
    if(!row)return disabled;
    return {merchantSummary:row.merchantSummary,transactionDetails:row.transactionDetails&&this.context.detailsAllowed};
  }
  private prefs?:PulsePreferenceSession;
  private seen='';
  // Grant sharing from inside Ask. The legacy provider consent (ai_credentials.sharing_confirmed)
  // is a different record from pulse_sharing, so a user who only configured a key could never
  // enable these toggles. Route through the same preview->confirm flow as Settings.
  private grantSharing(field:keyof typeof disabled){
    const {config,detailsAllowed}=this.context;
    const prefs=this.prefs;
    if(!config||!prefs)return;
    if(field==='transactionDetails'&&!detailsAllowed)return;
    this.review=null;
    const sharing={provider:config.provider,configurationRevision:config.revision,...this.saved,[field]:true};
    void this.run('reading',async signal=>{
      const review=await prefs.review({sharing});
      if(signal.aborted)return;
      const {disclosure}=review;
      if(!('sharing' in disclosure))throw Error('scope');
      this.sharingReview={field,disclosure:disclosure.sharing,approve:review.approve};
      this.status=null;
      this.render();
    });
  }
  confirmSharing(){
    const pending=this.sharingReview;
    const {config}=this.context;
    if(!pending||this.busy)return;
    if(!config)return;
    this.sharingReview=undefined;
    void this.run('reading',async signal=>{
      const saved=await pending.approve();
      if(signal.aborted)return;
      this.saved=this.savedSharing(saved,config);
      this.fields={...this.fields,[pending.field]:this.saved[pending.field]};
      this.review=null;
      this.render();
    });
  }
  cancelSharing(){
    if(this.busy)return;
    this.sharingReview=undefined;
    this.review=null;
    this.render();
  }
  private applySharing(profile:PulseSettings,config:Provider,again:boolean){
    this.saved=this.savedSharing(profile,config);
    // A later read never turns on a field that was switched off for this question.
    this.fields=again?both(this.fields,this.saved):this.saved;
    this.render();
  }
  private async loadProfile(signal:AbortSignal){
    const prefs=new PulsePreferenceSession(body=>this.services.send(body,signal));
    const profile=await prefs.read();
    if(signal.aborted||this.review)return;
    const {identity}=this.context;
    if(!matches(profile,{userId:identity.userId,ledgerId:identity.ledgerId}))return;
    const again=Boolean(this.prefs);
    this.prefs=prefs;
    if(!this.busy)this.seen=preferenceVersion(profile);
    const {config}=this.context;
    if(config&&!this.busy)this.applySharing(profile,config,again);
    const scope=discoveryScope(this.context);
    if(!scope)return;
    this.discoveries=new AskDiscoveries(scope,profile,prefs,this.services.read,this.render,signal);
    await this.discoveries.open();
  }
  private get rechecks(){return Boolean(this.prefs)&&!this.sharingLocked&&!this.review&&!this.discoveries?.busy;}
  // Showing a saved update changes the settings too. That is our own change, not another window's.
  private knows(version:string){return version===this.seen||Boolean(this.discoveries)&&version===preferenceVersion(this.discoveries!.settings);}
  // Another window can forget a preference or stop sharing.
  async recheck(){
    const signal=this.profile?.signal;
    if(!signal||!this.rechecks)return;
    try{
      const current=await this.prefs!.read();
      if(signal.aborted||this.knows(preferenceVersion(current)))return;
      this.discoveries?.close();
      await this.loadProfile(signal);
      this.render();
    }catch{/* Offline: keep what is shown. The server checks sharing again before anything is sent. */}
  }
  async open(){
    const controller=this.profile=new AbortController();
    const point=returns.get(this.context.evidence);
    if(point)await this.restore(point);
    if(!this.context.config&&!discoveryScope(this.context))return;
    if(controller.signal.aborted)return;
    try{
      await this.loadProfile(controller.signal);
    }catch{/* A failed preference read keeps optional fields off. */}
  }
  close(){
    this.discoveries?.close();
    this.profile?.abort();
    this.pending?.abort();
    this.pending=undefined;
    this.review=null;
    this.sharingReview=undefined;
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
    this.shareBudget=false;
    this.review=null;
    this.sharingReview=undefined;
    this.render();
  }
  toggleBudget(){
    if(this.sharingLocked)return;
    this.shareBudget=!this.shareBudget;
    this.review=null;
    this.render();
  }
  get canPreview(){return !this.context.evidence.budgetMode||this.shareBudget;}
  toggle(field:keyof typeof disabled){
    if(this.sharingLocked)return;
    if(!this.saved[field])return this.grantSharing(field);
    this.fields={...this.fields,[field]:!this.fields[field]};
    this.review=null;
    this.render();
  }
  stop(){
    const waiting=this.status==='waiting';
    this.pending?.abort();
    this.pending=undefined;
    this.shareBudget=false;
    this.status=waiting?'stopped':null;
    this.review=null;
    this.sharingReview=undefined;
    this.giveBack();
    this.render();
  }
  private failed(error:unknown){
    this.status=failureStatus(error,this.status==='waiting');
    this.review=null;
    this.sharingReview=undefined;
    this.notice=this.status==='provider'?providerNotice(error):null;
    this.giveBack();
    if(this.status==='scope'){
      this.turns=[];
      this.discoveries?.close();
      this.discoveries=undefined;
    }
  }
  private async run(status:'reading'|'waiting',work:(signal:AbortSignal)=>Promise<void>,outgoing=''){
    if(this.busy)return;
    this.outgoing=outgoing;
    const controller=this.pending=new AbortController();
    this.status=status;
    this.render();
    try{await work(controller.signal);}
    catch(error){
      if(controller.signal.aborted)return;
      this.failed(error);
    }finally{
      if(this.pending===controller){
        this.pending=undefined;
        if(this.status===status)this.status=null;
        this.render();
      }
    }
  }
  private async facts(signal:AbortSignal,question:string,omit?:string,onDevice=true){
    const {identity,evidence}=this.context;
    const facts=await askFacts(identity,evidence,this.services.read,{signal,budget:this.services.budget});
    const answer=askAnswer(facts,question,omit,onDevice);
    if(this.turns.length && scopeKey(this.turns[0].answer)!==scopeKey(answer))throw Error('scope');
    return answer;
  }
  private publish(turn:Turn,draft:string){
    returns.delete(this.context.evidence);
    if(turn.reply&&wasDeclined(this.turns,turn.reply.remember))turn.reply={...turn.reply,remember:null};
    this.turns=[...this.turns,turn].slice(-12);
    if(this.draft===draft)this.draft='';
    this.outgoing='';
    this.shareBudget=false;
    this.status='done';
  }
  ask(question=this.draft,omit?:string){
    if(!question.trim())return;
    this.review=null;
    this.sharingReview=undefined;
    if(!omit&&!understands(question,this.context.evidence)){
      if(this.busy)return;
      this.status='unanswered';
      this.render();
      return;
    }
    return this.run('reading',async signal=>{
      const answer=await this.facts(signal,question,omit);
      if(!signal.aborted)this.publish({question,answer},question);
    });
  }
  solve(question:string){
    if(this.busy)return;
    const puzzle=this.discoveries?.solve();
    if(!puzzle)return;
    const {identity,evidence}=this.context;
    return this.run('reading',async signal=>{
      const facts=await askFacts(identity,evidence,this.services.read,{signal});
      if(!signal.aborted)this.publish({question,answer:puzzleAnswer(facts,puzzle)},question);
    });
  }
  // The one send button. The ledger answers what it can; anything else becomes an AI request to review first.
  send(){
    const draft=this.draft;
    if(!draft.trim()||this.busy)return;
    if(!this.context.config||!this.canPreview)return this.ask();
    return understands(draft,this.context.evidence)?this.ask():this.preview();
  }
  explain(question:string){
    if(this.busy)return;
    this.edit(question);
    return this.preview();
  }
  follow(question:string){
    if(this.busy)return;
    this.edit(question);
    return this.send();
  }
  // The card showed the exact words, so approving it sends them and the question together, once.
  search(turn:Turn){
    const words=turn.reply?.search,{config,evidence}=this.context;
    // The card names only the search, so it may not add kinds of facts that the reviewed request did not have.
    const fields=both(this.fields,sharedFields(turn));
    if(!words||!config)return;
    if(turn.searched)return;
    return this.run('reading',async signal=>{
      const answer=await this.facts(signal,turn.question,undefined,false),{from,to}=answer.scope;
      if(signal.aborted)return;
      const change:PulseText={kind:'text',provider:config.provider,from,to,ask:{selection:answer.scope,periodKey:evidence.periodKey??'custom',question:turn.question,lookups:true,web:words,...fields,
        day:evidence.day,throughDay:evidence.throughDay,paymentId:evidence.paymentId,...earlierTurns(this.turns,config,fields)}};
      const review=checkedReview(await this.services.send({version:1,operation:'preview',change},signal),this.context,change,answer);
      if(signal.aborted)return;
      const spoken=checkedAnalysis(await this.sendSearch(turn,review,signal));
      if(signal.aborted)return;
      const shared={provider:change.provider,revision:config.revision,...fields};
      this.publish({question:turn.question,answer:await this.facts(signal,turn.question,undefined,false),...spoken,shared},'');
    });
  }
  // Only from here on can the provider charge. A search that was not sent can be tried again.
  private async sendSearch(turn:Turn,review:Review,signal:AbortSignal){
    turn.searched=true;
    this.status='waiting';
    this.render();
    try{return await this.confirmReview(review,signal);}
    catch(error){turn.searched=!notSent(error);throw error;}
  }
  // The card shows the exact sentence. Saving it is that person's decision, one sentence at a time.
  async keep(turn:Turn,yes:boolean){
    const text=turn.reply?.remember,prefs=this.prefs;
    // Saving changes the settings, and the server drops an answer when they change while it is on its way.
    if(!text||this.busy)return;
    if(kept(turn))return;
    if(!yes||!prefs){turn.memory=yes?'failed':'declined';this.render();return;}
    turn.memory='saving';
    this.render();
    turn.memory=await this.saveNote(text,prefs);
    this.render();
  }
  private async saveNote(text:string,prefs:PulsePreferenceSession){
    try{
      const pending=await prefs.review({remember:{value:{type:'note',text},origin:'approved',expiresAt:Math.floor(Date.now()/1000)+365*86400}});
      this.seen=preferenceVersion(await pending.approve());
      return 'saved';
    }catch{return 'failed';}
  }
  private stale(signal:AbortSignal,draft:string){
    return signal.aborted || this.draft!==draft || !this.canPreview;
  }
  preview(){
    const {config,evidence}=this.context;
    const draft=this.draft;
    if(!config||!this.canPreview)return;
    if(!draft.trim()||this.busy)return;
    this.sharingReview=undefined;
    return this.run('reading',async signal=>{
      const answer=await this.facts(signal,draft,undefined,false);
      if(this.stale(signal,draft))return;
      const {from,to}=answer.scope;
      const change:PulseText={kind:'text',provider:config.provider,from,to,ask:{
        selection:answer.scope,periodKey:evidence.periodKey??'custom',question:draft,lookups:true,...this.fields,
        day:evidence.day,throughDay:evidence.throughDay,paymentId:evidence.paymentId,
        ...budgetDisclosure(evidence,answer),...earlierTurns(this.turns,config,this.fields),
      }};
      const result=await this.services.send({version:1,operation:'preview',change},signal);
      if(this.stale(signal,draft))return;
      this.review=checkedReview(result,this.context,change,answer);
      this.status=null;
    });
  }
  private confirmReview({proof,change}:Review,signal:AbortSignal){
    if(proof.expiresAt*1000<=Date.now())throw Error('scope');
    return this.services.send({version:1,operation:'confirm',change,proof,consent:true},signal);
  }
  confirm(){
    const review=this.review;
    if(!review || this.busy)return;
    this.review=null;
    this.draft='';
    this.shareBudget=false;
    const {change,answer}=review;
    const {question,merchantSummary,transactionDetails}=change.ask!;
    const shared={provider:change.provider,revision:this.context.config!.revision,merchantSummary,transactionDetails};
    return this.run('waiting',async signal=>{
      const reply=await this.confirmReview(review,signal);
      if(signal.aborted)return;
      const spoken=checkedAnalysis(reply);
      const fresh=await this.facts(signal,question,undefined,false);
      if(scopeKey(answer)!==scopeKey(fresh))throw Error('scope');
      if(!signal.aborted)this.publish({question,answer:fresh,...spoken,shared},'');
    },question);
  }
}
