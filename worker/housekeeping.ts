import type {HousekeepingRequest,HousekeepingResponse,ReviewChoice,ReviewDisclosure,ReviewSelection} from '../shared/housekeeping';
import {parseReview} from '../shared/housekeeping';
import type {PulseProof} from '../shared/pulse-operations';
import {signGatewayBody} from './ai-egress-auth';
import {json,type Route} from './ai-http-common';
import {categoryDigest} from './category-identities';
import {financialAuthorityPredicate} from './financial-authority';
import {proposals,readEvidence,type Evidence} from './housekeeping-evidence';
import {manyOperationIds,prepareMany,publishMany,type ManyDecision} from './housekeeping-many';
import {disclosure,previous,publishHousekeeping,readHistory,reviewRows,reversible} from './housekeeping-publication';
import {prepareUndoMany,publishUndoMany,type UndoManyDecision} from './housekeeping-undo-many';
import {sharedCategories} from './shared-categories';
import {isReviewStateConflict} from './review-publication';
import {LedgerAccessError} from './tenant-context';

type Guard=ReturnType<typeof financialAuthorityPredicate>;
type Command=Extract<HousekeepingRequest,{choice:ReviewSelection}>;
type Decision=
  | {kind:'single';evidence:Evidence;review:ReviewDisclosure;disclosure:ReviewDisclosure;undoId?:string}
  | ManyDecision
  | UndoManyDecision;
const stale=()=>json({code:'preview_changed',message:'This change was not accepted. Refresh, check the details, then try again.'},409);
const base={version:1,operation:'housekeeping'} as const;
const success=(value:HousekeepingResponse)=>json({...base,...value});

async function prepareUndo(route:Route,choice:Extract<ReviewChoice,{decision:'undo'}>):Promise<Decision|undefined> {
  const prior=await previous(route,choice.operationId);
  if(!prior || prior.undoneAt!==null) return;
  const review=prior.disclosure;
  const evidence=await readEvidence(route,review.proposal.rows.map(row=>row.id));
  if(!await reversible(prior,evidence)) return;
  return {kind:'single',evidence,review,disclosure:disclosure(evidence,review.proposal,choice,review),undoId:choice.operationId};
}

async function prepareSingle(route:Route,choice:Exclude<ReviewChoice,{decision:'undo'}>):Promise<Decision|undefined> {
  const evidence=await readEvidence(route);
  const offered=[...await proposals(evidence),...await sharedCategories(evidence)];
  const proposal=offered.find(item=>item.id===choice.proposalId);
  if(!proposal) return;
  const selected=reviewRows(proposal,choice,evidence);
  if(!selected) return;
  const review=disclosure(evidence,selected,choice);
  return {kind:'single',evidence,review,disclosure:review};
}

async function prepare(route:Route,choice:ReviewSelection):Promise<Decision|null> {
  if(choice.decision==='selected_many') return prepareMany(route,choice);
  if(choice.decision==='undo_many') return prepareUndoMany(route,choice);
  if(choice.decision==='undo') return await prepareUndo(route,choice)??null;
  return await prepareSingle(route,choice)??null;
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

function receiptMany(operationId:string,operationIds:string[],undone:boolean) {
  return success({...base,action:'apply',operationId,undone,operationIds});
}

async function retryMany(route:Route,proof:PulseProof,proposalIds:string[],key:string) {
  const ids=await manyOperationIds(proof.nonce,proposalIds);
  if(!await previous(route,ids[0])) return;
  const saved=await Promise.all(ids.map(id=>previous(route,id)));
  const entries=saved.filter((item):item is NonNullable<typeof item>=>Boolean(item));
  if(entries.length!==ids.length || entries.some(item=>item.retryKey!==key)) return stale();
  return receiptMany(proof.nonce,ids,entries.every(item=>item.undoneAt!==null));
}

async function retryUndo(route:Route,operationId:string,key:string) {
  const saved=await previous(route,operationId);
  if(!saved || saved.undoneAt===null) return;
  if(key!==saved.undoKey) return stale();
  return receipt(operationId,true);
}

async function retrySingle(route:Route,choice:ReviewChoice,proof:PulseProof,key:string) {
  if(choice.decision==='undo') return retryUndo(route,choice.operationId,key);
  const saved=await previous(route,proof.nonce);
  if(!saved) return;
  if(key!==saved.retryKey) return stale();
  return receipt(proof.nonce,saved.undoneAt!==null);
}

async function retryUndoMany(route:Route,choice:{operationIds:string[]},proof:PulseProof,key:string) {
  const saved=await Promise.all(choice.operationIds.map(id=>previous(route,id)));
  if(saved.some(item=>!item || item.undoneAt===null)) return;
  const entries=saved.filter((item):item is NonNullable<typeof item>=>Boolean(item));
  if(entries.some(item=>item.undoKey!==key)) return stale();
  return receiptMany(proof.nonce,choice.operationIds,true);
}

async function retry(route:Route,command:Command,key:string) {
  if(command.action!=='apply') return;
  const {choice,proof}=command;
  if(choice.decision==='selected_many') return retryMany(route,proof,choice.proposalIds,key);
  if(choice.decision==='undo_many') return retryUndoMany(route,choice,proof,key);
  return retrySingle(route,choice,proof,key);
}

function previewResponse(decision:Decision,proof:PulseProof) {
  if(decision.kind==='many') return success({...base,action:'preview',proof,disclosure:decision.reviews[0],disclosures:decision.reviews});
  if(decision.kind==='undoMany') return success({...base,action:'preview',proof,disclosure:decision.disclosures[0],disclosures:decision.disclosures});
  return success({...base,action:'preview',proof,disclosure:decision.disclosure});
}

function signedPayload(scope:string,nonce:string,decision:Decision) {
  if(decision.kind==='many') return [scope,nonce,decision.reviews,decision.choice];
  if(decision.kind==='undoMany') return [scope,nonce,decision.disclosures,decision.choice];
  return [scope,nonce,decision.disclosure,decision.review.choice];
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
  const previewHash=await signGatewayBody(key,String(expiresAt),JSON.stringify(signedPayload(scope,nonce,decision)));
  if(!proof) return previewResponse(decision,{nonce,expiresAt,previewHash});
  if(proof.previewHash!==previewHash || expiresAt<=now) return stale();
  return commit(route,command,decision,{guard,proof,retryKey,signal:request.signal});
}

function isRetryableConflict(error:unknown) {
  return isReviewStateConflict(error) || /UNIQUE constraint failed: (manual_transaction_matches|pulse_review_operations|merchant_aliases)/.test(String(error));
}

type CommitContext={
  guard:Guard;proof:PulseProof;retryKey:string;signal:AbortSignal;
};

async function commit(route:Route,command:Command,decision:Decision,context:CommitContext){
  try {
    if(decision.kind==='many'){
      await publishMany(route,{...context,evidence:decision.evidence,reviews:decision.reviews,choice:decision.choice});
    }else if(decision.kind==='undoMany'){
      await publishUndoMany(route,{...context,evidence:decision.evidence,reviews:decision.reviews,choice:decision.choice});
    }else{
      await publishHousekeeping(route,{...context,evidence:decision.evidence,review:decision.review,undoId:decision.undoId});
    }
  } catch(error) {
    if(!isRetryableConflict(error)) throw error;
    return await retry(route,command,context.retryKey)??stale();
  }
  if(decision.kind==='many'){
    const ids=await manyOperationIds(context.proof.nonce,decision.choice.proposalIds);
    return receiptMany(context.proof.nonce,ids,false);
  }
  if(decision.kind==='undoMany') return receiptMany(context.proof.nonce,decision.choice.operationIds,true);
  return receipt(decision.undoId??context.proof.nonce,Boolean(decision.undoId));
}

async function suggestions(route:Route,{moves,suggestionIds}:Extract<HousekeepingRequest,{action:'list'}>) {
  const evidence=await readEvidence(route);
  return moves?sharedCategories(evidence):proposals(evidence,suggestionIds);
}

export async function housekeepingOperation(request:Request,route:Route,body:Record<string,unknown>,guard:Guard) {
  const command=parseReview(body);
  if(request.signal.aborted) return stale();
  await authorize(route,guard);
  let response:Response;
  switch(command.action){
    case 'list': response=success({...base,action:'list',proposals:await suggestions(route,command)});break;
    case 'history': response=success({...base,action:'history',history:await readHistory(route,command.offset)});break;
    case 'preview': case 'apply': response=await decide(request,route,guard,command);break;
  }
  await authorize(route,guard);
  return response;
}
