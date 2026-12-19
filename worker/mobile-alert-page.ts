import { reportingDateForInstant } from '../src/domain/alert-lifecycle';
import type { D1Database } from './db-types';
import { assertFinancialAuthority, immutableFinancialContext, type FinancialContext } from './financial-authority';
import { MAX_ID_LENGTH, invalid, positiveMinorUnits } from './mobile-review-input';
import { boundedText, readAlertEvidence, type AlertPageRow, type CandidatePageRow, type LinkPageRow, type ProvenanceRow } from './mobile-alert-evidence';

const DEFAULT_PAGE_LIMIT = 50;
const MAX_PAGE_LIMIT = 100;
const MAX_CURSOR_LENGTH = 512;
const MAX_REASON_CODES = 8;

interface AlertCursor {
  createdAt: string;
  eventId: string;
}

function encodeCursor(value: AlertCursor) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function boundedCursorField(value: unknown, maximum: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= maximum;
}

function readEncodedCursor(value: string) {
  try {
    const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4));
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (character) => character.charCodeAt(0)))) as Partial<AlertCursor> | null;
  } catch {
    invalid('The alert cursor is not valid.');
  }
}

function decodeCursor(value: string | null): AlertCursor | null {
  if (value === null) return null;
  if (!boundedCursorField(value, MAX_CURSOR_LENGTH) || !/^[A-Za-z0-9_-]+$/.test(value)) invalid('The alert cursor is not valid.');
  const parsed = readEncodedCursor(value);
  const createdAt = parsed?.createdAt;
  const eventId = parsed?.eventId;
  if (!boundedCursorField(createdAt, 64) || !boundedCursorField(eventId, MAX_ID_LENGTH)) invalid('The alert cursor is not valid.');
  return { createdAt, eventId };
}

function validPageLimit(limit: number) {
  return Number.isSafeInteger(limit) && limit >= 1 && limit <= MAX_PAGE_LIMIT;
}

function pageQuery(params: URLSearchParams) {
  const limitParam = params.get('limit');
  let limit = DEFAULT_PAGE_LIMIT;
  if (limitParam !== null) {
    if (!/^\d+$/.test(limitParam)) invalid('The alert page limit is not valid.');
    limit = Number(limitParam);
    if (!validPageLimit(limit)) invalid('The alert page limit must be between 1 and 100.');
  }
  return { limit, cursor: decodeCursor(params.get('cursor')) };
}

function alertMoney(currency: unknown, amountMinor: unknown) {
  const validCurrency = typeof currency === 'string' && /^[A-Z]{3}$/.test(currency);
  if (!validCurrency || !positiveMinorUnits(amountMinor)) return null;
  return { currency, amountMinor };
}

function countedMoney(row: AlertPageRow) {
  return alertMoney(row.counted_currency, row.counted_amount_minor);
}

function eventMoney(row: AlertPageRow) {
  return alertMoney(row.event_money_currency, row.event_money_amount_minor);
}

function boundedJsonStrings(value: string | null | undefined, max: number) {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === 'string' && item.length > 0 && item.length <= 64)
      .slice(0, max);
  } catch {
    return [];
  }
}

function relationForCandidate(row: AlertPageRow) {
  if (row.event_type === 'refund_notice') return 'refund_of' as const;
  if (row.event_type === 'purchase_notice' || row.event_type === 'fee_notice') return 'confirms' as const;
  return null;
}

function matchesRefund(row: AlertPageRow, candidate: CandidatePageRow, amountMinor: number) {
  return row.direction === 'inflow' && candidate.target_amount_minor < 0
    && Math.abs(candidate.target_amount_minor) >= amountMinor && candidate.target_kind !== 'refund';
}

function matchesPurchase(row: AlertPageRow, candidate: CandidatePageRow, amountMinor: number) {
  const expectedKind = row.event_type === 'fee_notice' ? 'fee' : 'expense';
  const expectedSign = row.direction === 'inflow' ? 1 : -1;
  const active = candidate.target_status === 'confirmed' || candidate.target_status === 'needs_review';
  return active && candidate.target_kind === expectedKind
    && Math.sign(candidate.target_amount_minor) === expectedSign && Math.abs(candidate.target_amount_minor) === amountMinor;
}

function candidateCanLink(row: AlertPageRow, candidate: CandidatePageRow, relation: ReturnType<typeof relationForCandidate>) {
  const money = eventMoney(row);
  if (!money || !relation) return false;
  const sameStatementAccount = candidate.target_source === 'statement' && candidate.target_account_id === row.account_id;
  if (!sameStatementAccount || candidate.target_currency !== money.currency) return false;
  return relation === 'refund_of' ? matchesRefund(row, candidate, money.amountMinor) : matchesPurchase(row, candidate, money.amountMinor);
}

function candidateTarget(candidate: CandidatePageRow) {
  return {
    id: candidate.target_id,
    date: candidate.target_date,
    merchant: boundedText(candidate.target_merchant, 160) ?? 'Merchant unavailable',
    amountMinor: Number(candidate.target_amount_minor),
    currency: candidate.target_currency,
    kind: candidate.target_kind,
    status: candidate.target_status,
    source: candidate.target_source,
  };
}

function reportingDate(row: AlertPageRow) {
  if (row.transaction_date) return row.transaction_date;
  if (row.event_time_basis !== 'notification_posted' || !row.notification_posted_at) return null;
  try {
    return reportingDateForInstant(row.notification_posted_at, 'America/Toronto');
  } catch {
    return null;
  }
}

async function readAlertPageRows(db: D1Database, context: FinancialContext, query: ReturnType<typeof pageQuery>) {
  const { limit, cursor } = query;
  const clauses = [
    'p.ledger_id = ?',
    'e.ledger_id = p.ledger_id',
    '(p.transaction_id IS NULL OR EXISTS (SELECT 1 FROM effective_transactions visible WHERE visible.ledger_id=p.ledger_id AND visible.id=p.transaction_id))',
  ];
  const bindings: unknown[] = [context.ledgerId];
  if (cursor) {
    clauses.push('(e.created_at < ? OR (e.created_at = ? AND COALESCE(e.raw_event_id,e.event_id) < ?))');
    bindings.push(cursor.createdAt, cursor.createdAt, cursor.eventId);
  }
  const result = await db.prepare(`SELECT p.id, p.event_id, COALESCE(e.raw_event_id,e.event_id) AS raw_event_id, p.transaction_id, p.state, p.revision, p.updated_at,
      p.reason_codes_json, p.counted_currency, p.counted_amount_minor, e.event_type, e.event_time_basis,
      e.notification_posted_at, e.captured_at, e.source_profile_id, e.parser_version, e.bank_reference,
      e.merchant, e.account_id, e.direction, e.event_money_currency, e.event_money_amount_minor,
      t.date AS transaction_date, e.created_at,
      CASE WHEN e.event_type = 'authorization_reversal' AND e.direction = 'none'
        AND p.state = 'needs_review' AND length(trim(e.bank_reference)) BETWEEN 1 AND 128 THEN (
        SELECT CASE WHEN count(*) = 1 THEN min(original.event_id) END
        FROM alert_events original
        WHERE original.ledger_id = e.ledger_id AND original.account_id = e.account_id
          AND original.source_profile_id = e.source_profile_id
          AND original.instrument_hint_kind IS e.instrument_hint_kind
          AND original.instrument_hint_value IS e.instrument_hint_value
          AND original.event_type = 'purchase_notice' AND original.direction = 'outflow'
          AND original.event_money_currency = e.event_money_currency
          AND lower(trim(original.bank_reference)) = lower(trim(e.bank_reference))
      ) END AS original_event_id
    FROM alert_projections p
    JOIN alert_events e ON e.event_id = p.event_id AND e.ledger_id = p.ledger_id
    LEFT JOIN transactions t ON t.id = p.transaction_id AND t.account_id = e.account_id AND t.ledger_id = p.ledger_id
    WHERE ${clauses.join(' AND ')}
    ORDER BY e.created_at DESC, COALESCE(e.raw_event_id,e.event_id) DESC
    LIMIT ?`).bind(...bindings, limit + 1).all<AlertPageRow & { original_event_id: string | null }>();
  return result.results ?? [];
}

type AlertEvidence = Awaited<ReturnType<typeof readAlertEvidence>>;

function pageProvenance(item: ProvenanceRow) {
  return {
    sourceKind: boundedText(item.source_kind, 64) ?? 'unknown',
    sourceId: boundedText(item.source_id, MAX_ID_LENGTH) ?? 'unknown',
    basis: boundedText(item.basis, 64) ?? 'unknown',
    revision: Number(item.revision),
  };
}

function linkAllocation(item: LinkPageRow) {
  if (!item.allocated_currency || !positiveMinorUnits(item.allocated_amount_minor)) return null;
  return { currency: item.allocated_currency, amountMinor: Number(item.allocated_amount_minor) };
}

function pageLink(item: LinkPageRow) {
  return {
    id: boundedText(item.id, MAX_ID_LENGTH) ?? 'unknown',
    targetEventId: item.raw_target_event_id,
    targetTransactionId: item.to_transaction_id,
    relation: boundedText(item.relation, 64) ?? 'unknown',
    allocatedMoney: linkAllocation(item),
    evidenceBasis: boundedText(item.evidence_basis, 64) ?? 'unknown',
    revision: Number(item.revision),
  };
}

function pageAnnotation(row: AlertPageRow, evidence: AlertEvidence) {
  const transactionId = row.transaction_id;
  const annotation = transactionId === null ? undefined : evidence.annotationsByTransaction.get(transactionId);
  if (!transactionId) return {
    transactionId: annotation === undefined ? null : transactionId, annotation,
    reason: 'Category/note disabled: this alert has no durable transaction target.',
  };
  if (annotation === undefined) return {
    transactionId: null, annotation,
    reason: 'Category/note disabled: the transaction is not available in the personal ledger.',
  };
  return {
    transactionId, annotation,
    reason: annotation === null ? 'Category/note disabled: the personal transaction annotation is not safely bounded.' : null,
  };
}

function pageCandidate(candidate: CandidatePageRow, relation: ReturnType<typeof relationForCandidate>) {
  return {
    id: candidate.id,
    statementTransactionId: candidate.statement_transaction_id,
    candidateTransactionId: candidate.candidate_transaction_id,
    score: Number(candidate.score),
    reasonCodes: boundedJsonStrings(candidate.reason_codes_json, MAX_REASON_CODES),
    status: candidate.status,
    evidenceBasis: candidate.evidence_basis,
    relation,
    targetTransaction: candidateTarget(candidate),
  };
}

function linkReviewable(row: AlertPageRow) {
  return row.state === 'needs_review' || row.state === 'provisional';
}

interface LinkAvailability {
  candidateCount: number;
  openCount: number;
  validCount: number;
  actionableCount: number;
  relation: ReturnType<typeof relationForCandidate>;
}

function linkDisabledReason(row: AlertPageRow, availability: LinkAvailability) {
  if (!linkReviewable(row)) return `Link disabled: this alert is already in state ${row.state}; only provisional or needs_review alerts can be linked.`;
  if (availability.candidateCount === 0) return 'Link disabled: no open reconciliation candidate is available for this alert.';
  if (availability.openCount === 0) return 'Link disabled: every reconciliation candidate for this alert is already resolved.';
  if (availability.relation === null) return 'Link disabled: the current reconciliation store has no safe relation for this alert type.';
  if (row.transaction_id === null) return 'Link disabled: this alert has no durable candidate transaction target.';
  return candidateLinkDisabledReason(availability);
}

function candidateLinkDisabledReason(availability: LinkAvailability) {
  if (availability.actionableCount > 1) return 'Link disabled: multiple valid candidate transactions require an explicit target.';
  if (availability.actionableCount > 0) return null;
  return availability.validCount > 0
    ? 'Link disabled: this alert already has a durable link to its candidate.'
    : 'Link disabled: the candidate does not match the alert account, amount, currency, or relation rules.';
}

function availableLinkAction(row: AlertPageRow, options: {
  actionable: ReturnType<typeof pageCandidate>[];
  relation: ReturnType<typeof relationForCandidate>;
}) {
  const { actionable, relation } = options;
  const uniqueCandidate = actionable.length === 1 && row.transaction_id;
  if (!linkReviewable(row) || !uniqueCandidate) return null;
  return {
    targetId: actionable[0].statementTransactionId,
    candidateTransactionId: uniqueCandidate,
    relation,
    allocatedMoney: relation === 'refund_of' ? eventMoney(row) : null,
  };
}

function pageCandidates(row: AlertPageRow, evidence: AlertEvidence, links: ReturnType<typeof pageLink>[]) {
  const candidateRows = row.transaction_id ? evidence.candidatesByAlertTransaction.get(row.transaction_id) ?? [] : [];
  const relation = relationForCandidate(row);
  const candidates = candidateRows.map((candidate) => pageCandidate(candidate, candidateCanLink(row, candidate, relation) ? relation : null));
  const openCandidates = candidates.filter((candidate) => candidate.status === 'open');
  const validCandidates = openCandidates.filter((candidate) => candidate.relation !== null);
  const existingTargetIds = new Set(links.flatMap((link) => link.targetTransactionId ? [link.targetTransactionId] : []));
  const actionable = validCandidates.filter((candidate) => !existingTargetIds.has(candidate.statementTransactionId));
  return {
    candidates,
    linkAction: availableLinkAction(row, { actionable, relation }),
    linkDisabledReason: linkDisabledReason(row, {
      candidateCount: candidateRows.length, openCount: openCandidates.length, validCount: validCandidates.length,
      actionableCount: actionable.length, relation,
    }),
  };
}

function fitsReversal(allocation: NonNullable<ReturnType<typeof eventMoney>>, remaining: NonNullable<ReturnType<typeof countedMoney>>) {
  return allocation.currency === remaining.currency && allocation.amountMinor <= remaining.amountMinor;
}

function affectedMoney(row: AlertPageRow) {
  if (row.state === 'provisional') return countedMoney(row) ?? eventMoney(row);
  return eventMoney(row) ?? countedMoney(row);
}

function reversalRelation(original: AlertPageRow, amount: number) {
  return amount === original.event_money_amount_minor ? 'cancels' as const : 'partially_reverses' as const;
}

function reversalAction(row: AlertPageRow, original?: AlertPageRow) {
  if (!original?.transaction_id || original.state !== 'provisional') return null;
  if (original.revision > row.revision) return null;
  const allocation = eventMoney(row);
  const remaining = countedMoney(original);
  if (!allocation || !remaining) return null;
  if (!fitsReversal(allocation, remaining)) return null;
  return {
    targetId: original.raw_event_id,
    candidateTransactionId: original.transaction_id,
    relation: reversalRelation(original, allocation.amountMinor),
    allocatedMoney: allocation,
  };
}

function pageItem(row: AlertPageRow, evidence: AlertEvidence, original?: AlertPageRow) {
  const reversal = reversalAction(row, original);
  const provenance = (evidence.provenanceByProjection.get(row.id) ?? []).map(pageProvenance);
  const links = (evidence.linksByEvent.get(row.event_id) ?? []).map(pageLink);
  const { transactionId, annotation, reason: annotationDisabledReason } = pageAnnotation(row, evidence);
  const { candidates, linkAction, linkDisabledReason } = pageCandidates(row, evidence, links);
  return {
    eventId: row.raw_event_id,
    transactionId,
    eventType: row.event_type,
    direction: row.direction,
    state: row.state,
    countedMoney: countedMoney(row),
    affectedMoney: affectedMoney(row),
    reportingDate: reportingDate(row),
    revision: Number(row.revision),
    reasonCodes: boundedJsonStrings(row.reason_codes_json, MAX_REASON_CODES),
    sourceEvidence: {
      sourceProfileId: boundedText(row.source_profile_id, MAX_ID_LENGTH),
      parserVersion: boundedText(row.parser_version, 64),
      eventTimeBasis: boundedText(row.event_time_basis, 64),
      capturedAt: boundedText(row.captured_at, 64),
      notificationPostedAt: boundedText(row.notification_posted_at, 64),
      bankReference: boundedText(row.bank_reference, 128),
      merchant: boundedText(row.merchant, 160),
      eventMoney: eventMoney(row),
    },
    provenance,
    candidates,
    links,
    linkAction: reversal ?? linkAction,
    linkDisabledReason: reversal ? null : linkDisabledReason,
    annotation: annotation ?? null,
    annotationDisabledReason,
  };
}

export async function readMobileAlertPage(db: D1Database, suppliedContext: FinancialContext, params: URLSearchParams) {
  const context = immutableFinancialContext(suppliedContext);
  await assertFinancialAuthority(db, context, 'ledger:read');
  const query = pageQuery(params);
  const { limit } = query;
  const rows = await readAlertPageRows(db, context, query);
  const hasMore = rows.length > limit;
  const visibleRows = hasMore ? rows.slice(0, limit) : rows;
  const last = visibleRows.at(-1);
  const byId = new Map(visibleRows.map((row) => [row.event_id, row]));
  const evidence = await readAlertEvidence(db, context, visibleRows);
  await assertFinancialAuthority(db, context, 'ledger:read');
  return {
    items: visibleRows.map((row) => pageItem(row, evidence, row.original_event_id ? byId.get(row.original_event_id) : undefined)),
    page: {
      nextCursor: hasMore && last ? encodeCursor({ createdAt: last.created_at, eventId: last.raw_event_id }) : null,
      limit,
    },
  };
}
