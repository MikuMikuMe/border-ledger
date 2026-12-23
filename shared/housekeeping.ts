import {integer,invalidPreference,choice as decisionOf} from './pulse-preferences';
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
/** Several suggestions in one preview or apply. Each keeps the single action it would take alone. */
export type ReviewManyChoice = {decision:'selected_many';proposalIds:string[]};
/** Undo several saved entries together, all or nothing. */
export type ReviewUndoManyChoice = {decision:'undo_many';operationIds:string[]};
export type ReviewSelection = ReviewChoice | ReviewManyChoice | ReviewUndoManyChoice;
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
  /** `moves` asks for one shared category for equal payments. Older apps cannot show those. */
  | {action:'list';suggestionIds?:string[];moves?:boolean}
  | {action:'history';offset?:number}
  | {action:'preview';choice:ReviewSelection}
  | {action:'apply';choice:ReviewSelection;proof:PulseProof;consent:true}
);
export type HousekeepingResponse = {operation:'housekeeping'} & (
  | {action:'list';proposals:HousekeepingProposal[]}
  | {action:'history';history:ReviewHistory[]}
  /** For selected_many/undo_many, `disclosures` has every suggestion in request order and `disclosure` repeats the first. */
  | {action:'preview';proof:PulseProof;disclosure:ReviewDisclosure;disclosures?:ReviewDisclosure[]}
  /** For selected_many/undo_many, `operationIds` has the journal entry of every suggestion; `operationId` is the proof nonce (apply) or the first undone id (undo_many, for older readers). */
  | {action:'apply';operationId:string;undone:boolean;operationIds?:string[]}
);

function rowId(id:unknown) {
  if(typeof id!=='string' || !id.trim()) invalidPreference();
  if(id.length>160) invalidPreference();
  return id;
}

function ids(value:unknown) {
  if(!Array.isArray(value) || value.length>32) invalidPreference();
  if(new Set(value).size!==value.length) invalidPreference();
  return value.map(rowId);
}

function selectedRows(value:unknown,proposalId:string):ReviewChoice {
  const rowIds=ids(value);
  if(!rowIds.length) invalidPreference();
  return {decision:'selected',proposalId,rowIds};
}

function parseChoice(value:unknown):ReviewChoice {
  const {decision}=fields(value,['decision','operationId','proposalId','rowIds','reverse']);
  if(decision==='undo'){
    const {operationId}=fields(value,['decision','operationId']);
    if(typeof operationId!=='string' || operationId.length!==36) invalidPreference();
    return {decision,operationId};
  }
  const {proposalId,rowIds,reverse}=fields(value,['decision','proposalId','rowIds','reverse']);
  const choice=proposalChoice(decision,proposalId,rowIds);
  if(reverse===undefined)return choice;
  return reverseChoice(choice,reverse);
}

function reverseChoice(choice:ReviewChoice,reverse:unknown):ReviewChoice {
  if(reverse!==true || choice.decision!=='selected')invalidPreference();
  return {...choice,reverse};
}

function proposalIdValue(value:unknown) {
  if(typeof value!=='string' || !/^[a-f0-9]{64}$/.test(value)) invalidPreference();
  return value;
}

function proposalChoice(decision:unknown,proposalId:unknown,rowIds:unknown):ReviewChoice {
  const id=proposalIdValue(proposalId);
  if(rowIds!==undefined && decision==='selected') return selectedRows(rowIds,id);
  return simpleChoice(decision,id,rowIds);
}

const MANY_LIMIT=20;

function operationIdValue(value:unknown) {
  if(typeof value!=='string' || value.length!==36) invalidPreference();
  return value;
}

function manyIds(value:unknown,parse:(item:unknown)=>string) {
  if(!Array.isArray(value)) invalidPreference();
  if(value.length<2 || value.length>MANY_LIMIT) invalidPreference();
  const ids=value.map(parse);
  if(new Set(ids).size!==ids.length) invalidPreference();
  return ids;
}

function decisionName(value:unknown) {
  return value && typeof value==='object' && !Array.isArray(value)
    ? (value as Record<string,unknown>).decision : undefined;
}

function parseSelection(value:unknown):ReviewSelection {
  const decision=decisionName(value);
  if(decision==='selected_many'){
    const {proposalIds}=fields(value,['decision','proposalIds']);
    return {decision,proposalIds:manyIds(proposalIds,proposalIdValue)};
  }
  if(decision==='undo_many'){
    const {operationIds}=fields(value,['decision','operationIds']);
    return {decision,operationIds:manyIds(operationIds,operationIdValue)};
  }
  return parseChoice(value);
}

function simpleChoice(value:unknown,proposalId:string,rowIds:unknown):ReviewChoice {
  if(rowIds!==undefined) invalidPreference();
  const decision=decisionOf(value,'selected','future','link','keep_separate');
  return {decision,proposalId};
}

export function parseReview(body:Record<string,unknown>):HousekeepingRequest {
  const base={operation:'housekeeping'} as const;
  const common=['operation','version','action'];
  const {action}=body;
  switch(action){
    case 'list':
      fields(body,[...common,'suggestionIds','moves']);
      return {...base,action,suggestionIds:ids(body.suggestionIds??[]),moves:body.moves===true};
    case 'history':
      fields(body,[...common,'offset']);
      return {...base,action,offset:integer(body.offset??0,0)};
    case 'preview':
      fields(body,[...common,'choice']);
      return {...base,action,choice:parseSelection(body.choice)};
    case 'apply':
      fields(body,[...common,'choice','consent','proof']);
      if(body.consent!==true) invalidPreference();
      return {...base,action,choice:parseSelection(body.choice),consent:true,proof:parseProof(body.proof)};
    default: invalidPreference();
  }
}
