import type {PulseCitation,PulseToolDisclosure,PulseToolResult} from '../shared/pulse-tools';
import {getSymbol} from '../shared/category-symbols';
import {imageResult} from './pulse-tool-image';
import {validateHost} from './ai-endpoint-host';
import {redactCredential} from './ai-secret-scrub';
import {boundedText} from './ai-provider-response';
import {ToolFailure,providerFailure} from './pulse-tool-error';

type Fields=Record<string,unknown>;
function invalid():never {throw new ToolFailure('invalid_result');}
function record(value:unknown):Fields {
  if(!value || typeof value!=='object') invalid();
  if(Array.isArray(value)) invalid();
  return value as Fields;
}
function list(value:unknown,max:number) {
  if(!Array.isArray(value)) invalid();
  if(!value.length || value.length>max) invalid();
  return value.map(record);
}
function plain(value:unknown,limit:number,credential:string) {
  if(typeof value!=='string' || value.length>limit) invalid();
  if(!value.trim()) invalid();
  if(/[<>\u0000-\u0008\u000b-\u001f\u202a-\u202e\u2066-\u2069]/u.test(value)) invalid();
  if(redactCredential(value,credential)!==value) invalid();
  return value;
}

function citationUrl(value:unknown,sources:Set<unknown>,credential:string) {
  const url=plain(value,2048,credential);
  if(!sources.has(url) || !/^https:\/\/[a-z0-9.-]+\/[^?#\\\s]*$/i.test(url)) invalid();
  const parsed=new URL(url);
  validateHost(parsed.hostname);
  if(parsed.href!==url) invalid();
  return url;
}
function position(value:unknown,limit:number) {
  if(typeof value!=='number' || !Number.isInteger(value)) invalid();
  if(value<0 || value>limit) invalid();
  return value;
}
type CitationScope={text:string;sources:Set<unknown>;credential:string};
function citation(entry:Fields,{text,sources,credential}:CitationScope):PulseCitation {
  if(entry.type!=='url_citation') invalid();
  const start=position(entry.start_index,text.length);
  const end=position(entry.end_index,text.length);
  if(start>=end) invalid();
  return {start,end,title:plain(entry.title,250,credential),url:citationUrl(entry.url,sources,credential)};
}

function searchResult(call:Fields,content:Fields|undefined,credential:string) {
  const action=record(call.action);
  if(action.type!=='search' || content?.type!=='output_text') invalid();
  const sources=new Set(list(action.sources,100).filter(item=>item.type==='url').map(item=>item.url));
  const text=plain(content.text,8192,credential);
  const scope={text,sources,credential};
  const citations=list(content.annotations,24).map(item=>citation(item,scope));
  if(/(?:https?|javascript|data|file):|\]\s*\(/i.test(text)) invalid();
  return {tool:'web_search',text,citations} as const;
}

function assistantContent(message:Fields) {
  if(message.role!=='assistant' || message.status!=='completed') invalid();
  const content=list(message.content,1)[0];
  if(content.type==='refusal') throw new ToolFailure('refused',{reason:null});
  if(content.type!=='output_text') invalid();
  return content;
}
function preset(content:Fields|undefined,credential:string,calls:Fields[]){
  if(calls.length)invalid();
  const result=record(JSON.parse(plain(content?.text,512,credential)));
  const key=plain(result.key,64,credential),reason=plain(result.reason,120,credential);
  if(Object.keys(result).length!==2||!getSymbol(key))invalid();
  if(!/^[\p{L}\p{M} ,.'’!？。、，。！-]+$/u.test(reason))invalid();
  return {tool:'icon_suggestion',key,reason} as const;
}
function parseOutput(value:unknown,plan:PulseToolDisclosure,credential:string) {
  const output=list(value,8).filter(item=>item.type!=='reasoning');
  const messages=output.filter(item=>item.type==='message');
  if(messages.length>1) invalid();
  const content=messages.length?assistantContent(messages[0]):undefined;
  const calls=output.filter(item=>item.type!=='message');
  if(plan.tool==='icon_suggestion')return preset(content,credential,calls);
  if(calls.length!==1) invalid();
  if(calls[0].type!==plan.tool+'_call' || calls[0].status!=='completed') invalid();
  return plan.tool==='web_search'?searchResult(calls[0],content,credential):imageResult(calls[0].result,!!plan.target);
}

async function envelope(response:Response,limit:number,credential:string) {
  let data:Fields;
  try {data=record(JSON.parse(await boundedText(response,limit)));}
  catch {if(!response.ok) throw providerFailure(response,null,credential);invalid();}
  if(!response.ok || data.error) throw providerFailure(response,data.error,credential);
  return data;
}

function completedOutput(data:Fields,plan:PulseToolDisclosure) {
  if(data.object!=='response' || data.model!==plan.model) invalid();
  if(data.status==='incomplete') throw new ToolFailure('incomplete',{reason:null});
  if(data.status!=='completed' || data.incomplete_details) invalid();
  return data.output;
}

export async function readToolResult(response:Response,plan:PulseToolDisclosure,credential:string):Promise<PulseToolResult> {
  const maxBytes=plan.tool==='image_generation' && response.ok?5*1024*1024:262144;
  const data=await envelope(response,maxBytes,credential);
  const output=completedOutput(data,plan);
  try {
    const result=await parseOutput(output,plan,credential);
    return {...result,model:plan.model,configurationRevision:plan.configurationRevision,accountAccess:'verified'};
  } catch(error) {
    if(error instanceof ToolFailure) throw error;
    invalid();
  }
}
