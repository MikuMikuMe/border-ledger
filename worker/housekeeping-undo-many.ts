import type {ReviewDisclosure,ReviewUndoManyChoice} from '../shared/housekeeping';
import type {PulseProof} from '../shared/pulse-operations';
import type {Route} from './ai-http-common';
import {analysisInputError} from './ai-input-error';
import type {D1Statement} from './db-types';
import type {financialAuthorityPredicate} from './financial-authority';
import type {Evidence} from './housekeeping-evidence';
import {readEvidence} from './housekeeping-evidence';
import {changeStatements,previous,reversible,undoJournalFor,undoManyDisclosure} from './housekeeping-publication';
import {publishReview,reviewStateGuard} from './review-publication';

/** One D1 batch counts once against the 1000 queries-per-invocation limit; stay far below it. */
export const MAX_BATCH_STATEMENTS=200;

export type UndoManyDecision={
  kind:'undoMany';evidence:Evidence;reviews:ReviewDisclosure[];disclosures:ReviewDisclosure[];choice:ReviewUndoManyChoice;
};

/**
 * Refuse a batch with too many statements for one D1 batch. SQL text is not readable
 * from a prepared statement, so size is bounded by the per-entry checkpoint check
 * (65400 bytes) in insertJournal/undoJournalFor, which runs before this in the publishers.
 */
export function assertBatchWithinLimits(statements:D1Statement[]) {
  if(statements.length>MAX_BATCH_STATEMENTS) throw analysisInputError('Invalid request body');
  return statements;
}

type UndoPrior=Awaited<ReturnType<typeof previous>>;

function claimUndoRows(priors:NonNullable<UndoPrior>[]) {
  const seen=new Set<string>();
  for(const prior of priors){
    for(const row of prior.disclosure.proposal.rows){
      if(seen.has(row.id)) throw analysisInputError('Invalid request body');
      seen.add(row.id);
    }
  }
  return seen;
}

async function loadPriors(route:Route,ids:string[]) {
  const priors=await Promise.all(ids.map(id=>previous(route,id)));
  if(priors.some(prior=>!prior || prior.undoneAt!==null)) return null;
  return priors as NonNullable<UndoPrior>[];
}

export async function prepareUndoMany(route:Route,choice:ReviewUndoManyChoice):Promise<UndoManyDecision|null> {
  const priors=await loadPriors(route,choice.operationIds);
  if(!priors) return null;
  claimUndoRows(priors);
  const rowIds=[...new Set(priors.flatMap(prior=>prior.disclosure.proposal.rows.map(row=>row.id)))];
  const evidence=await readEvidence(route,rowIds);
  for(const prior of priors){
    if(!await reversible(prior,evidence)) return null;
  }
  const reviews=priors.map(prior=>prior.disclosure);
  const disclosures=priors.map(prior=>undoManyDisclosure(evidence,prior.disclosure.proposal,prior.disclosure));
  return {kind:'undoMany',evidence,reviews,disclosures,choice};
}

export type UndoManyPublication={
  guard:ReturnType<typeof financialAuthorityPredicate>;evidence:Evidence;proof:PulseProof;
  reviews:ReviewDisclosure[];choice:ReviewUndoManyChoice;retryKey:string;signal:AbortSignal;
};

export async function publishUndoMany(route:Route,publication:UndoManyPublication) {
  const {guard,evidence,proof,reviews,choice,retryKey,signal}=publication;
  const {db,context}=route;
  const stamp=new Date().toISOString();
  const groups=await Promise.all(reviews.map(review=>changeStatements(route,review,true,stamp)));
  const writes=groups.flat();
  const journal=reviews.flatMap((review,index)=>undoJournalFor(route,review,retryKey,choice.operationIds[index]));
  signal.throwIfAborted();
  const statements:D1Statement[]=[
    reviewStateGuard(db,context,`unixepoch()<? AND ${guard.sql}`,[proof.expiresAt,...guard.bindings]),
    evidence.guard,
    ...writes,...journal,
  ];
  assertBatchWithinLimits(statements);
  await publishReview(db,context,statements);
}
