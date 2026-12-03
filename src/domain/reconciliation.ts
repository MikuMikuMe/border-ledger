import type { CurrencyCode } from './currencies';
import type {
  StatementSourceIdentity,
  Transaction,
  TransactionKind,
  TransactionSource,
  TransactionStatus,
} from './types';

export type { StatementSourceIdentity } from './types';

const MAX_IDENTITY_ROW_INDEX = 1_000_000;

function bounded(value: string, field: string, max: number): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed || value.length > max) throw new RangeError(`${field} is not bounded.`);
  return trimmed;
}

function optionalBounded(value: string | null | undefined, field: string, max: number): string | null {
  if (value == null || value.trim().length === 0) return null;
  return bounded(value, field, max);
}

function integerInRange(value: number, range: { min: number; max: number }): boolean {
  return Number.isInteger(value) && value >= range.min && value <= range.max;
}

/**
 * Returns the stable source-record key used by statement persistence.
 *
 * The file hash and row index are always retained as provenance. If a bank
 * supplies both a source and row ID, that pair is the replay identity and is
 * intentionally independent of the row's amount, date, or merchant.
 */
export function statementSourceIdentityKey(identity: StatementSourceIdentity): string {
  const accountId = bounded(identity.accountId, 'statement account id', 128);
  const fileSha256 = bounded(identity.fileSha256, 'statement file hash', 128).toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(fileSha256)) throw new RangeError('Statement file hash must be a SHA-256 hex digest.');
  if (!integerInRange(identity.rowIndex, { min: 0, max: MAX_IDENTITY_ROW_INDEX })) {
    throw new RangeError('Statement row index is not valid.');
  }

  const bankSourceId = optionalBounded(identity.bankSourceId, 'bank source ID', 256);
  const bankRowId = optionalBounded(identity.bankRowId, 'bank row ID', 256);
  if (Boolean(bankSourceId) !== Boolean(bankRowId)) throw new RangeError('Bank source and row IDs must be supplied together.');

  return bankSourceId
    ? `statement:${accountId}:${bankSourceId}:${bankRowId}`
    : `statement:${accountId}:${fileSha256}:${identity.rowIndex}`;
}

export interface StatementCandidateRecord {
  readonly id: string;
  readonly accountId: string;
  readonly date: string;
  readonly merchant: string;
  readonly amountMinor: number;
  readonly currency: CurrencyCode;
  readonly kind: TransactionKind;
  readonly status?: TransactionStatus;
  readonly source?: TransactionSource;
  readonly bankReference?: string | null;
  readonly sourceIdentity?: StatementSourceIdentity;
}

export type StatementCandidateReasonCode =
  | 'same_account'
  | 'same_currency'
  | 'same_amount'
  | 'same_kind'
  | 'same_date'
  | 'nearby_date'
  | 'merchant_match'
  | 'bank_reference';

export interface StatementCandidateResult<T extends StatementCandidateRecord = StatementCandidateRecord> {
  readonly candidate: T;
  readonly candidateTransactionId: string;
  readonly score: number;
  readonly reasonCodes: StatementCandidateReasonCode[];
}

export type StatementCandidate<T extends StatementCandidateRecord = StatementCandidateRecord> = StatementCandidateResult<T>;

export interface StatementCandidateRankingOptions {
  readonly maxCandidates?: number;
  readonly maxDateDistanceDays?: number;
}

function normalizeMerchant(value: string): string {
  return value.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function normalizeReference(value: string | null | undefined): string | null {
  const normalized = value?.trim().toLocaleLowerCase();
  return normalized ? normalized : null;
}

function utcDateValue(date: string): number {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(`${date}T00:00:00.000Z`) : NaN;
}

function dateDistanceDays(left: string, right: string): number | null {
  const distance = Math.abs(utcDateValue(left) - utcDateValue(right));
  return Number.isFinite(distance) ? distance / 86_400_000 : null;
}

function persistedSourceKey(identity: StatementSourceIdentity | undefined): string | null {
  if (!identity) return null;
  try {
    return statementSourceIdentityKey(identity);
  } catch {
    // Invalid historical identity cannot safely act as a replay key.
    return null;
  }
}

function sameSourceIdentity(left: StatementCandidateRecord, right: StatementCandidateRecord): boolean {
  const key = persistedSourceKey(left.sourceIdentity);
  return key !== null && key === persistedSourceKey(right.sourceIdentity);
}

function sameAccountCurrency(left: StatementCandidateRecord, right: StatementCandidateRecord): boolean {
  return left.accountId === right.accountId && left.currency === right.currency;
}

function samePayment(left: StatementCandidateRecord, right: StatementCandidateRecord): boolean {
  return sameAccountCurrency(left, right) && left.amountMinor === right.amountMinor && left.kind === right.kind;
}

function merchantMatches(statement: StatementCandidateRecord, candidate: StatementCandidateRecord): boolean {
  const left = normalizeMerchant(statement.merchant);
  const right = normalizeMerchant(candidate.merchant);
  return Boolean(left && right && (left.includes(right) || right.includes(left)));
}

type CandidateDateEvidence = Extract<StatementCandidateReasonCode, 'same_date' | 'nearby_date'>;

function matchEvidence(statement: StatementCandidateRecord, candidate: StatementCandidateRecord, dateEvidence: CandidateDateEvidence) {
  const merchantMatch = merchantMatches(statement, candidate);
  const reference = normalizeReference(statement.bankReference);
  const referenceMatch = Boolean(reference && reference === normalizeReference(candidate.bankReference));
  const hasMatchingEvidence = merchantMatch || referenceMatch;
  if (!hasMatchingEvidence && dateEvidence === 'nearby_date') return null;

  const reasonCodes: StatementCandidateReasonCode[] = ['same_account', 'same_currency', 'same_amount', 'same_kind', dateEvidence];
  if (merchantMatch) reasonCodes.push('merchant_match');
  if (referenceMatch) reasonCodes.push('bank_reference');

  return { score: matchScore(reasonCodes), reasonCodes };
}

function matchScore(reasons: StatementCandidateReasonCode[]): number {
  if (reasons.includes('bank_reference')) return 100;
  if (!reasons.includes('merchant_match')) return 70;
  return reasons.includes('same_date') ? 95 : 80;
}

function rankCandidate<T extends StatementCandidateRecord>(statement: StatementCandidateRecord, candidate: T, maxDateDistanceDays: number): StatementCandidateResult<T> | null {
  // Use the source identity because local transaction IDs can overlap across imports.
  if (candidate === statement || sameSourceIdentity(statement, candidate)) return null;
  if (!samePayment(statement, candidate)) return null;

  const days = dateDistanceDays(statement.date, candidate.date);
  if (days === null || days > maxDateDistanceDays) return null;
  const evidence = matchEvidence(statement, candidate, days === 0 ? 'same_date' : 'nearby_date');
  return evidence ? { candidate, candidateTransactionId: candidate.id, ...evidence } : null;
}

/**
 * Ranks possible matches without treating a candidate fingerprint as an
 * identity. Equal purchases consequently remain separate, and a caller must
 * explicitly accept any returned candidate before linking records.
 */
export function rankStatementCandidates<T extends StatementCandidateRecord>(
  statement: StatementCandidateRecord,
  candidates: readonly T[],
  options: StatementCandidateRankingOptions = {},
): StatementCandidateResult<T>[] {
  const { maxDateDistanceDays, maxCandidates } = rankingLimits(options);

  return candidates
    .map((candidate) => rankCandidate(statement, candidate, maxDateDistanceDays))
    .filter((candidate): candidate is StatementCandidateResult<T> => candidate !== null)
    .sort((left, right) => right.score - left.score || left.candidateTransactionId.localeCompare(right.candidateTransactionId))
    .slice(0, maxCandidates);
}

function rankingLimits(options: StatementCandidateRankingOptions) {
  const maxDateDistanceDays = options.maxDateDistanceDays ?? 3;
  const maxCandidates = options.maxCandidates ?? 5;
  if (!integerInRange(maxDateDistanceDays, { min: 0, max: Infinity })) throw new RangeError('Candidate date distance is not valid.');
  if (!integerInRange(maxCandidates, { min: 1, max: Infinity })) throw new RangeError('Candidate limit is not valid.');
  return { maxDateDistanceDays, maxCandidates };
}

export function findBankReferenceMatches<T extends StatementCandidateRecord>(statement: StatementCandidateRecord, candidates: readonly T[]): T[] {
  const reference = normalizeReference(statement.bankReference);
  if (!reference) return [];
  return candidates.filter((candidate) => (
    sameAccountCurrency(statement, candidate) &&
    normalizeReference(candidate.bankReference) === reference
  ));
}

export interface StatementAlertMatch<T extends StatementCandidateRecord = StatementCandidateRecord> {
  readonly alert: T;
  readonly alertId: string;
  readonly basis: 'bank_reference' | 'candidate_rank';
  readonly score: number;
  readonly reasonCodes: StatementCandidateReasonCode[];
}

/**
 * Returns an unambiguous alert match. Ambiguous equal candidates deliberately
 * return null so review, rather than amount-based selection, owns the link.
 */
export function matchStatementToAlert<T extends StatementCandidateRecord>(
  statement: StatementCandidateRecord,
  alerts: readonly T[],
): StatementAlertMatch<T> | null {
  const ranked = rankStatementCandidates(statement, alerts);
  const references = ranked.filter((candidate) => candidate.reasonCodes.includes('bank_reference'));
  if (references.length) return uniqueAlertMatch(references, 'bank_reference');
  return uniqueAlertMatch(ranked, 'candidate_rank');
}

function uniqueAlertMatch<T extends StatementCandidateRecord>(ranked: readonly StatementCandidateResult<T>[], basis: StatementAlertMatch<T>['basis']): StatementAlertMatch<T> | null {
  if (ranked.length !== 1 || ranked[0].score < 95) return null;
  const [{ candidate: alert, candidateTransactionId: alertId, score, reasonCodes }] = ranked;
  return { alert, alertId, basis, score, reasonCodes };
}

export interface StatementImportReconciliationResult {
  readonly transactions: Transaction[];
  readonly duplicates: Transaction[];
  readonly duplicateSourceKeys: string[];
  readonly candidates: Array<StatementCandidateResult & { statementTransactionId: string }>;
}

function persistedSourceKeys(existing: readonly Transaction[]): Set<string> {
  const keys = existing.map((transaction) => persistedSourceKey(transaction.sourceIdentity));
  return new Set(keys.filter((key) => key !== null));
}

function replayedSourceKey(knownKeys: Set<string>, identity: StatementSourceIdentity | undefined): string | null {
  if (!identity) return null;
  const sourceKey = statementSourceIdentityKey(identity);
  if (knownKeys.has(sourceKey)) return sourceKey;
  knownKeys.add(sourceKey);
  return null;
}

/**
 * Applies source-identity replay handling and weak-overlap review state to a
 * statement batch. It never removes an existing transaction by fingerprint.
 */
export function reconcileStatementImport(
  existing: readonly Transaction[],
  imported: readonly Transaction[],
): StatementImportReconciliationResult {
  const knownKeys = persistedSourceKeys(existing);
  const duplicateSourceKeys = new Set<string>();
  const transactions: Transaction[] = [];
  const duplicates: Transaction[] = [];
  const candidates: Array<StatementCandidateResult & { statementTransactionId: string }> = [];

  for (const transaction of imported) {
    const sourceKey = replayedSourceKey(knownKeys, transaction.sourceIdentity);
    if (sourceKey) {
      duplicates.push(transaction);
      duplicateSourceKeys.add(sourceKey);
      continue;
    }

    const ranked = transaction.source === 'statement' ? rankStatementCandidates(transaction, existing) : [];
    const needsReview = ranked.length > 0 && transaction.status !== 'needs_review';
    transactions.push(needsReview ? { ...transaction, status: 'needs_review' } : transaction);
    for (const candidate of ranked) candidates.push({ ...candidate, statementTransactionId: transaction.id });
  }

  return { transactions, duplicates, duplicateSourceKeys: [...duplicateSourceKeys], candidates };
}

export type LifecycleProjectionState = 'provisional' | 'confirmed' | 'voided' | 'needs_review';
export type LifecycleReasonCode =
  | 'orphan_reversal'
  | 'target_not_found'
  | 'cross_account'
  | 'cross_instrument'
  | 'cross_currency'
  | 'invalid_allocation'
  | 'over_allocation'
  | 'confirmed_without_bank_reference'
  | 'cancelled';

export interface LifecyclePurchase {
  readonly id: string;
  readonly accountId: string;
  readonly instrumentId?: string | null;
  readonly currency: CurrencyCode;
  readonly amountMinor: number;
  readonly status: 'provisional' | 'confirmed';
}

export interface LifecycleReversal {
  readonly id: string;
  readonly accountId: string;
  readonly instrumentId?: string | null;
  readonly currency: CurrencyCode;
  readonly amountMinor: number;
}

export interface LifecycleAllocation {
  readonly reversalId: string;
  readonly purchaseId: string;
  readonly currency: CurrencyCode;
  readonly amountMinor: number;
  readonly evidenceBasis: 'bank_reference' | 'user_review';
}

export interface LifecycleAllocationResult {
  readonly state: LifecycleProjectionState;
  readonly remainingMinor: number | null;
  readonly reasonCodes: LifecycleReasonCode[];
}

function review(reason: LifecycleReasonCode): LifecycleAllocationResult {
  return { state: 'needs_review', remainingMinor: null, reasonCodes: [reason] };
}

function positiveMinorAmount(amount: number): boolean {
  return Number.isSafeInteger(amount) && amount > 0;
}

function allocationScopeProblem(purchase: LifecyclePurchase, reversal: LifecycleReversal, allocation: LifecycleAllocation): LifecycleReasonCode | null {
  if (reversal.accountId !== purchase.accountId) return 'cross_account';
  if (purchase.instrumentId && purchase.instrumentId !== reversal.instrumentId) return 'cross_instrument';
  if (purchase.currency !== reversal.currency || allocation.currency !== purchase.currency) return 'cross_currency';
  return null;
}

function allocationProblem(purchase: LifecyclePurchase, reversal: LifecycleReversal, allocation: LifecycleAllocation): LifecycleReasonCode | null {
  const scopeProblem = allocationScopeProblem(purchase, reversal, allocation);
  if (scopeProblem) return scopeProblem;
  const validAmounts = positiveMinorAmount(reversal.amountMinor) && positiveMinorAmount(allocation.amountMinor);
  if (!validAmounts || allocation.amountMinor > reversal.amountMinor) return 'invalid_allocation';
  if (purchase.status === 'confirmed' && allocation.evidenceBasis !== 'bank_reference') return 'confirmed_without_bank_reference';
  return null;
}

function allocatedAmount(
  purchase: LifecyclePurchase,
  reversals: readonly LifecycleReversal[],
  allocations: readonly LifecycleAllocation[],
): { amount: number } | { problem: LifecycleReasonCode } {
  const reversalById = new Map(reversals.map((reversal) => [reversal.id, reversal]));
  const seenReversals = new Set<string>();
  let allocated = 0;

  for (const allocation of allocations) {
    if (allocation.purchaseId !== purchase.id) return { problem: 'target_not_found' };
    const reversal = reversalById.get(allocation.reversalId);
    if (!reversal) return { problem: 'orphan_reversal' };
    if (seenReversals.has(reversal.id)) return { problem: 'invalid_allocation' };
    seenReversals.add(reversal.id);
    const problem = allocationProblem(purchase, reversal, allocation);
    if (problem) return { problem };
    allocated += allocation.amountMinor;
    if (allocated > purchase.amountMinor) return { problem: 'over_allocation' };
  }

  return { amount: allocated };
}

/**
 * Applies explicit reversal allocations independent of arrival order. Links
 * are scoped to the named purchase; amount equality alone never chooses a
 * target, and every invalid allocation remains reviewable without a negative
 * spending projection.
 */
export function applyLifecycleAllocations(
  purchase: LifecyclePurchase,
  reversals: readonly LifecycleReversal[],
  allocations: readonly LifecycleAllocation[],
): LifecycleAllocationResult {
  if (!positiveMinorAmount(purchase.amountMinor)) return review('invalid_allocation');
  if (allocations.length === 0) return { state: purchase.status, remainingMinor: purchase.amountMinor, reasonCodes: [] };

  const total = allocatedAmount(purchase, reversals, allocations);
  if ('problem' in total) return review(total.problem);

  const remainingMinor = purchase.amountMinor - total.amount;
  if (remainingMinor === 0) return { state: 'voided', remainingMinor: 0, reasonCodes: ['cancelled'] };
  return { state: purchase.status, remainingMinor, reasonCodes: [] };
}
