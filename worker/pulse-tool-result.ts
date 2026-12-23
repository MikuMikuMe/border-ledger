import type {PulseCitation,PulseToolDisclosure,PulseToolResult} from '../shared/pulse-tools';
import {getSymbol} from '../shared/category-symbols';
import {imageResult} from './pulse-tool-image';
import {validateHost} from './ai-endpoint-host';
import {redactCredential} from './ai-secret-scrub';
import {boundedText} from './ai-provider-response';
import {ToolFailure,providerFailure} from './pulse-tool-error';

type Fields=Record<string,unknown>;
type ReadContext={plan:PulseToolDisclosure;credential:string};
type TextSpec={limit:number;credential:string};
type EnvelopeSpec={limit:number;credential:string};
function invalid():never {throw new ToolFailure('invalid_result');}
function record(value:unknown):Fields {
  if(!value || typeof value!=='object') invalid();
  if(Array.isArray(value)) invalid();
  return value as Fields;
}
function list(value:unknown,bounds:{max:number}) {
  if(!Array.isArray(value)) invalid();
  if(!value.length || value.length>bounds.max) invalid();
  return value.map(record);
}
function assertSafeText(value:string,credential:string) {
  if(!value.trim()) invalid();
  if(/[<>\u0000-\u0008\u000b-\u001f\u202a-\u202e\u2066-\u2069]/u.test(value)) invalid();
  if(redactCredential(value,credential)!==value) invalid();
}
function plain(value:unknown,{limit,credential}:TextSpec) {
  if(typeof value!=='string' || value.length>limit) invalid();
  assertSafeText(value,credential);
  return value;
}

// OpenAI adds its own tracking tag to the addresses it cites.
function withoutTag(url:string){return url.replace(/\?utm_source=openai$/,'');}
function citationUrl(value:unknown,{sources,credential}:CitationScope) {
  const url=withoutTag(plain(value,{limit:2048,credential}));
  if(!sources.has(url) || !/^https:\/\/[a-z0-9.-]+\/[^?#\\\s]*$/i.test(url)) invalid();
  const parsed=new URL(url);
  validateHost(parsed.hostname);
  if(parsed.href!==url) invalid();
  return url;
}
function position(value:unknown,bounds:{limit:number}) {
  if(typeof value!=='number' || !Number.isInteger(value)) invalid();
  if(value<0 || value>bounds.limit) invalid();
  return value;
}
type CitationScope={text:string;sources:Set<unknown>;credential:string};
function citationSpan(entry:Fields,text:string) {
  const bounds={limit:text.length};
  const start=position(entry.start_index,bounds);
  const end=position(entry.end_index,bounds);
  if(start>=end) invalid();
  return {start,end};
}
function citation(entry:Fields,scope:CitationScope):PulseCitation {
  if(entry.type!=='url_citation') invalid();
  const {start,end}=citationSpan(entry,scope.text);
  return {start,end,title:plain(entry.title,{limit:250,credential:scope.credential}),url:citationUrl(entry.url,scope)};
}

function searchSources(action:Fields) {
  if(action.type!=='search') invalid();
  return new Set(list(action.sources,{max:100}).filter(item=>item.type==='url').map(item=>withoutTag(String(item.url))));
}

// It also writes each citation into the text as a link. Cut only the spans it declares, last one first.
function withoutMarks(text:string,citations:PulseCitation[]){
  const marks=citations.filter(({start,end})=>/^\s*\(?\[[^\]]*\]\([^\s]*\)$/.test(text.slice(start,end))).sort((a,b)=>b.start-a.start);
  const clean=marks.reduce((rest,{start,end})=>rest.slice(0,start)+rest.slice(end),text);
  return {text:clean,citations:marks.length?citations.map(item=>({...item,start:0,end:clean.length})):citations};
}

function citedText(content:Fields,{limit,credential}:{limit:number;credential:string}) {
  if(content.type!=='output_text') invalid();
  return plain(content.text,{limit,credential});
}
function searchResult(call:Fields,content:Fields|undefined,{credential}:ReadContext) {
  const sources=searchSources(record(call.action));
  if(content?.type!=='output_text') invalid();
  const text=citedText(content,{limit:8192,credential});
  const scope={text,sources,credential};
  const raw=content.annotations===undefined?[]:list(content.annotations,{max:24});
  const citations=raw.map(item=>citation(item,scope));
  const result=withoutMarks(text,citations);
  if(!result.text.trim() || /(?:https?|javascript|data|file):|\]\s*\(/i.test(result.text)) invalid();
  return {tool:'web_search',...result} as const;
}

function textParts(parts:Fields[]) {
  const texts=parts.filter(item=>item.type==='output_text');
  if(!texts.length){
    if(parts.some(item=>item.type==='refusal')) throw new ToolFailure('refused',{reason:null});
    invalid();
  }
  if(texts.length===1) return texts[0];
  const joined=texts.map(item=>{
    if(typeof item.text!=='string'||item.text.length>8192)invalid();
    assertSafeText(item.text,'');
    return item.text;
  }).join('');
  return {type:'output_text',text:joined};
}
function assistantContent(message:Fields) {
  if(message.role!=='assistant' || message.status!=='completed') invalid();
  return textParts(list(message.content,{max:8}));
}
function presetText(content:Fields|undefined,credential:string) {
  if(content?.type!=='output_text') invalid();
  const text=plain(content.text,{limit:16384,credential});
  const start=text.indexOf('{');
  const end=text.lastIndexOf('}');
  if(start<0 || end<start) invalid();
  return text.slice(start,end+1);
}
function preset(content:Fields|undefined,calls:Fields[],{credential}:ReadContext){
  if(calls.length)invalid();
  const result=record(JSON.parse(presetText(content,credential)));
  const key=plain(result.key,{limit:64,credential});
  if(!getSymbol(key))invalid();
  if(typeof result.reason!=='string')invalid();
  if(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(result.reason))invalid();
  const cut=result.reason.slice(0,120);
  const trimmed=(/[\uD800-\uDBFF]$/.test(cut)?cut.slice(0,119):cut).trim();
  const reason=plain(trimmed,{limit:120,credential});
  if(!/\p{L}/u.test(reason))invalid();
  return {tool:'icon_suggestion',key,reason} as const;
}
function splitOutput(value:unknown) {
  const output=list(value,{max:8}).filter(item=>item.type!=='reasoning');
  const messages=output.filter(item=>item.type==='message');
  if(messages.length>1) invalid();
  const content=messages.length?assistantContent(messages[0]):undefined;
  // The provider can list a further call it never finished after the one we asked for.
  const calls=output.filter(item=>item.type!=='message'&&item.status!=='generating'&&item.status!=='in_progress');
  return {content,calls};
}
function assertCompletedCall(calls:Fields[],plan:PulseToolDisclosure) {
  if(calls.length!==1) invalid();
  if(calls[0].type!==plan.tool+'_call' || calls[0].status!=='completed') invalid();
  return calls[0];
}
function parseOutput(value:unknown,ctx:ReadContext) {
  const {content,calls}=splitOutput(value);
  if(ctx.plan.tool==='icon_suggestion') return preset(content,calls,ctx);
  const call=assertCompletedCall(calls,ctx.plan);
  return ctx.plan.tool==='web_search'?searchResult(call,content,ctx):imageResult(call.result,!!ctx.plan.target);
}

async function envelope(response:Response,{limit,credential}:EnvelopeSpec) {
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
  const limit=plan.tool==='image_generation' && response.ok?5*1024*1024:262144;
  const data=await envelope(response,{limit,credential});
  const output=completedOutput(data,plan);
  try {
    const result=await parseOutput(output,{plan,credential});
    return {...result,model:plan.model,configurationRevision:plan.configurationRevision,accountAccess:'verified'};
  } catch(error) {
    if(error instanceof ToolFailure) throw error;
    invalid();
  }
}
