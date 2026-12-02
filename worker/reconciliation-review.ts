import type { D1Database } from './db-types';
import { assertFinancialAuthority, immutableFinancialContext, type FinancialContext } from './financial-authority';
import { resolveAlertEventId } from './alert-identifiers';
import { isReviewStateConflict } from './review-publication';
import { ledgerScopedIdentifier } from './ledger-identifiers';
import { ReconciliationConflictError } from './reconciliation-shared';
import { applyCancellationReview } from './reconciliation-review-cancellation';
import { applyStatementReview } from './reconciliation-review-statement';
import {
  prepareReview, readReviewAlert, readReviewProjection, reviewProjectionGuard, reviewReject,
  type AlertReviewInput, type NewReview, type ReviewRequest,
} from './reconciliation-review-state';

export type { AlertReviewInput } from './reconciliation-review-state';

interface ReviewLinkRow {
  id: string;
  from_event_id: string;
  to_event_id: string | null;
  to_transaction_id: string | null;
  relation: string;
  allocated_currency: string | null;
  allocated_amount_minor: number | null;
  evidence_basis: string;
  revision: number;
}

function equalReviewTarget(existing: ReviewLinkRow, input: AlertReviewInput) {
  if (existing.from_event_id !== input.alertEventId) return false;
  return existing.to_event_id === (input.targetAlertEventId ?? null) &&
    existing.to_transaction_id === (input.statementTransactionId ?? null);
}

function equalReviewAllocation(existing: ReviewLinkRow, input: AlertReviewInput) {
  return existing.allocated_currency === (input.allocatedCurrency ?? null) &&
    existing.allocated_amount_minor === (input.allocatedAmountMinor ?? null);
}

function equalReviewLink(existing: ReviewLinkRow, { input, relation }: ReviewRequest) {
  if (!equalReviewTarget(existing, input) || existing.relation !== relation) return false;
  if (!equalReviewAllocation(existing, input)) return false;
  return existing.evidence_basis === input.evidenceBasis && existing.revision === input.revision;
}

async function replayReview(request: ReviewRequest) {
  const { db, context, input, relation } = request;
  const existingLink = await db.prepare(`SELECT id, from_event_id, to_event_id, to_transaction_id, relation, allocated_currency,
      allocated_amount_minor, evidence_basis, revision
    FROM alert_event_links WHERE id = ? AND ledger_id = ? LIMIT 1`).bind(input.id, context.ledgerId).first<ReviewLinkRow>();
  if (!existingLink) return null;
  if (!equalReviewLink(existingLink, request)) throw new ReconciliationConflictError('review_conflict', 'The review ID is already bound to different content.');
  return {
    alertEventId: input.alertEventId, targetAlertEventId: input.targetAlertEventId ?? null,
    transactionId: input.statementTransactionId ?? null, relation, replayed: true, projectionSuperseded: relation === 'confirms',
  };
}

async function readSourceReview(request: ReviewRequest): Promise<NewReview> {
  const { input } = request;
  const alert = await readReviewAlert(request, input.alertEventId);
  if (!alert?.account_id) reviewReject('alert_scope_mismatch', 'The source alert is not in this ledger account scope.');
  const projection = await readReviewProjection(request, input.alertEventId);
  if (!projection) reviewReject('projection_missing', 'The source alert has no durable projection.');
  if (input.revision <= projection.revision) reviewReject('stale_revision', 'The review revision must advance the alert projection.');
  return { ...request, alert, projection, statements: [reviewProjectionGuard(request, projection)] };
}

async function applyResolvedAlertReview(db: D1Database, context: FinancialContext, input: AlertReviewInput) {
  const request = prepareReview(db, context, input);
  const replay = await replayReview(request);
  if (replay) return replay;
  const review = await readSourceReview(request);
  return input.targetAlertEventId
    ? applyCancellationReview(review, input.targetAlertEventId)
    : applyStatementReview(review);
}

/**
 * Applies an explicit review decision without mutating immutable evidence.
 * All link, projection, arithmetic, provenance, and candidate changes share
 * one D1 batch so a review never exposes half a match.
 */
export async function applyAlertReview(db: D1Database, suppliedContext: FinancialContext, rawInput: AlertReviewInput) {
  const context = immutableFinancialContext(suppliedContext);
  const requested = { ...rawInput };
  await assertFinancialAuthority(db, context, 'ledger:review');
  try {
    const input = { ...requested,
      id: await ledgerScopedIdentifier(context, 'alert-review', requested.id),
      alertEventId: await resolveAlertEventId(db, context, requested.alertEventId),
      targetAlertEventId: requested.targetAlertEventId
        ? await resolveAlertEventId(db, context, requested.targetAlertEventId) : undefined,
    };
    const result = await applyResolvedAlertReview(db, context, input);
    await assertFinancialAuthority(db, context, 'ledger:review');
    return { ...result, alertEventId: requested.alertEventId, targetAlertEventId: requested.targetAlertEventId ?? null };
  } catch (error) {
    await assertFinancialAuthority(db, context, 'ledger:review');
    if (isReviewStateConflict(error)) reviewReject('stale_revision', 'The review state changed before publication.');
    throw error;
  }
}
