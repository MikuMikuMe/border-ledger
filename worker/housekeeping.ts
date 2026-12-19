import type {HousekeepingRequest,HousekeepingResponse,ReviewChoice,ReviewDisclosure,HousekeepingProposal} from '../shared/housekeeping';
import {parseReview} from '../shared/housekeeping';
import {signGatewayBody} from './ai-egress-auth';
import {json,type Route} from './ai-http-common';
import {analysisInputError} from './ai-input-error';
import {categoryDigest} from './category-identities';
import {financialAuthorityPredicate} from './financial-authority';
import {proposals,readEvidence,type Evidence} from './housekeeping-evidence';
import {previous,publishHousekeeping,readHistory,reversible} from './housekeeping-publication';
import {merchantKey} from './merchant-aliases';
import {isReviewStateConflict} from './review-publication';
import {LedgerAccessError} from './tenant-context';

type Guard=ReturnType<typeof financialAuthorityPredicate>;
type Command=Extract<HousekeepingRequest,{choice:ReviewChoice}>;
const invalid=()=>analysisInputError('Invalid request body');
const stale=()=>json({code:'preview_changed',message:'The server rejected this request. Refresh the data and review before trying again.'},409);
const base={version:1,operation:'housekeeping'} as const;
const success=(value:HousekeepingResponse)=>json({...base,...value});

const allowedKinds:Record<ReviewChoice['decision'],readonly HousekeepingProposal['kind'][]>={
  selected:['alias','category'],
  link:['duplicate'],
  future:['alias'],
  keep_separate:['alias','category','duplicate'],
  undo:[],
};
function allowed(kind:HousekeepingProposal['kind'],choice:ReviewChoice) {
  return allowedKinds[choice.decision].includes(kind);
}

function futureScope(proposal:Extract<HousekeepingProposal,{kind:'alias'}>,{facts}:Evidence) {
  const key=merchantKey(proposal.alias);
  if(facts.excludedNames.some(name=>merchantKey(name)===key)) return;
  const visible=new Set(proposal.rows.map(row=>row.id));
  if(facts.payments.some(row=>merchantKey(row.merchant)===key && !visible.has(row.id))) return;
  return proposal;
}

function selectedRows(proposal:Extract<HousekeepingProposal,{kind:'alias'}>,rowIds:string[]) {
  const chosen=new Set(rowIds);
  const isAlias=(merchant:string)=>merchantKey(merchant)===merchantKey(proposal.alias);
  const selected=proposal.rows.filter(row=>isAlias(row.merchant) && chosen.has(row.id));
  if(chosen.size!==selected.length) throw invalid();
  return {...proposal,rows:proposal.rows.filter(row=>!isAlias(row.merchant) || chosen.has(row.id))};
}

function reviewRows(proposal:HousekeepingProposal,choice:ReviewChoice,evidence:Evidence) {
  if(!allowed(proposal.kind,choice)) throw invalid();
  if(choice.decision==='future' && proposal.kind==='alias') return futureScope(proposal,evidence);
  if(choice.decision!=='selected') return proposal;
  return grouping(proposal,choice);
}

function grouping(proposal:HousekeepingProposal,choice:Extract<ReviewChoice,{decision:'selected'}>){
  if(!choice.rowIds && !choice.reverse) return proposal;
  if(proposal.kind!=='alias') throw invalid();
  const group=choice.reverse?{...proposal,canonical:proposal.alias,alias:proposal.canonical}:proposal;
  return choice.rowIds?selectedRows(group,choice.rowIds):group;
}

function categoryImpact(proposal:HousekeepingProposal,decision:string,undo:boolean) {
  if(proposal.kind!=='category' || decision!=='selected') return {fromCategory:null,toCategory:null};
  const original=proposal.rows[0].category;
  return undo?{fromCategory:proposal.category,toCategory:original}:{fromCategory:original,toCategory:proposal.category};
}

function spendingDeltaMinor(row:HousekeepingProposal['rows'][number],decision:string,undo:boolean,currencyCovered:boolean) {
  if(!currencyCovered) return null;
  if(decision!=='link') return 0;
  return Math.abs(row.amountMinor)*(undo?1:-1);
}

function disclosure(evidence:Evidence,proposal:HousekeepingProposal,choice:ReviewChoice,prior?:ReviewDisclosure):ReviewDisclosure {
  const {revision,facts}=evidence;
  const {mode,currency,reportingTimezone}=facts;
  const row=proposal.rows[0], undo=Boolean(prior);
  const decision=prior?.choice.decision??choice.decision;
  const currencyCovered=currency===row.currency;
  return {proposal,choice,...evidence.scope,reportingTimezone,revision,budget:{mode,currency,revision:facts.revision,
    ...categoryImpact(proposal,decision,undo),startMonth:facts.startMonth,
    spendingDeltaMinor:spendingDeltaMinor(row,decision,undo,currencyCovered),currencyCovered}};
}

async function prepareUndo(route:Route,choice:Extract<ReviewChoice,{decision:'undo'}>) {
  const prior=await previous(route,choice.operationId);
  if(!prior || prior.undoneAt!==null) return;
  const review=prior.disclosure;
  const evidence=await readEvidence(route,review.proposal.rows.map(row=>row.id));
  if(!await reversible(prior,evidence)) return;
  return {evidence,review,disclosure:disclosure(evidence,review.proposal,choice,review),undoId:choice.operationId};
}

async function prepare(route:Route,choice:ReviewChoice) {
  if(choice.decision==='undo') return prepareUndo(route,choice);
  const evidence=await readEvidence(route);
  const proposal=(await proposals(evidence)).find(item=>item.id===choice.proposalId);
  if(!proposal) return;
  const selected=reviewRows(proposal,choice,evidence);
  if(!selected) return;
  const review=disclosure(evidence,selected,choice);
  return {evidence,review,disclosure:review};
}

async function authorize({db,context}:Route,guard:Guard) {
  const review=financialAuthorityPredicate(context,'ledger:review');
  const current=await db.prepare(`SELECT 1 WHERE ${guard.sql} AND ${review.sql}`).bind(...guard.bindings,...review.bindings).first();
  if(!current) throw new LedgerAccessError();
}

async function sessionBinding(request:Request,{context,sessionKey}:Route) {
  const session=request.headers.get('credentialType' in context?'authorization':'Cf-Access-Jwt-Assertion');
  if(!session || !sessionKey) throw new LedgerAccessError();
  const key=await categoryDigest(['pulse-housekeeping-v1',sessionKey]);
  return {key,scope:await categoryDigest([context,session])};
}

function receipt(operationId:string,undone:boolean) {
  return success({...base,action:'apply',operationId,undone});
}

async function retry(route:Route,command:Command,key:string) {
  if(command.action!=='apply') return;
  const {choice,proof}=command;
  const id=choice.decision==='undo'?choice.operationId:proof.nonce;
  const saved=await previous(route,id);
  if(!saved) return;
  if(choice.decision==='undo' && saved.undoneAt===null) return;
  const expected=choice.decision==='undo'?saved.undoKey:saved.retryKey;
  if(key!==expected) return stale();
  return receipt(id,saved.undoneAt!==null);
}

async function decide(request:Request,route:Route,guard:Guard,command:Command) {
  const {key,scope}=await sessionBinding(request,route);
  const proof=command.action==='apply'?command.proof:null;
  const retryKey=await categoryDigest([scope,command.choice,proof]);
  const prior=await retry(route,command,retryKey);
  if(prior) return prior;
  const decision=await prepare(route,command.choice);
  if(!decision) return stale();
  const now=Math.floor(Date.now()/1000);
  const {nonce,expiresAt}=proof??{nonce:crypto.randomUUID(),expiresAt:now+300};
  const payload=[scope,nonce,decision.disclosure,decision.review.choice];
  const previewHash=await signGatewayBody(key,String(expiresAt),JSON.stringify(payload));
  if(!proof) return success({...base,action:'preview',proof:{nonce,expiresAt,previewHash},disclosure:decision.disclosure});
  if(proof.previewHash!==previewHash || expiresAt<=now) return stale();
  return commit(route,command,{...decision,guard,proof,retryKey,signal:request.signal});
}

function isRetryableConflict(error:unknown) {
  return isReviewStateConflict(error) || /UNIQUE constraint failed: (manual_transaction_matches|pulse_review_operations|merchant_aliases)/.test(String(error));
}

async function commit(route:Route,command:Command,publication:Parameters<typeof publishHousekeeping>[1]){
  try {
    await publishHousekeeping(route,publication);
  } catch(error) {
    if(!isRetryableConflict(error)) throw error;
    return await retry(route,command,publication.retryKey)??stale();
  }
  return receipt(publication.undoId??publication.proof.nonce,Boolean(publication.undoId));
}

export async function housekeepingOperation(request:Request,route:Route,body:Record<string,unknown>,guard:Guard) {
  const command=parseReview(body);
  if(request.signal.aborted) return stale();
  await authorize(route,guard);
  let response:Response;
  switch(command.action){
    case 'list': response=success({...base,action:'list',proposals:await proposals(await readEvidence(route),command.suggestionIds)});break;
    case 'history': response=success({...base,action:'history',history:await readHistory(route,command.offset)});break;
    case 'preview': case 'apply': response=await decide(request,route,guard,command);break;
  }
  await authorize(route,guard);
  return response;
}
