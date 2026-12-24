import {getSymbol,resolveIcon,type IconCategory} from './category-symbols';
import {isPreview,matches,parseProof,type PulseRequest,type PulseBridgeResponse,type PulseToolError,type PulseProof} from './pulse-operations';
import type {CustomIcon,PulseToolDisclosure,PulseToolResult} from './pulse-tools';
import type {IconEditorProps} from './icon-chooser';
import {validAlpha} from './icon-png';
import type {AiConsentStore} from './ai-consent';
import {mayUseAi,mayUseAiForProviderGate,type AiProviderGate} from './ai-consent-ui';

type Tool='image_generation'|'icon_suggestion';
type Change={kind:'tool';provider:'openai';tool:Tool;concept:string;target:{categoryId:string;revision:number}};
type Review={change:Change;proof:PulseProof;disclosure:PulseToolDisclosure};
type Services=Pick<IconEditorProps,'category'|'parent'|'save'>&{
  send(body:PulseRequest,signal:AbortSignal):Promise<PulseBridgeResponse>;
  close():void;setChoice(key:string|null):void;notify():void;
  consent?:AiProviderGate&{store:AiConsentStore};
};
type Stage='idle'|'concept'|'previewing'|'review'|'waiting'|'result'|'saving'|'error'|'delete';

export function assetRequest({categoryId,icon}:IconCategory){
  if(!categoryId||icon?.choice!=='custom')return;
  if(icon.assetId)return {categoryId,revision:icon.revision,readAsset:icon.assetId};
}
function sameTarget(plan:PulseToolDisclosure,change:Change){
  if(plan.tool!==change.tool||plan.provider!==change.provider)return false;
  if(plan.concept!==change.concept||plan.target?.categoryId!==change.target.categoryId)return false;
  return plan.target.revision===change.target.revision;
}
function checkDestination(plan:PulseToolDisclosure){
  if(!plan.prompt||!plan.configurationRevision)throw Error();
  if(!matches(plan,{endpoint:'https://api.openai.com/v1/responses',model:'gpt-6-luna',mayCharge:true,maxToolCalls:1}))throw Error();
}
function checkedReview(response:PulseBridgeResponse,change:Change):Review{
  if(!isPreview(response))throw Error();
  const {disclosure:plan,proof}=response;
  if(plan.kind!=='tool'||!sameTarget(plan,change))throw Error();
  if(plan.options.type!==change.tool)throw Error();
  checkDestination(plan);
  return {change,proof:parseProof(proof),disclosure:plan};
}

function checkedSuggestion({key,reason}:Extract<PulseToolResult,{tool:'icon_suggestion'}>){
  if(!getSymbol(key)||typeof reason!=='string')throw Error();
  if(!reason.trim()||reason.length>120)throw Error();
  return {suggestion:{key,reason}};
}
function approved(approval:CustomIcon['approval']|undefined,proof:PulseProof):approval is CustomIcon['approval']{
  return !!approval && matches(approval,{previewHash:proof.previewHash,expiresAt:proof.expiresAt});
}
function checkedImage(value:PulseToolResult,proof:PulseProof){
  if(value.tool!=='image_generation'||value.format!=='alpha48')throw Error();
  const {draft,approval}=value;
  if(!validAlpha(draft))throw Error();
  if(!approved(approval,proof))throw Error();
  return {custom:{draft,approval}};
}
function checkedResult(value:PulseToolResult,{change,disclosure,proof}:Review){
  if(value.tool!==change.tool||value.accountAccess!=='verified')throw Error();
  if(value.configurationRevision!==disclosure.configurationRevision||value.model!==disclosure.model)throw Error();
  return value.tool==='icon_suggestion'?checkedSuggestion(value):checkedImage(value,proof);
}

function failure(error:unknown,charged:boolean):PulseToolError{
  const body=(error as {details?:PulseToolError})?.details;
  if(body?.code)return {...body,mayHaveBeenCharged:charged?(body.mayHaveBeenCharged??charged):false};
  return {code:charged?'unknown_completion':'unavailable',source:'local',mayHaveBeenCharged:charged};
}
function unavailable():PulseToolError{
  return {code:'unavailable',mayHaveBeenCharged:false,source:'local'};
}

export class IconGeneration {
  stage:Stage='idle';
  concept='';
  tool:Tool='image_generation';
  review?:Review;
  error?:PulseToolError;
  custom?:CustomIcon;
  suggestion?:{key:string;reason:string};
  checked=false;
  private controller?:AbortController;
  private readonly services:Services;
  constructor(services:Services){this.services=services;}
  private show(stage:Stage){this.stage=stage;this.services.notify();}
  get active(){return this.stage!=='idle';}
  get saving(){return this.stage==='saving';}
  private get target(){
    const {category}=this.services;
    return {categoryId:category.categoryId!,revision:category.icon?.revision??0};
  }
  start(tool:Tool){
    this.tool=tool;
    this.concept=resolveIcon(this.services.category,this.services.parent).symbol?.label??'';
    this.retry();
  }
  edit(value:string){this.concept=value;this.services.notify();}
  toggle(){this.checked=!this.checked;this.services.notify();}
  remove(){this.show('delete');}
  dispose(){this.controller?.abort();this.controller=undefined;}
  private clear(){
    this.dispose();this.review=undefined;this.error=undefined;
    this.checked=false;this.custom=undefined;this.suggestion=undefined;
  }
  keep(){this.clear();this.show('idle');}
  retry(){this.clear();this.show('concept');}
  stop(){
    const charged=this.stage==='waiting';
    this.clear();
    if(!charged)return this.show('concept');
    this.error={code:'stopped',mayHaveBeenCharged:true,source:'local'};
    this.show('error');
  }
  private deadline(controller:AbortController,charged:boolean){
    return setTimeout(()=>{if(this.controller===controller)this.stop();},charged?100000:20000);
  }
  private async request(body:PulseRequest,publish:(response:PulseBridgeResponse)=>void){
    const controller=new AbortController();
    const charged=body.operation==='confirm';
    this.controller=controller;
    this.show(charged?'waiting':'previewing');
    const deadline=this.deadline(controller,charged);
    try{
      const reply=await this.services.send(body,controller.signal);
      if(this.controller!==controller)return;
      if('error' in reply)throw {details:reply.error};
      publish(reply);
    }catch(error){
      if(this.controller!==controller)return;
      this.error=failure(error,charged);
      this.show('error');
    }finally{
      clearTimeout(deadline);
      if(this.controller===controller)this.controller=undefined;
    }
  }
  async preview(){
    if(this.stage!=='concept'||!this.concept.trim())return;
    if(this.services.consent&&!await this.askBeforePreview())return;
    if(this.stage!=='concept')return;
    const change:Change={kind:'tool',provider:'openai',tool:this.tool,concept:this.concept.trim(),target:this.target};
    await this.request({version:1,operation:'preview',change},reply=>{
      this.review=checkedReview(reply,change);this.show('review');
    });
  }
  // The server refuses the preview until the yes is saved, so ask first.
  // Declining stays on the concept screen with nothing sent.
  private async askBeforePreview(){
    const consent=this.services.consent!;
    try{
      return await mayUseAiForProviderGate(consent.store,consent,'openai');
    }catch{
      if(this.stage==='concept'){
        this.error=unavailable();
        this.show('error');
      }
      return false;
    }
  }
  private confirming=false;
  private confirmable(){
    const review=this.review;
    if(this.stage!=='review')return undefined;
    if(!review)return undefined;
    if(this.confirming)return undefined;
    return review;
  }
  async confirm(){
    const review=this.confirmable();
    if(!review)return;
    if(review.proof.expiresAt*1000<=Date.now())return this.retry();
    this.confirming=true;
    try{
      if(this.services.consent&&!await this.allowed(review))return;
      await this.request({version:1,operation:'confirm',change:review.change,proof:review.proof,consent:true},reply=>{
        if(reply.operation!=='confirm'||!('result' in reply))throw Error();
        Object.assign(this,checkedResult(reply.result,review));
        this.show('result');
      });
    }finally{this.confirming=false;}
  }
  private stillReviewing(review:Review){
    if(this.stage!=='review')return false;
    return this.review===review;
  }
  private async allowed(review:Review){
    const consent=this.services.consent;
    if(!consent)return true;
    try{
      const ok=await mayUseAi(consent.store,{provider:review.disclosure.provider,revision:review.disclosure.configurationRevision,prompt:consent.prompt,labels:consent.labels});
      if(!ok)return false;
      return this.stillReviewing(review);
    }catch{
      if(this.stillReviewing(review)){
        this.error=unavailable();
        this.show('error');
      }
      return false;
    }
  }
  async use(){
    if(this.stage==='delete'){this.services.setChoice(null);return this.keep();}
    if(this.stage!=='result')return;
    if(this.suggestion){this.services.setChoice(this.suggestion.key);return this.keep();}
    if(!this.checked||!this.custom)return;
    const {category,parent,save,close}=this.services;
    const key=resolveIcon(category,parent).symbol?.key??null;
    this.show('saving');
    try{await save({...this.target,key,custom:this.custom});close();}
    catch{this.error={code:'preview_changed',mayHaveBeenCharged:true,source:'local'};this.show('error');}
  }
}
