import {askAnswer,askFacts,ownsSelection,type AskAnswer,type AskIdentity,type AskReader} from './pulse-ask';
import type {EvidenceScope} from './pulse-navigation';
import {isPreview,matches,parseProof,type PulseBridgeResponse,type PulseProof,type PulseRequest,type PulseText} from './pulse-operations';
import type {PulseSettings,PulseSharing} from './pulse-preferences';
import {PulsePreferenceSession} from './pulse-preference-session';
import {discoveryScope} from './ask-discovery';
import {AskDiscoveries} from './ask-discovery-session';

type Provider={provider:PulseSharing['provider'];revision:string;model:string};
type Send=(body:PulseRequest,signal:AbortSignal)=>Promise<PulseBridgeResponse>;
export type AskContext={identity:AskIdentity;evidence:EvidenceScope;config?:Provider;detailsAllowed:boolean};
export type AskServices={read:AskReader;send:Send;budget?:import('./ask-budget').BudgetReader};
export type Turn={question:string;answer:AskAnswer;explanation?:string};
type Review={change:PulseText;proof:PulseProof;endpoint:string;model:string;prompt:string;answer:AskAnswer};
export type AskStatus='reading'|'waiting'|'stopped'|'scope'|'merchant'|'coverage'|'budget'|'failed'|'unknown'|'done';
const disabled={merchantSummary:false,transactionDetails:false};

export function askContext(identity:AskIdentity|null|undefined,evidence:EvidenceScope|undefined,config:Provider|undefined,detailsAllowed:boolean):AskContext|null{
  if(!identity || !evidence?.selection)return null;
  if(!ownsSelection(identity,evidence.selection))return null;
  return {identity,evidence,config:evidence.budgetMode?undefined:config,detailsAllowed};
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
  return reply.analysis;
}

function scopeKey(answer:AskAnswer){
  return JSON.stringify([answer.scope,answer.comparison?.previousScope]);
}

type ReturnPoint={draft:string;scope:string;turns:{question:string;omit?:string}[];index:number;paymentId:string};
// The route object lives only in the authorized shell. Recalculate instead of caching answers or approvals.
const returns=new WeakMap<EvidenceScope,ReturnPoint>();

export class AskThread {
  discoveries?:AskDiscoveries;
  returned?:Pick<ReturnPoint,'index'|'paymentId'>;
  draft='';
  turns:Turn[]=[];
  review:Review|null=null;
  saved=disabled;
  fields=disabled;
  status:AskStatus|null=null;
  private pending?:AbortController;
  private profile?:AbortController;
  constructor(readonly context:AskContext,private services:AskServices,private render:()=>void){}
  get busy(){return Boolean(this.pending);}
  remember(turn:Turn,paymentId:string){
    returns.set(this.context.evidence,{
      draft:this.draft,scope:scopeKey(turn.answer),index:this.turns.indexOf(turn),paymentId,
      turns:this.turns.map(({question,answer})=>({question,omit:answer.scenario??undefined})),
    });
  }
  private async restore(point:ReturnPoint){
    const {identity,evidence}=this.context;
    await this.run('reading',async signal=>{
      const facts=await askFacts(identity,evidence,this.services.read,{signal,budget:this.services.budget});
      if(signal.aborted)return;
      const turns=point.turns.map(({question,omit})=>({question,answer:askAnswer(facts,question,omit)}));
      if(scopeKey(turns[0].answer)!==point.scope)throw Error('scope');
      this.turns=turns;
      this.returned={index:point.index,paymentId:point.paymentId};
      if(!this.draft)this.draft=point.draft;
    });
  }
  private applySharing(profile:PulseSettings){
    const {config,detailsAllowed}=this.context;
    if(!config||this.busy)return;
    const saved=profile.sharing.find(item=>matches(item,{provider:config.provider,configurationRevision:config.revision}));
    if(!saved)return;
    this.saved=this.fields={merchantSummary:saved.merchantSummary,transactionDetails:saved.transactionDetails&&detailsAllowed};
    this.render();
  }
  private async loadProfile(signal:AbortSignal){
    const prefs=new PulsePreferenceSession(body=>this.services.send(body,signal));
    const profile=await prefs.read();
    if(signal.aborted||this.review)return;
    const {identity}=this.context;
    if(!matches(profile,{userId:identity.userId,ledgerId:identity.ledgerId}))return;
    this.applySharing(profile);
    const scope=discoveryScope(this.context);
    if(!scope)return;
    this.discoveries=new AskDiscoveries(scope,profile,prefs,this.services.read,this.render,signal);
    await this.discoveries.open();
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
  }
  edit(value:string){
    returns.delete(this.context.evidence);
    this.draft=value;
    this.review=null;
    this.render();
  }
  toggle(field:keyof typeof disabled){
    if(!this.saved[field]||this.busy)return;
    this.fields={...this.fields,[field]:!this.fields[field]};
    this.review=null;
    this.render();
  }
  stop(){
    const waiting=this.status==='waiting';
    this.pending?.abort();
    this.pending=undefined;
    this.status=waiting?'stopped':null;
    this.review=null;
    this.render();
  }
  private failed(error:unknown,status:'reading'|'waiting'){
    const reason=error instanceof Error?error.message:'';
    this.review=null;
    if(reason==='scope'){
      this.turns=[];
      this.discoveries?.close();
      this.discoveries=undefined;
    }
    const known=(['scope','budget','coverage','merchant'] as const).find(code=>code===reason);
    this.status=known??(status==='waiting'?'unknown':'failed');
  }
  private async run(status:'reading'|'waiting',work:(signal:AbortSignal)=>Promise<void>){
    if(this.busy)return;
    const controller=this.pending=new AbortController();
    this.status=status;
    this.render();
    try{await work(controller.signal);}
    catch(error){
      if(controller.signal.aborted)return;
      this.failed(error,status);
    }finally{
      if(this.pending===controller){
        this.pending=undefined;
        if(this.status===status)this.status=null;
        this.render();
      }
    }
  }
  private async facts(signal:AbortSignal,question:string,omit?:string){
    const {identity,evidence}=this.context;
    const facts=await askFacts(identity,evidence,this.services.read,{signal,budget:this.services.budget});
    const answer=askAnswer(facts,question,omit);
    if(this.turns.length && scopeKey(this.turns[0].answer)!==scopeKey(answer))throw Error('scope');
    return answer;
  }
  private publish(turn:Turn,draft:string){
    returns.delete(this.context.evidence);
    this.turns=[...this.turns,turn].slice(-12);
    if(this.draft===draft)this.draft='';
    this.status='done';
  }
  ask(question=this.draft,omit?:string){
    if(!question.trim())return;
    this.review=null;
    return this.run('reading',async signal=>{
      const answer=await this.facts(signal,question,omit);
      if(!signal.aborted)this.publish({question,answer},question);
    });
  }
  private stale(signal:AbortSignal,draft:string){
    return signal.aborted || this.draft!==draft;
  }
  preview(){
    const {config,evidence}=this.context;
    const draft=this.draft;
    if(evidence.budgetMode || !config)return;
    if(!draft.trim()||this.busy)return;
    return this.run('reading',async signal=>{
      const answer=await this.facts(signal,draft);
      if(this.stale(signal,draft))return;
      const {from,to}=answer.scope;
      const change:PulseText={kind:'text',provider:config.provider,from,to,ask:{
        selection:answer.scope,periodKey:evidence.periodKey??'custom',question:draft,...this.fields,
        day:evidence.day,paymentId:evidence.paymentId,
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
    const {change,answer}=review;
    const question=change.ask!.question;
    return this.run('waiting',async signal=>{
      const reply=await this.confirmReview(review,signal);
      if(signal.aborted)return;
      const explanation=checkedAnalysis(reply);
      const fresh=await this.facts(signal,question);
      if(scopeKey(answer)!==scopeKey(fresh))throw Error('scope');
      if(!signal.aborted)this.publish({question,answer:fresh,explanation},question);
    });
  }
}
