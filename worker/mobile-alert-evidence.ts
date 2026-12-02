import type { D1Database } from './db-types';
import type { FinancialContext } from './financial-authority';
import { MAX_CATEGORY_LENGTH, MAX_NOTE_LENGTH } from './mobile-review-input';

const MAX_PROVENANCE_PER_ALERT = 8;
const MAX_CANDIDATES_PER_ALERT = 5;
const MAX_LINKS_PER_ALERT = 8;

export interface AlertProjectionRow {
  id: string;
  event_id: string;
  transaction_id: string | null;
  state: string;
  revision: number;
  updated_at: string;
  reason_codes_json: string;
  counted_currency?: string | null;
  counted_amount_minor?: number | null;
}

export interface AlertPageRow extends AlertProjectionRow {
  raw_event_id: string;
  event_type: string;
  event_time_basis: string;
  notification_posted_at: string | null;
  captured_at: string;
  source_profile_id: string;
  parser_version: string;
  bank_reference: string | null;
  merchant: string | null;
  account_id: string | null;
  direction: string;
  event_money_currency: string | null;
  event_money_amount_minor: number | null;
  transaction_date: string | null;
  created_at: string;
}

export interface ProvenanceRow {
  projection_id: string;
  source_kind: string;
  source_id: string;
  basis: string;
  revision: number;
}

export interface CandidatePageRow {
  id: string;
  statement_transaction_id: string;
  candidate_transaction_id: string;
  score: number;
  reason_codes_json: string;
  evidence_basis: string;
  status: string;
  target_id: string;
  target_account_id: string;
  target_date: string;
  target_merchant: string;
  target_amount_minor: number;
  target_currency: string;
  target_kind: string;
  target_status: string;
  target_source: string;
}

interface AnnotationPageRow {
  transaction_id: string;
  transaction_category: string | null;
  annotation_revision: number | null;
  annotation_category: string | null;
  annotation_note: string | null;
}

export interface LinkPageRow {
  id: string;
  from_event_id: string;
  to_event_id: string | null;
  raw_target_event_id: string | null;
  to_transaction_id: string | null;
  relation: string;
  allocated_currency: string | null;
  allocated_amount_minor: number | null;
  evidence_basis: string;
  revision: number;
}

export function boundedText(value: string | null | undefined, max: number) {
  return typeof value === 'string' && value.length <= max ? value : null;
}

function placeholders(count: number) {
  return Array.from({ length: count }, () => '?').join(', ');
}

export async function tableExists(db: D1Database, name: string) {
  const row = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1").bind(name).first<{ name: string }>();
  return row?.name === name;
}

function groupEvidence<T>(items: readonly T[], key: (item: T) => string, limit: number) {
  const grouped = new Map<string, T[]>();
  for (const item of items) {
    const id = key(item);
    const list = grouped.get(id) ?? [];
    if (list.length < limit) list.push(item);
    grouped.set(id, list);
  }
  return grouped;
}

async function readProvenance(db: D1Database, context: FinancialContext, projectionIds: string[]) {
  if (projectionIds.length === 0) return new Map<string, ProvenanceRow[]>();
  const provenance = await db.prepare(`SELECT p.projection_id, p.source_kind,
      CASE WHEN p.source_kind='alert' THEN COALESCE(e.raw_event_id,e.event_id) ELSE p.source_id END AS source_id,
      p.basis, p.revision
    FROM alert_projection_provenance p
    LEFT JOIN alert_events e ON p.source_kind='alert' AND e.event_id=p.source_id AND e.ledger_id=p.ledger_id
    WHERE p.ledger_id = ? AND p.projection_id IN (${placeholders(projectionIds.length)})
    ORDER BY p.projection_id, p.revision ASC, p.id ASC
    LIMIT ?`).bind(context.ledgerId, ...projectionIds, projectionIds.length * MAX_PROVENANCE_PER_ALERT).all<ProvenanceRow>();
  return groupEvidence(provenance.results, (item) => item.projection_id, MAX_PROVENANCE_PER_ALERT);
}

async function readLinks(db: D1Database, context: FinancialContext, eventIds: string[]) {
  if (eventIds.length === 0) return new Map<string, LinkPageRow[]>();
  const links = await db.prepare(`SELECT links.id, from_event_id, to_event_id, to_transaction_id, relation,
      allocated_currency, allocated_amount_minor, evidence_basis, revision,
      COALESCE(target.raw_event_id,target.event_id) AS raw_target_event_id
    FROM alert_event_links links
    LEFT JOIN alert_events target ON target.event_id=links.to_event_id AND target.ledger_id=links.ledger_id
    WHERE links.ledger_id = ? AND from_event_id IN (${placeholders(eventIds.length)})
    ORDER BY from_event_id, revision ASC, links.id ASC
    LIMIT ?`).bind(context.ledgerId, ...eventIds, eventIds.length * MAX_LINKS_PER_ALERT).all<LinkPageRow>();
  return groupEvidence(links.results ?? [], (item) => item.from_event_id, MAX_LINKS_PER_ALERT);
}

async function readCandidates(db: D1Database, context: FinancialContext, transactionIds: string[]) {
  if (transactionIds.length === 0 || !(await tableExists(db, 'statement_reconciliation_candidates'))) {
    return new Map<string, CandidatePageRow[]>();
  }
  const candidates = await db.prepare(`SELECT c.id, c.statement_transaction_id, c.candidate_transaction_id,
      c.score, c.reason_codes_json, c.evidence_basis, c.status,
      t.id AS target_id, t.account_id AS target_account_id, t.date AS target_date, t.merchant AS target_merchant,
      t.amount_minor AS target_amount_minor, t.currency AS target_currency, t.kind AS target_kind,
      t.status AS target_status, t.source AS target_source
    FROM statement_reconciliation_candidates c
    JOIN effective_transactions t ON t.id = c.statement_transaction_id AND t.ledger_id = c.ledger_id
    WHERE c.ledger_id = ?
      AND c.candidate_transaction_id IN (${placeholders(transactionIds.length)})
      AND t.source = 'statement'
      AND EXISTS (
        SELECT 1 FROM transaction_source_records source
        WHERE source.ledger_id = c.ledger_id AND source.source_kind = 'statement'
          AND source.transaction_id = t.id AND source.account_id = t.account_id
      )
    ORDER BY c.candidate_transaction_id,
      CASE c.status WHEN 'open' THEN 0 WHEN 'accepted' THEN 1 ELSE 2 END,
      c.score DESC, c.id ASC
    LIMIT ?`).bind(context.ledgerId, ...transactionIds, transactionIds.length * MAX_CANDIDATES_PER_ALERT).all<CandidatePageRow>();
  return groupEvidence(candidates.results ?? [], (item) => item.candidate_transaction_id, MAX_CANDIDATES_PER_ALERT);
}

function annotationTarget(item: AnnotationPageRow) {
  const category = boundedText(item.annotation_category ?? item.transaction_category, MAX_CATEGORY_LENGTH);
  const note = item.annotation_note === null ? null : boundedText(item.annotation_note, MAX_NOTE_LENGTH);
  const validNote = item.annotation_note === null || note !== null;
  if (category === null || !validNote) return null;
  return { transactionId: item.transaction_id, expectedRevision: Number(item.annotation_revision ?? 0), category, note };
}

async function readAnnotations(db: D1Database, context: FinancialContext, transactionIds: string[]) {
  if (transactionIds.length === 0 || !(await tableExists(db, 'annotation_revisions'))) {
    return new Map<string, ReturnType<typeof annotationTarget>>();
  }
  const annotations = await db.prepare(`SELECT t.id AS transaction_id, t.category AS transaction_category,
      latest.revision AS annotation_revision, latest.category AS annotation_category, latest.note AS annotation_note
    FROM transactions t
    LEFT JOIN annotation_revisions latest ON latest.id = (
      SELECT candidate.id
      FROM annotation_revisions candidate
      WHERE candidate.ledger_id = t.ledger_id AND candidate.transaction_id = t.id
      ORDER BY candidate.revision DESC, candidate.id DESC
      LIMIT 1
    )
    WHERE t.ledger_id = ? AND t.id IN (${placeholders(transactionIds.length)})
      AND EXISTS (
        SELECT 1 FROM transaction_source_records source
        WHERE source.ledger_id = t.ledger_id
          AND source.transaction_id = t.id
          AND source.account_id = t.account_id
      )`).bind(context.ledgerId, ...transactionIds).all<AnnotationPageRow>();
  return new Map((annotations.results ?? []).map((item) => [item.transaction_id, annotationTarget(item)]));
}

export async function readAlertEvidence(db: D1Database, context: FinancialContext, rows: readonly AlertPageRow[]) {
  const projectionIds = rows.map((row) => row.id);
  const eventIds = rows.map((row) => row.event_id);
  const transactionIds = rows.flatMap((row) => row.transaction_id ? [row.transaction_id] : []);
  const provenanceByProjection = await readProvenance(db, context, projectionIds);
  const linksByEvent = await readLinks(db, context, eventIds);
  const candidatesByAlertTransaction = await readCandidates(db, context, transactionIds);
  const annotationsByTransaction = await readAnnotations(db, context, transactionIds);
  return { provenanceByProjection, linksByEvent, candidatesByAlertTransaction, annotationsByTransaction };
}
