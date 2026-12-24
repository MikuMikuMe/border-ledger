import type {PulsePreferenceSession} from './pulse-preference-session';
import {pulseProvider,type PulseMemory,type PulseSettings,type PulseSharing,type PulseValue} from './pulse-preferences';

export type SettingsIdentity=Pick<PulseSettings,'userId'|'ledgerId'>;
type Review=Awaited<ReturnType<PulsePreferenceSession['review']>>;
type Change=Parameters<PulsePreferenceSession['review']>[0];
type Configuration={provider:PulseSharing['provider'];revision:string;model:string};
export type EditorState={
  profile?:PulseSettings;
  configurations?:Configuration[];
  phase:'loading'|'ready'|'preview'|'saving'|'saved'|'failed'|'unavailable';
  review?:Review;
};
export const defaultScreens=['chart','quick_look'] as const;
export const providerNames={openai:'OpenAI',anthropic:'Anthropic',deepseek:'DeepSeek',azure:'Microsoft'};

function needsConfirmation(change:Change){
  // Switching AI on says once what that means. Switching it off works at once.
  if('sharing' in change)return change.sharing.transactionDetails;
  return 'itemId' in change||'clearAll' in change;
}
function configuration(input:Configuration){
  const {revision,model}=input;
  if(typeof revision!=='string'||!/^[a-zA-Z0-9_-]{1,64}$/.test(revision))throw Error();
  if(typeof model!=='string'||!/^[\w.\-:/]{1,160}$/.test(model))throw Error();
  return {provider:pulseProvider(input.provider),revision,model};
}
/** The one consent for a company, on or off as a whole. */
export function consentChange({provider,revision}:Configuration,on:boolean){
  return {sharing:{provider,configurationRevision:revision,merchantSummary:on,transactionDetails:on}};
}
export function alternatives(value:PulseValue):PulseValue[]{
  if(value.type==='discoveries')return (['question','fact','fewer','off'] as const).map(mode=>({type:value.type,mode}));
  if(value.type==='summary')return [{type:'summary',frequency:'weekly'},{type:'summary',frequency:'monthly'}];
  if(value.type==='note')return [value];
  if(value.type==='question'){
    const questions=['leader','payment_count','coincidence'] as const;
    return questions.flatMap(question=>(['week','month'] as const).map(period=>({type:'question',question,period})));
  }
  return (['groceries','restaurants','cafes','travel'] as const).map(topic=>({type:value.type,topic}));
}

export class SettingsEditor {
  private state:EditorState={phase:'loading'};
  private generation=0;
  private session?:PulsePreferenceSession;
  private update=()=>{};
  constructor(private readonly identity:SettingsIdentity,private readonly create:()=>PulsePreferenceSession,
    private readonly providers:()=>Promise<{configurations:Configuration[]}>){}

  snapshot=()=>this.state;
  subscribe=(update:()=>void)=>{
    this.update=update;
    this.session=this.create();
    void this.reload();
    return ()=>{
      this.generation++;
      this.session?.close();
      this.session=undefined;
      this.state={phase:'loading'};
    };
  };
  private publish(next:EditorState,generation=this.generation){
    if(generation!==this.generation)return;
    this.state=next;
    this.update();
  }
  private async readConfigurations(generation:number){
    const configurations=await this.providers().then(result=>result.configurations.map(configuration)).catch(()=>undefined);
    if(this.state.profile)this.publish({...this.state,configurations},generation);
  }
  reload=async()=>{
    const session=this.session;
    if(!session)return;
    const generation=++this.generation;
    this.publish({phase:'loading'});
    try{
      const profile=await session.read();
      if(generation!==this.generation)return;
      if(profile.userId!==this.identity.userId||profile.ledgerId!==this.identity.ledgerId){
        session.close();
        throw Error();
      }
      this.publish({phase:'ready',profile});
      await this.readConfigurations(generation);
    }catch{
      this.publish({phase:'unavailable'},generation);
    }
  };
  private async save(job:()=>Promise<PulseSettings>){
    const generation=this.generation;
    this.publish({...this.state,phase:'saving',review:undefined});
    try{
      const profile=await job();
      this.publish({...this.state,phase:'saved',profile},generation);
    }catch{
      this.publish({phase:'failed'},generation);
    }
  }
  change=async(change:Change)=>{
    const session=this.session;
    const generation=this.generation;
    if(!session||!this.state.profile)return;
    if(this.busy||this.state.review)return;
    if(!needsConfirmation(change)){
      return this.save(async()=>(await session.review(change)).approve());
    }
    this.publish({...this.state,phase:'preview'});
    try{
      const review=await session.review(change);
      this.publish({...this.state,phase:'ready',review},generation);
    }catch{
      this.publish({phase:'failed'},generation);
    }
  };
  get busy(){return this.state.phase==='saving'||this.state.phase==='preview';}
  cancel=()=>this.publish({...this.state,review:undefined});
  confirm=()=>{
    const review=this.state.review;
    if(review)return this.save(review.approve);
  };
  edit(item:PulseMemory,value:PulseValue){
    const {itemId,expiresAt}=item;
    return this.change({remember:{itemId,origin:'explicit',value,expiresAt}});
  }
}
