import type { CurrencyCode, D1Database, D1Statement } from './db-types';
import type { FinancialContext } from './financial-authority';
import { ReconciliationReviewError } from './reconciliation-shared';
import { reviewStateGuard } from './review-publication';

export interface AlertReviewInput {
  id: string;
  alertEventId: string;
  targetAlertEventId?: string;
  statementTransactionId?: string;
  candidateTransactionId?: string;
  relation?: 'confirms' | 'refund_of' | 'cancels' | 'partially_reverses' | 'possible_duplicate';
  allocatedCurrency?: CurrencyCode | null;
  allocatedAmountMinor?: number | null;
  evidenceBasis: 'bank_reference' | 'user_review';
  revision: number;
}

export interface ReviewAlertRow {
  event_id: string;
  ledger_id: string;
  account_id: string | null;
  source_profile_id: string;
  instrument_hint_kind: string | null;
  instrument_hint_value: string | null;
  event_type: string;
  direction: string;
  event_money_currency: string | null;
  event_money_amount_minor: number | null;
  bank_reference: string | null;
}

export interface ReviewProjectionRow {
  id: string;
  event_id: string;
  transaction_id: string | null;
  state: string;
  revision: number;
  counted_currency: string | null;
  counted_amount_minor: number | null;
}

export interface ReviewSourceRow {
  id: string;
  ledger_id: string;
  source_kind: string;
  account_id: string;
  bank_reference: string | null;
}

export interface ReviewTransaction {
  id: string;
  account_id: string;
  currency: string;
  amount_minor: number;
  kind: string;
  status: string;
  source: string;
}

export type ReviewRelation = NonNullable<AlertReviewInput['relation']>;
const cancellationRelations: ReadonlySet<ReviewRelation> = new Set<ReviewRelation>(['cancels', 'partially_reverses']);
export const statementRelations: ReadonlySet<ReviewRelation> = new Set<ReviewRelation>(['confirms', 'possible_duplicate', 'refund_of']);

export interface ReviewScope {
  db: D1Database;
  context: FinancialContext;
}

export interface ReviewRequest extends ReviewScope {
  input: AlertReviewInput;
  relation: ReviewRelation;
  allocation: number | null;
}

export interface NewReview extends ReviewRequest {
  alert: ReviewAlertRow;
  projection: ReviewProjectionRow;
  statements: D1Statement[];
}

function isPositiveAmount(amount: number | null): amount is number {
  return typeof amount === 'number' && Number.isSafeInteger(amount) && amount > 0;
}

export function reviewReject(code: string, message: string): never {
  throw new ReconciliationReviewError(code, message);
}

function alertKind(eventType: string) {
  if (eventType === 'refund_notice') return 'refund';
  return eventType === 'fee_notice' ? 'fee' : 'expense';
}

function alertSign(direction: string) {
  if (direction === 'inflow') return 1;
  return direction === 'outflow' ? -1 : 0;
}

export function expectedAlertShape(alert: ReviewAlertRow) {
  const { event_money_currency: currency, event_money_amount_minor: amountMinor } = alert;
  if (!currency || !isPositiveAmount(amountMinor)) return null;
  return { kind: alertKind(alert.event_type), sign: alertSign(alert.direction), currency, amountMinor };
}

export function matchesAlertShape(transaction: ReviewTransaction, shape: NonNullable<ReturnType<typeof expectedAlertShape>>) {
  if (transaction.currency !== shape.currency || transaction.kind !== shape.kind) return false;
  return Math.sign(transaction.amount_minor) === shape.sign && Math.abs(transaction.amount_minor) === shape.amountMinor;
}

export function provenanceBasis(evidenceBasis: AlertReviewInput['evidenceBasis']): 'alert_event' | 'user_review' {
  return evidenceBasis === 'bank_reference' ? 'alert_event' : 'user_review';
}

export function reviewTargetSource({ db, context }: ReviewScope, transactionId: string) {
  return db.prepare(`SELECT id, ledger_id, source_kind, account_id, bank_reference
    FROM transaction_source_records
    WHERE ledger_id = ? AND transaction_id = ?
    ORDER BY CASE WHEN source_kind = 'statement' THEN 0 ELSE 1 END, id LIMIT 1`)
    .bind(context.ledgerId, transactionId).first<ReviewSourceRow>();
}

export function readReviewAlert({ db, context }: ReviewScope, id: string) {
  return db.prepare(`SELECT event_id, ledger_id, account_id, source_profile_id, instrument_hint_kind, instrument_hint_value,
      event_type, direction, event_money_currency, event_money_amount_minor, bank_reference
    FROM alert_events WHERE event_id = ? AND ledger_id = ? LIMIT 1`).bind(id, context.ledgerId).first<ReviewAlertRow>();
}

export function readReviewProjection({ db, context }: ReviewScope, id: string) {
  return db.prepare(`SELECT id, event_id, transaction_id, state, revision, counted_currency, counted_amount_minor
    FROM alert_projections WHERE event_id = ? AND ledger_id = ? LIMIT 1`).bind(id, context.ledgerId).first<ReviewProjectionRow>();
}

export function readReviewTransaction({ db, context }: ReviewScope, id: string | undefined) {
  return db.prepare(`SELECT id, account_id, currency, amount_minor, kind, status, source
      FROM effective_transactions WHERE id = ? AND ledger_id = ? LIMIT 1`).bind(id, context.ledgerId).first<ReviewTransaction>();
}

export function reviewProjectionGuard({ db, context }: ReviewScope, row: ReviewProjectionRow) {
  return reviewStateGuard(db, context, `EXISTS (SELECT 1 FROM alert_projections
    WHERE id=? AND ledger_id=? AND event_id=? AND revision=? AND state=? AND transaction_id IS ?
      AND counted_currency IS ? AND counted_amount_minor IS ? AND (transaction_id IS NULL OR EXISTS (SELECT 1 FROM effective_transactions visible WHERE visible.ledger_id=alert_projections.ledger_id AND visible.id=alert_projections.transaction_id)))`, [
    row.id, context.ledgerId, row.event_id, row.revision, row.state,
    row.transaction_id, row.counted_currency, row.counted_amount_minor,
  ]);
}

export function reviewTransactionGuard({ db, context }: ReviewScope, row: ReviewTransaction) {
  return reviewStateGuard(db, context, `EXISTS (SELECT 1 FROM effective_transactions
    WHERE id=? AND ledger_id=? AND account_id=? AND currency=?
      AND amount_minor=? AND kind=? AND status=? AND source=?)`, [
    row.id, context.ledgerId, row.account_id, row.currency,
    row.amount_minor, row.kind, row.status, row.source,
  ]);
}

function validateAllocation(input: AlertReviewInput, required: boolean) {
  const currency = input.allocatedCurrency ?? null;
  const amount = input.allocatedAmountMinor ?? null;
  if ((currency === null) !== (amount === null)) reviewReject('invalid_allocation', 'Allocation currency and amount must be supplied together.');
  if (amount === null) {
    if (required) reviewReject('invalid_allocation', 'This lifecycle relation requires an allocation.');
    return null;
  }
  if (!isPositiveAmount(amount)) reviewReject('invalid_allocation', 'Allocated review money must be a positive safe integer.');
  return amount;
}

function hasTransactionTarget(input: AlertReviewInput) {
  return Boolean(input.statementTransactionId || input.candidateTransactionId);
}

function selectsAlertTarget(input: AlertReviewInput) {
  if (input.targetAlertEventId) {
    if (hasTransactionTarget(input)) throw new RangeError('A review cannot target both an alert event and a transaction.');
    return true;
  }
  if (!input.statementTransactionId) throw new RangeError('A review needs a target alert event or statement transaction.');
  return false;
}

function validateReviewTarget(input: AlertReviewInput, isCancellation: boolean) {
  if (selectsAlertTarget(input) === isCancellation) return;
  throw new RangeError(isCancellation
    ? 'Lifecycle relations require an alert-event target.'
    : 'Only cancellation relations may target another alert event.');
}

function validateReviewIdentity(input: AlertReviewInput) {
  if (!input.id || !input.alertEventId) throw new RangeError('A review link needs an event and positive revision.');
  if (!isPositiveAmount(input.revision)) throw new RangeError('A review link needs an event and positive revision.');
}

function supportedReviewRelation(relation: ReviewRelation) {
  return cancellationRelations.has(relation) || statementRelations.has(relation);
}

function evidenceAllowed(basis: AlertReviewInput['evidenceBasis']) {
  return basis === 'bank_reference' || basis === 'user_review';
}

export function prepareReview(db: D1Database, context: FinancialContext, input: AlertReviewInput): ReviewRequest {
  validateReviewIdentity(input);
  const relation = input.relation ?? 'confirms';
  const isCancellation = cancellationRelations.has(relation);
  if (!supportedReviewRelation(relation)) throw new RangeError('Unsupported review relation.');
  validateReviewTarget(input, isCancellation);
  if (!evidenceAllowed(input.evidenceBasis)) throw new RangeError('Review evidence is invalid.');
  const requiresAllocation = isCancellation || relation === 'refund_of';
  const allocation = validateAllocation(input, requiresAllocation);
  if (!requiresAllocation && allocation !== null) reviewReject('invalid_allocation', 'Confirmation and duplicate links cannot allocate money.');
  return { db, context, input, relation, allocation };
}
