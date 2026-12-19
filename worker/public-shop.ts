import {publicEvidence,publicName,purposes,regions,type Topic,type PublicQuery} from '../shared/public-shop';
import type {PulseTool,PulseToolResult} from '../shared/pulse-tools';
import {analysisInputError} from './ai-input-error';
import {ToolFailure} from './pulse-tool-error';

function invalid():never{throw analysisInputError('Review the public fields for this tool.');}

function publicQuery(fields:Record<string,unknown>){
  const {name,region,topic}=fields;
  if(typeof name!=='string'||!publicName(name))invalid();
  if(typeof region!=='string'||!regions.some(value=>value===region))invalid();
  if(typeof topic!=='string'||!Object.hasOwn(purposes,topic))invalid();
  return {name,region,topic:topic as Topic};
}

function parseSearchWithPurpose(fields:Record<string,unknown>,query:ReturnType<typeof publicQuery>):PulseTool{
  const base={kind:'tool',provider:'openai',tool:'web_search',...query} as const;
  const purpose=purposes[query.topic];
  if(fields.purpose!==purpose)invalid();
  const count=Object.keys(fields).length;
  if(query.topic!=='offers'){
    if(count!==7)invalid();
    return {...base,purpose};
  }
  if(count!==8||fields.offerConsent!==true)invalid();
  return {...base,purpose,offerConsent:true};
}

export function parseSearch(fields:Record<string,unknown>):PulseTool{
  if(fields.tool!=='web_search')invalid();
  const query=publicQuery(fields);
  if(Object.keys(fields).length===6&&query.topic!=='offers'){
    return {kind:'tool',provider:'openai',tool:'web_search',...query,topic:query.topic};
  }
  return parseSearchWithPurpose(fields,query);
}

function sourceData(text:string){
  const data=JSON.parse(text);
  // JSON.parse would silently accept conflicting duplicate fields.
  if((text.match(/"\s*:/g)??[]).length!==Object.keys(data).length)throw Error();
  return data;
}

export function sourcedResult(query:PublicQuery,result:PulseToolResult,officialUrl?:string):PulseToolResult{
  try{
    if(!('citations' in result)||result.citations.length!==1)throw Error();
    const {text,citations,...common}=result;
    const {url}=citations[0];
    if(query.topic==='offers'&&url!==officialUrl)throw Error();
    return {...common,evidence:publicEvidence(query,sourceData(text),url,Date.now())};
  }catch{throw new ToolFailure('invalid_result');}
}
