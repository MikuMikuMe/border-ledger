import type { CurrencyCode, D1Database } from './db-types';
import { sameBankReference } from './reconciliation-shared';
import { retentionMatchDigest } from './retention-match';
import type { StatementCommitRow } from './statement-source';
import type { LedgerContext } from './tenant-context';

const MAX_CANDIDATES_PER_ROW = 5;

export interface AlertStatementMatchInput {
  accountId: string;
  date: string;
  merchant: string;
  amountMinor: number;
  currency: CurrencyCode;
  kind: StatementCommitRow['kind'];
  bankReference?: string | null;
}

export interface AlertStatementMatch {
  statementTransactionId: string;
  sourceRecordId: string;
  score: number;
  reasonCodes: string[];
  basis: 'bank_reference' | 'candidate_rank';
}

interface CandidateRow {
  id: string;
  source_record_id?: string;
  source_kind?: string;
  event_id?: string | null;
  account_id: string;
  date: string;
  merchant: string;
  amount_minor: number;
  currency: string;
  kind: string;
  status: string;
  source: string;
  bank_reference?: string | null;
  deleted_at?: string | null;
}

export interface RankedCandidate {
  candidate: CandidateRow;
  score: number;
  reasonCodes: string[];
}

function normalizedMerchant(value: string) {
  return value.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function eligibleCandidate(row: AlertStatementMatchInput, candidate: CandidateRow) {
  if (candidate.account_id !== row.accountId || candidate.kind !== row.kind) return false;
  return Math.sign(candidate.amount_minor) === Math.sign(row.amountMinor);
}

function merchantSimilarity(row: AlertStatementMatchInput, candidate: CandidateRow, match: { referenceMatch: boolean; days: number }) {
  const rowMerchant = normalizedMerchant(row.merchant);
  const candidateMerchant = normalizedMerchant(candidate.merchant);
  const matches = rowMerchant.includes(candidateMerchant) || candidateMerchant.includes(rowMerchant);
  if (match.referenceMatch) return matches;
  if (!rowMerchant || !candidateMerchant) return null;
  if (matches) return true;
  return match.days === 0 ? false : null;
}

function matchDistance(row: AlertStatementMatchInput, candidate: CandidateRow) {
  const rowDate = Date.parse(`${row.date}T00:00:00.000Z`);
  const candidateDate = Date.parse(`${candidate.date}T00:00:00.000Z`);
  const days = Math.abs(rowDate - candidateDate) / 86_400_000;
  return Number.isFinite(days) && days <= 3 ? days : null;
}

function rankCandidate(days: number, merchantMatch: boolean, referenceMatch: boolean, sameCurrency: boolean) {
  if (referenceMatch) return sameCurrency ? 100 : 75;
  return Math.max(40, 100 - Math.round(days * 15) - (merchantMatch ? 0 : 25));
}

function candidateScore(row: AlertStatementMatchInput, candidate: CandidateRow) {
  const referenceMatch = sameBankReference(row.bankReference, candidate.bank_reference);
  if (!eligibleCandidate(row, candidate)) return null;
  const sameCurrency = candidate.currency === row.currency;
  const sameAmount = candidate.amount_minor === row.amountMinor;
  // A reference establishes a relationship across currencies but cannot establish equal money.
  if (!(sameCurrency ? sameAmount : referenceMatch)) return null;
  const days = matchDistance(row, candidate);
  if (days === null) return null;
  const merchantMatch = merchantSimilarity(row, candidate, { referenceMatch, days });
  if (merchantMatch === null) return null;
  const score = rankCandidate(days, merchantMatch, referenceMatch, sameCurrency);
  const reasonCodes = candidateReasons({ sameCurrency, sameAmount, referenceMatch, merchantMatch, days });
  return { score, reasonCodes };
}

function candidateReasons(match: { sameCurrency: boolean; sameAmount: boolean; referenceMatch: boolean; merchantMatch: boolean; days: number }) {
  const optional: [boolean, string][] = [
    [match.sameAmount, 'same_amount'],
    [match.referenceMatch, 'bank_reference'],
    [match.merchantMatch, 'merchant_match'],
  ];
  return [
    'same_account',
    match.sameCurrency ? 'same_currency' : 'cross_currency',
    ...optional.filter(([applies]) => applies).map(([, reason]) => reason),
    match.days === 0 ? 'same_date' : 'nearby_date',
  ];
}

function statementQueryReference(reference: string | null | undefined) {
  return (reference ?? '').trim() || null;
}

function hasStrongReference(reasonCodes: string[]) {
  return ['bank_reference', 'same_currency', 'same_amount'].every((reason) => reasonCodes.includes(reason));
}

export function isStrongAlertCandidate(row: StatementCommitRow, match: RankedCandidate) {
  const candidate = match.candidate;
  if (candidate.source !== 'alert' || candidate.source_kind !== 'alert') return false;
  if (candidate.currency !== row.currency || candidate.amount_minor !== row.amountMinor) return false;
  return Boolean(candidate.event_id) && hasStrongReference(match.reasonCodes);
}

async function expiredAlertCandidates(db:D1Database,context:LedgerContext,row:StatementCommitRow):Promise<RankedCandidate[]> {
 const reference=statementQueryReference(row.bankReference);
 if(!reference)return [];
 const rows=await db.prepare(`SELECT t.id,r.id AS source_record_id,r.event_id,x.match_digest
  FROM transactions t JOIN transaction_overrides o ON o.ledger_id=t.ledger_id AND o.transaction_id=t.id AND o.deleted_at IS NOT NULL
  JOIN transaction_source_records r ON r.ledger_id=t.ledger_id AND r.transaction_id=t.id AND r.source_kind='alert'
  JOIN alert_events e ON e.ledger_id=r.ledger_id AND e.id=r.event_id
  JOIN transaction_retention_evidence x ON x.ledger_id=t.ledger_id AND x.transaction_id=t.id AND x.event_id=r.event_id
  WHERE t.ledger_id=? AND t.account_id=? AND lower(trim(COALESCE(r.bank_reference,e.bank_reference,'')))=lower(?)
   AND NOT EXISTS (SELECT 1 FROM alert_event_links l WHERE l.ledger_id=t.ledger_id AND l.from_event_id=r.event_id AND l.relation='confirms') LIMIT 50`)
  .bind(context.ledgerId,row.accountId,reference).all<{id:string;source_record_id:string;event_id:string;match_digest:string}>();
 const matches=await Promise.all(rows.results.map(async candidate=>{
  const day=Date.parse(`${row.date}T00:00:00.000Z`);
  const hashes=await Promise.all(Array.from({length:7},(_,index)=>retentionMatchDigest({ledgerId:context.ledgerId,transactionId:candidate.id,accountId:row.accountId,date:new Date(day+(index-3)*86_400_000).toISOString().slice(0,10),amountMinor:row.amountMinor,currency:row.currency,kind:row.kind,bankReference:reference})));
  if(!hashes.includes(candidate.match_digest))return null;
  return {candidate:{...candidate,account_id:row.accountId,date:row.date,merchant:'',amount_minor:row.amountMinor,currency:row.currency,kind:row.kind,status:'confirmed',source:'alert',source_kind:'alert',bank_reference:reference,deleted_at:'expired'},score:100,reasonCodes:['same_account','same_currency','same_amount','bank_reference']};
 }));
 return matches.filter((candidate):candidate is NonNullable<typeof candidate>=>candidate!==null);
}

export async function candidateTransactions(db: D1Database, context: LedgerContext, row: StatementCommitRow) {
  const reference = statementQueryReference(row.bankReference);
  const candidates = await db.prepare(`SELECT DISTINCT t.id, t.account_id, t.date, t.merchant, t.amount_minor, t.currency, t.kind, t.status, t.source,
      sr.id AS source_record_id, sr.source_kind, sr.event_id,
      (SELECT o.deleted_at FROM transaction_overrides o WHERE o.ledger_id=t.ledger_id AND o.transaction_id=t.id) AS deleted_at,
      COALESCE(
        sr.bank_reference,
        (SELECT ae.bank_reference FROM alert_projections ap JOIN alert_events ae ON ae.event_id = ap.event_id AND ae.ledger_id = ap.ledger_id
          WHERE ap.ledger_id = t.ledger_id AND ap.transaction_id = t.id AND ae.bank_reference IS NOT NULL ORDER BY ap.updated_at DESC LIMIT 1)
      ) AS bank_reference
    FROM transactions t
    JOIN transaction_source_records sr ON sr.transaction_id = t.id AND sr.account_id = t.account_id AND sr.ledger_id = ? AND sr.ledger_id = t.ledger_id AND sr.source_kind = 'alert'
    WHERE t.account_id = ? AND t.kind = ? AND t.status IN ('confirmed', 'provisional', 'needs_review')
      AND NOT EXISTS (SELECT 1 FROM alert_projections superseded_alert
        WHERE superseded_alert.ledger_id = t.ledger_id AND superseded_alert.state = 'superseded'
          AND (superseded_alert.transaction_id = t.id OR superseded_alert.event_id = sr.event_id))
      AND ( (t.currency = ? AND t.amount_minor = ?)
        OR (? IS NOT NULL AND lower(COALESCE(sr.bank_reference,
          (SELECT ae.bank_reference FROM alert_projections ap JOIN alert_events ae ON ae.event_id = ap.event_id AND ae.ledger_id = ap.ledger_id
            WHERE ap.ledger_id = t.ledger_id AND ap.transaction_id = t.id AND ae.bank_reference IS NOT NULL ORDER BY ap.updated_at DESC LIMIT 1))) = lower(?)) )
    ORDER BY t.date DESC, t.id LIMIT 50`).bind(context.ledgerId, row.accountId, row.kind, row.currency, row.amountMinor, reference, reference).all<CandidateRow>();
  const current=candidates.results
    .map((candidate) => {
      const rank = candidateScore(row, candidate);
      return rank ? { candidate, ...rank } : null;
    })
    .filter((item): item is RankedCandidate => item !== null)
    .filter(item=>!item.candidate.deleted_at||isStrongAlertCandidate(row,item));
  return [...current,...await expiredAlertCandidates(db,context,row)]
    .sort((left, right) => right.score - left.score || left.candidate.id.localeCompare(right.candidate.id))
    .slice(0, MAX_CANDIDATES_PER_ROW);
}

/**
 * Finds statement-side candidates for an alert that arrived after the bank
 * export. The query is intentionally statement-only and scope-complete; an
 * alert can be auto-confirmed only when exactly one candidate has a bank
 * reference match.
 */
export async function findAlertStatementMatches(db: D1Database, context: LedgerContext, input: AlertStatementMatchInput): Promise<AlertStatementMatch[]> {
  const feature = await db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'statement_reconciliation_candidates' LIMIT 1`).first<{ name: string }>();
  if (!feature) return [];
  const reference = statementQueryReference(input.bankReference);
  const candidates = await db.prepare(`SELECT t.id, t.account_id, t.date, t.merchant, t.amount_minor, t.currency, t.kind, t.status, t.source,
      sr.id AS source_record_id, sr.source_kind, sr.event_id, sr.bank_reference
    FROM transaction_source_records sr
    JOIN transactions t ON t.id = sr.transaction_id AND t.account_id = sr.account_id
    WHERE sr.ledger_id = ? AND sr.ledger_id = t.ledger_id AND sr.source_kind = 'statement' AND sr.account_id = ? AND t.account_id = ?
      AND t.kind = ?
      AND ( (t.currency = ? AND t.amount_minor = ?)
        OR (? IS NOT NULL AND sr.bank_reference IS NOT NULL AND lower(sr.bank_reference) = lower(?)) )
      AND t.status IN ('confirmed', 'provisional', 'needs_review')
    ORDER BY t.date DESC, t.id LIMIT 50`).bind(context.ledgerId, input.accountId, input.accountId, input.kind, input.currency, input.amountMinor, reference, reference).all<CandidateRow>();

  return candidates.results
    .map((candidate) => statementMatch(input, candidate))
    .filter((item): item is AlertStatementMatch => item !== null)
    .sort((left, right) => right.score - left.score || left.statementTransactionId.localeCompare(right.statementTransactionId))
    .slice(0, MAX_CANDIDATES_PER_ROW);
}

function statementMatch(input: AlertStatementMatchInput, candidate: CandidateRow): AlertStatementMatch | null {
  const rank = candidateScore(input, candidate);
  if (!rank || !candidate.source_record_id) return null;
  return {
    statementTransactionId: candidate.id,
    sourceRecordId: candidate.source_record_id,
    ...rank,
    basis: hasStrongReference(rank.reasonCodes) ? 'bank_reference' : 'candidate_rank',
  };
}
