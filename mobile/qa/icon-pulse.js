import {encodeAlpha} from '../../shared/icon-png';

// The comparison host replaces both native modules. All artwork and approvals stay in memory.
function ring(){
  const alpha=new Uint8Array(48*48);
  for(let i=0;i<alpha.length;i++){
    const r=Math.hypot(i%48-23.5,Math.floor(i/48)-23.5);
    if(r>=14&&r<=18)alpha[i]=255;
  }
  return encodeAlpha(alpha);
}

function toolReply(change,proof){
  const common={tool:change.tool,model:'gpt-6-luna',configurationRevision:'qa',accountAccess:'verified'};
  if(change.tool==='icon_suggestion')return {...common,key:'house',reason:'A house represents a home.'};
  return {...common,format:'alpha48',draft:ring(),approval:{signature:'b'.repeat(64),previewHash:proof.previewHash,expiresAt:proof.expiresAt,settingsRevision:1}};
}

const imagePreview={
    options:{model:'gpt-image-2.5-flare',action:'generate',output_format:'png',size:'1024x1024',quality:'low',background:'transparent'},
    deadlineMs:90000,
    prefix:'Draw one centered monochrome outline icon with round joins and wide gaps on transparent background. No words, brands, gradients or shadows. Concept: ',
};
const defaultPreviewConfig={options:{},deadlineMs:30000,prefix:'Choose a catalog key for '};
const outputLimit=tool=>tool==='image_generation'?4096:1024;

function preview(change){
  const config=change.tool==='image_generation'?imagePreview:defaultPreviewConfig;
  const options={type:change.tool,...config.options};
  return {...change,model:'gpt-6-luna',endpoint:'https://api.openai.com/v1/responses',configurationRevision:'qa',
    options,mayCharge:true,maxToolCalls:1,maxOutputTokens:outputLimit(change.tool),deadlineMs:config.deadlineMs,accountAccess:'unverified',
    prompt:config.prefix+change.concept};
}

function iconChoice(input,draft){
  const icon={fallbackKey:input.key??'automatic',revision:input.revision+1};
  if(draft)return {...icon,choice:'custom',assetId:'qa-mask'};
  return {...icon,choice:input.key?'manual':'suggested',assetId:null};
}

export function iconProbe(data,base,settings){
  if(!data.id.startsWith('comparison-'))throw new Error('Comparison fixture required');
  const rent=data.categories.find(row=>row.name==='Rent');
  if(!rent)throw new Error('Missing Rent');
  rent.categoryId??='qa-rent';
  let pending;
  const chosenById=new Map();
  const decision=(change,{previewHash,nonce,expiresAt})=>JSON.stringify([change,previewHash,nonce,expiresAt]);
  function targetFor(categoryId){
    const row=data.categories.find(item=>item.categoryId===categoryId && [rent.categoryId,'qa-skin-care'].includes(categoryId));
    if(!row)throw new Error('Unknown category');
    return row;
  }
  function check(target){
    const row=targetFor(target.categoryId);
    if(target.revision!==(row.icon?.revision??0))throw new Error('Stale icon');
    return row;
  }
  function consume(request){
    if(request.operation!=='confirm'||request.consent!==true)throw new Error('Approval required');
    if(pending!==decision(request.change,request.proof))throw new Error('Stale approval');
    pending=undefined;
  }
  async function executePulse(body){
    const {operation,change,consent,proof}=JSON.parse(body);
    if(change?.kind!=='tool')return settings(body);
    check(change.target);
    if(operation==='preview'){
      const ticket={previewHash:'a'.repeat(64),expiresAt:Math.floor(Date.now()/1000)+300,nonce:'00000000-0000-4000-8000-000000000000'};
      pending=decision(change,ticket);
      return JSON.stringify({version:1,operation,proof:ticket,disclosure:preview(change),userId:'ux-user',ledgerId:'ux-ledger'});
    }
    consume({change,operation,consent,proof});
    if(change.concept==='refuse')return JSON.stringify({version:1,operation,error:{code:'refused',source:'provider',mayHaveBeenCharged:true}});
    return JSON.stringify({version:1,operation,result:toolReply(change,proof)});
  }
  function read(row,request){
    const draft=chosenById.get(row.categoryId);
    if(!draft || request.readAsset!==row.icon.assetId)throw new Error('Asset unavailable');
    return JSON.stringify({draft});
  }
  async function categoryAction(action,body){
    if(action!=='icon')return base.categoryAction(action,body);
    const input=JSON.parse(body);
    const row=check(input);
    if(input.readAsset)return read(row,input);
    const draft=input.custom?.draft;
    row.icon=iconChoice(input,draft);
    if(draft)chosenById.set(row.categoryId,draft);else chosenById.delete(row.categoryId);
    return '{"ok":true}';
  }
  return {...base,categoryAction,executePulse};
}
