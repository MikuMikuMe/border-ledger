import {integer} from './pulse-preferences';
import {fields,parseProof,type PulseProof} from './pulse-operations';

export type ReviewPayment = {
  id:string; date:string; accountId:string; source:string; merchant:string; originalMerchant:string;
  amountMinor:number; currency:string; category:string; revision:number; annotationRevision:number;
};
export type HousekeepingProposal = {
  id:string; selected:false; rows:ReviewPayment[];
} & (
  | {kind:'alias';alias:string;canonical:string;reason:'same_account_currency_category'}
  | {kind:'category';category:string;categoryId:string;reason:'previous_correction'}
  | {kind:'duplicate';manualId:string;bankId:string;reason:'same_payment_details'}
);
export type ReviewChoice =
  | {decision:'selected';proposalId:string;rowIds?:string[];reverse?:true}
  | {decision:'future'|'link'|'keep_separate';proposalId:string}
  | {decision:'undo';operationId:string};
export type ReviewDisclosure = {
  proposal:HousekeepingProposal; choice:ReviewChoice;
  budget:{startMonth:string|null;mode:string|null;currency:string|null;revision:number|null;fromCategory:string|null;toCategory:string|null;
    spendingDeltaMinor:number|null;currencyCovered:boolean};
  userId:string;ledgerId:string;reportingTimezone:string; revision:string;
};
export type ReviewHistory = {
  operationId:string;appliedAt:number;undoneAt:number|null;disclosure:ReviewDisclosure;
};
export type HousekeepingRequest = {operation:'housekeeping'} & (
  | {action:'list';suggestionIds?:string[]}
  | {action:'history';offset?:number}
  | {action:'preview';choice:ReviewChoice}
  | {action:'apply';choice:ReviewChoice;proof:PulseProof;consent:true}
);
export type HousekeepingResponse = {operation:'housekeeping'} & (
  | {action:'list';proposals:HousekeepingProposal[]}
  | {action:'history';history:ReviewHistory[]}
  | {action:'preview';proof:PulseProof;disclosure:ReviewDisclosure}
  | {action:'apply';operationId:string;undone:boolean}
);

const invalid=()=>new RangeError('Invalid request body');

function rowId(id:unknown) {
  if(typeof id!=='string' || !id.trim()) throw invalid();
  if(id.length>160) throw invalid();
  return id;
}

function ids(value:unknown) {
  if(!Array.isArray(value) || value.length>32) throw invalid();
  if(new Set(value).size!==value.length) throw invalid();
  return value.map(rowId);
}

function selectedRows(value:unknown,proposalId:string):ReviewChoice {
  const rowIds=ids(value);
  if(!rowIds.length) throw invalid();
  return {decision:'selected',proposalId,rowIds};
}

function parseChoice(value:unknown):ReviewChoice {
  const {decision}=fields(value,['decision','operationId','proposalId','rowIds','reverse']);
  if(decision==='undo'){
    const {operationId}=fields(value,['decision','operationId']);
    if(typeof operationId!=='string' || operationId.length!==36) throw invalid();
    return {decision,operationId};
  }
  const {proposalId,rowIds,reverse}=fields(value,['decision','proposalId','rowIds','reverse']);
  const choice=proposalChoice(decision,proposalId,rowIds);
  if(reverse===undefined)return choice;
  return reverseChoice(choice,reverse);
}

function reverseChoice(choice:ReviewChoice,reverse:unknown):ReviewChoice {
  if(reverse!==true || choice.decision!=='selected')throw invalid();
  return {...choice,reverse};
}

function proposalChoice(decision:unknown,proposalId:unknown,rowIds:unknown):ReviewChoice {
  if(typeof proposalId!=='string' || !/^[a-f0-9]{64}$/.test(proposalId)) throw invalid();
  if(rowIds!==undefined && decision==='selected') return selectedRows(rowIds,proposalId);
  return simpleChoice(decision,proposalId,rowIds);
}

function simpleChoice(decision:unknown,proposalId:string,rowIds:unknown):ReviewChoice {
  if(rowIds!==undefined) throw invalid();
  switch(decision){
    case 'selected': case 'future': case 'link': case 'keep_separate': return {decision,proposalId};
    default: throw invalid();
  }
}

export function parseReview(body:Record<string,unknown>):HousekeepingRequest {
  const base={operation:'housekeeping'} as const;
  const common=['operation','version','action'];
  const {action}=body;
  switch(action){
    case 'list':
      fields(body,[...common,'suggestionIds']);
      return {...base,action,suggestionIds:ids(body.suggestionIds??[])};
    case 'history':
      fields(body,[...common,'offset']);
      return {...base,action,offset:integer(body.offset??0,0)};
    case 'preview':
      fields(body,[...common,'choice']);
      return {...base,action,choice:parseChoice(body.choice)};
    case 'apply':
      fields(body,[...common,'choice','consent','proof']);
      if(body.consent!==true) throw invalid();
      return {...base,action,choice:parseChoice(body.choice),consent:true,proof:parseProof(body.proof)};
    default: throw invalid();
  }
}
