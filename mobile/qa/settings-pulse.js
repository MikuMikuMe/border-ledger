// In-memory service for the isolated QA application. Never registered in the shipping bundle.
import {preferenceChange} from '../../shared/pulse-preferences.ts';

export function createReportingProbe(){
  const initial={reportingTimezone:'America/Toronto',weekStart:1,preferredCurrency:'CAD',revision:7,updatedAt:null};
  let current=initial,editable=false;
  return {
    reset(comparison){current=initial;editable=comparison;},
    readReporting:async()=>({...current}),
    async startUpdateReporting({operationId,expectedRevision,value}){
      if(!editable)throw Error('Unsupported probe operation');
      if(expectedRevision!==current.revision)throw Error('Conflict');
      const updatedAt=new Date().toISOString();
      current={...value,revision:current.revision+1,updatedAt};
      return {operationId,kind:'reporting_preferences',status:'completed',updatedAt,resultId:null};
    },
  };
}

function remember(settings,input,now){
  const item=settings.memory.find(row=>row.itemId===input.itemId);
  if(item)Object.assign(item,input,{revision:item.revision+1,lastUsedAt:null});
  else if(input.itemId)throw Error('Missing item');
  else settings.memory.push({...input,itemId:'item-'+settings.revision,revision:1,createdAt:now,lastUsedAt:null});
}

function applyPreference(settings,{kind,expectedRevision,expectedGeneration,...change}){
  Object.assign(settings,change);
}

function edit(settings,change,now){
  if(change.sharing)settings.sharing=[change.sharing];
  else if(change.remember)remember(settings,change.remember,now);
  else if(change.useItem)settings.memory.find(row=>row.itemId===change.useItem).lastUsedAt=now;
  else applyPreference(settings,change);
}
function checkedChange(settings,request,revision){
  const change=preferenceChange(request.change);
  if(change.expectedRevision!==settings.revision||change.expectedGeneration!==settings.forgetGeneration)throw Error('Conflict');
  if(change.sharing&&change.sharing.configurationRevision!==revision)throw Error('Configuration changed');
  return change;
}
function apply(settings,request,change,{pending,now}){
  if(!request.consent||request.operation!==change.kind)throw Error('Review needed');
  if(JSON.stringify([change,request.proof])!==pending)throw Error('Review changed');
  if(change.kind==='forget'){
    settings.memory=settings.memory.filter(item=>!change.clearAll&&item.itemId!==change.itemId);
    settings.forgetGeneration++;
  }else edit(settings,change,now);
  settings.revision++;
}
function initialSettings(userId,ledgerId,now){
  return {userId,ledgerId,revision:1,forgetGeneration:0,defaultScreen:'chart',learningPaused:true,
    remindersDisabled:true,sharing:[],memory:[{itemId:'weekly',value:{type:'summary',frequency:'weekly'},
      origin:'explicit',createdAt:now-7200,lastUsedAt:now-3600,expiresAt:now+86400,revision:1}]};
}
export function createSettingsProbe(userId,ledgerId,revision='synthetic-revision',clock=Date.now){
  const now=Math.floor(clock()/1000);
  let pending;
  const settings=initialSettings(userId,ledgerId,now);
  return async body=>{
    const request=JSON.parse(body);
    const {version,operation}=request;
    if(operation==='read')return JSON.stringify({version,operation,settings});
    const change=checkedChange(settings,request,revision);
    if(operation==='preview'){
      const proof={previewHash:'a'.repeat(64),nonce:String(settings.revision).padStart(36,'0'),expiresAt:now+3600};
      pending=JSON.stringify([change,proof]);
      return JSON.stringify({version,operation,userId,ledgerId,disclosure:change,proof});
    }
    apply(settings,request,change,{pending,now:Math.floor(clock()/1000)});
    pending=undefined;
    return JSON.stringify({version,operation,settings});
  };
}

let probe;
export let discoverySaved=false;
export function resetSettingsPulse(owner={userId:'ux-user',ledgerId:'ux-ledger'}){
  discoverySaved=false;
  probe=createSettingsProbe(owner.userId,owner.ledgerId);
}
export async function settingsPulse(body){
  const reply=await probe(body);
  const {settings}=JSON.parse(reply);
  if(settings)discoverySaved=settings.memory.some(item=>item.value.watch);
  return reply;
}
