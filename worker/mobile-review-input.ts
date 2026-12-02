import { getCurrencyMeta } from '../src/domain/currencies';

export const MAX_ID_LENGTH = 128;
export const MAX_CATEGORY_LENGTH = 120;
export const MAX_NOTE_LENGTH = 1000;
const ALERT_REVIEW_DECISIONS = ['keep_separate', 'ignore', 'link', 'classify'] as const;
const ALERT_REVIEW_RELATIONS = ['cancels', 'partially_reverses', 'replaces_authorization', 'refund_of', 'confirms', 'possible_duplicate'] as const;
const REVIEW_KEYS = new Set(['expectedRevision', 'decision', 'targetId', 'candidateTransactionId', 'relation', 'allocatedMoney']);
const ANNOTATION_KEYS = new Set(['expectedRevision', 'category', 'note']);

type AlertReviewDecision = typeof ALERT_REVIEW_DECISIONS[number];
type AlertReviewRelation = typeof ALERT_REVIEW_RELATIONS[number];

export class MobileReviewError extends Error {
  readonly code: string;
  readonly status: number;
  readonly currentRevision?: number;

  constructor(code: string, message: string, status = 400, currentRevision?: number) {
    super(message);
    this.name = 'MobileReviewError';
    this.code = code;
    this.status = status;
    this.currentRevision = currentRevision;
  }
}

export function invalid(message: string): never {
  throw new MobileReviewError('invalid_request', message, 400);
}

function boundedNonblank(value: unknown, maximum: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maximum;
}

export function boundedId(value: unknown, field: string) {
  if (!boundedNonblank(value, MAX_ID_LENGTH)) invalid(`The ${field} is not valid.`);
  return value;
}

function safeRevision(value: unknown, field: string) {
  if (!Number.isSafeInteger(value) || (value as number) < 0) invalid(`The ${field} is not valid.`);
  return value as number;
}

function bodyRecord(body: unknown, message: string) {
  const object = typeof body === 'object' && body !== null;
  if (!object || Array.isArray(body)) invalid(message);
  return body as Record<string, unknown>;
}

function optionalId(value: unknown, field: string) {
  return value == null ? null : boundedId(value, field);
}

function optionalRelation(value: unknown) {
  if (value == null) return null;
  const relation = value as AlertReviewRelation;
  if (!ALERT_REVIEW_RELATIONS.includes(relation)) invalid('The review relation is not valid.');
  return relation;
}

export function positiveMinorUnits(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function optionalAllocation(value: unknown) {
  if (value == null) return null;
  const message = 'The allocated money is not valid.';
  const { currency, amountMinor } = bodyRecord(value, message);
  const validCurrency = typeof currency === 'string' && getCurrencyMeta(currency) !== null;
  if (!validCurrency || !positiveMinorUnits(amountMinor)) invalid(message);
  return { currency, amountMinor };
}

function reviewTargetFields(record: Record<string, unknown>) {
  const targetId = optionalId(record.targetId, 'targetId');
  const candidateTransactionId = optionalId(record.candidateTransactionId, 'candidateTransactionId');
  const relation = optionalRelation(record.relation);
  const allocatedMoney = optionalAllocation(record.allocatedMoney);
  return { targetId, candidateTransactionId, relation, allocatedMoney };
}

function reviewDecision(record: Record<string, unknown>) {
  if (Object.keys(record).some((key) => !REVIEW_KEYS.has(key))) invalid('The review contains an unknown field.');
  const expectedRevision = safeRevision(record.expectedRevision, 'expectedRevision');
  const decision = record.decision as AlertReviewDecision;
  if (!ALERT_REVIEW_DECISIONS.includes(decision)) invalid('The review decision is not valid.');
  return { expectedRevision, decision };
}

export function parseReviewBody(body: unknown) {
  const record = bodyRecord(body, 'The review body is not valid.');
  const { expectedRevision, decision } = reviewDecision(record);
  const target = reviewTargetFields(record);
  switch (decision) {
    case 'keep_separate':
    case 'ignore':
      if (Object.values(target).some((value) => value !== null)) invalid('This review decision does not accept a target or allocation.');
      return { expectedRevision, decision };
    case 'link':
      return linkReview(expectedRevision, target);
    case 'classify':
      throw new MobileReviewError('unsupported_decision', 'Classification review is not available through the current reconciliation store.', 400);
  }
}

function linkReview(expectedRevision: number, target: ReturnType<typeof reviewTargetFields>) {
  const { targetId, candidateTransactionId, relation, allocatedMoney } = target;
  if (!targetId || !relation) invalid('A link review requires a targetId and relation.');
  return { expectedRevision, decision: 'link' as const, targetId, candidateTransactionId, relation, allocatedMoney };
}

export type LinkReviewInput = Extract<ReturnType<typeof parseReviewBody>, { decision: 'link' }>;

export function annotationBody(body: unknown) {
  const record = bodyRecord(body, 'The annotation body is not valid.');
  if (Object.keys(record).some((key) => !ANNOTATION_KEYS.has(key))) invalid('The annotation contains an unknown field.');
  const expectedRevision = safeRevision(record.expectedRevision, 'expectedRevision');
  const { category, note } = record;
  if (!boundedNonblank(category, MAX_CATEGORY_LENGTH)) invalid('The category is not valid.');
  const validNote = typeof note === 'string' && note.length <= MAX_NOTE_LENGTH;
  if (note !== null && !validNote) invalid('The note is not valid.');
  if (!Object.prototype.hasOwnProperty.call(record, 'note')) invalid('The note is required.');
  return { expectedRevision, category, note };
}
