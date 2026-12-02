import type { D1Database } from './db-types';
import type { LedgerContext } from './tenant-context';
import { statementTransactionIdentifier } from './ledger-identifiers';
import { ensureImportDuplicateDecisionStore, ImportStoreError, readStagedImportRows, type readImportPreview } from './import-store';
import { statementSourceIdentityKey, type StatementCommitRow } from './reconciliation-store';
import { isBoundedRowText, isImportRowObject, toStatementCommitRow, validateImportRowShape, type ImportRowInput } from './mobile-import-rows';

export type ImportPreview = Awaited<ReturnType<typeof readImportPreview>>['preview'];

export interface ImportDuplicateCandidate {
  id: string;
  statementTransactionId: string;
  candidateTransactionId: string;
  score: number;
  reasonCodes: string[];
  status: 'open' | 'accepted' | 'dismissed';
}

const PREVIEW_CANDIDATE_LOOKUP_LIMIT = 50;
const PREVIEW_CANDIDATES_PER_ROW = 5;
const PREVIEW_CANDIDATE_DATE_WINDOW_DAYS = 3;

interface PreviewCandidateRow {
  id: string;
  source_record_id: string;
  source_kind: 'statement' | 'alert';
  identity_key: string;
  event_id: string | null;
  account_id: string;
  date: string;
  merchant: string;
  amount_minor: number;
  currency: string;
  kind: string;
  status: string;
  source: string;
  bank_reference: string | null;
}

interface RankedPreviewCandidate {
  candidate: PreviewCandidateRow;
  score: number;
  reasonCodes: string[];
}

function normalizedPreviewMerchant(value: string) {
  return value.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function normalizedPreviewReference(value: string | null | undefined) {
  const normalized = value?.trim().toLocaleLowerCase();
  return normalized || null;
}

function previewDateDistanceDays(row: StatementCommitRow, candidate: PreviewCandidateRow) {
  const leftTime = Date.parse(`${row.date}T00:00:00.000Z`);
  const rightTime = Date.parse(`${candidate.date}T00:00:00.000Z`);
  if (!Number.isFinite(leftTime) || !Number.isFinite(rightTime)) return null;
  const days = Math.abs(leftTime - rightTime) / 86_400_000;
  return days <= PREVIEW_CANDIDATE_DATE_WINDOW_DAYS ? days : null;
}

function previewCandidateId(sourceId: string, candidate: PreviewCandidateRow) {
  return `statement-candidate:${encodeURIComponent(`${sourceId}:${candidate.id}`)}`;
}

function sameAccountAndKind(row: StatementCommitRow, candidate: PreviewCandidateRow) {
  return candidate.account_id === row.accountId && candidate.kind === row.kind;
}

function merchantsOverlap(left: string, right: string) {
  return left === right || left.includes(right) || right.includes(left);
}

function statementMerchantMatches(row: StatementCommitRow, candidate: PreviewCandidateRow) {
  const left = normalizedPreviewMerchant(row.merchant);
  const right = normalizedPreviewMerchant(candidate.merchant);
  if (!left || !right) return false;
  return merchantsOverlap(left, right);
}

function referencesMatch(row: StatementCommitRow, candidate: PreviewCandidateRow) {
  const reference = normalizedPreviewReference(row.bankReference);
  return Boolean(reference && reference === normalizedPreviewReference(candidate.bank_reference));
}

interface CandidateEvidence {
  days: number;
  merchantMatch: boolean;
  referenceMatch: boolean;
}

function hasNearbyEvidence({ days, merchantMatch, referenceMatch }: CandidateEvidence) {
  return days === 0 || merchantMatch || referenceMatch;
}

function statementReasons({ days, merchantMatch, referenceMatch }: CandidateEvidence) {
  return [
    'same_account', 'same_currency', 'same_amount', 'same_kind',
    days === 0 ? 'same_date' : 'nearby_date',
    ...(merchantMatch ? ['merchant_match'] : []),
    ...(referenceMatch ? ['bank_reference'] : []),
  ];
}

function statementScore({ days, merchantMatch, referenceMatch }: CandidateEvidence) {
  if (referenceMatch) return 100;
  if (!merchantMatch) return 70;
  return days === 0 ? 95 : 80;
}

function rankStatementPreviewCandidate(row: StatementCommitRow, candidate: PreviewCandidateRow, identityKey: string): RankedPreviewCandidate | null {
  if (candidate.source_kind !== 'statement' || candidate.identity_key === identityKey) return null;
  if (!sameAccountAndKind(row, candidate)) return null;
  if (candidate.currency !== row.currency || candidate.amount_minor !== row.amountMinor) return null;
  const days = previewDateDistanceDays(row, candidate);
  if (days === null) return null;
  const evidence = { days, merchantMatch: statementMerchantMatches(row, candidate), referenceMatch: referencesMatch(row, candidate) };
  if (!hasNearbyEvidence(evidence)) return null;
  return { candidate, score: statementScore(evidence), reasonCodes: statementReasons(evidence) };
}

interface AlertCandidateEvidence extends CandidateEvidence {
  sameCurrency: boolean;
  sameAmount: boolean;
}

function alertReasons({ days, merchantMatch, referenceMatch, sameCurrency, sameAmount }: AlertCandidateEvidence) {
  return [
    'same_account',
    sameCurrency ? 'same_currency' : 'cross_currency',
    ...(sameAmount ? ['same_amount'] : []),
    ...(referenceMatch ? ['bank_reference'] : []),
    ...(merchantMatch ? ['merchant_match'] : []),
    days === 0 ? 'same_date' : 'nearby_date',
  ];
}

function alertScore({ days, merchantMatch, referenceMatch, sameCurrency }: AlertCandidateEvidence) {
  if (referenceMatch) return sameCurrency ? 100 : 75;
  return Math.max(40, 100 - Math.round(days * 15) - (merchantMatch ? 0 : 25));
}

function rankAlertPreviewCandidate(row: StatementCommitRow, candidate: PreviewCandidateRow): RankedPreviewCandidate | null {
  if (candidate.source_kind !== 'alert' || !sameAccountAndKind(row, candidate)) return null;
  if (Math.sign(candidate.amount_minor) !== Math.sign(row.amountMinor)) return null;
  const sameCurrency = candidate.currency === row.currency;
  const sameAmount = candidate.amount_minor === row.amountMinor;
  const referenceMatch = referencesMatch(row, candidate);
  if (sameCurrency ? !sameAmount : !referenceMatch) return null;
  const days = previewDateDistanceDays(row, candidate);
  if (days === null) return null;
  const merchantMatch = merchantsOverlap(normalizedPreviewMerchant(row.merchant), normalizedPreviewMerchant(candidate.merchant));
  const evidence = { days, merchantMatch, referenceMatch, sameCurrency, sameAmount };
  if (!hasNearbyEvidence(evidence)) return null;
  return { candidate, score: alertScore(evidence), reasonCodes: alertReasons(evidence) };
}

async function readPreviewCandidateRows(db: D1Database, context: LedgerContext, row: StatementCommitRow, preview: ImportPreview): Promise<PreviewCandidateRow[]> {
  const statementCandidates = await db.prepare(`SELECT DISTINCT t.id, sr.id AS source_record_id, sr.source_kind, sr.identity_key, sr.event_id,
      t.account_id, t.date, t.merchant, t.amount_minor, t.currency, t.kind, t.status, t.source, sr.bank_reference
    FROM transaction_source_records sr
    JOIN effective_transactions t ON t.id = sr.transaction_id AND t.account_id = sr.account_id AND t.ledger_id = sr.ledger_id
    WHERE sr.ledger_id = ? AND sr.source_kind = 'statement' AND sr.account_id = ? AND t.account_id = ?
      AND t.source = 'statement' AND t.kind = ? AND t.status IN ('confirmed', 'provisional', 'needs_review')
      AND t.currency = ? AND t.amount_minor = ?
      AND (sr.file_sha256 IS NULL OR sr.file_sha256 <> ?)
      AND date(t.date) BETWEEN date(?, '-3 day') AND date(?, '+3 day')
    ORDER BY t.date DESC, t.id LIMIT ${PREVIEW_CANDIDATE_LOOKUP_LIMIT}`).bind(
    context.ledgerId, row.accountId, row.accountId, row.kind, row.currency, row.amountMinor, preview.file_sha256, row.date, row.date,
  ).all<PreviewCandidateRow>();
  const reference = row.bankReference?.trim() || null;
  const alertCandidates = await db.prepare(`SELECT DISTINCT t.id, sr.id AS source_record_id, sr.source_kind, sr.identity_key, sr.event_id,
      t.account_id, t.date, t.merchant, t.amount_minor, t.currency, t.kind, t.status, t.source,
      COALESCE(
        sr.bank_reference,
        (SELECT ae.bank_reference FROM alert_projections ap JOIN alert_events ae ON ae.event_id = ap.event_id AND ae.ledger_id = ap.ledger_id
          WHERE ap.ledger_id = t.ledger_id AND ap.transaction_id = t.id AND ae.bank_reference IS NOT NULL ORDER BY ap.updated_at DESC LIMIT 1)
      ) AS bank_reference
    FROM transaction_source_records sr
    JOIN effective_transactions t ON t.id = sr.transaction_id AND t.account_id = sr.account_id AND t.ledger_id = sr.ledger_id
    WHERE sr.ledger_id = ? AND sr.source_kind = 'alert' AND sr.account_id = ? AND t.account_id = ?
      AND t.kind = ? AND t.status IN ('confirmed', 'provisional', 'needs_review')
      AND NOT EXISTS (SELECT 1 FROM alert_projections superseded_alert
        WHERE superseded_alert.ledger_id = t.ledger_id AND superseded_alert.state = 'superseded'
          AND (superseded_alert.transaction_id = t.id OR superseded_alert.event_id = sr.event_id))
      AND ((t.currency = ? AND t.amount_minor = ?)
        OR (? IS NOT NULL AND lower(COALESCE(sr.bank_reference,
          (SELECT ae.bank_reference FROM alert_projections ap JOIN alert_events ae ON ae.event_id = ap.event_id AND ae.ledger_id = ap.ledger_id
            WHERE ap.ledger_id = t.ledger_id AND ap.transaction_id = t.id AND ae.bank_reference IS NOT NULL ORDER BY ap.updated_at DESC LIMIT 1))) = lower(?)))
      AND date(t.date) BETWEEN date(?, '-3 day') AND date(?, '+3 day')
    ORDER BY t.date DESC, t.id LIMIT ${PREVIEW_CANDIDATE_LOOKUP_LIMIT}`).bind(
    context.ledgerId, row.accountId, row.accountId, row.kind, row.currency, row.amountMinor, reference, reference, row.date, row.date,
  ).all<PreviewCandidateRow>();
  return [...statementCandidates.results, ...alertCandidates.results];
}

interface PublishedChunk {
  row_start: number;
  row_count: number;
  rows_json: string;
}

function parsePublishedChunk(chunk: PublishedChunk): unknown[] {
  const parsed: unknown = JSON.parse(chunk.rows_json);
  if (!Array.isArray(parsed) || parsed.length !== chunk.row_count) throw new ImportStoreError('import_error', 'A staged import chunk is corrupt.', 409);
  return parsed;
}

export async function readPublishedImportRows(db: D1Database, context: LedgerContext, preview: ImportPreview) {
  const chunks = await db.prepare(`SELECT row_start, row_count, rows_json FROM import_chunks WHERE preview_id = ? AND ledger_id = ? ORDER BY row_start, chunk_index`).bind(preview.id, context.ledgerId).all<PublishedChunk>();
  const rows: unknown[] = [];
  let cursor = 0;
  for (const chunk of chunks.results) {
    if (chunk.row_start !== cursor) throw new ImportStoreError('import_error', 'The staged import chunks are not contiguous.', 409);
    rows.push(...parsePublishedChunk(chunk));
    cursor += chunk.row_count;
  }
  if (cursor !== preview.row_count) throw new ImportStoreError('not_ready', 'The import preview is incomplete.', 409);
  return rows;
}

function corruptSelection(): never {
  throw new ImportStoreError('import_error', 'The stored import selection is corrupt.', 409);
}

function storedSelection(json: string): string[] {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return corruptSelection();
  }
  if (!Array.isArray(value) || !isSelectionSize(value.length)) return corruptSelection();
  if (!value.every(id => isBoundedRowText(id, 160))) return corruptSelection();
  return value;
}

export function isSelectionSize(count: number) {
  return count >= 1 && count <= 500;
}

export function readPublishedSelectedRows(preview: ImportPreview, rows: readonly unknown[]) {
  const selectedValue = storedSelection(preview.selected_row_ids_json);
  const selectedIds = new Set(selectedValue);
  if (selectedIds.size !== selectedValue.length || selectedIds.size !== preview.selected_count) return corruptSelection();
  const selectedRows = rows.filter((value) => {
    if (!isImportRowObject(value)) return false;
    const rowId = value.rowId;
    return typeof rowId === 'string' && selectedIds.has(rowId);
  });
  if (selectedRows.length !== selectedIds.size) return corruptSelection();
  return selectedRows;
}

export async function readStagedDuplicateCandidates(
  db: D1Database,
  context: LedgerContext,
  preview: ImportPreview,
  selectedValues?: readonly unknown[],
): Promise<ImportDuplicateCandidate[]> {
  await ensureImportDuplicateDecisionStore(db);
  const values = selectedValues ?? (preview.status === 'published'
    ? await readPublishedImportRows(db, context, preview)
    : (await readStagedImportRows(db, context, preview.id, preview.owner_binding_digest)).rows);
  const occupied = new Set<string>();
  const candidates: ImportDuplicateCandidate[] = [];
  for (const value of values) {
    const validation = validateImportRowShape(value, preview.account_id);
    if (validation) throw new ImportStoreError('import_error', `A staged import row is invalid: ${validation.message}`, 409);
    const row = value as ImportRowInput & { canonicalTransactionId?: string };
    const statement = toStatementCommitRow(preview, row);
    const identityKey = statementSourceIdentityKey(statement.sourceIdentity);
    const sourceId = `statement-source:${encodeURIComponent(identityKey)}`;
    const statementTransactionId = row.canonicalTransactionId ?? await statementTransactionIdentifier(db, context, {rawId:row.rowId, identityKey, rowIndex:row.rowIndex, occupied});
    occupied.add(statementTransactionId);
    const ranked = (await readPreviewCandidateRows(db, context, statement, preview))
      .map((candidate) => candidate.source_kind === 'statement'
        ? rankStatementPreviewCandidate(statement, candidate, identityKey)
        : rankAlertPreviewCandidate(statement, candidate))
      .filter((candidate): candidate is RankedPreviewCandidate => candidate !== null)
      .sort((left, right) => right.score - left.score || left.candidate.id.localeCompare(right.candidate.id))
      .slice(0, PREVIEW_CANDIDATES_PER_ROW);
    for (const candidate of ranked) {
      candidates.push({
        id: previewCandidateId(sourceId, candidate.candidate),
        statementTransactionId,
        candidateTransactionId: candidate.candidate.id,
        score: candidate.score,
        reasonCodes: candidate.reasonCodes,
        status: 'open',
      });
    }
  }
  const decisions = await db.prepare(`SELECT candidate_id, status
    FROM import_duplicate_decisions WHERE preview_id = ? AND ledger_id = ?`).bind(preview.id, context.ledgerId).all<{ candidate_id: string; status: 'accepted' | 'dismissed' }>();
  const decisionById = new Map(decisions.results.map((decision) => [decision.candidate_id, decision.status]));
  return candidates
    .map((candidate) => ({ ...candidate, status: decisionById.get(candidate.id) ?? candidate.status }))
    .sort((left, right) => left.id.localeCompare(right.id));
}

export async function readDuplicateCandidates(db: D1Database, context: LedgerContext, preview: ImportPreview): Promise<ImportDuplicateCandidate[]> {
  const result = await db.prepare(`SELECT c.id, c.statement_transaction_id, c.candidate_transaction_id, c.score, c.reason_codes_json, c.status
    FROM statement_reconciliation_candidates c JOIN transaction_source_records r ON r.id = c.source_record_id AND r.ledger_id = c.ledger_id
    WHERE r.ledger_id = ? AND r.account_id = ? AND r.file_sha256 = ?
    ORDER BY c.id`).bind(context.ledgerId, preview.account_id, preview.file_sha256).all<{
    id: string;
    statement_transaction_id: string;
    candidate_transaction_id: string;
    score: number;
    reason_codes_json: string;
    status: ImportDuplicateCandidate['status'];
  }>();
  return result.results.map((item) => ({
    id: item.id,
    statementTransactionId: item.statement_transaction_id,
    candidateTransactionId: item.candidate_transaction_id,
    score: item.score,
    reasonCodes: JSON.parse(item.reason_codes_json) as string[],
    status: item.status,
  }));
}

export function mergeDuplicateCandidates(...lists: readonly ImportDuplicateCandidate[][]) {
  const byId = new Map<string, ImportDuplicateCandidate>();
  for (const list of lists) {
    for (const candidate of list) byId.set(candidate.id, candidate);
  }
  return [...byId.values()].sort((left, right) => left.id.localeCompare(right.id));
}
