import { sameBankReference, unmodifiedAlert } from './reconciliation-shared';
import { publishReview, reviewStateGuard } from './review-publication';
import {
  expectedAlertShape, provenanceBasis, readReviewAlert, readReviewProjection, readReviewTransaction, reviewProjectionGuard,
  reviewReject, reviewTransactionGuard, type NewReview, type ReviewAlertRow, type ReviewProjectionRow, type ReviewTransaction,
} from './reconciliation-review-state';

interface CancellationTarget {
  eventId: string;
  alert: ReviewAlertRow;
  projection: ReviewProjectionRow;
  transaction: ReviewTransaction;
  allocation: number;
  targetAmount: number;
}

function sameInstrument(left: ReviewAlertRow, right: ReviewAlertRow) {
  if (left.source_profile_id !== right.source_profile_id) return false;
  if ((left.instrument_hint_kind ?? null) !== (right.instrument_hint_kind ?? null)) return false;
  return (left.instrument_hint_value ?? null) === (right.instrument_hint_value ?? null);
}

function requireLifecycleScope(left: ReviewAlertRow, right: ReviewAlertRow) {
  if (!left.account_id || left.account_id !== right.account_id) reviewReject('account_mismatch', 'Lifecycle events must share one ledger account.');
  if (left.ledger_id !== right.ledger_id) reviewReject('account_mismatch', 'Lifecycle events must share one ledger account.');
  if (!sameInstrument(left, right)) reviewReject('instrument_mismatch', 'Lifecycle events must share the same source instrument.');
  if (!left.event_money_currency || left.event_money_currency !== right.event_money_currency) reviewReject('currency_mismatch', 'Lifecycle events must share one currency.');
}

function cancellationEventsMatch(alert: ReviewAlertRow, target: ReviewAlertRow) {
  if (alert.event_type !== 'authorization_reversal' || alert.direction !== 'none') return false;
  return target.event_type === 'purchase_notice' && target.direction === 'outflow';
}

function requireCancellationEvidence(review: NewReview, target: ReviewAlertRow) {
  if (review.input.evidenceBasis !== 'bank_reference') return;
  if (!sameBankReference(review.alert.bank_reference, target.bank_reference)) {
    reviewReject('evidence_mismatch', 'Bank-reference lifecycle evidence requires the same non-empty reference on both events.');
  }
}

function readCancellationMoney(review: NewReview, target: ReviewAlertRow) {
  const sourceShape = expectedAlertShape(review.alert);
  const targetShape = expectedAlertShape(target);
  if (!sourceShape || !targetShape) reviewReject('invalid_cancellation', 'Lifecycle event money is not a supported cancellation shape.');
  requireCancellationEvidence(review, target);
  const allocation = readCancellationAllocation(review, sourceShape.currency);
  if (allocation > sourceShape.amountMinor || allocation > targetShape.amountMinor) reviewReject('allocation_exceeds_event', 'Cancellation allocation exceeds an event amount.');
  if (review.relation === 'cancels' && allocation !== targetShape.amountMinor) reviewReject('invalid_cancellation', 'A full cancellation must allocate the entire purchase amount.');
  return { allocation, targetAmount: targetShape.amountMinor };
}

function readCancellationAllocation({ input, allocation }: NewReview, currency: string) {
  if (allocation === null || input.allocatedCurrency !== currency) reviewReject('currency_mismatch', 'Cancellation allocation must match both lifecycle events.');
  return allocation;
}

function matchesCancellationTransaction(transaction: ReviewTransaction, alert: ReviewAlertRow) {
  if (transaction.source !== 'alert' || transaction.account_id !== alert.account_id) return false;
  if (transaction.currency !== alert.event_money_currency || transaction.kind !== 'expense') return false;
  return Math.sign(transaction.amount_minor) === -1;
}

async function cancellationTransaction(review: NewReview, projection: ReviewProjectionRow) {
  if (projection.revision >= review.input.revision) reviewReject('stale_revision', 'The target projection revision is not behind this review.');
  if (!projection.transaction_id) reviewReject('target_missing', 'The lifecycle target has no alert transaction to adjust.');
  const transaction = await readReviewTransaction(review, projection.transaction_id);
  if (!transaction || !matchesCancellationTransaction(transaction, review.alert)) reviewReject('transaction_mismatch', 'The lifecycle target transaction is outside the alert shape.');
  return transaction;
}

async function readCancellationTarget(review: NewReview, targetEventId: string): Promise<CancellationTarget> {
  const { input, alert } = review;
  if (targetEventId === input.alertEventId) reviewReject('invalid_target', 'An alert cannot be linked to itself.');
  const target = await readReviewAlert(review, targetEventId);
  const projection = await readReviewProjection(review, targetEventId);
  if (!target || !projection) reviewReject('target_missing', 'The lifecycle target alert or projection does not exist.');
  requireLifecycleScope(alert, target);
  if (!cancellationEventsMatch(alert, target)) reviewReject('invalid_cancellation', 'Only an authorization reversal may cancel a purchase notice.');
  const money = readCancellationMoney(review, target);
  const transaction = await cancellationTransaction(review, projection);
  return { eventId: targetEventId, alert: target, projection, transaction, ...money };
}

async function priorCancellationAllocation({ db, context, input }: NewReview, targetEventId: string) {
  const priorFrom = await db.prepare(`SELECT COALESCE(SUM(allocated_amount_minor), 0) AS amount, COUNT(*) AS count
    FROM alert_event_links WHERE ledger_id = ? AND from_event_id = ? AND relation IN ('cancels', 'partially_reverses')`).bind(context.ledgerId, input.alertEventId).first<{ amount: number; count: number }>();
  if ((priorFrom?.count ?? 0) > 0) reviewReject('duplicate_allocation', 'An authorization reversal may have only one durable allocation.');
  const priorTarget = await db.prepare(`SELECT COALESCE(SUM(allocated_amount_minor), 0) AS amount
    FROM alert_event_links WHERE ledger_id = ? AND to_event_id = ? AND relation IN ('cancels', 'partially_reverses')`).bind(context.ledgerId, targetEventId).first<{ amount: number }>();
  return priorTarget?.amount ?? 0;
}

function voidPurchase(review: NewReview, target: CancellationTarget) {
  const { db, context, input, alert, statements } = review;
  const { transaction: targetTransaction, projection: targetProjection } = target;
  statements.push(db.prepare(`UPDATE transactions SET status = 'needs_review', updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND ledger_id = ? AND source = 'alert' AND account_id = ?`).bind(targetTransaction.id, context.ledgerId, alert.account_id));
  statements.push(db.prepare(`UPDATE alert_projections SET state = 'voided', transaction_id = CASE WHEN EXISTS (SELECT 1 FROM annotation_revisions WHERE transaction_id = ? AND ledger_id = alert_projections.ledger_id) OR EXISTS (SELECT 1 FROM transaction_overrides WHERE transaction_id = alert_projections.transaction_id AND ledger_id = alert_projections.ledger_id) THEN transaction_id ELSE NULL END,
      reason_codes_json = ?, counted_currency = NULL, counted_amount_minor = NULL, revision = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND ledger_id = ? AND revision = ?`).bind(targetTransaction.id, JSON.stringify(['cancelled']), input.revision, targetProjection.id, context.ledgerId, targetProjection.revision));
  statements.push(db.prepare(`DELETE FROM transactions
    WHERE id = ? AND ledger_id = ? AND source = 'alert'
      AND ${unmodifiedAlert}
      AND NOT EXISTS (SELECT 1 FROM alert_projections other WHERE other.transaction_id = ? AND other.ledger_id = transactions.ledger_id)
      AND NOT EXISTS (SELECT 1 FROM alert_event_links existing WHERE existing.to_transaction_id = ? AND existing.ledger_id = transactions.ledger_id)`)
    .bind(targetTransaction.id, context.ledgerId, targetTransaction.id, targetTransaction.id, targetTransaction.id));
}

function updateRemainingPurchase(review: NewReview, target: CancellationTarget, remaining: number) {
  const { db, context, input, statements } = review;
  const { projection: targetProjection, alert: { event_money_currency: currency } } = target;
  statements.push(db.prepare(`UPDATE alert_projections SET state = 'provisional', reason_codes_json = ?, counted_currency = ?, counted_amount_minor = ?, revision = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND ledger_id = ? AND revision = ?`).bind(JSON.stringify([]), currency, remaining, input.revision, targetProjection.id, context.ledgerId, targetProjection.revision));
}

function writeCancellationAllocation(review: NewReview, target: CancellationTarget, previousAllocation: number, remaining: number) {
  const { db, context, input, alert, relation, statements } = review;
  const { transaction: targetTransaction, projection: targetProjection, allocation } = target;
  statements.push(reviewProjectionGuard(review, targetProjection), reviewTransactionGuard(review, targetTransaction));
  statements.push(reviewStateGuard(db, context, `NOT EXISTS (SELECT 1 FROM alert_event_links
    WHERE ledger_id=? AND from_event_id=? AND relation IN ('cancels','partially_reverses'))
    AND (SELECT COALESCE(SUM(allocated_amount_minor),0) FROM alert_event_links
      WHERE ledger_id=? AND to_event_id=? AND relation IN ('cancels','partially_reverses'))=?`,
    [context.ledgerId,input.alertEventId,context.ledgerId,target.eventId,previousAllocation]));
  statements.push(db.prepare(`INSERT INTO alert_event_links
    (id, ledger_id, from_event_id, to_event_id, relation, allocated_currency, allocated_amount_minor, evidence_basis, revision)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(input.id, context.ledgerId, input.alertEventId, target.eventId, relation, input.allocatedCurrency, allocation, input.evidenceBasis, input.revision));
  statements.push(db.prepare(`UPDATE transactions SET amount_minor = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND ledger_id = ? AND source = 'alert' AND account_id = ?`).bind(remaining === 0 ? 0 : -remaining, targetTransaction.id, context.ledgerId, alert.account_id));
}

function finishCancellation(review: NewReview, targetProjection: ReviewProjectionRow) {
  const { db, context, input, projection, statements } = review;
  statements.push(db.prepare(`INSERT INTO alert_projection_provenance
    (id, ledger_id, projection_id, source_kind, source_id, basis, revision)
    VALUES (?, ?, ?, 'alert', ?, ?, ?)`)
    .bind(`${targetProjection.id}:lifecycle:${input.alertEventId}:${input.revision}`, context.ledgerId, targetProjection.id, input.alertEventId, provenanceBasis(input.evidenceBasis), input.revision));
  statements.push(db.prepare(`UPDATE alert_projections SET state = 'non_spending', reason_codes_json = ?, counted_currency = NULL, counted_amount_minor = NULL, revision = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND ledger_id = ? AND revision = ?`).bind(JSON.stringify(['non_spending_event']), input.revision, projection.id, context.ledgerId, projection.revision));
  statements.push(db.prepare(`INSERT INTO alert_projection_provenance
    (id, ledger_id, projection_id, source_kind, source_id, basis, revision)
    VALUES (?, ?, ?, 'review', ?, ?, ?)`)
    .bind(`${projection.id}:lifecycle:${input.id}:${input.revision}`, context.ledgerId, projection.id, input.id, provenanceBasis(input.evidenceBasis), input.revision));
}

function remainingPurchaseAmount(target: CancellationTarget, previousAllocation: number) {
  const { targetAmount, allocation, transaction } = target;
  if (previousAllocation + allocation > targetAmount) reviewReject('allocation_exceeds_event', 'Lifecycle allocations cannot exceed the purchase amount.');
  if (Math.abs(transaction.amount_minor) !== targetAmount - previousAllocation) reviewReject('arithmetic_conflict', 'The stored alert transaction does not match prior lifecycle allocations.');
  return targetAmount - previousAllocation - allocation;
}

export async function applyCancellationReview(review: NewReview, targetAlertEventId: string) {
  const { db, context, input, relation, statements } = review;
  const target = await readCancellationTarget(review, targetAlertEventId);
  const previousAllocation = await priorCancellationAllocation(review, targetAlertEventId);
  const remaining = remainingPurchaseAmount(target, previousAllocation);
  writeCancellationAllocation(review, target, previousAllocation, remaining);
  if (remaining === 0) voidPurchase(review, target);
  else updateRemainingPurchase(review, target, remaining);
  finishCancellation(review, target.projection);
  await publishReview(db, context, statements);
  return { alertEventId: input.alertEventId, targetAlertEventId, transactionId: target.transaction.id, relation, replayed: false, projectionSuperseded: false, remainingAmountMinor: remaining };
}
