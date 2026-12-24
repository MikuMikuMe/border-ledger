import type {HousekeepingProposal,ReviewChoice,ReviewDisclosure,ReviewManyChoice} from '../shared/housekeeping';
import type {PulseProof} from '../shared/pulse-operations';
import type {Route} from './ai-http-common';
import {analysisInputError} from './ai-input-error';
import {categoryDigest} from './category-identities';
import {categoryTreeGuard} from './category-store';
import type {D1Statement} from './db-types';
import type {financialAuthorityPredicate} from './financial-authority';
import type {Evidence} from './housekeeping-evidence';
import {proposals,readEvidence} from './housekeeping-evidence';
import {changeStatements,disclosure,insertJournal,reviewRows} from './housekeeping-publication';
import {publishReview,reviewStateGuard} from './review-publication';
import {sharedCategories} from './shared-categories';
import {assertBatchWithinLimits} from './housekeeping-undo-many';

export type ManyDecision={kind:'many';evidence:Evidence;reviews:ReviewDisclosure[];choice:ReviewManyChoice};

export type ManyPublication={
  guard:ReturnType<typeof financialAuthorityPredicate>;evidence:Evidence;proof:PulseProof;
  reviews:ReviewDisclosure[];choice:ReviewManyChoice;retryKey:string;signal:AbortSignal;
};

/** A 36-character operation id for each suggestion, fixed by the proof nonce so a repeated apply finds the same rows. */
export async function manyOperationIds(nonce:string,proposalIds:string[]) {
  return Promise.all(proposalIds.map(async proposalId=>{
    const hex=await categoryDigest(['pulse-housekeeping-many-v1',nonce,proposalId]);
    return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20,32)}`;
  }));
}

function singleChoice(proposal:HousekeepingProposal):ReviewChoice {
  return proposal.kind==='duplicate'?{decision:'link',proposalId:proposal.id}:{decision:'selected',proposalId:proposal.id};
}

function claimRows(seen:Set<string>,rows:{id:string}[]) {
  for(const row of rows){
    if(seen.has(row.id)) throw analysisInputError('Invalid request body');
    seen.add(row.id);
  }
}

export async function prepareMany(route:Route,choice:ReviewManyChoice):Promise<ManyDecision|null> {
  const evidence=await readEvidence(route);
  const offered=[...await proposals(evidence),...await sharedCategories(evidence)];
  const byId=new Map(offered.map(item=>[item.id,item]));
  const seen=new Set<string>(), reviews:ReviewDisclosure[]=[];
  for(const proposalId of choice.proposalIds){
    const proposal=byId.get(proposalId);
    if(!proposal) return null;
    const base=singleChoice(proposal);
    const selected=reviewRows(proposal,base,evidence);
    if(!selected) return null;
    claimRows(seen,selected.rows);
    reviews.push(disclosure(evidence,selected,base));
  }
  return {kind:'many',evidence,reviews,choice};
}

export async function publishMany(route:Route,publication:ManyPublication) {
  const {guard,evidence,proof,reviews,choice,retryKey,signal}=publication;
  const {db,context}=route;
  const stamp=new Date().toISOString();
  const ids=await manyOperationIds(proof.nonce,choice.proposalIds);
  const groups=await Promise.all(reviews.map(review=>changeStatements(route,review,false,stamp)));
  const writes=groups.flat();
  const journal=await Promise.all(reviews.map((review,index)=>insertJournal(route,{
    review,proof,retryKey,operationId:ids[index],stamp,
  })));
  signal.throwIfAborted();
  const statements:D1Statement[]=[
    reviewStateGuard(db,context,`unixepoch()<? AND ${guard.sql}`,[proof.expiresAt,...guard.bindings]),
    categoryTreeGuard(db,context,evidence.tree.treeVersion),evidence.guard,
    ...writes,...journal,
  ];
  // insertJournal already ran assertCheckpointSize per entry; refuse an oversized batch.
  assertBatchWithinLimits(statements);
  await publishReview(db,context,statements);
}
