import { assertActiveLedgerContext, LedgerAccessError, type LedgerContext } from './tenant-context';
import { ledgerScopedIdentifier, statementTransactionIdentifier } from './ledger-identifiers';
import type { D1Database } from './db-types';
import type { OwnerContext } from './mobile-auth';
import { MobileAuthError } from './mobile-auth';
import {
  beginImportPublication,
  completeImportPublication,
  createImportPreview,
  ensureImportDuplicateDecisionStore,
  markImportError,
  readImportPreview,
  readStagedImportRows,
  stageImportChunk,
  ImportStoreError,
  type ImportPreviewInput,
  MAX_IMPORT_CHUNK_BYTES,
  MAX_IMPORT_CHUNK_ROWS,
  MAX_IMPORT_ROWS,
} from './import-store';
import { commitStatementRows, ReconciliationConflictError, statementSourceIdentityKey, type StatementCommitRow } from './reconciliation-store';

import { isBoundedRowText, toStatementCommitRow, validateImportRowShape, type ImportRowInput, type ImportRowValidation } from './mobile-import-rows';
import { isSelectionSize, mergeDuplicateCandidates, readDuplicateCandidates, readPublishedImportRows, readPublishedSelectedRows, readStagedDuplicateCandidates, type ImportDuplicateCandidate, type ImportPreview } from './mobile-import-candidates';

export { validateImportRowShape, type ImportRowInput, type ImportRowValidation } from './mobile-import-rows';
export type { ImportDuplicateCandidate } from './mobile-import-candidates';

export const IMPORT_PREVIEW_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024;
export { MAX_IMPORT_CHUNK_BYTES, MAX_IMPORT_CHUNK_ROWS, MAX_IMPORT_ROWS };

const SHA256_RE = /^[a-f0-9]{64}$/;
export interface CreateImportPreviewInput {
  accountId: string;
  fileName: string;
  fileSizeBytes: number;
  fileSha256: string;
  format: 'csv' | 'verified_boc';
  rowCount: number;
  idempotencyKey: string;
}

export interface ImportPreviewResponse {
  id: string;
  revision: number;
  expiresAt: string;
  state: string;
  accountId: string;
  fileSizeBytes: number;
  fileSha256: string;
  rowCount: number;
  receivedRowCount: number;
  validRowCount: number;
  errors: Array<{ code: string; message: string }>;
  duplicateCandidates: ImportDuplicateCandidate[];
}

export class MobileImportError extends Error {
  readonly code: string;
  readonly status: number;
  readonly retryable: boolean;

  constructor(code: string, message: string, status = 400, retryable = false) {
    super(message);
    this.name = 'MobileImportError';
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

function boundedString(value: unknown, name: string, max: number) {
  const trimmed = isBoundedRowText(value, max) ? value.trim() : '';
  if (!trimmed) throw new MobileImportError('invalid_request', `${name} is not valid.`, 400);
  return trimmed;
}

function safeInteger(value: unknown, name: string) {
  if (!Number.isSafeInteger(value)) throw new MobileImportError('invalid_request', `${name} is not a safe integer.`, 400);
  return value as number;
}

function assertOwner(context: OwnerContext) {
  if (context.credentialType !== 'owner' || !context.scopes.includes('imports:write')) throw new MobileAuthError('forbidden', 'The owner imports scope is required.', 403);
}

async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function requireHash(value: string, name: string) {
  if (!SHA256_RE.test(value.toLowerCase())) throw new MobileImportError('invalid_request', `${name} must be a SHA-256 hex digest.`, 400);
  return value.toLowerCase();
}

function isoAfter(now: Date, milliseconds: number) {
  return new Date(now.getTime() + milliseconds).toISOString();
}

async function previewResponse(db: D1Database, context: LedgerContext, value: Awaited<ReturnType<typeof readImportPreview>>): Promise<ImportPreviewResponse> {
  const { preview, state, error } = value;
  const rowsReady = ['ready', 'publishing', 'published'].includes(preview.status);
  const duplicateCandidates = rowsReady ? await readStagedDuplicateCandidates(db, context, preview) : [];
  const rowCount = rowsReady ? preview.row_count : 0;
  return {
    id: preview.id,
    revision: preview.revision,
    expiresAt: preview.expires_at,
    state,
    accountId: preview.account_id,
    fileSizeBytes: preview.file_size_bytes,
    fileSha256: preview.file_sha256,
    rowCount: preview.row_count,
    receivedRowCount: rowCount,
    validRowCount: rowCount,
    errors: error ? [{ code: error.code, message: error.message }] : [],
    duplicateCandidates,
  };
}

function validatePreviewFile(input: CreateImportPreviewInput) {
  const fileName = boundedString(input.fileName, 'fileName', 512);
  const fileSizeBytes = safeInteger(input.fileSizeBytes, 'fileSizeBytes');
  if (fileSizeBytes <= 0 || fileSizeBytes > MAX_IMPORT_FILE_BYTES) throw new MobileImportError('file_too_large', 'CSV files are limited to 10 MiB.', 413);
  const fileSha256 = requireHash(boundedString(input.fileSha256, 'fileSha256', 128), 'fileSha256');
  if (input.format !== 'csv') throw new MobileImportError('unsupported_format', 'Only UTF-8 CSV statements are supported; image-only or unverified formats are not imported.', 415);
  return { fileName, fileSizeBytes, fileSha256 };
}

function validatePreviewRequest(input: CreateImportPreviewInput) {
  const file = validatePreviewFile(input);
  const rowCount = safeInteger(input.rowCount, 'rowCount');
  if (rowCount < 1 || rowCount > MAX_IMPORT_ROWS) throw new MobileImportError('invalid_row_count', `Imports must contain 1-${MAX_IMPORT_ROWS} rows.`, 400);
  const idempotencyKey = boundedString(input.idempotencyKey, 'idempotency key', 256);
  return { ...file, rowCount, idempotencyKey };
}

export async function createImportPreviewForOwner(db: D1Database, context: OwnerContext, input: CreateImportPreviewInput, now = new Date()) {
  assertOwner(context);
  await assertActiveLedgerContext(db, context);
  const { fileName, fileSizeBytes, fileSha256, rowCount, idempotencyKey } = validatePreviewRequest(input);
  const account = await db.prepare('SELECT id FROM accounts WHERE id = ? AND ledger_id = ?').bind(input.accountId, context.ledgerId).first<{ id: string }>();
  if (!account) throw new MobileImportError('account_not_found', 'The selected owner account does not exist.', 404);
  const id = await ledgerScopedIdentifier(context, 'import-preview', `mobile-import-${await sha256Hex(`${context.subjectHash}|${idempotencyKey}`)}`);
  const previewDigest = await sha256Hex(`${id}|${fileSizeBytes}|${fileSha256}|${rowCount}`);
  const ownerBindingDigest = await sha256Hex(`${context.subjectHash}|${id}|${fileSha256}`);
  const existing = await createOrReadPreview(db, context, {
    id, accountId: input.accountId, filename: fileName, fileSizeBytes, fileSha256, previewDigest, ownerBindingDigest, rowCount,
    expiresAt: isoAfter(now, IMPORT_PREVIEW_TTL_MS),
  });
  return previewResponse(db, context, existing);
}

function isDuplicatePreviewError(error: unknown) {
  return error instanceof Error && /unique constraint/i.test(error.message);
}

function previewConflict(): never {
  throw new MobileImportError('idempotency_conflict', 'The idempotency key is already bound to a different import.', 409);
}

type OwnerPreviewInput = ImportPreviewInput & { ownerBindingDigest: string; fileSizeBytes: number };

async function insertPreviewIfNew(db: D1Database, context: LedgerContext, input: OwnerPreviewInput) {
  try {
    await createImportPreview(db, context, input);
  } catch (error) {
    if (!isDuplicatePreviewError(error)) throw error;
  }
}

async function createOrReadPreview(db: D1Database, context: LedgerContext, input: OwnerPreviewInput) {
  await insertPreviewIfNew(db, context, input);
  const metadata = await db.prepare(`SELECT account_id, filename, file_size_bytes, file_sha256, row_count, owner_binding_digest
    FROM import_previews WHERE id = ? AND ledger_id = ?`).bind(input.id, context.ledgerId).first<{ filename: string; owner_binding_digest: string }>();
  if (metadata && metadata.owner_binding_digest !== input.ownerBindingDigest) return previewConflict();
  const existing = await readImportPreview(db, context, input.id, input.ownerBindingDigest);
  if (metadata?.filename !== input.filename || !previewFieldsMatch(existing.preview, input)) return previewConflict();
  return existing;
}

function previewFieldsMatch(preview: ImportPreview, input: OwnerPreviewInput) {
  if (preview.account_id !== input.accountId || preview.file_size_bytes !== input.fileSizeBytes) return false;
  return preview.file_sha256 === input.fileSha256 && preview.row_count === input.rowCount;
}

export interface StageImportChunkInput {
  previewId: string;
  chunkIndex: number;
  operationId: string;
  rowStart: number;
  rows: readonly ImportRowInput[];
}

export async function stageImportChunkForOwner(db: D1Database, context: OwnerContext, input: StageImportChunkInput) {
  assertOwner(context);
  await assertActiveLedgerContext(db, context);
  const preview = await readImportPreviewByOwner(db, context, input.previewId);
  if (input.rows.length < 1 || input.rows.length > MAX_IMPORT_CHUNK_ROWS) throw new MobileImportError('invalid_chunk', `Chunks must contain 1-${MAX_IMPORT_CHUNK_ROWS} rows.`, 400);
  const errors = input.rows.map((row) => validateImportRowShape(row, preview.preview.account_id)).filter((error): error is ImportRowValidation => error !== null);
  if (errors.length > 0) {
    await markImportError(db, context, {previewId:input.previewId, ownerBindingDigest:preview.preview.owner_binding_digest, code:errors[0].code, message:errors[0].message});
    throw new MobileImportError(errors[0].code, errors[0].message, 422);
  }
  const rowsJson = await canonicalChunkRows(db, context, {rows:input.rows, preview:preview.preview});
  if (new TextEncoder().encode(rowsJson).byteLength > MAX_IMPORT_CHUNK_BYTES) throw new MobileImportError('chunk_too_large', 'The import chunk exceeds 128 KiB.', 413);
  const chunkDigest = await sha256Hex(rowsJson);
  await stageImportChunk(db, context, { previewId: input.previewId, ownerBindingDigest: preview.preview.owner_binding_digest, chunkIndex: safeInteger(input.chunkIndex, 'chunkIndex'), operationId: boundedString(input.operationId, 'operationId', 256), chunkDigest, rowStart: safeInteger(input.rowStart, 'rowStart'), rowCount: input.rows.length, rowsJson });
  return previewResponse(db, context, await readImportPreviewByOwner(db, context, input.previewId));
}

async function canonicalChunkRows(db: D1Database, context: LedgerContext,
  input: {rows: readonly ImportRowInput[]; preview: Awaited<ReturnType<typeof readImportPreview>>['preview']}) {
  const occupied = new Set<string>();
  const canonicalRows = [];
  for (const row of input.rows) {
    const statement = toStatementCommitRow(input.preview, row);
    const canonicalTransactionId = await statementTransactionIdentifier(db, context, {
      rawId:row.rowId, identityKey:statementSourceIdentityKey(statement.sourceIdentity), rowIndex:row.rowIndex, occupied,
    });
    occupied.add(canonicalTransactionId);
    canonicalRows.push({...row, canonicalTransactionId});
  }
  return JSON.stringify(canonicalRows);
}

async function readImportPreviewByOwner(db: D1Database, context: OwnerContext, previewId: string) {
  const id = boundedString(previewId, 'previewId', 256);
  const digestHint = await db.prepare(`SELECT owner_binding_digest FROM import_previews WHERE id = ? AND ledger_id = ?`).bind(id, context.ledgerId).first<{ owner_binding_digest: string }>();
  if (!digestHint) throw new MobileImportError('not_found', 'The import preview does not exist.', 404);
  const preview = await db.prepare(`SELECT file_sha256 FROM import_previews WHERE id = ? AND ledger_id = ?`).bind(id, context.ledgerId).first<{ file_sha256: string }>();
  if (!preview) throw new MobileImportError('not_found', 'The import preview does not exist.', 404);
  const ownerBindingDigest = await sha256Hex(`${context.subjectHash}|${id}|${preview.file_sha256}`);
  if (digestHint.owner_binding_digest !== ownerBindingDigest) throw new MobileImportError('forbidden', 'The import preview belongs to another context.', 403);
  return readImportPreview(db, context, id, ownerBindingDigest);
}

export interface DecideImportDuplicateInput {
  previewId: string;
  candidateId: string;
  expectedRevision: number;
  decision: 'resolve' | 'keep_separate';
}

/**
 * Records an explicit owner decision for one preview candidate. The candidate
 * is re-derived from staged rows, so callers cannot manufacture a decision for
 * another account or for a candidate outside this preview. The insert and
 * preview revision CAS are one D1 batch; a stale request cannot mutate state.
 */
export async function decideImportDuplicateForOwner(db: D1Database, context: OwnerContext, input: DecideImportDuplicateInput) {
  assertOwner(context);
  await assertActiveLedgerContext(db, context);
  const current = await readImportPreviewByOwner(db, context, input.previewId);
  assertWritableDecision(current.preview, input);
  const candidate = await requireDecisionCandidate(db, context, current.preview, input.candidateId);
  const status: ImportDuplicateCandidate['status'] = input.decision === 'resolve' ? 'accepted' : 'dismissed';
  await ensureImportDuplicateDecisionStore(db);
  const existing = await db.prepare(`SELECT status FROM import_duplicate_decisions WHERE preview_id = ? AND ledger_id = ? AND candidate_id = ?`)
    .bind(current.preview.id, context.ledgerId, candidate.id).first<{ status: 'accepted' | 'dismissed' }>();
  if (matchesRecordedDecision(existing?.status, status, current.preview.revision - input.expectedRevision)) {
    return previewResponse(db, context, await readImportPreviewByOwner(db, context, current.preview.id));
  }
  if (current.preview.revision !== input.expectedRevision) return decisionConflict();
  await recordImportDecision(db, context, current.preview, { candidate, status, expectedRevision: input.expectedRevision });
  const after = await readImportPreviewByOwner(db, context, current.preview.id);
  if (after.preview.revision === input.expectedRevision + 1) return previewResponse(db, context, after);
  const afterCandidate = (await readStagedDuplicateCandidates(db, context, after.preview)).find(item => item.id === candidate.id);
  if (afterCandidate?.status === status) return previewResponse(db, context, after);
  return decisionConflict();
}

async function requireDecisionCandidate(db: D1Database, context: LedgerContext, preview: ImportPreview, rawCandidateId: string) {
  const candidateId = boundedString(rawCandidateId, 'candidateId', 256);
  const candidate = (await readStagedDuplicateCandidates(db, context, preview)).find(item => item.id === candidateId);
  if (!candidate) throw new MobileImportError('candidate_not_found', 'The duplicate candidate is not part of this import preview.', 404);
  return candidate;
}

function assertWritableDecision(preview: ImportPreview, input: DecideImportDuplicateInput) {
  if (!['staged', 'ready'].includes(preview.status)) throw new MobileImportError('not_writable', 'Duplicate decisions are only available before commit.', 409);
  if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) throw new MobileImportError('invalid_request', 'The expected import revision is not valid.', 400);
  if (!['resolve', 'keep_separate'].includes(input.decision)) throw new MobileImportError('invalid_request', 'The duplicate decision is not supported.', 400);
}

function matchesRecordedDecision(actual: ImportDuplicateCandidate['status'] | undefined, desired: ImportDuplicateCandidate['status'], revisionOffset: number) {
  if (actual !== desired) return false;
  return revisionOffset === 0 || revisionOffset === 1;
}

function decisionConflict(): never {
  throw new MobileImportError('revision_conflict', 'The import preview changed; refresh before deciding this candidate.', 409);
}

interface ImportDecision {
  candidate: ImportDuplicateCandidate;
  status: 'accepted' | 'dismissed';
  expectedRevision: number;
}

async function recordImportDecision(db: D1Database, context: LedgerContext, preview: ImportPreview, { candidate, status, expectedRevision }: ImportDecision) {
  await db.batch([
    db.prepare(`INSERT INTO import_duplicate_decisions
      (preview_id, ledger_id, candidate_id, statement_transaction_id, candidate_transaction_id, status)
      SELECT ?, ?, ?, ?, ?, ?
      WHERE EXISTS (
        SELECT 1 FROM import_previews
        WHERE id = ? AND ledger_id = ? AND owner_binding_digest = ? AND status IN ('staged', 'ready') AND revision = ?
      )
      ON CONFLICT(preview_id, candidate_id) DO UPDATE SET
        statement_transaction_id = excluded.statement_transaction_id,
        candidate_transaction_id = excluded.candidate_transaction_id,
        status = excluded.status,
        updated_at = CURRENT_TIMESTAMP`).bind(
      preview.id, context.ledgerId, candidate.id, candidate.statementTransactionId, candidate.candidateTransactionId, status,
      preview.id, context.ledgerId, preview.owner_binding_digest, expectedRevision,
    ),
    db.prepare(`UPDATE import_previews SET revision = revision + 1, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND ledger_id = ? AND owner_binding_digest = ? AND status IN ('staged', 'ready') AND revision = ?`).bind(
      preview.id, context.ledgerId, preview.owner_binding_digest, expectedRevision,
    ),
  ]);
}

export interface CancelImportInput {
  previewId: string;
  expectedRevision: number;
}

export async function cancelImportForOwner(db: D1Database, context: OwnerContext, input: CancelImportInput) {
  assertOwner(context);
  await assertActiveLedgerContext(db, context);
  const current = await readImportPreviewByOwner(db, context, input.previewId);
  await import('./import-store').then(({ cancelImport }) => cancelImport(db, context, {previewId:current.preview.id, ownerBindingDigest:current.preview.owner_binding_digest, expectedRevision:input.expectedRevision}));
  return previewResponse(db, context, await readImportPreviewByOwner(db, context, input.previewId));
}

async function applyImportCandidateDecisions(db: D1Database, context: LedgerContext, previewId: string, candidates: readonly ImportDuplicateCandidate[]) {
  const decisions = await db.prepare(`SELECT candidate_id, status
    FROM import_duplicate_decisions WHERE preview_id = ? AND ledger_id = ? AND status IN ('accepted', 'dismissed')`).bind(previewId, context.ledgerId).all<{ candidate_id: string; status: 'accepted' | 'dismissed' }>();
  const decisionById = new Map(decisions.results.map((decision) => [decision.candidate_id, decision.status]));
  const statements = candidates.flatMap((candidate) => {
    const status = decisionById.get(candidate.id);
    return status ? [db.prepare(`UPDATE statement_reconciliation_candidates
      SET status = ?, evidence_basis = 'user_review', updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND ledger_id = ? AND status = 'open'`).bind(status, candidate.id, context.ledgerId)] : [];
  });
  if (statements.length > 0) await db.batch(statements);
}

async function assertKeepSeparateCanPublish(db: D1Database, context: LedgerContext, candidates: readonly ImportDuplicateCandidate[]) {
  for (const candidate of candidates) {
    if (candidate.status !== 'dismissed') continue;
    const alert = await db.prepare(`SELECT 1 AS present FROM transaction_source_records
      WHERE ledger_id = ? AND transaction_id = ? AND source_kind = 'alert' LIMIT 1`)
      .bind(context.ledgerId, candidate.candidateTransactionId).first<{ present: number }>();
    if (alert) throw new MobileImportError('keep_separate_requires_review', 'This alert candidate cannot be kept separate through the import path yet; use Review to record the reconciliation decision.', 409);
  }
}

export interface CommitImportInput {
  previewId: string;
  expectedRevision: number;
  rowIds: readonly string[];
  operationId: string;
}

export async function commitImportForOwner(db: D1Database, context: OwnerContext, input: CommitImportInput) {
  assertOwner(context);
  await assertActiveLedgerContext(db, context);
  const current = await readImportPreviewByOwner(db, context, input.previewId);
  const operationId = boundedString(input.operationId, 'operationId', 160);
  const preview = current.preview;
  if (preview.status === 'published') return replayPublishedImport(db, context, preview, operationId);
  assertCommitRevision(preview, input.expectedRevision, operationId);
  const selected = [...new Set(input.rowIds.map(id => boundedString(id, 'rowId', 160)))].sort();
  if (!isSelectionSize(selected.length)) throw new MobileImportError('invalid_selection', 'Select between 1 and 500 rows to commit.', 400);
  const selectedRows = await selectStagedRows(db, context, preview, selected);
  const rows = await prepareCommitRows(db, context, preview, selectedRows);
  const previewCandidates = await readStagedDuplicateCandidates(db, context, preview, selectedRows);
  if (previewCandidates.some(candidate => candidate.status === 'open')) {
    throw new MobileImportError('open_duplicate_candidates', 'Resolve or keep separate every duplicate candidate before committing the import.', 409);
  }
  await assertKeepSeparateCanPublish(db, context, previewCandidates);
  const publication = await beginImportPublication(db, context, {previewId:preview.id, ownerBindingDigest:preview.owner_binding_digest, operationId, selectedRowIds:selected});
  return publishSelectedRows(db, context, publication, { operationId, rows, preview, previewCandidates });
}

function importReceipt(preview: ImportPreview, duplicateCandidates: ImportDuplicateCandidate[]) {
  return {
    receiptId: preview.receipt_id,
    importId: preview.id,
    publishedRows: preview.committed_count,
    duplicateRows: preview.duplicate_count,
    needsReview: preview.review_count,
    revision: preview.revision,
    committedAt: preview.published_at,
    duplicateCandidates,
  };
}

async function replayPublishedImport(db: D1Database, context: LedgerContext, preview: ImportPreview, operationId: string) {
  if (preview.operation_id !== operationId) throw new MobileImportError('operation_conflict', 'The import preview is already published under another operation.', 409);
  const publishedRows = await readPublishedImportRows(db, context, preview);
  const selectedRows = readPublishedSelectedRows(preview, publishedRows);
  const stagedCandidates = await readStagedDuplicateCandidates(db, context, preview, selectedRows);
  const committedCandidates = await readDuplicateCandidates(db, context, preview);
  return importReceipt(preview, mergeDuplicateCandidates(stagedCandidates, committedCandidates));
}

function assertCommitRevision(preview: ImportPreview, expectedRevision: number, operationId: string) {
  if (preview.status === 'publishing' && preview.operation_id === operationId) return;
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision !== preview.revision) {
    throw new MobileImportError('revision_conflict', 'The import preview changed; refresh before committing.', 409);
  }
}

function stagedRowId(row: unknown) {
  if (typeof row !== 'object' || row === null) return undefined;
  return (row as { rowId?: string }).rowId;
}

async function selectStagedRows(db: D1Database, context: LedgerContext, preview: ImportPreview, selected: string[]) {
  const staged = await readStagedImportRows(db, context, preview.id, preview.owner_binding_digest);
  const byId = new Map(staged.rows.map(row => [stagedRowId(row), row]));
  const selectedRows = selected.map(id => byId.get(id));
  if (selectedRows.some(row => row === undefined)) throw new MobileImportError('invalid_selection', 'A selected row is not in the preview.', 400);
  return selectedRows;
}

async function rejectInvalidRow(db: D1Database, context: LedgerContext, preview: ImportPreview, error: ImportRowValidation): Promise<never> {
  await markImportError(db, context, {previewId:preview.id, ownerBindingDigest:preview.owner_binding_digest, code:error.code, message:error.message});
  throw new MobileImportError(error.code, error.message, 422);
}

async function prepareCommitRows(db: D1Database, context: LedgerContext, preview: ImportPreview, selectedRows: unknown[]) {
  const accountCurrencies = await db.prepare(`SELECT currency FROM account_currencies WHERE account_id = ? AND ledger_id = ?`).bind(preview.account_id, context.ledgerId).all<{ currency: string }>();
  const allowedCurrencies = new Set(accountCurrencies.results.map(row => row.currency));
  const rows: StatementCommitRow[] = [];
  for (const value of selectedRows) {
    const validation = validateImportRowShape(value, preview.account_id);
    if (validation) await rejectInvalidRow(db, context, preview, validation);
    const row = value as ImportRowInput;
    if (!allowedCurrencies.has(row.currency)) {
      await rejectInvalidRow(db, context, preview, { code: 'currency_not_allowed', message: `Currency ${row.currency} is not approved for this account.` });
    }
    rows.push(toStatementCommitRow(preview, row));
  }
  return rows;
}

interface FinalizingImport {
  operationId: string;
  rows: StatementCommitRow[];
  preview: ImportPreview;
  previewCandidates: ImportDuplicateCandidate[];
}

async function publishSelectedRows(db: D1Database, context: OwnerContext, publication: ImportPreview, { operationId, rows, preview, previewCandidates }: FinalizingImport) {
  const receiptId = publication.receipt_id ?? `receipt-${crypto.randomUUID()}`;
  const publishedAt = new Date().toISOString();
  try {
    const result = await commitStatementRows(db, context, { importId: publication.id, operationId, accountId: publication.account_id, filename: publication.filename, fileSha256: publication.file_sha256, rows,
      publication:{previewId:publication.id,ownerBindingDigest:publication.owner_binding_digest,operationId,revision:publication.revision,receiptId,publishedAt} });
    await applyImportCandidateDecisions(db, context, publication.id, result.candidates);
    const completed = await completeImportPublication(db, context, {previewId:publication.id, ownerBindingDigest:publication.owner_binding_digest, operationId, receiptId, counts:{accepted:result.accepted, duplicates:result.duplicates, needsReview:result.needsReview}, publishedAt});
    const committedCandidates = await readDuplicateCandidates(db, context, preview);
    return importReceipt(completed, mergeDuplicateCandidates(previewCandidates, committedCandidates));
  } catch (error) {
    return failImportPublication(db, context, publication, error);
  }
}

async function failImportPublication(db: D1Database, context: LedgerContext,
  publication: Awaited<ReturnType<typeof beginImportPublication>>, error: unknown): Promise<never> {
    if (error instanceof LedgerAccessError) throw error;
    if (isPublicationValidationError(error)) {
      await markImportError(db, context, {previewId:publication.id, ownerBindingDigest:publication.owner_binding_digest, code:'commit_failed', message:error.message});
      throw error;
    }
    if (error instanceof ReconciliationConflictError) {
      await markImportError(db, context, {previewId:publication.id, ownerBindingDigest:publication.owner_binding_digest, code:error.code, message:error.message});
      throw new MobileImportError(error.code, error.message, 409);
    }
    throw new MobileImportError('commit_failed', 'The import could not be committed.', 503, true);
}

function isPublicationValidationError(error: unknown): error is RangeError | ImportStoreError {
  return error instanceof RangeError || error instanceof ImportStoreError;
}
