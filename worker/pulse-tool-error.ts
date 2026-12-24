import {toolMessages as messages} from '../shared/pulse-tools';
import {redactCredential} from './ai-secret-scrub';

type Code=keyof typeof messages;
type Details={reason:string|null;providerCode?:string;requestId?:string;retryAfterSeconds?:number};
export class ToolFailure extends Error {
  // A short local label for logs only; never serialized into the response body.
  declare readonly stage?:string;
  constructor(readonly code:Code,readonly details?:Details) {super(messages[code]);}
  get status() {
    if(this.code==='quota' || this.code==='rate_limit') return 429;
    if(['unavailable','timeout','unknown_completion'].includes(this.code)) return 503;
    return 422;
  }
  get body() {
    return {code:this.code,message:this.message,source:this.details?'provider':'local',...this.details,
      mayHaveBeenCharged:!['unapproved_endpoint','unverified_model','unsupported_model','not_configured'].includes(this.code)};
  }
}
// Marks a local validation stage without changing the wire body or enumerable keys.
export function withStage<T extends ToolFailure>(error:T,stage:string):T {
  Object.defineProperty(error,'stage',{value:stage,enumerable:false,configurable:true,writable:true});
  return error;
}
// Already-sanitized fields only: never the raw message, credential, prompt or body.
export function logToolFailure(error:ToolFailure) {
  const details=error.details;
  const providerCode=details?.providerCode ?? '-';
  const requestId=details?.requestId ?? '-';
  const reason=details?.reason?'with_reason':'no_reason';
  console.warn('pulse_tool_failure',error.code,providerCode,requestId,reason);
}

const codes=new Map<string,Code>([
  ['invalid_api_key','credentials'],['insufficient_quota','quota'],['billing_hard_limit_reached','quota'],
  ['rate_limit_exceeded','rate_limit'],['permission_denied','access_denied'],['unsupported_tool','unsupported_tool'],
  ['unsupported_model','unsupported_model'],['model_not_found','access_denied'],['server_error','unavailable'],
  ['content_policy_violation','refused'],['moderation_blocked','refused'],
]);
function classify(status:number):Code {
  switch(status){
    case 401:return 'credentials';
    case 403:return 'access_denied';
    case 429:return 'rate_limit';
    default:return 'unavailable';
  }
}
function safe(value:unknown,credential:string,pattern:RegExp) {
  if(typeof value!=='string' || value.length>150) return;
  if(pattern.test(value) && redactCredential(value,credential)===value) return value;
}
const safeReason=/^(?:(?:Web search|Image generation|This tool) is (?:disabled|not enabled|not available|not supported)(?: for this (?:organization|account|model))?|Rate limit (?:reached|exceeded)|Insufficient quota|Permission denied|Invalid API key|You exceeded your current quota)\.?$/i;
export function providerFailure(response:Response,error:unknown,credential:string) {
  const fields=error as {code?:unknown;message?:unknown}|null;
  const candidate=safe(fields?.code,credential,/^[a-z_]+$/);
  const providerCode=candidate && codes.has(candidate)?candidate:undefined;
  const reason=safe(fields?.message,credential,safeReason)??null;
  const requestId=safe(response.headers.get('x-request-id'),credential,/^req_[a-f0-9]{8,64}$/i);
  const retry=safe(response.headers.get('retry-after'),credential,/^\d{1,6}$/);
  const code=codes.get(providerCode??'')??classify(response.status);
  return new ToolFailure(code,{reason,providerCode,requestId,retryAfterSeconds:retry?Number(retry):undefined});
}
