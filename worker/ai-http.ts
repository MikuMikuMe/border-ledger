import {ToolFailure} from './pulse-tool-error';
import {pulseOperation} from './pulse-operations';
import {AiProviderError} from './ai-provider';
import {ManualTransactionConflict} from './manual-transactions';
import {readJsonBody} from './security';
import {readRoute,putRoute,postRoute} from './ai-http-actions';
import {json,type Route} from './ai-http-common';
function record(value:unknown):Record<string,unknown> {
  if(!value) throw new RangeError('Invalid request body');
  if(typeof value!=='object') throw new RangeError('Invalid request body');
  if(Array.isArray(value)) throw new RangeError('Invalid request body');
  return value as Record<string,unknown>;
}
export function pulseMode(mode?:string) {
  return mode===undefined || mode==='active' ? 'active' : 'recovery';
}
function providerSend(action:string,body:Record<string,unknown>) {
  if(action==='POST /pulse') return body.operation==='confirm';
  return ['POST /run','POST /chat','POST /merchants/suggest','POST /receipt-items/names'].includes(action);
}
// A photograph, and 120 receipt lines in a script of three bytes a letter.
const bodyLimits=new Map([['POST /ocr/scan',6*1024*1024],['POST /receipt-items',256*1024]]);
async function dispatchWrite(request:Request,route:Route,path:string) {
  const action=request.method+' '+path;
  const body=record(await readJsonBody(request,bodyLimits.get(action)??16384));
  if(pulseMode(route.env.providerMode)==='recovery' && providerSend(action,body)){
    return json({code:'maintenance',message:'Provider analysis is paused. You can still use your ledger.'},503);
  }
  if(action==='POST /pulse') return pulseOperation(request,route,body);
  const result=request.method==='PUT'?await putRoute(path,body,route):await postRoute(path,body,route);
  return result ?? json({code:'not_found',message:'Not found'},404);
}
async function dispatch(request:Request,route:Route) {
  const path=new URL(request.url).pathname.slice(route.root.length);
  const read=await readRoute(request,path,route);
  if(read) return read;
  if(request.method!=='PUT' && request.method!=='POST') return json({code:'not_found',message:'Not found'},404);
  return dispatchWrite(request,route,path);
}
const knownErrors=[ToolFailure,ManualTransactionConflict,AiProviderError,RangeError] as const;
function isKnownError(error:unknown):boolean {
  return knownErrors.some(kind=>error instanceof kind);
}
function logToolFailure(error:ToolFailure) {
  // Already-sanitized fields only: never the raw message, credential, prompt or body.
  console.warn('pulse_tool_failure',error.code,error.details?.providerCode ?? '-',error.details?.requestId ?? '-',
    error.details?.reason?'with_reason':'no_reason');
}
function errorReply(error:unknown):Response {
  if(error instanceof ToolFailure){logToolFailure(error);return json(error.body,error.status);}
  if(error instanceof ManualTransactionConflict) return json({code:'revision_conflict',error:error.message},409);
  if(error instanceof AiProviderError) return json({code:'provider_error',message:error.message,error:error.message},error.status);
  return json({code:'invalid_request',message:(error as Error).message,error:(error as Error).message},400);
}
export async function handleAiApi(request:Request,route:Route):Promise<Response|null> {
  const path=new URL(request.url).pathname;
  if(path!==route.root && !path.startsWith(route.root+'/')) return null;
  try {return await dispatch(request,route);}
  catch(error) {
    if(isKnownError(error)) return errorReply(error);
    throw error;
  }
}
