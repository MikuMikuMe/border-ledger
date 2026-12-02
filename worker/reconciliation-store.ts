import type { D1Database, D1Statement } from './db-types';
import { assertFinancialAuthority, type FinancialContext } from './financial-authority';
import { ledgerScopedIdentifier, statementTransactionIdentifier } from './ledger-identifiers';
import { bounded, isReconciliationUniqueConflict, ReconciliationConflictError, unmodifiedAlert } from './reconciliation-shared';
import { candidateTransactions, isStrongAlertCandidate, type RankedCandidate } from './statement-matching';
import { contentDigest, statementFileHash, statementSourceIdentityKey, type StatementCommitRow } from './statement-source';
import { assertPublicationNotExpired, statementPublicationStatements, type ImportPublicationBinding } from './statement-publication';
import type { LedgerContext } from './tenant-context';

export { ReconciliationConflictError, ReconciliationReviewError, isReconciliationUniqueConflict } from './reconciliation-shared';
export { applyAlertReview, type AlertReviewInput } from './reconciliation-review';
export { findAlertStatementMatches, type AlertStatementMatch, type AlertStatementMatchInput } from './statement-matching';
export { statementSourceIdentityKey, type StatementCommitRow, type StatementSourceIdentity } from './statement-source';

export interface CommitStatementRowsInput {
  importId: string;
  operationId?: string;
  accountId: string;
  filename: string;
  fileSha256: string;
  rows: readonly StatementCommitRow[];
  publication?: ImportPublicationBinding;
}

export interface StatementCandidate {
  id: string;
  statementTransactionId: string;
  candidateTransactionId: string;
  score: number;
  reasonCodes: string[];
  status: 'open' | 'accepted' | 'dismissed';
}

export interface CommitStatementRowsResult {
  importId: string;
  accepted: number;
  duplicates: number;
  needsReview: number;
  candidateCount: number;
  transactionIds: string[];
  duplicateSourceIds: string[];
  candidates: StatementCandidate[];
}

interface ExistingSource {
  source_record_id: string;
  transaction_id: string;
  identity_key: string;
  content_digest: string;
}

interface ExistingCommitOperation {
  id: string;
  account_id: string;
  file_sha256: string;
  status: 'committed' | 'replayed' | 'partial_review';
  accepted_count: number;
  duplicate_count: number;
  review_count: number;
}

const MAX_ROWS = 500;

interface StatementScope {
  db: D1Database;
  context: FinancialContext;
  accountId: string;
  fileSha256: string;
}

interface StatementCommit extends StatementScope {
  filename: string;
  operationId: string;
  rows: readonly StatementCommitRow[];
  publication?: ImportPublicationBinding;
}

interface AutoLinkReservations {
  events: Set<string>;
  targets: Set<string>;
}

interface AutoLink {
  eventId: string;
  candidateTransactionId: string;
  id: string;
}

interface NewStatementRow {
  row: StatementCommitRow;
  identityKey: string;
  sourceId: string;
  transactionId: string;
  contentDigest: string;
  candidates: RankedCandidate[];
  autoLink: AutoLink | null;
}

function hash(value: string) {
  // This is an identifier suffix, not a cryptographic proof. The file digest
  // itself is supplied by the client and is validated as a SHA-256 hex value.
  let result = 2166136261;
  for (let index = 0; index < value.length; index += 1) result = Math.imul(result ^ value.charCodeAt(index), 16777619);
  return (result >>> 0).toString(16).padStart(8, '0');
}

function sourceConflict(identityKey: string) {
  return new ReconciliationConflictError('source_identity_conflict', `The statement source identity has different content: ${identityKey}`);
}

function statementCandidateId(sourceId: string, candidateTransactionId: string) {
  return `statement-candidate:${encodeURIComponent(`${sourceId}:${candidateTransactionId}`)}`;
}

async function accountAllowsCurrency(db: D1Database, context: LedgerContext, accountId: string, currency: string) {
  const account = await db.prepare(`SELECT a.id
    FROM accounts a LEFT JOIN account_currencies c ON c.account_id = a.id AND c.ledger_id = a.ledger_id
    WHERE a.id = ? AND a.ledger_id = ? AND (c.currency = ? OR (c.currency IS NULL AND a.currency = ?)) LIMIT 1`).bind(accountId, context.ledgerId, currency, currency).all<{ id: string }>();
  return account.results.length > 0;
}

async function existingSource(db: D1Database, context: LedgerContext, identityKey: string) {
  return db.prepare(`SELECT id AS source_record_id, transaction_id, identity_key, content_digest
    FROM transaction_source_records WHERE ledger_id = ? AND source_kind = 'statement' AND identity_key = ? LIMIT 1`)
    .bind(context.ledgerId, identityKey).first<ExistingSource>();
}

async function publishStatementBatch(db: D1Database, context: FinancialContext, statements: D1Statement[], publication?: ImportPublicationBinding) {
  try { await db.batch(statements); }
  catch (error) {
    await assertFinancialAuthority(db, context, 'imports:write');
    await assertPublicationNotExpired(db,context,publication);
    throw error;
  }
}

function sameStatement(operation: ExistingCommitOperation, scope: StatementScope) {
  return operation.account_id === scope.accountId && operation.file_sha256 === scope.fileSha256;
}

async function prepareStatementCommit(db: D1Database, context: FinancialContext, input: CommitStatementRowsInput): Promise<StatementCommit> {
  if (input.rows.length < 1 || input.rows.length > MAX_ROWS) throw new RangeError(`Statement imports are limited to ${MAX_ROWS} rows.`);
  const accountId = bounded(input.accountId, { field: 'statement account id', max: 128 });
  const fileSha256 = statementFileHash(input.fileSha256);
  const filename = bounded(input.filename, { field: 'statement filename', max: 200 });
  const requestedOperationId = input.operationId?.trim();
  if (requestedOperationId) bounded(requestedOperationId, { field: 'statement operation ID', max: 160 });
  // Include the account so the same file can be imported independently into two accounts.
  const operationId = await ledgerScopedIdentifier(context, 'statement-operation', requestedOperationId || `statement-operation:${hash(`${accountId}:${fileSha256}`)}`);
  return { db, context, accountId, fileSha256, filename, operationId, rows: input.rows, publication: input.publication };
}

async function findCommitOperation(statement: StatementCommit) {
  const { db, context, accountId, fileSha256, operationId } = statement;
  const previousOperation = await db.prepare(`SELECT id, account_id, file_sha256, status, accepted_count, duplicate_count, review_count
    FROM import_commit_operations WHERE id = ? AND ledger_id = ? LIMIT 1`).bind(operationId, context.ledgerId).first<ExistingCommitOperation>();
  if (previousOperation && !sameStatement(previousOperation, statement)) throw new RangeError('The import operation was reused for a different statement.');
  return previousOperation ?? await db.prepare(`SELECT id, account_id, file_sha256, status, accepted_count, duplicate_count, review_count
    FROM import_commit_operations WHERE ledger_id = ? AND account_id = ? AND file_sha256 = ? LIMIT 1`)
    .bind(context.ledgerId, accountId, fileSha256).first<ExistingCommitOperation>();
}

function validateStatementAmount(value: number) {
  if (!Number.isSafeInteger(value)) throw new RangeError('statement amount must be a safe integer.');
}

function validateStatementDate(value: string) {
  bounded(value, { field: 'statement date', max: 10 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new RangeError('statement date must be YYYY-MM-DD.');
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== value) throw new RangeError('statement date is not a real date.');
}

function validateStatementRow(row: StatementCommitRow, accountId: string) {
  if (row.accountId !== accountId || row.source !== 'statement') throw new RangeError('Every statement row must use the selected account and statement source.');
  bounded(row.id, { field: 'statement transaction id', max: 160 });
  validateStatementDate(row.date);
  bounded(row.merchant, { field: 'statement merchant', max: 200 });
  validateStatementAmount(row.amountMinor);
  bounded(row.currency, { field: 'statement currency', max: 12 });
  bounded(row.category, { field: 'statement category', max: 120 });
  bounded(row.fingerprint, { field: 'statement candidate fingerprint', max: 256 });
  if (!['expense', 'income', 'transfer', 'refund', 'fee'].includes(row.kind)) throw new RangeError('Statement row kind is not supported.');
}

async function readVerifiedStatementRow(scope: StatementScope, row: StatementCommitRow, seen: Set<string>) {
  const { db, context, accountId, fileSha256 } = scope;
  validateStatementRow(row, accountId);
  const identityKey = statementSourceIdentityKey({ ...row.sourceIdentity, accountId, fileSha256 });
  if (seen.has(identityKey)) throw new RangeError('Statement rows repeat a source identity.');
  seen.add(identityKey);
  if (!await accountAllowsCurrency(db, context, accountId, row.currency)) throw new RangeError(`Currency ${row.currency} is not approved for this account.`);
  const existing = await existingSource(db, context, identityKey);
  const digest = await contentDigest(row);
  if (existing && existing.content_digest !== digest) throw sourceConflict(identityKey);
  return { identityKey, existing, digest };
}

async function replayStatementCommit(statement: StatementCommit, operation: ExistingCommitOperation): Promise<CommitStatementRowsResult> {
  const { db, context, accountId, fileSha256, rows } = statement;
  if (operation.accepted_count + operation.duplicate_count !== rows.length) throw sourceConflict(`operation:${operation.id}`);
  const seen = new Set<string>();
  for (const row of rows) {
    const { identityKey, existing } = await readVerifiedStatementRow(statement, row, seen);
    if (!existing) throw sourceConflict(identityKey);
  }
  const existingRows = await db.prepare(`SELECT t.id AS transaction_id
    FROM transaction_source_records r JOIN transactions t ON t.id = r.transaction_id AND t.ledger_id = r.ledger_id
    WHERE r.ledger_id = ? AND r.source_kind = 'statement' AND r.account_id = ? AND r.file_sha256 = ?
    ORDER BY r.row_index, t.id`).bind(context.ledgerId, accountId, fileSha256).all<{ transaction_id: string }>();
  const candidates = await readCommittedCandidates(statement);
  return {
    importId: operation.id,
    accepted: 0,
    duplicates: rows.length,
    needsReview: operation.review_count,
    candidateCount: candidates.length,
    transactionIds: existingRows.results.map((item) => item.transaction_id),
    duplicateSourceIds: [...seen],
    candidates,
  };
}

async function reserveAutoLink(statement: StatementScope, row: StatementCommitRow, { candidates, transactionId }: Pick<NewStatementRow, 'candidates' | 'transactionId'>, reserved: AutoLinkReservations): Promise<AutoLink | null> {
  const { db, context } = statement;
  const strongCandidates = candidates.filter((candidate) => isStrongAlertCandidate(row, candidate));
  if (strongCandidates.length !== 1) return null;
  const candidate = strongCandidates[0].candidate;
  const eventId = candidate.event_id;
  if (!eventId || reserved.events.has(eventId)) return null;
  if (reserved.targets.has(transactionId)) return null;
  const occupied = await db.prepare(`SELECT id FROM alert_event_links
    WHERE ledger_id = ? AND relation = 'confirms' AND (from_event_id = ? OR to_transaction_id = ?) LIMIT 1`)
    .bind(context.ledgerId, eventId, transactionId).first<{ id: string }>();
  if (occupied) return null;
  reserved.events.add(eventId);
  reserved.targets.add(transactionId);
  return { eventId, candidateTransactionId: candidate.id, id: `alert-review:${encodeURIComponent(`${eventId}:${transactionId}`)}` };
}

async function prepareStatementRows(statement: StatementCommit) {
  const { db, context } = statement;
  const seen = new Set<string>();
  const occupiedIds = new Set<string>();
  const reserved: AutoLinkReservations = { events: new Set(), targets: new Set() };
  const newRows: NewStatementRow[] = [];
  const duplicateSourceIds: string[] = [];
  for (const row of statement.rows) {
    const { identityKey, existing, digest } = await readVerifiedStatementRow(statement, row, seen);
    if (existing) {
      duplicateSourceIds.push(identityKey);
      continue;
    }
    const transactionId = await statementTransactionIdentifier(db, context, { rawId: row.id, identityKey, rowIndex: row.sourceIdentity.rowIndex, occupied: occupiedIds });
    occupiedIds.add(transactionId);
    const candidates = await candidateTransactions(db, context, row);
    const autoLink = await reserveAutoLink(statement, row, { candidates, transactionId }, reserved);
    newRows.push({ row, identityKey, sourceId: `statement-source:${encodeURIComponent(identityKey)}`, transactionId, contentDigest: digest, candidates, autoLink });
  }
  return { newRows, duplicateSourceIds };
}

async function readCommittedCandidates(statement: StatementScope): Promise<StatementCandidate[]> {
  const { db, context, accountId, fileSha256 } = statement;
  const candidates = await db.prepare(`SELECT c.id, c.statement_transaction_id, c.candidate_transaction_id, c.score, c.reason_codes_json, c.status
    FROM statement_reconciliation_candidates c JOIN transaction_source_records r ON r.id = c.source_record_id AND r.ledger_id = c.ledger_id
    WHERE r.ledger_id = ? AND r.account_id = ? AND r.file_sha256 = ?`)
    .bind(context.ledgerId, accountId, fileSha256).all<{ id: string; statement_transaction_id: string; candidate_transaction_id: string; score: number; reason_codes_json: string; status: 'open' | 'accepted' | 'dismissed' }>();
  return candidates.results.map((item) => ({ id: item.id, statementTransactionId: item.statement_transaction_id, candidateTransactionId: item.candidate_transaction_id, score: item.score, reasonCodes: JSON.parse(item.reason_codes_json) as string[], status: item.status }));
}

function candidateInsert(statement: StatementScope, item: NewStatementRow, candidate: RankedCandidate) {
  const { db, context } = statement;
  const candidateId = statementCandidateId(item.sourceId, candidate.candidate.id);
  const reasons = candidate.reasonCodes;
  return db.prepare(`INSERT INTO statement_reconciliation_candidates
        (id, ledger_id, source_record_id, statement_transaction_id, candidate_transaction_id, score, reason_codes_json, evidence_basis, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open')`)
        .bind(candidateId, context.ledgerId, item.sourceId, item.transactionId, candidate.candidate.id, candidate.score, JSON.stringify(reasons), isStrongAlertCandidate(item.row, candidate) ? 'bank_reference' : 'candidate_rank');
}

function autoLinkStatements(statement: StatementScope, item: NewStatementRow): D1Statement[] {
  if (!item.autoLink) return [];
  const { db, context } = statement;
  const { eventId, id: linkId, candidateTransactionId } = item.autoLink;
  const statements: D1Statement[] = [];
  const linkExists = `(SELECT 1 FROM alert_event_links WHERE id = ? AND ledger_id = ? AND relation = 'confirms')`;
  statements.push(db.prepare(`INSERT INTO alert_event_links
    (id, ledger_id, from_event_id, to_transaction_id, relation, evidence_basis, revision)
    SELECT ?, ?, ?, ?, 'confirms', 'bank_reference', 2
    WHERE NOT EXISTS (SELECT 1 FROM alert_event_links existing
      WHERE existing.ledger_id = ? AND existing.relation = 'confirms'
        AND (existing.from_event_id = ? OR existing.to_transaction_id = ?))`)
    .bind(linkId, context.ledgerId, eventId, item.transactionId, context.ledgerId, eventId, item.transactionId));
  statements.push(db.prepare(`UPDATE alert_projections SET transaction_id = ?, state = 'superseded', reason_codes_json = ?, counted_currency = NULL, counted_amount_minor = NULL, revision = revision + 1, updated_at = CURRENT_TIMESTAMP
    WHERE event_id = ? AND ledger_id = ? AND state <> 'superseded' AND EXISTS ${linkExists}`)
    .bind(item.transactionId, JSON.stringify(['confirmed_elsewhere']), eventId, context.ledgerId, linkId, context.ledgerId));
  statements.push(db.prepare(`INSERT INTO alert_projection_provenance
    (id, ledger_id, projection_id, source_kind, source_id, basis, revision)
    SELECT ?, ?, p.id, 'statement', ?, 'statement', p.revision
    FROM alert_projections p
    WHERE p.event_id = ? AND p.ledger_id = ? AND EXISTS ${linkExists}`)
    .bind(`${eventId}:statement:${item.sourceId}:2`, context.ledgerId, item.sourceId, eventId, context.ledgerId, linkId, context.ledgerId));
  statements.push(db.prepare(`UPDATE transactions SET status = 'confirmed', updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND ledger_id = ? AND source = 'statement' AND EXISTS ${linkExists}`)
    .bind(item.transactionId, context.ledgerId, linkId, context.ledgerId));
  statements.push(db.prepare(`UPDATE transactions SET status = 'needs_review', updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND ledger_id = ? AND source = 'alert'
      AND NOT (${unmodifiedAlert})
      AND EXISTS ${linkExists}`)
    .bind(candidateTransactionId, context.ledgerId, candidateTransactionId, linkId, context.ledgerId));
  statements.push(db.prepare(`DELETE FROM transactions
    WHERE id = ? AND ledger_id = ? AND source = 'alert'
      AND ${unmodifiedAlert}
      AND EXISTS ${linkExists}`)
    .bind(candidateTransactionId, context.ledgerId, candidateTransactionId, linkId, context.ledgerId));
  return statements;
}

function statementRowWrites(statement: StatementScope, item: NewStatementRow) {
  const { db, context, accountId, fileSha256 } = statement;
  const visibleCandidates = item.candidates.filter((candidate) => !candidate.candidate.deleted_at);
  const requiresReview = item.row.status === 'needs_review' || visibleCandidates.length > 0;
  const statements: D1Statement[] = [];
  statements.push(db.prepare(`INSERT INTO transactions
    (id, ledger_id, account_id, date, merchant, amount_minor, currency, category, kind, status, source, fingerprint, note, fx_lock_date)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'statement', ?, ?, ?)`)
    .bind(item.transactionId, context.ledgerId, accountId, item.row.date, item.row.merchant, item.row.amountMinor, item.row.currency, item.row.category, item.row.kind, requiresReview ? 'needs_review' : 'confirmed', item.row.fingerprint, item.row.note ?? null, item.row.date));
  const identity = item.row.sourceIdentity;
  statements.push(db.prepare(`INSERT INTO transaction_source_records
    (id, ledger_id, source_kind, identity_key, transaction_id, account_id, bank_source_id, bank_row_id, file_sha256, row_index, bank_reference, content_digest)
    VALUES (?, ?, 'statement', ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(item.sourceId, context.ledgerId, item.identityKey, item.transactionId, accountId, identity.bankSourceId ?? null, identity.bankRowId ?? null, fileSha256, identity.rowIndex, item.row.bankReference ?? null, item.contentDigest));
  statements.push(...visibleCandidates.map((candidate) => candidateInsert(statement, item, candidate)));
  statements.push(...autoLinkStatements(statement, item));
  return statements;
}

async function readCommitResult(statement: StatementCommit, newRows: NewStatementRow[], duplicateSourceIds: string[]): Promise<CommitStatementRowsResult> {
  const { db, context, operationId } = statement;
  const operation = await db.prepare(`SELECT review_count FROM import_commit_operations WHERE id = ? AND ledger_id = ? LIMIT 1`)
    .bind(operationId, context.ledgerId).first<{ review_count: number }>();
  const candidates = await readCommittedCandidates(statement);
  return {
    importId: operationId,
    accepted: newRows.length,
    duplicates: duplicateSourceIds.length,
    needsReview: operation?.review_count ?? 0,
    candidateCount: candidates.length,
    transactionIds: newRows.map((item) => item.transactionId),
    duplicateSourceIds,
    candidates,
  };
}

/** Statements and import metadata are committed together in one D1 batch. */
export async function commitStatementRows(db: D1Database, context: FinancialContext, input: CommitStatementRowsInput, retryOnUnique = true): Promise<CommitStatementRowsResult> {
  await assertFinancialAuthority(db, context, 'imports:write');
  const statement = await prepareStatementCommit(db, context, input);
  const replay = await findCommitOperation(statement);
  if (replay) return replayStatementCommit(statement, replay);
  const { newRows, duplicateSourceIds } = await prepareStatementRows(statement);
  const statements = newRows.flatMap((item) => statementRowWrites(statement, item));
  statements.push(...statementPublicationStatements(db, context, {
    operationId: statement.operationId, accountId: statement.accountId, fileSha256: statement.fileSha256, filename: statement.filename,
    requestedCount: input.rows.length, acceptedCount: newRows.length, duplicateCount: duplicateSourceIds.length, publication: input.publication,
  }));
  try {
    await publishStatementBatch(db, context, statements, input.publication);
  } catch (error) {
    if (retryOnUnique && isReconciliationUniqueConflict(error)) return commitStatementRows(db, context, input, false);
    throw error;
  }
  return readCommitResult(statement, newRows, duplicateSourceIds);
}
