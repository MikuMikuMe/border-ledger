import {publicPrompt} from '../../shared/public-shop';

const url='https://pageone.example.org/books';
const provider={configurationRevision:'synthetic-revision',model:'gpt-6-luna'};
function display(change){
  const checkedAt=Date.now();
  const {name,region,topic}=change;
  const common={name,region,topic,url,checkedAt};
  if(topic==='history')return {...common,founded:1976};
  if(topic==='identity')return {...common,url:'https://metro.example.org/about'};
  const starts=new Date(checkedAt-60000).toISOString();
  return {...common,published:starts,starts,ends:new Date(checkedAt+3600000).toISOString(),percent:10,
    eligibility:'everyone',terms:'regular_price_only'};
}

function preview(change,ticket){
  const disclosure={...change,...provider,prompt:publicPrompt(change),maxToolCalls:1,maxOutputTokens:1024,mayCharge:true,
    options:{type:'web_search',search_context_size:'low'},deadlineMs:30000,endpoint:'https://api.openai.com/v1/responses',
    officialUrl:change.topic==='offers'?url:undefined,accountAccess:'unverified'};
  return JSON.stringify({version:1,operation:'preview',userId:'ux-user',ledgerId:'ux-ledger',proof:ticket,disclosure});
}
function confirmed(change){
  const common={version:1,operation:'confirm'};
  const expected=change.topic==='identity'?'Metro':'Page One';
  if(change.name!==expected||change.region!=='Canada'){
    return JSON.stringify({...common,error:{code:'invalid_result',source:'provider',mayHaveBeenCharged:true}});
  }
  return JSON.stringify({...common,result:{...provider,tool:'web_search',accountAccess:'verified',evidence:display(change)}});
}
function request(body){
  const payload=JSON.parse(body);
  const {change}=payload;
  if(change.tool!=='web_search')throw Error('Invalid tool');
  if(change.topic==='offers'&&!change.offerConsent)throw Error('Review required');
  return payload;
}
function assertConfirmation(pending,{change,proof,operation,consent}){
  if(operation!=='confirm'||!consent)throw Error('Confirmation required');
  if(JSON.stringify([change,proof])!==pending)throw Error('Invalid authorization');
}
export function createPublicProbe(seed){
  if(!seed.id.startsWith('comparison-'))throw Error('Comparison fixture required');
  let pending;
  return async body=>{
    const payload=request(body);
    const {change,operation}=payload;
    if(operation==='preview'){
      const ticket={previewHash:'a'.repeat(64),nonce:'00000000-0000-4000-8000-000000000000',expiresAt:Math.floor(Date.now()/1000)+300};
      pending=JSON.stringify([change,ticket]);
      return preview(change,ticket);
    }
    assertConfirmation(pending,payload);
    pending=undefined;
    return confirmed(change);
  };
}
