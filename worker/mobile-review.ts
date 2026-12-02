import { appendAnnotationRevision } from './annotation-store';
import { hashSecret } from './mobile-auth';
import type { D1Database, D1Statement } from './db-types';
import { applyAlertReview, ReconciliationConflictError, ReconciliationReviewError } from './reconciliation-store';
import { assertFinancialAuthority, immutableFinancialContext, type FinancialContext } from './financial-authority';
import { resolveAlertEventId } from './alert-identifiers';
import { reviewStateGuard, publishReview, isReviewStateConflict } from './review-publication';
import { tableExists, type AlertProjectionRow } from './mobile-alert-evidence';
import { annotationBody, boundedId, MobileReviewError, parseReviewBody, type LinkReviewInput } from './mobile-review-input';

export { readMobileAlertPage } from './mobile-alert-page';
export { MobileReviewError } from './mobile-review-input';

const LIFECYCLE_RELATIONS = new Set(['cancels', 'partially_reverses', 'replaces_authorization']);
const RECONCILIATION_NOT_FOUND = new Set(['alert_scope_mismatch', 'projection_missing', 'target_missing']);

interface AnnotationRow {
  id: string;
  ledger_id: string;
  transaction_id: string;
  revision: number;
  created_at: string;
}

function normalizeTimestamp(value: string | null | undefined) {
  if (!value) throw new MobileReviewError('temporarily_unavailable', 'The durable review acknowledgement is unavailable.', 503);
  const normalized = /Z$|[+-]\d{2}:\d{2}$/.test(value) ? value : `${value.replace(' ', 'T')}Z`;
  const timestamp = new Date(normalized);
  if (!Number.isFinite(timestamp.valueOf())) throw new MobileReviewError('temporarily_unavailable', 'The durable review acknowledgement is unavailable.', 503);
  return timestamp.toISOString();
}

async function readAlertProjection(db: D1Database, context: FinancialContext, eventId: string) {
  const row = await db.prepare(`SELECT p.id, p.event_id, p.transaction_id, p.state, p.revision, p.updated_at,
      p.reason_codes_json, p.counted_currency, p.counted_amount_minor
    FROM alert_projections p
    JOIN alert_events e ON e.event_id = p.event_id AND e.ledger_id = p.ledger_id
    WHERE p.ledger_id = ? AND p.event_id = ? AND (p.transaction_id IS NULL OR EXISTS (SELECT 1 FROM effective_transactions visible WHERE visible.ledger_id=p.ledger_id AND visible.id=p.transaction_id)) LIMIT 1`).bind(context.ledgerId, eventId).first<AlertProjectionRow>();
  await assertFinancialAuthority(db, context, 'ledger:review');
  return row;
}

function conflict(currentRevision: number): never {
  throw new MobileReviewError('revision_conflict', 'The review revision changed elsewhere.', 409, currentRevision);
}

function reviewable(row: AlertProjectionRow, expectedRevision: number, decision: ReturnType<typeof parseReviewBody>['decision']) {
  if (row.revision !== expectedRevision) conflict(row.revision);
  const linkable = decision === 'link' && row.state === 'provisional';
  if (row.state !== 'needs_review' && !linkable) {
    throw new MobileReviewError('not_reviewable', decision === 'link'
      ? 'Only provisional or needs_review alerts can be linked.'
      : 'Only needs_review alerts can be resolved.', 409, row.revision);
  }
}

function reviewTarget(relation: LinkReviewInput['relation'], targetId: string, candidateTransactionId: string | null) {
  if (LIFECYCLE_RELATIONS.has(relation)) return { targetAlertEventId: targetId };
  return { statementTransactionId: targetId, ...(candidateTransactionId ? { candidateTransactionId } : {}) };
}

async function openCandidateForReview(db: D1Database, context: FinancialContext, row: AlertProjectionRow, target: { targetId: string; candidateTransactionId: string | null }) {
  if (!row.transaction_id || !(await tableExists(db, 'statement_reconciliation_candidates'))) {
    throw new MobileReviewError('candidate_missing', 'A link review requires an open reconciliation candidate for this alert.', 409, row.revision);
  }
  const candidateId = target.candidateTransactionId ?? row.transaction_id;
  const candidate = await db.prepare(`SELECT c.id
    FROM statement_reconciliation_candidates c
    JOIN effective_transactions target ON target.id = c.statement_transaction_id AND target.ledger_id = c.ledger_id
    WHERE c.ledger_id = ? AND c.status = 'open'
      AND c.statement_transaction_id = ? AND c.candidate_transaction_id = ?
      AND target.source = 'statement'
      AND EXISTS (
        SELECT 1 FROM transaction_source_records source
        WHERE source.ledger_id = c.ledger_id AND source.source_kind = 'statement'
          AND source.transaction_id = target.id AND source.account_id = target.account_id
      )
    LIMIT 1`).bind(context.ledgerId, target.targetId, candidateId).first<{ id: string }>();
  await assertFinancialAuthority(db, context, 'ledger:review');
  if (!candidate) throw new MobileReviewError('candidate_missing', 'The selected candidate is no longer open for this alert.', 409, row.revision);
  return candidateId;
}

async function standaloneDecision(db: D1Database, context: FinancialContext, row: AlertProjectionRow, expectedRevision: number, decision: 'keep_separate' | 'ignore') {
  const revision = expectedRevision + 1;
  const nextState = decision === 'ignore' ? 'non_spending' : 'provisional';
  const reasonCodes = JSON.stringify([decision === 'ignore' ? 'ignored_by_owner' : 'kept_separate']);
  const reviewId = `mobile-review:${row.event_id}:${revision}`;
  const statements: D1Statement[] = [
    reviewStateGuard(db, context, `EXISTS (SELECT 1 FROM alert_projections
      WHERE id=? AND ledger_id=? AND revision=? AND state='needs_review' AND transaction_id IS ? AND (transaction_id IS NULL OR EXISTS (SELECT 1 FROM effective_transactions visible WHERE visible.ledger_id=alert_projections.ledger_id AND visible.id=alert_projections.transaction_id)))`,
      [row.id, context.ledgerId, expectedRevision, row.transaction_id]),
    db.prepare(`UPDATE alert_projections SET state = ?, reason_codes_json = ?,
        counted_currency = CASE WHEN ? = 'keep_separate' THEN counted_currency ELSE NULL END,
        counted_amount_minor = CASE WHEN ? = 'keep_separate' THEN counted_amount_minor ELSE NULL END,
        revision = revision + 1, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND ledger_id = ? AND revision = ? AND state = 'needs_review'`)
      .bind(nextState, reasonCodes, decision, decision, row.id, context.ledgerId, expectedRevision),
    db.prepare(`UPDATE transactions SET status = CASE WHEN ? = 'ignore' THEN 'needs_review' ELSE 'provisional' END,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = (SELECT transaction_id FROM alert_projections WHERE id = ? AND ledger_id = ? AND revision = ?)
        AND source = 'alert' AND ledger_id = ?`)
      .bind(decision, row.id, context.ledgerId, revision, context.ledgerId),
    db.prepare(`INSERT INTO alert_projection_provenance
        (id, ledger_id, projection_id, source_kind, source_id, basis, revision)
      SELECT ?, ?, id, 'review', ?, 'user_review', ?
      FROM alert_projections
      WHERE id = ? AND ledger_id = ? AND revision = ?`)
      .bind(reviewId, context.ledgerId, reviewId, revision, row.id, context.ledgerId, revision),
  ];
  try { await publishReview(db, context, statements); }
  catch (error) {
    if (!isReviewStateConflict(error)) throw error;
    await rejectProjectionConflict(db, context, row.event_id);
  }
}

async function rejectProjectionConflict(db: D1Database, context: FinancialContext, eventId: string): Promise<never> {
  const current = await readAlertProjection(db, context, eventId);
  if (!current) throw new MobileReviewError('not_found', 'The alert was not found in the personal ledger.', 404);
  conflict(current.revision);
}

function mapReconciliationError(error: unknown): never {
  if (error instanceof ReconciliationConflictError) throw new MobileReviewError(error.code, error.message, 409);
  if (error instanceof ReconciliationReviewError) {
    const status = RECONCILIATION_NOT_FOUND.has(error.code) ? 404 : 409;
    throw new MobileReviewError(error.code, error.message, status);
  }
  throw error;
}

export async function applyMobileAlertReview(db: D1Database, suppliedContext: FinancialContext, eventId: string, body: unknown) {
  const context = immutableFinancialContext(suppliedContext);
  await assertFinancialAuthority(db, context, 'ledger:review');
  try { return await applyAuthorizedMobileReview(db, context, eventId, body); }
  catch (error) {
    await assertFinancialAuthority(db, context, 'ledger:review');
    throw error;
  }
}

async function resolveReviewEvent(db: D1Database, context: FinancialContext, eventId: string) {
  try { return await resolveAlertEventId(db, context, eventId); }
  catch (error) {
    if (error instanceof RangeError) throw new MobileReviewError('not_found', 'The alert was not found.', 404);
    throw error;
  }
}

function staleReview(error: unknown) {
  return error instanceof ReconciliationReviewError && error.code === 'stale_revision';
}

async function publishLinkDecision(db: D1Database, context: FinancialContext, event: {
  eventId: string;
  internalEventId: string;
  row: AlertProjectionRow;
}, input: LinkReviewInput) {
  const { eventId, internalEventId, row } = event;
  const { relation, targetId } = input;
  const candidateTransactionId = LIFECYCLE_RELATIONS.has(relation) ? null : await openCandidateForReview(db, context, row, input);
  if (relation === 'replaces_authorization') throw new MobileReviewError('unsupported_relation', 'The requested review relation is not supported by the reconciliation store.', 400);
  const target = reviewTarget(relation, targetId, candidateTransactionId);
  const allocation = input.allocatedMoney;
  try {
    await applyAlertReview(db, context, {
      id: `mobile-review:${eventId}:${input.expectedRevision + 1}`,
      alertEventId: eventId,
      ...target,
      relation,
      ...(allocation ? { allocatedCurrency: allocation.currency, allocatedAmountMinor: allocation.amountMinor } : {}),
      evidenceBasis: 'user_review',
      revision: input.expectedRevision + 1,
    });
  } catch (error) {
    if (staleReview(error)) await rejectProjectionConflict(db, context, internalEventId);
    mapReconciliationError(error);
  }
}

async function applyAuthorizedMobileReview(db: D1Database, context: FinancialContext, eventId: string, body: unknown) {
  boundedId(eventId, 'eventId');
  const input = parseReviewBody(body);
  const internalEventId = await resolveReviewEvent(db, context, eventId);
  const row = await readAlertProjection(db, context, internalEventId);
  if (!row) throw new MobileReviewError('not_found', 'The alert was not found in the personal ledger.', 404);
  reviewable(row, input.expectedRevision, input.decision);

  if (input.decision === 'link') {
    await publishLinkDecision(db, context, { eventId, internalEventId, row }, input);
  } else {
    await standaloneDecision(db, context, row, input.expectedRevision, input.decision);
  }

  const acknowledged = await readAlertProjection(db, context, internalEventId);
  if (!acknowledged || acknowledged.revision !== input.expectedRevision + 1) {
    throw new MobileReviewError('temporarily_unavailable', 'The durable review acknowledgement is unavailable.', 503);
  }
  return {
    id: eventId,
    revision: acknowledged.revision,
    updatedAt: normalizeTimestamp(acknowledged.updated_at),
  };
}

async function readPersonalTransaction(db: D1Database, context: FinancialContext, transactionId: string) {
  return db.prepare(`SELECT t.id
    FROM transactions t
    WHERE t.id = ? AND t.ledger_id = ? AND EXISTS (
      SELECT 1 FROM transaction_source_records source
      WHERE source.transaction_id = t.id
        AND source.account_id = t.account_id
        AND source.ledger_id = t.ledger_id
    ) LIMIT 1`).bind(transactionId, context.ledgerId).first<{ id: string }>();
}

async function readLatestPersonalAnnotation(db: D1Database, context: FinancialContext, transactionId: string) {
  return db.prepare(`SELECT id, ledger_id, transaction_id, revision, created_at
    FROM annotation_revisions
    WHERE ledger_id = ? AND transaction_id = ?
    ORDER BY revision DESC, id DESC LIMIT 1`).bind(context.ledgerId, transactionId).first<AnnotationRow>();
}

function isUniqueConflict(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return /unique constraint failed|sqlite_constraint.*unique|constraint failed.*unique/i.test(message);
}

function isAnnotationConflict(error: unknown) {
  return isUniqueConflict(error) || isReviewStateConflict(error);
}

async function annotationSubject(context:FinancialContext) { return 'subjectHash' in context ? context.subjectHash : hashSecret(context.userId); }

async function handleAnnotationError(error:unknown,db:D1Database,context:FinancialContext,{transactionId,revision}:{transactionId:string;revision:number}):Promise<never> {
  if (String(error).includes('category was renamed; refresh categories')) throw new MobileReviewError('revision_conflict', 'The category was renamed. Refresh and choose a category again.', 409);
  if (isAnnotationConflict(error)) {
    const latest = await readLatestPersonalAnnotation(db, context, transactionId);
    await assertFinancialAuthority(db, context, 'ledger:review');
    conflict(latest?.revision ?? revision);
  }
  throw error;
}

export async function annotateMobileTransaction(db: D1Database, suppliedContext: FinancialContext, transactionId: string, body: unknown) {
  const context = immutableFinancialContext(suppliedContext);
  await assertFinancialAuthority(db, context, 'ledger:review');
  boundedId(transactionId, 'transactionId');
  const input = annotationBody(body);
  const transaction = await readPersonalTransaction(db, context, transactionId);
  await assertFinancialAuthority(db, context, 'ledger:review');
  if (!transaction) throw new MobileReviewError('not_found', 'The transaction was not found in the personal ledger.', 404);
  const current = await readLatestPersonalAnnotation(db, context, transactionId);
  await assertFinancialAuthority(db, context, 'ledger:review');
  const currentRevision = current?.revision ?? 0;
  if (currentRevision !== input.expectedRevision) conflict(currentRevision);
  const revision = input.expectedRevision + 1;
  let annotationId = `mobile-annotation:${transactionId}:${revision}`;
  try {
    annotationId = await appendAnnotationRevision(db, context, {
      id: annotationId,
      transactionId,
      authorSubjectHash: await annotationSubject(context),
      revision,
      category: input.category,
      note: input.note,
    });
  } catch (error) {
    await handleAnnotationError(error,db,context,{transactionId,revision});
  }
  const acknowledged = await db.prepare(`SELECT id, ledger_id, transaction_id, revision, created_at
    FROM annotation_revisions
    WHERE id = ? AND ledger_id = ? AND transaction_id = ? AND revision = ? LIMIT 1`)
    .bind(annotationId, context.ledgerId, transactionId, revision).first<AnnotationRow>();
  await assertFinancialAuthority(db, context, 'ledger:review');
  if (!acknowledged) throw new MobileReviewError('temporarily_unavailable', 'The durable annotation acknowledgement is unavailable.', 503);
  return {
    id: acknowledged.transaction_id,
    revision: acknowledged.revision,
    updatedAt: normalizeTimestamp(acknowledged.created_at),
  };
}
