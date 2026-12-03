import type { D1Statement } from './db-types';
import { isReconciliationUniqueConflict, ReconciliationConflictError, sameBankReference, unmodifiedAlert } from './reconciliation-shared';
import { publishReview, reviewStateGuard } from './review-publication';
import {
  expectedAlertShape, matchesAlertShape, provenanceBasis, readReviewTransaction, reviewReject, reviewTargetSource,
  reviewTransactionGuard, statementRelations, type NewReview, type ReviewSourceRow, type ReviewTransaction,
} from './reconciliation-review-state';

function requireRefundShape(review: NewReview, target: ReviewTransaction) {
  const { alert, input } = review;
  if (!isRefundNotice(review) || !isRefundableStatement(target)) rejectRefundShape();
  if (!alert.event_money_currency || target.currency !== alert.event_money_currency) rejectRefundShape();
  requireRefundAmount(review, target);
  if (input.allocatedCurrency !== alert.event_money_currency) reviewReject('currency_mismatch', 'Refund allocation currency must match the alert.');
}

function requireRefundAmount(review: NewReview, target: ReviewTransaction) {
  const { alert, allocation } = review;
  if (allocation === null || allocation !== alert.event_money_amount_minor) rejectRefundShape();
  if (allocation > Math.abs(target.amount_minor)) rejectRefundShape();
}

function isRefundNotice({ alert }: NewReview) {
  return alert.event_type === 'refund_notice' && alert.direction === 'inflow';
}

function isRefundableStatement(target: ReviewTransaction) {
  if (target.source !== 'statement') return false;
  return target.kind !== 'refund' && target.amount_minor < 0;
}

function rejectRefundShape(): never {
  return reviewReject('transaction_mismatch', 'A refund review requires a positive refund allocated to a matching statement outflow.');
}

function requireStatementShape(review: NewReview, target: ReviewTransaction, source: ReviewSourceRow) {
  const { alert, relation } = review;
  if (target.source !== 'statement') reviewReject('target_scope_mismatch', 'This relation must target a statement transaction.');
  const shape = expectedAlertShape(alert);
  if (!shape || !statementSourceMatches(source, alert.ledger_id)) reviewReject('target_scope_mismatch', 'The review target is not a statement in this ledger.');
  if (source.account_id !== alert.account_id) reviewReject('account_mismatch', 'Alert and statement must belong to the same account.');
  if (!matchesAlertShape(target, shape)) reviewReject('transaction_mismatch', 'Alert and statement currency, amount, kind, and sign must match exactly.');
  if (relation === 'confirms' && !isDurableStatement(target)) reviewReject('target_state_mismatch', 'A confirmation must target a durable statement transaction.');
}

function statementSourceMatches(source: ReviewSourceRow, ledgerId: string) {
  return source.ledger_id === ledgerId && source.source_kind === 'statement';
}

function isDurableStatement(target: ReviewTransaction) {
  return target.status === 'confirmed' || target.status === 'needs_review';
}

function requireStatementEvidence(review: NewReview, source: ReviewSourceRow) {
  const { input, alert } = review;
  if (input.evidenceBasis !== 'bank_reference') return;
  if (!sameBankReference(alert.bank_reference, source.bank_reference)) {
    reviewReject('evidence_mismatch', 'Bank-reference evidence requires the same non-empty reference on the alert and statement.');
  }
}

async function readStatementTarget(review: NewReview) {
  const { db, context, input, alert, statements } = review;
  const targetTransaction = await readReviewTransaction(review, input.statementTransactionId);
  if (!targetTransaction) reviewReject('target_missing', 'The statement target transaction does not exist.');
  const targetSource = await reviewTargetSource(review, targetTransaction.id);
  if (targetTransaction.account_id !== alert.account_id || targetSource?.ledger_id !== context.ledgerId) {
    reviewReject('account_mismatch', 'Alert and statement must share the ledger account.');
  }
  statements.push(reviewTransactionGuard(review, targetTransaction));
  statements.push(reviewStateGuard(db, context, `EXISTS (SELECT 1 FROM transaction_source_records
    WHERE id=? AND ledger_id=? AND transaction_id=? AND account_id=?
      AND source_kind=? AND bank_reference IS ?)`, [
    targetSource.id, context.ledgerId, targetTransaction.id,
    targetSource.account_id, targetSource.source_kind, targetSource.bank_reference,
  ]));
  return { targetTransaction, targetSource };
}

function candidateBelongsToAlert(review: NewReview, transaction: ReviewTransaction) {
  const { alert } = review;
  if (transaction.account_id !== alert.account_id || transaction.source !== 'alert') return false;
  const shape = expectedAlertShape(alert);
  return Boolean(shape && matchesAlertShape(transaction, shape));
}

async function acceptCandidate(review: NewReview) {
  const { db, context, input, projection, statements } = review;
  if (!input.statementTransactionId || !input.candidateTransactionId) return;
  const candidate = await db.prepare(`SELECT id FROM statement_reconciliation_candidates
    WHERE ledger_id = ? AND statement_transaction_id = ? AND candidate_transaction_id = ? AND status = 'open' LIMIT 1`)
    .bind(context.ledgerId, input.statementTransactionId, input.candidateTransactionId).first<{ id: string }>();
  if (!candidate) reviewReject('candidate_mismatch', 'The selected candidate is no longer open.');
  const candidateTransaction = await readReviewTransaction(review, input.candidateTransactionId);
  if (!candidateTransaction || !candidateBelongsToAlert(review, candidateTransaction)) {
    reviewReject('candidate_mismatch', 'The selected alert candidate does not match the source alert.');
  }
  if (projection.transaction_id !== input.candidateTransactionId) reviewReject('candidate_mismatch', 'The candidate does not belong to this source projection.');
  statements.push(reviewTransactionGuard(review, candidateTransaction));
  statements.push(reviewStateGuard(db, context, `EXISTS (SELECT 1 FROM statement_reconciliation_candidates
    WHERE id=? AND ledger_id=? AND statement_transaction_id=? AND candidate_transaction_id=? AND status='open')`, [
    candidate.id, context.ledgerId, input.statementTransactionId, input.candidateTransactionId,
  ]));
  statements.push(db.prepare(`UPDATE statement_reconciliation_candidates SET status = 'accepted', evidence_basis = 'user_review', updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND ledger_id = ? AND status = 'open'`).bind(candidate.id, context.ledgerId));
}

function writeReviewLink(review: NewReview, targetTransaction: ReviewTransaction) {
  const { db, context, input, relation, allocation, projection, statements } = review;
  statements.push(db.prepare(`INSERT INTO alert_event_links
    (id, ledger_id, from_event_id, to_transaction_id, relation, allocated_currency, allocated_amount_minor, evidence_basis, revision)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(input.id, context.ledgerId, input.alertEventId, targetTransaction.id, relation, input.allocatedCurrency ?? null, allocation, input.evidenceBasis, input.revision));
  statements.push(db.prepare(`INSERT INTO alert_projection_provenance
    (id, ledger_id, projection_id, source_kind, source_id, basis, revision)
    VALUES (?, ?, ?, 'review', ?, ?, ?)`)
    .bind(`${projection.id}:review:${input.id}:${input.revision}`, context.ledgerId, projection.id, input.id, provenanceBasis(input.evidenceBasis), input.revision));
}

function retireAlertTransaction(review: NewReview, priorAlertTransactionId: string) {
  const { db, context, input, projection, statements } = review;
  statements.push(db.prepare(`UPDATE transactions SET status = 'needs_review', updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND ledger_id = ? AND source = 'alert'
      AND NOT (${unmodifiedAlert})`)
    .bind(priorAlertTransactionId, context.ledgerId, priorAlertTransactionId));
  statements.push(db.prepare(`DELETE FROM transactions
    WHERE id = ? AND ledger_id = ? AND source = 'alert'
      AND ${unmodifiedAlert}
      AND NOT EXISTS (SELECT 1 FROM alert_projections other WHERE other.transaction_id = ? AND other.id <> ? AND other.ledger_id = transactions.ledger_id)
      AND NOT EXISTS (SELECT 1 FROM alert_event_links existing WHERE existing.to_transaction_id = ? AND existing.ledger_id = transactions.ledger_id)
      AND EXISTS (SELECT 1 FROM alert_event_links confirmed WHERE confirmed.id = ? AND confirmed.relation = 'confirms' AND confirmed.ledger_id = transactions.ledger_id)`)
    .bind(priorAlertTransactionId, context.ledgerId, priorAlertTransactionId, priorAlertTransactionId, projection.id, priorAlertTransactionId, input.id));
}

function confirmStatement(review: NewReview, targetTransaction: ReviewTransaction, targetSource: ReviewSourceRow) {
  const { db, context, input, projection, statements } = review;
  statements.push(db.prepare(`UPDATE alert_projections SET state = 'superseded', transaction_id = ?, reason_codes_json = ?, counted_currency = NULL, counted_amount_minor = NULL, revision = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND ledger_id = ? AND revision = ?`).bind(targetTransaction.id, JSON.stringify(['confirmed_elsewhere']), input.revision, projection.id, context.ledgerId, projection.revision));
  statements.push(db.prepare(`UPDATE transactions SET status = 'confirmed', updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND ledger_id = ? AND source = 'statement' AND status IN ('needs_review', 'provisional')`).bind(targetTransaction.id, context.ledgerId));
  statements.push(db.prepare(`INSERT INTO alert_projection_provenance
    (id, ledger_id, projection_id, source_kind, source_id, basis, revision)
    VALUES (?, ?, ?, 'statement', ?, 'statement', ?)`)
    .bind(`${projection.id}:statement:${targetSource.id}:${input.revision}`, context.ledgerId, projection.id, targetSource.id, input.revision));
  const priorAlertTransactionId = projection.transaction_id;
  if (priorAlertTransactionId && priorAlertTransactionId !== targetTransaction.id) {
    retireAlertTransaction(review, priorAlertTransactionId);
  }
}

function advanceProjection({ db, context, input, projection, statements }: NewReview) {
  statements.push(db.prepare(`UPDATE alert_projections SET revision=?, updated_at=CURRENT_TIMESTAMP
    WHERE id=? AND ledger_id=? AND revision=?`).bind(input.revision, projection.id, context.ledgerId, projection.revision));
}

async function publishStatementReview({ db, context, statements, relation }: NewReview) {
  try {
    await publishReview(db, context, statements);
  } catch (error) {
    if (!isReconciliationUniqueConflict(error)) throw error;
    if (relation === 'confirms') reviewReject('target_already_confirmed', 'The alert or statement already has a durable confirmation. Review the existing link before retrying.');
    throw new ReconciliationConflictError('review_conflict', 'The review link conflicts with another durable review.');
  }
}

export async function applyStatementReview(review: NewReview) {
  const { input, relation } = review;
  const { targetTransaction, targetSource } = await readStatementTarget(review);
  if (!statementRelations.has(relation)) reviewReject('unsupported_relation', 'This relation is not supported for statement targets.');
  if (relation === 'refund_of') requireRefundShape(review, targetTransaction);
  else requireStatementShape(review, targetTransaction, targetSource);
  requireStatementEvidence(review, targetSource);
  await acceptCandidate(review);
  writeReviewLink(review, targetTransaction);
  const projectionSuperseded = relation === 'confirms';
  if (projectionSuperseded) confirmStatement(review, targetTransaction, targetSource);
  else advanceProjection(review);
  await publishStatementReview(review);
  return { alertEventId: input.alertEventId, transactionId: targetTransaction.id, relation, replayed: false, projectionSuperseded };
}
