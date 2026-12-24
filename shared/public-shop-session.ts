import {isPreview,matches,parseProof,type PulseBridgeResponse,type PulseRequest} from './pulse-operations';
import {invalidPreference} from './pulse-preferences';
import {publicEvidence,publicName,publicPrompt,purposes,regions,validUntil,type PublicEvidence,type PublicQuery,type Topic} from './public-shop';
import {toolMessages,type PulseToolDisclosure} from './pulse-tools';
import type {AiConsentStore} from './ai-consent';
import {mayUseAi,type AiConsentQuestion} from './ai-consent-ui';

type Send=(body:PulseRequest,signal:AbortSignal)=>Promise<PulseBridgeResponse>;
type Owner={userId:string;ledgerId:string};
type Change=PublicQuery & {kind:'tool';provider:'openai';tool:'web_search'};
type Review=ReturnType<typeof verifyPreview>;
type Status='waiting'|'changed'|'unverified'|keyof typeof toolMessages;
type Input={name:string;region:string;topic:Topic;offerConsent:boolean};
const model='gpt-6-luna';

function verifyOptions(plan:PulseToolDisclosure,change:Change){
  const expected={...change,model,endpoint:'https://api.openai.com/v1/responses',prompt:publicPrompt(change,plan.officialUrl),
    maxToolCalls:1,maxOutputTokens:1024,deadlineMs:30000,mayCharge:true,accountAccess:'unverified'};
  if(!matches(plan,expected)||!plan.configurationRevision)invalidPreference();
  if(!matches(plan.options,{type:'web_search',search_context_size:'low'}))invalidPreference();
}
function verifyPreview(reply:PulseBridgeResponse,change:Change,owner?:Owner){
  if(!isPreview(reply))invalidPreference();
  const {disclosure:plan,userId,ledgerId}=reply;
  if(!userId||!ledgerId)invalidPreference();
  if(owner&&!matches(reply,{userId:owner.userId,ledgerId:owner.ledgerId}))invalidPreference();
  if(plan.kind!=='tool')invalidPreference();
  verifyOptions(plan,change);
  const key=JSON.stringify([userId,ledgerId,plan.configurationRevision,plan.officialUrl,change]);
  return {plan,change,key,proof:parseProof(reply.proof)};
}
function finding(reply:PulseBridgeResponse,{plan,change}:Review){
  if(reply.operation!=='confirm'||!('result' in reply))invalidPreference();
  const result=reply.result;
  if(!matches(result,{tool:'web_search',accountAccess:'verified',model,configurationRevision:plan.configurationRevision}))invalidPreference();
  if(!('evidence' in result))invalidPreference();
  return checkedEvidence(result.evidence,plan,change);
}
function checkedEvidence(evidence:PublicEvidence,plan:PulseToolDisclosure,change:Change){
  const {topic,url,checkedAt,...data}=evidence;
  if(topic!==change.topic)invalidPreference();
  if(checkedAt>Date.now()+30000)invalidPreference();
  if(topic==='offers'&&url!==plan.officialUrl)invalidPreference();
  return publicEvidence(change,data,url,checkedAt);
}
function failure(error:unknown,sent:boolean):Status{
  const code=(error as {code?:string}|null)?.code;
  if(code==='invalid_result')return sent?'unverified':'unavailable';
  if(code&&Object.hasOwn(toolMessages,code))return code as keyof typeof toolMessages;
  if(code==='preview_changed')return 'changed';
  return sent?'unknown_completion':'unavailable';
}

function request(change:Change,review?:Review):PulseRequest{
  if(!review)return {version:1,operation:'preview',change};
  if(review.proof.expiresAt*1000<=Date.now())throw {code:'preview_changed'};
  return {version:1,operation:'confirm',change,proof:review.proof,consent:true};
}

export class PublicShopSession {
  input:Input={name:'',region:'',topic:'history',offerConsent:false};
  review?:Review;
  status?:Status;
  result?:PublicEvidence;
  private cache?:{key:string;evidence:PublicEvidence};
  private pending?:{controller:AbortController;paid:boolean};
  private timer?:ReturnType<typeof setTimeout>;
  private consent?:{store:AiConsentStore;prompt:AiConsentQuestion['prompt'];labels:AiConsentQuestion['labels']};
  constructor(private send:Send,private render:()=>void,private owner?:Owner,identityOnly=false){
    if(identityOnly)this.input.topic='identity';
  }
  setConsent(consent:NonNullable<PublicShopSession['consent']>){this.consent=consent;}
  get busy(){return Boolean(this.pending);}
  get ready(){
    const {name,region,topic,offerConsent}=this.input;
    if(topic==='offers'&&!offerConsent)return false;
    return publicName(name)&&regions.some(value=>value===region);
  }
  dispose(){
    this.pending?.controller.abort();
    this.pending=undefined;
    clearTimeout(this.timer);
    this.review=this.result=this.status=undefined;
  }
  private interrupt(){
    const interrupted=this.pending?.paid||this.status==='stopped';
    this.dispose();
    if(interrupted)this.status='stopped';
  }
  edit(update:Partial<Input>){
    this.interrupt();
    const offerConsent=update.offerConsent??false;
    if(!offerConsent&&this.input.offerConsent)this.cache=undefined;
    this.input={...this.input,...update,offerConsent};
    this.render();
  }
  stop(){
    this.interrupt();
    this.render();
  }
  private expireAt(time:number){
    const ttl=time-Date.now();
    if(ttl<=0)throw {code:'preview_changed'};
    this.timer=setTimeout(()=>{
      this.dispose();
      this.cache=undefined;
      this.status='changed';
      this.render();
    },ttl);
  }
  private display(key:string,evidence:PublicEvidence){
    this.expireAt(validUntil(evidence));
    this.cache={key,evidence};
    this.result=evidence;
  }
  private preview(reply:PulseBridgeResponse,change:Change){
    const review=verifyPreview(reply,change,this.owner);
    if(review.proof.expiresAt*1000<=Date.now())throw {code:'preview_changed'};
    const cached=this.cache;
    if(cached?.key===review.key&&validUntil(cached.evidence)>Date.now()){
      this.display(review.key,cached.evidence);
      return;
    }
    this.expireAt(review.proof.expiresAt*1000);
    this.review=review;
  }
  private change():Change{
    const {name,region,topic}=this.input;
    return {kind:'tool',provider:'openai',tool:'web_search',name,region,topic,purpose:purposes[topic],
      ...(topic==='offers'?{offerConsent:true}:{})};
  }
  private accept(reply:PulseBridgeResponse,change:Change,review?:Review){
    if(reply.version!==1)invalidPreference();
    if('error' in reply)throw reply.error;
    this.status=undefined;
    if(review)this.display(review.key,finding(reply,review));
    else this.preview(reply,change);
  }
  private async allowed(review:Review|undefined){
    if(!this.consent)return true;
    // Preview carries the real revision; without one there is nothing to save
    // a yes against, so ask after the preview instead of guessing.
    if(!review)return true;
    try{
      const ok=await mayUseAi(this.consent.store,{provider:review.plan.provider,revision:review.plan.configurationRevision,prompt:this.consent.prompt,labels:this.consent.labels});
      return ok&&this.review===review;
    }catch{
      if(this.review===review)this.status='unavailable';
      return false;
    }
  }
  private async granted(review:Review){
    if(!this.consent)return true;
    return this.allowed(review);
  }
  private canSubmit(){ return !this.busy&&this.ready; }
  private beginSubmit(review:Review|undefined){
    this.dispose();
    const change=review?.change??this.change();
    const controller=new AbortController();
    this.pending={controller,paid:Boolean(review)};
    this.status='waiting';
    this.render();
    return {change,controller};
  }
  private failSubmit(controller:AbortController,review:Review|undefined,error:unknown,sent:boolean){
    if(controller.signal.aborted)return;
    this.cache=undefined;
    this.status=failure(error,sent||Boolean(review));
  }
  private finishSubmit(controller:AbortController){
    if(this.pending?.controller===controller)this.pending=undefined;
    this.render();
  }
  // Undefined when no consent check applies, so submit() reaches beginSubmit()
  // in the same tick: session.stop() right after submit() must still see the
  // review before any yield. Otherwise the consent gate must answer yes.
  private pendingConsent(review:Review|undefined):Promise<boolean>|undefined{
    if(!this.consent)return undefined;
    if(!review)return undefined;
    return this.granted(review);
  }
  private async completeSubmit(controller:AbortController,change:Change,review:Review|undefined){
    try{
      const reply=await this.send(request(change,review),controller.signal);
      if(controller.signal.aborted)return;
      this.accept(reply,change,review);
    }catch(error){
      this.failSubmit(controller,review,error,Boolean(review));
    }
    this.finishSubmit(controller);
  }
  async submit(){
    if(!this.canSubmit())return;
    const review=this.review;
    // Gate first (sync when no consent is wired), then preview-or-confirm.
    const gate=this.pendingConsent(review);
    if(gate){
      if(!await gate)return;
    }
    const {change,controller}=this.beginSubmit(review);
    await this.completeSubmit(controller,change,review);
  }
}
