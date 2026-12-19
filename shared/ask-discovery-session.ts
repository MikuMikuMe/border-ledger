import {discoveryResult,type DiscoveryResult,type DiscoveryScope} from './ask-discovery';
import type {AskServices} from './ask-thread';
import type {PulsePreferenceSession} from './pulse-preference-session';
import type {DiscoveryMode,PulseMemory,PulseSettings} from './pulse-preferences';

type Change=Parameters<PulsePreferenceSession['review']>[0];
type Status='saving'|'failed'|'saved'|'forgotten'|'off'|'dismissed';
const now=()=>Math.floor(Date.now()/1000);
let dismissed:Record<string,number>|undefined;
const storageKey='pulse.dismissed';
type Tab={sessionStorage?:{setItem(key:string,value:string):void;getItem(key:string):string|null;removeItem(key:string):void}};

function readDismissals():Record<string,number>{
  try{
    const raw=(globalThis as Tab).sessionStorage?.getItem(storageKey);
    const value=raw&&JSON.parse(raw);
    if(!value||Array.isArray(value))return {};
    if(typeof value==='object')return value;
  }catch{/* Ignore inaccessible or damaged tab storage. */}
  return {};
}
function storeDismissals(entries:Record<string,number>){
  try{
    const tab=(globalThis as Tab).sessionStorage;
    if(Object.keys(entries).length)tab?.setItem(storageKey,JSON.stringify(entries));
    else tab?.removeItem(storageKey);
  }catch{/* Android and private tabs can keep dismissals in memory. */}
}
function activeDismissals(){
  const entries=dismissed??=readDismissals();
  const time=now();
  const expired=Object.keys(entries).filter(key=>{
    const until=entries[key];
    return !/^[0-9a-f]{16}$/.test(key)||!Number.isSafeInteger(until)||until<=time||until>time+86400;
  });
  for(const key of expired)delete entries[key];
  if(expired.length)storeDismissals(entries);
  return entries;
}
function suppress(key:string,until:number){
  const entries=activeDismissals();
  if(until)entries[key]=until;
  else delete entries[key];
  storeDismissals(entries);
}
function hidden(key:string){
  return Object.hasOwn(activeDismissals(),key);
}
function changed(item:PulseMemory,result:DiscoveryResult){
  if(item.value.type!=='question'||!item.value.watch)return false;
  const {watch}=item.value;
  return watch.slice(16,32)!==result.revision&&!watch.endsWith(result.outcome);
}
function activeWatch(item:PulseMemory){
  return item.value.type==='question'&&Boolean(item.value.watch)&&item.expiresAt>now();
}

export class AskDiscoveries {
  status?:Status;
  result?:DiscoveryResult;
  revealed=false;
  updated=false;
  private active=true;
  private timer?:ReturnType<typeof setTimeout>;

  constructor(private scope:DiscoveryScope,private profile:PulseSettings,private prefs:PulsePreferenceSession,
    private read:AskServices['read'],private render:()=>void,private signal:AbortSignal){}

  private get setting(){
    return this.profile.memory.find(item=>item.value.type==='discoveries'&&item.expiresAt>now());
  }
  get mode(){
    const value=this.setting?.value;
    return value?.type==='discoveries'?value.mode:'off';
  }
  get saved(){
    return this.profile.memory.find(item=>activeWatch(item)&&item.value.type==='question'&&item.value.watch?.startsWith(this.scope.key));
  }
  get expiresAt(){return this.scope.expiresAt;}
  private get current(){return this.active&&!this.signal.aborted&&this.expiresAt>now();}
  get busy(){return this.status==='saving';}

  private hide(){
    this.result=undefined;
    this.revealed=this.updated=false;
  }
  close(){
    clearTimeout(this.timer);
    this.active=false;
    this.hide();
  }
  dismiss(){
    if(this.busy)return;
    suppress(this.scope.key,Math.min(this.expiresAt,now()+86400));
    this.status='dismissed';
    this.hide();
    this.render();
  }
  reveal(){
    if(!this.current)return;
    this.revealed=!this.revealed;
    this.render();
  }

  private expire(){
    const deadline=Math.min(this.expiresAt,this.setting?.expiresAt??Infinity,this.saved?.expiresAt??Infinity)*1000;
    clearTimeout(this.timer);
    this.timer=setTimeout(()=>{
      if(Date.now()<deadline)return this.expire();
      this.hide();
      this.status=undefined;
      this.render();
    },Math.min(2_000_000_000,Math.max(0,deadline-Date.now())));
  }
  private async write(change:Change){
    const pending=await this.prefs.review(change);
    if(!this.current)throw Error('closed');
    this.profile=await pending.approve();
    if(!this.current)throw Error('closed');
  }

  private async showUpdate(item:PulseMemory,result:DiscoveryResult){
    if(!changed(item,result))return;
    await this.write({useItem:item.itemId});
    if(!this.saved?.lastUsedAt||this.mode==='off')return;
    this.result=result;
    this.updated=this.revealed=true;
  }

  private eligible(){
    if(!this.current||this.mode==='off')return false;
    if(hidden(this.scope.key))return false;
    if(this.saved)return this.saved.lastUsedAt===null;
    return this.mode!=='fewer'&&!this.profile.memory.some(activeWatch);
  }
  private async load(){
    this.hide();
    this.expire();
    if(!this.eligible())return;
    const chart=await this.read(this.scope.selection,this.signal);
    const result=discoveryResult(this.scope,chart);
    if(!result||!this.eligible())return;
    if(this.saved)return this.showUpdate(this.saved,result);
    if(!result.purchase)return;
    this.result=result;
    this.revealed=this.mode==='fact';
  }
  async open(){
    try{await this.load();}
    catch{this.hide();}
    if(this.current)this.render();
  }
  private async change(action:Change,status:Status,reload=false){
    if(!this.current||this.busy)return;
    this.status='saving';
    this.render();
    try{
      await this.write(action);
      if(reload)await this.load();
      else this.hide();
      this.status=status;
    }catch{
      this.hide();
      this.status='failed';
    }
    if(this.current)this.render();
  }
  choose(mode:DiscoveryMode|'off'){
    const itemId=this.setting?.itemId;
    if(mode===this.mode)return;
    if(mode==='off')return itemId?this.change({itemId},'off'):undefined;
    if(hidden(this.scope.key))suppress(this.scope.key,0);
    const remember={value:{type:'discoveries',mode},origin:'explicit',expiresAt:now()+90*86400,itemId} as const;
    return this.change({remember},'saved',true);
  }
  save(){
    if(!this.revealed||!this.result)return;
    if(this.saved)return;
    const value={type:'question',question:'leader',period:this.scope.period,watch:this.result.watch} as const;
    return this.change({remember:{value,origin:'explicit',expiresAt:this.expiresAt}},'saved');
  }
  forget(){
    const item=this.saved;
    if(!item||this.busy)return;
    this.dismiss();
    return this.change({itemId:item.itemId},'forgotten');
  }
}
