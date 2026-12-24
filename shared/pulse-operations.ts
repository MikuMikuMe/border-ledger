import {fields,integer,invalidPreference} from './pulse-preferences';
export {fields};
import type {HousekeepingRequest,HousekeepingResponse} from './housekeeping';
import type {PulseTool,PulseToolDisclosure,PulseToolResult} from './pulse-tools';
import type {PulseEdit,PulseForget,PulseSettings} from './pulse-preferences';
export type {PulseEdit,PulseForget,PulseSettings} from './pulse-preferences';

export type PulseTurn = {question:string;answer:string};
/** The most requests that one question sends to the AI. A web search adds one. */
export const askRequests=4;
export const turnLimits={turns:3,question:500,answer:1500} as const;
export type PulseQuestion = {
  selection:import('./chart-evidence').ChartSelection;
  periodKey:import('./spending-periods').PeriodKey;
  question:string;merchantSummary:boolean;transactionDetails:boolean;
  day?:string;throughDay?:string;paymentId?:string;
  budgetMode?:'tracking'|'envelope';budgetRevision?:number;budgetAmounts?:{planned:number;remaining:number};
  /** Earlier turns, included in the exact text that the user reviews. */
  history?:PulseTurn[];
  /** The AI may read more of the same kinds of facts before it answers. Older apps do not ask for this. */
  lookups?:true;
  /** Words for one public web search that the person approved. */
  web?:string;
};
/** What an AI said, checked by the server. `unchecked` lists amounts it could not trace to the ledger. */
export type AskStep = {what:'spending'|'payments'|'income'|'bills'|'cash'|'plan'|'web';about?:string;from?:string;to?:string};
export type AskReply = {answer:string;next:string[];remember:string|null;unchecked:string[];steps:AskStep[];search:string|null;sources:{title:string;url:string}[]};
export type PulseText = {kind:'text'} & (
  | {provider:'openai'|'anthropic'|'deepseek';from:string;to:string;ask?:PulseQuestion;purchase?:never}
  | {provider:'openai';purchase:string;from?:never;to?:never;ask?:never}
);
export type PulseChatProvider=PulseText['provider'];
export type PulseChange = PulseEdit | PulseForget | PulseText | PulseTool;
export type PulseProof = {previewHash:string;expiresAt:number;nonce:string};
export function parseProof(value:unknown):PulseProof {
  const {previewHash,nonce,expiresAt}=fields(value,['previewHash','nonce','expiresAt']);
  if(typeof previewHash!=='string' || !/^[0-9a-f]{64}$/.test(previewHash)) invalidPreference();
  if(typeof nonce!=='string' || nonce.length!==36) invalidPreference();
  return {previewHash,nonce,expiresAt:integer(expiresAt)};
}
type Approval = {proof:PulseProof;consent:true};
export type PulseToolError = {
  source:'local'|'provider';
  code:'invalid_request'|'preview_changed'|'unapproved_endpoint'|'unsupported_model'|'unverified_model'
    |'not_configured'|'credentials'|'access_denied'|'unsupported_tool'|'refused'|'incomplete'|'invalid_result'
    |'stopped'|'quota'|'rate_limit'|'unavailable'|'timeout'|'unknown_completion';
  mayHaveBeenCharged:boolean;
  reason?:string|null;
  providerCode?:string;
  requestId?:string;
  retryAfterSeconds?:number;
};
export type PulseBridgeResponse = PulseResponse | {version:1;operation:'preview'|'confirm';error:PulseToolError};
export function matches(actual:object,expected:object){
  const values=actual as Record<string,unknown>;
  return Object.entries(expected).every(([key,value])=>values[key]===value);
}
export function isPreview(reply:PulseBridgeResponse):reply is Extract<PulseResponse,{operation:'preview'}>{
  return reply.version===1 && reply.operation==='preview' && !('error' in reply);
}
export type PulseRequest = {version:1} & (
  | HousekeepingRequest
  | {operation:'read'}
  | {operation:'preview';change:PulseChange}
  | ({operation:'edit';change:PulseEdit} & Approval)
  | ({operation:'forget';change:PulseForget} & Approval)
  | ({operation:'confirm';change:PulseText|PulseTool} & Approval)
);
export type PulseResponse = {version:1} & (
  | HousekeepingResponse
  | {operation:'read'|'edit'|'forget';settings:PulseSettings}
  | {operation:'preview';proof:PulseProof;userId:string;ledgerId:string;disclosure:PulseEdit|PulseForget|PulseToolDisclosure|(PulseText & {
      endpoint:string;model:string;configurationRevision:string;prompt:string;
    })}
  | {operation:'confirm';analysis:string;reply?:AskReply}
  | {operation:'confirm';result:PulseToolResult}
);
