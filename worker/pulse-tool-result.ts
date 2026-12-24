import type {PulseCitation,PulseToolDisclosure,PulseToolResult} from '../shared/pulse-tools';
import {getSymbol} from '../shared/category-symbols';
import {imageResult} from './pulse-tool-image';
import {validateHost} from './ai-endpoint-host';
import {redactCredential} from './ai-secret-scrub';
import {boundedText} from './ai-provider-response';
import {ToolFailure,providerFailure,withStage} from './pulse-tool-error';

type Fields=Record<string,unknown>;
type BraceState={depth:number;inString:boolean;escaped:boolean;start:number;spans:{start:number;end:number}[]};
type ReadContext={plan:PulseToolDisclosure;credential:string};
type TextSpec={limit:number;credential:string};
type EnvelopeSpec={limit:number;credential:string};
function invalid(stage?:string):never {
  const error=new ToolFailure('invalid_result');
  throw stage?withStage(error,stage):error;
}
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
type PartSpan={offset:number;end:number};
function spanInPart(entry:Fields,{offset,end}:PartSpan) {
  if(typeof entry.start_index!=='number' || typeof entry.end_index!=='number') invalid();
  if(entry.start_index<offset || entry.end_index>end) invalid();
  return entry;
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
  const raw=list(content.annotations,{max:24});
  const citations=raw.map(item=>citation(item,scope));
  const result=withoutMarks(text,citations);
  if(!result.text.trim() || /(?:https?|javascript|data|file):|\]\s*\(/i.test(result.text)) invalid();
  return {tool:'web_search',...result} as const;
}

function remapped(item:Fields,offset:number) {
  if(item.annotations===undefined) return [];
  if(!Array.isArray(item.annotations)) invalid();
  return item.annotations.map(entry=>{
    const recordEntry=record(entry);
    if(typeof recordEntry.start_index!=='number' || typeof recordEntry.end_index!=='number') invalid();
    return {...recordEntry,start_index:recordEntry.start_index+offset,end_index:recordEntry.end_index+offset};
  });
}
function joinedAnnotations(item:Fields,span:PartSpan) {
  // A span must end inside the part that declared it.
  return remapped(item,span.offset).map(entry=>spanInPart(entry,span));
}
function partText(item:Fields,offset:number,annotations:Fields[]) {
  if(typeof item.text!=='string'||item.text.length>8192)invalid();
  assertSafeText(item.text,'');
  annotations.push(...joinedAnnotations(item,{offset,end:offset+item.text.length}));
  return item.text;
}
function textParts(parts:Fields[]) {
  const texts=parts.filter(item=>item.type==='output_text');
  if(!texts.length){
    if(parts.some(item=>item.type==='refusal')) throw new ToolFailure('refused',{reason:null});
    invalid();
  }
  if(texts.length===1) return texts[0];
  let joined='';
  const annotations:Fields[]=[];
  for(const item of texts) joined+=partText(item,joined.length,annotations);
  return {type:'output_text',text:joined,annotations};
}
function assistantContent(message:Fields) {
  if(message.role!=='assistant' || message.status!=='completed') invalid();
  return textParts(list(message.content,{max:8}));
}
function quotedChar(ch:string,state:BraceState) {
  if(state.escaped) state.escaped=false;
  else if(ch==='\\') state.escaped=true;
  else if(ch==='"') state.inString=false;
}
function openBrace(state:BraceState,index:number) {
  if(state.depth===0) state.start=index;
  state.depth+=1;
}
function closeBrace(state:BraceState,index:number) {
  if(state.depth>0) state.depth-=1;
  if(state.depth===0 && state.start>=0){ state.spans.push({start:state.start,end:index+1}); state.start=-1; }
}
function braceChar(ch:string,index:number,state:BraceState) {
  if(state.inString) quotedChar(ch,state);
  else if(ch==='"') state.inString=true;
  else if(ch==='{') openBrace(state,index);
  else if(ch==='}') closeBrace(state,index);
}
function objectBraces(text:string) {
  const state:BraceState={depth:0,inString:false,escaped:false,start:-1,spans:[]};
  for(let i=0;i<text.length;i++) braceChar(text[i],i,state);
  return state.spans;
}

function presetText(content:Fields|undefined,credential:string) {
  if(content?.type!=='output_text') invalid();
  const text=plain(content.text,{limit:16384,credential});
  const spans=objectBraces(text);
  if(!spans.length) invalid();
  const parsed:Fields[]=[];
  for(const span of spans){
    try { parsed.push(record(JSON.parse(text.slice(span.start,span.end)))); }
    catch { /* a brace in prose is not the suggestion; keep scanning */ }
  }
  if(!parsed.length) invalid();
  if(parsed.length!==1) invalid();
  return parsed[0];
}
function reasonCut(value:string) {
  const cut=value.slice(0,120);
  return (/[\uD800-\uDBFF]$/.test(cut)?cut.slice(0,119):cut).trim();
}
function assertCleanReason(trimmed:string) {
  if(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(trimmed))invalid();
  if(/(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])/u.test(trimmed))invalid();
}
function preset(content:Fields|undefined,calls:Fields[],{credential}:ReadContext){
  if(calls.length)invalid();
  const result=presetText(content,credential);
  const key=plain(result.key,{limit:64,credential});
  if(!getSymbol(key))invalid();
  if(typeof result.reason!=='string')invalid();
  const trimmed=reasonCut(result.reason);
  assertCleanReason(trimmed);
  const reason=plain(trimmed,{limit:120,credential});
  if(!/\p{L}/u.test(reason))invalid();
  return {tool:'icon_suggestion',key,reason} as const;
}
function isCompletedImageCall(call:Fields){return call.type==='image_generation_call' && call.status==='completed';}
// An image reply's message is discarded when the image call completed; it never changes the result.
function imageCallComplete(plan:PulseToolDisclosure,calls:Fields[]) {
  if(plan.tool!=='image_generation') return false;
  return calls.length===1 && isCompletedImageCall(calls[0]);
}
function splitOutput(value:unknown,plan:PulseToolDisclosure) {
  const output=list(value,{max:8}).filter(item=>item.type!=='reasoning');
  const messages=output.filter(item=>item.type==='message');
  // The provider can list a further call it never finished after the one we asked for.
  const calls=output.filter(item=>item.type!=='message'&&item.status!=='generating'&&item.status!=='in_progress');
  if(imageCallComplete(plan,calls)) return {content:undefined,calls};
  if(messages.length>1) invalid('output_items');
  const content=messages.length?assistantContent(messages[0]):undefined;
  return {content,calls};
}
function assertCompletedCall(calls:Fields[],plan:PulseToolDisclosure) {
  if(calls.length!==1) invalid('call_count');
  if(calls[0].type!==plan.tool+'_call' || calls[0].status!=='completed') invalid('call_shape');
  return calls[0];
}
function parseOutput(value:unknown,ctx:ReadContext) {
  const {content,calls}=splitOutput(value,ctx.plan);
  if(ctx.plan.tool==='icon_suggestion') return preset(content,calls,ctx);
  const call=assertCompletedCall(calls,ctx.plan);
  return ctx.plan.tool==='web_search'?searchResult(call,content,ctx):imageResult(call.result,!!ctx.plan.target);

}

async function envelope(response:Response,{limit,credential}:EnvelopeSpec) {
  let data:Fields;
  try {data=record(JSON.parse(await boundedText(response,limit)));}
  catch {if(!response.ok) throw providerFailure(response,null,credential);invalid('envelope_json');}
  if(!response.ok || data.error) throw providerFailure(response,data.error,credential);
  return data;
}

// A dated snapshot echo (`gpt-6-luna-2026-01-01` / `-20260101`) names the same model.
function echoedModel(value:unknown,plan:string) {
  if(value===plan) return true;
  if(typeof value!=='string' || !value.startsWith(plan+'-')) return false;
  return /^\d{4}-?\d{2}-?\d{2}$/.test(value.slice(plan.length+1));
}
function completedOutput(data:Fields,plan:PulseToolDisclosure) {
  if(data.object!=='response' || !echoedModel(data.model,plan.model)) invalid('envelope_model');
  if(data.status==='incomplete') throw new ToolFailure('incomplete',{reason:null});
  if(data.status!=='completed' || data.incomplete_details) invalid('envelope_status');
  return data.output;
}
function logInvalidResult(error:ToolFailure,plan:PulseToolDisclosure) {
  if(error.code!=='invalid_result') return;
  const targeted='target' in plan && !!plan.target;
  console.warn('pulse_tool_result_invalid',error.stage ?? error.code,plan.tool,'targeted='+targeted);
}
async function readData(response:Response,plan:PulseToolDisclosure,credential:string) {
  const limit=plan.tool==='image_generation' && response.ok?8*1024*1024:262144;
  const data=await envelope(response,{limit,credential});
  return completedOutput(data,plan);
}

export async function readToolResult(response:Response,plan:PulseToolDisclosure,credential:string):Promise<PulseToolResult> {
  try {
    const result=await parseOutput(await readData(response,plan,credential),{plan,credential});
    return {...result,model:plan.model,configurationRevision:plan.configurationRevision,accountAccess:'verified'};
  } catch(error) {
    if(error instanceof ToolFailure){logInvalidResult(error,plan);throw error;}
    const parsed=withStage(new ToolFailure('invalid_result'),'parse');
    logInvalidResult(parsed,plan);
    throw parsed;
  }
}
