import {fields,parseProof,type PulseEdit,type PulseForget,type PulseRequest} from './pulse-operations';
import {
  invalidPreference,preferenceChange,pulseSettings,type PulseMemoryInput,type PulsePreference,type PulseSettings,type PulseSharing,type PulseTopic,
} from './pulse-preferences';

type Action=PulsePreference|{itemId:string}|{clearAll:true};
type Scope=Pick<PulseSettings,'userId'|'ledgerId'|'revision'|'forgetGeneration'>;
type Provider=Pick<PulseSharing,'provider'|'configurationRevision'>;
type Interest={topic:PulseTopic;expiresAt:number};

function sameScope(a:Scope,b:Scope){
  return a.userId===b.userId && a.ledgerId===b.ledgerId;
}
function confirmed(current:PulseSettings,saved:PulseSettings,change:PulseEdit|PulseForget){
  if(saved.revision<=current.revision) return false;
  if(change.kind==='forget'){
    if(saved.forgetGeneration<=current.forgetGeneration) return false;
    return 'clearAll' in change?saved.memory.length===0:!saved.memory.some(item=>item.itemId===change.itemId);
  }
  return savedEdit(current,saved,change);
}
function savedEdit(current:PulseSettings,saved:PulseSettings,change:PulseEdit){
  if('defaultScreen' in change) return saved.defaultScreen===change.defaultScreen;
  if('learningPaused' in change) return saved.learningPaused===change.learningPaused;
  if('remindersDisabled' in change) return saved.remindersDisabled===change.remindersDisabled;
  if('sharing' in change) return saved.sharing.some(item=>JSON.stringify(item)===JSON.stringify(change.sharing));
  if('remember' in change) return savedMemory(current,saved,change.remember);
  return saved.memory.some(item=>item.itemId===change.useItem && item.lastUsedAt!==null);
}
function savedMemory(current:PulseSettings,saved:PulseSettings,input:PulseMemoryInput){
  return saved.memory.some(item=>{
    const match=input.itemId?item.itemId===input.itemId:!current.memory.some(entry=>entry.itemId===item.itemId);
    return match && item.origin===input.origin && item.expiresAt===input.expiresAt &&
      JSON.stringify(item.value)===JSON.stringify(input.value);
  });
}
function response(body:unknown,operation:string){
  const data=fields(body,operation==='preview'?['version','operation','userId','ledgerId','disclosure','proof']:['version','operation','settings']);
  if(data.version!==1 || data.operation!==operation) invalidPreference();
  return data;
}

// One instance per authorized session. No offline write queue or persisted derived prompts.
export class PulsePreferenceSession{
  private sequence=0;
  private closed=false;
  private scope?:Scope;
  private current?:PulseSettings;
  private temporary?:Interest;
  constructor(private readonly send:(request:PulseRequest)=>Promise<unknown>){}

  close(){
    this.closed=true;
    this.scope=undefined;
    this.sequence++;
    this.invalidate();
  }
  private invalidate(){
    this.current=undefined;
    this.temporary=undefined;
  }
  private async request(body:PulseRequest){
    if(this.closed) invalidPreference();
    const ticket=++this.sequence;
    try {
      const result=await this.send(body);
      if(ticket!==this.sequence) invalidPreference();
      return response(result,body.operation);
    } catch(error){
      if(ticket===this.sequence) this.invalidate();
      throw error;
    }
  }
  private validate(value:unknown){
    if(this.closed) invalidPreference();
    const next=pulseSettings(value);
    if(!this.scope) return next;
    if(!sameScope(this.scope,next)){
      this.close();
      invalidPreference();
    }
    if(next.revision<this.scope.revision || next.forgetGeneration<this.scope.forgetGeneration){
      this.invalidate();
      invalidPreference();
    }
    return next;
  }
  private accept(next:PulseSettings){
    const {userId,ledgerId,revision,forgetGeneration}=next;
    if(next.learningPaused || forgetGeneration!==this.scope?.forgetGeneration) this.temporary=undefined;
    // Keep only the version bounds and identity when a transport failure clears private state.
    this.scope={userId,ledgerId,revision,forgetGeneration};
    this.current=next;
    return pulseSettings(next);
  }
  async read(){
    const result=await this.request({version:1,operation:'read'});
    return this.accept(this.validate(result.settings));
  }

  private async approve(current:PulseSettings,request:Extract<PulseRequest,{operation:'edit'|'forget'}>){
    if(this.current!==current) invalidPreference();
    const reply=await this.request(request);
    const saved=this.validate(reply.settings);
    if(!confirmed(current,saved,request.change)){
      this.invalidate();
      invalidPreference();
    }
    return this.accept(saved);
  }

  async review(action:Action){
    const current=this.current??invalidPreference();
    const kind='itemId' in action || 'clearAll' in action?'forget':'edit';
    const change=preferenceChange({...action,kind,expectedRevision:current.revision,expectedGeneration:current.forgetGeneration});
    const result=await this.request({version:1,operation:'preview',change});
    if(result.userId!==current.userId || result.ledgerId!==current.ledgerId){
      this.close();
      invalidPreference();
    }
    const disclosure=preferenceChange(result.disclosure);
    if(JSON.stringify(disclosure)!==JSON.stringify(change)) invalidPreference();
    const proof=parseProof(result.proof);
    const approval={version:1,proof,consent:true} as const;
    const request:PulseRequest=change.kind==='edit'?{...approval,operation:'edit',change}:{...approval,operation:'forget',change};
    return {disclosure,approve:()=>this.approve(current,request)};
  }

  noteInterest(topic:PulseTopic){
    if(this.current?.learningPaused===false) this.temporary={topic,expiresAt:Date.now()+86400000};
  }
  interest(){
    if(this.temporary && this.temporary.expiresAt<=Date.now()) this.temporary=undefined;
    return this.temporary?.topic??null;
  }

  // A preview candidate is never a grant to send. Re-read instead of using a cached prompt.
  async forPreview(itemId:string,provider:Provider){
    const profile=await this.read();
    const approved=profile.sharing.some(choice=>choice.provider===provider.provider &&
      choice.configurationRevision===provider.configurationRevision);
    if(!approved) return null;
    const item=profile.memory.find(entry=>entry.itemId===itemId);
    return item && item.expiresAt*1000>Date.now()?item.value:null;
  }
}
