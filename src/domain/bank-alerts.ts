import { getCurrencyMeta, type CurrencyCode } from './currencies';
import { resolveEventTime, type EventTimeBasis } from './alert-lifecycle';
import type { Transaction, TransactionKind } from './types';

export interface Money { readonly currency: CurrencyCode; readonly amountMinor: number }
export type MoneyRole = 'transaction' | 'authorization' | 'billing' | 'fee';
export interface MoneyComponent extends Money { readonly role: MoneyRole }
export type BankAlertEventType = 'purchase_notice' | 'authorization_reversal' | 'declined' | 'refund_notice' | 'hold_notice' | 'adjustment_notice' | 'repayment_notice' | 'transfer_notice' | 'fee_notice' | 'unknown';
export type MoneyDirection = 'outflow' | 'inflow' | 'none' | 'unknown';
export interface InstrumentHint { readonly kind: 'card_suffix' | 'account_hint' | 'source_reference'; readonly value: string }
export interface BankDisplayedTime { readonly localDateTime: string | null; readonly zone: string | null; readonly precision: 'minute' | 'second' | 'date' | 'unknown'; readonly yearProvenance: 'explicit' | 'inferred' | 'two_digit' | 'missing' }
export interface EventCompleteness { readonly individualTimestamp: boolean; readonly supportedSource: boolean; readonly labeledMoney: boolean }

export interface BankAlertEventInput {
  readonly schemaVersion: 1;
  readonly eventId: string;
  readonly observationId: string;
  readonly sourceProfileId: string;
  readonly parserVersion: string;
  readonly notificationPostedAt: string | null;
  readonly capturedAt: string;
  readonly eventTimeBasis: EventTimeBasis;
  readonly eventType: BankAlertEventType;
  readonly direction: MoneyDirection;
  readonly instrumentHint?: InstrumentHint | null;
  readonly eventMoney: Money | null;
  readonly primaryMoneyRole: MoneyRole | null;
  readonly amounts: readonly MoneyComponent[];
  readonly feeTreatment: 'included' | 'separate' | 'unknown';
  readonly bankReference?: string | null;
  readonly bankDisplayedTime: BankDisplayedTime | null;
  readonly merchant?: string | null;
  readonly completeness: EventCompleteness;
}

export interface InstrumentMapping {
  readonly accountId: string;
  readonly sourceProfileId: string;
  readonly approved: boolean;
  readonly allowedCurrencies: readonly CurrencyCode[];
  readonly reportingZone?: string;
  readonly instrumentHint?: InstrumentHint | null;
  readonly ledgerId?: string;
}

export type AlertLinkRelation = 'cancels' | 'partially_reverses' | 'replaces_authorization' | 'refund_of' | 'confirms' | 'possible_duplicate';
export interface AlertLink {
  readonly fromEventId: string;
  readonly toEventId?: string;
  readonly toTransactionId?: string;
  readonly relation: AlertLinkRelation;
  readonly allocatedMoney?: Money | null;
  readonly evidenceBasis: 'bank_reference' | 'user_review';
  readonly revision: number;
  readonly accountId: string;
  readonly ledgerId?: string;
}

export type AlertLifecycleEvents = readonly BankAlertEventInput[];
export type CanonicalAlertTransaction = Transaction<CurrencyCode>;

export type AlertProjectionState = 'provisional' | 'non_spending' | 'needs_review' | 'voided' | 'superseded';
export type AlertReasonCode = 'unsupported_source' | 'unresolved_instrument' | 'unresolved_time' | 'unresolved_money' | 'invalid_money' | 'invalid_direction' | 'unknown_event_type' | 'orphan_reversal' | 'invalid_cancellation' | 'awaiting_bank_credit' | 'fee_treatment_unknown' | 'confirmed_elsewhere' | 'cancelled' | 'non_spending_event';
export interface AlertProjectionResult {
  readonly state: AlertProjectionState;
  readonly reasonCodes: AlertReasonCode[];
  readonly countedMoney: Money | null;
  readonly transaction: Transaction<CurrencyCode> | null;
}

function result(state: AlertProjectionState, reason: AlertReasonCode): AlertProjectionResult {
  return { state, reasonCodes: [reason], countedMoney: null, transaction: null };
}

function positiveSafeInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

function validMoney(money: Money): boolean {
  return getCurrencyMeta(money.currency) !== null && positiveSafeInteger(money.amountMinor);
}

const moneyRoles = new Set<MoneyRole>(['transaction', 'authorization', 'billing', 'fee']);

function validComponents({ primaryMoneyRole, amounts }: BankAlertEventInput, eventMoney: Money): boolean {
  if (!validMoney(eventMoney)) return false;
  const componentsValid = amounts.every((part) => moneyRoles.has(part.role) && validMoney(part));
  const hasPrimary = amounts.some((part) =>
    part.role === primaryMoneyRole && part.currency === eventMoney.currency && part.amountMinor === eventMoney.amountMinor);
  return componentsValid && hasPrimary;
}

const acceptedEvidence = new Set<AlertLink['evidenceBasis']>(['bank_reference', 'user_review']);

function validLinkMetadata(link: AlertLink, mapping: InstrumentMapping): boolean {
  return link.accountId === mapping.accountId && link.ledgerId === mapping.ledgerId &&
    acceptedEvidence.has(link.evidenceBasis) && positiveSafeInteger(link.revision) &&
    link.fromEventId !== link.toEventId;
}

const postingKinds = {
  refund: { direction: 'inflow', sign: 1, category: 'Refunds' },
  fee: { direction: 'outflow', sign: -1, category: 'Fees' },
  expense: { direction: 'outflow', sign: -1, category: 'Uncategorized' },
} as const;

type PostingKind = keyof typeof postingKinds;

const eventKinds = new Map<BankAlertEventType, PostingKind>([['refund_notice', 'refund'], ['fee_notice', 'fee']]);

function expectedTransactionKind(event: BankAlertEventInput): PostingKind {
  return eventKinds.get(event.eventType) ?? 'expense';
}

function compatibleCanonicalTransaction(target: CanonicalAlertTransaction | undefined, event: BankAlertEventInput, mapping: InstrumentMapping): boolean {
  if (!target || !event.eventMoney) return false;
  const kind = expectedTransactionKind(event);
  const expectedAmount = event.eventMoney.amountMinor * postingKinds[kind].sign;
  return confirmedCanonicalSource(target, mapping) && target.kind === kind &&
    target.currency === event.eventMoney.currency && target.amountMinor === expectedAmount;
}

function confirmedCanonicalSource(target: CanonicalAlertTransaction, mapping: InstrumentMapping): boolean {
  return target.accountId === mapping.accountId && target.status === 'confirmed' && target.source !== 'alert';
}

function validConfirmationLink(link: AlertLink, event: BankAlertEventInput, mapping: InstrumentMapping, canonicalTransactions: readonly CanonicalAlertTransaction[]): boolean {
  const targetsOnlyTransaction = Boolean(link.toTransactionId) && link.toEventId === undefined;
  const unallocated = link.allocatedMoney == null;
  if (!targetsOnlyTransaction || !unallocated) return false;
  if (link.fromEventId !== event.eventId || !validLinkMetadata(link, mapping)) return false;
  const matches = canonicalTransactions.filter((transaction) => transaction.id === link.toTransactionId);
  return matches.length === 1 && compatibleCanonicalTransaction(matches[0], event, mapping);
}

function validEventIdentity(event: BankAlertEventInput): boolean {
  return event.schemaVersion === 1 && [event.eventId, event.observationId, event.parserVersion].every(Boolean);
}

function supportedMapping(event: BankAlertEventInput, mapping: InstrumentMapping): boolean {
  const approvedSource = mapping.approved && mapping.sourceProfileId === event.sourceProfileId;
  const hasLedger = mapping.ledgerId === undefined || Boolean(mapping.ledgerId.trim());
  return event.completeness.supportedSource && approvedSource && Boolean(mapping.accountId) && hasLedger;
}

function supportedSource(event: BankAlertEventInput, mapping: InstrumentMapping): boolean {
  if (!supportedMapping(event, mapping)) return false;
  return !mapping.instrumentHint || sameInstrument(event, mapping);
}

type InstrumentIdentity = Pick<BankAlertEventInput, 'sourceProfileId' | 'instrumentHint'>;

function sameInstrument(left: InstrumentIdentity, right: InstrumentIdentity): boolean {
  return left.sourceProfileId === right.sourceProfileId &&
    left.instrumentHint?.kind === right.instrumentHint?.kind &&
    left.instrumentHint?.value === right.instrumentHint?.value;
}

function liveNotificationTime(event: BankAlertEventInput, reportingZone?: string) {
  const live = event.completeness.individualTimestamp && event.eventTimeBasis === 'notification_posted';
  if (!live || !event.notificationPostedAt) return null;
  try {
    return resolveEventTime({ mode: 'live', notificationPostedAt: event.notificationPostedAt, individualTimestamp: true, reportingZone });
  } catch {
    return null;
  }
}

type FundedAlert = BankAlertEventInput & { eventMoney: Money };

function validLifecycleEndpoint(event: BankAlertEventInput, mapping: InstrumentMapping, expectedType: BankAlertEventType, expectedDirection: MoneyDirection): event is FundedAlert {
  if (event.eventType !== expectedType || event.direction !== expectedDirection) return false;
  if (!validEventIdentity(event) || !supportedSource(event, mapping)) return false;

  return liveNotificationTime(event) !== null && hasLabeledMoney(event) && validLifecycleMoney(event, mapping);
}

function hasLabeledMoney(event: BankAlertEventInput): event is FundedAlert {
  return event.completeness.labeledMoney && Boolean(event.eventMoney);
}

function validLifecycleMoney(event: FundedAlert, mapping: InstrumentMapping): boolean {
  return validComponents(event, event.eventMoney) && mapping.allowedCurrencies.includes(event.eventMoney.currency);
}

interface EventIndex {
  readonly byId: Map<string, BankAlertEventInput>;
  readonly conflictingIds: Set<string>;
}

function indexLifecycleEvents(current: BankAlertEventInput, lifecycleEvents: AlertLifecycleEvents): EventIndex {
  const byId = new Map<string, BankAlertEventInput>();
  const conflictingIds = new Set<string>();
  for (const candidate of [current, ...lifecycleEvents]) {
    if (!candidate.eventId) continue;
    const existing = byId.get(candidate.eventId);
    if (existing && JSON.stringify(existing) !== JSON.stringify(candidate)) {
      conflictingIds.add(candidate.eventId);
      continue;
    }
    byId.set(candidate.eventId, candidate);
  }
  return { byId, conflictingIds };
}

const cancellationRelations = new Set<AlertLinkRelation>(['cancels', 'partially_reverses']);

function touchesEvent(link: AlertLink, event: BankAlertEventInput): boolean {
  return link.fromEventId === event.eventId || link.toEventId === event.eventId;
}

function cancellationLinksTouching(event: BankAlertEventInput, links: readonly AlertLink[]): readonly AlertLink[] {
  return links.filter((link) => cancellationRelations.has(link.relation) && touchesEvent(link, event));
}

type AllocatedLink = AlertLink & { allocatedMoney: Money };

function validCancellationAllocation(link: AlertLink, sourceMoney: Money, targetMoney: Money): link is AllocatedLink {
  const allocation = link.allocatedMoney;
  if (!allocation || !validMoney(allocation)) return false;
  const allocationMatchesRelation = link.relation === 'partially_reverses' || allocation.amountMinor === targetMoney.amountMinor;
  return allocationMatchesRelation && fitsEndpoint(allocation, sourceMoney) && fitsEndpoint(allocation, targetMoney);
}

function fitsEndpoint(allocation: Money, endpoint: Money): boolean {
  return allocation.currency === endpoint.currency && allocation.amountMinor <= endpoint.amountMinor;
}

function validCancellation(link: AlertLink, mapping: InstrumentMapping, index: EventIndex): link is AllocatedLink {
  if (link.toTransactionId || !validLinkMetadata(link, mapping)) return false;

  const source = cancellationEndpoint(index, link.fromEventId);
  const target = cancellationEndpoint(index, link.toEventId);
  if (!source || !target) return false;
  if (!validLifecycleEndpoint(source, mapping, 'authorization_reversal', 'none')) return false;
  if (!validPurchaseEndpoint(target, mapping)) return false;
  return sameInstrument(source, target) && validCancellationAllocation(link, source.eventMoney, target.eventMoney);
}

function validPurchaseEndpoint(event: BankAlertEventInput, mapping: InstrumentMapping): event is FundedAlert {
  return event.primaryMoneyRole === 'transaction' && validLifecycleEndpoint(event, mapping, 'purchase_notice', 'outflow');
}

function cancellationEndpoint(index: EventIndex, id = ''): BankAlertEventInput | undefined {
  return index.conflictingIds.has(id) ? undefined : index.byId.get(id);
}

function validatedCancellationLinks(event: BankAlertEventInput, mapping: InstrumentMapping, links: readonly AlertLink[], lifecycleEvents: AlertLifecycleEvents): ReadonlySet<AlertLink> {
  const index = indexLifecycleEvents(event, lifecycleEvents);
  const uniqueBySource = new Map<string, AlertLink | null>();
  for (const link of links.filter((candidate) => cancellationRelations.has(candidate.relation))) {
    const candidate = uniqueBySource.has(link.fromEventId) ? null : link;
    uniqueBySource.set(link.fromEventId, candidate);
  }

  const unique = [...uniqueBySource.values()].filter((link) => link !== null);
  return new Set(unique.filter((link) => validCancellation(link, mapping, index)));
}

const nonSpendingEvents = new Set<BankAlertEventType>(['declined', 'hold_notice', 'repayment_notice', 'transfer_notice']);
const unknownEvents = new Set<BankAlertEventType>(['unknown', 'adjustment_notice']);

function reversalResult(event: BankAlertEventInput, touching: readonly AlertLink[]): AlertProjectionResult {
  if (touching.length === 0) return result('needs_review', 'orphan_reversal');
  if (touching.length !== 1 || touching[0].fromEventId !== event.eventId) return result('needs_review', 'invalid_cancellation');
  return result('non_spending', 'non_spending_event');
}

function purchaseBalance(eventMoney: Money, cancellations: readonly AllocatedLink[]): number | null {
  const allocated = cancellations.reduce((total, link) => total + link.allocatedMoney.amountMinor, 0);
  const remaining = eventMoney.amountMinor - allocated;
  return remaining < 0 ? null : remaining;
}

function confirmationResult(event: BankAlertEventInput, mapping: InstrumentMapping, links: readonly AlertLink[], canonicalTransactions: readonly CanonicalAlertTransaction[]): AlertProjectionResult | null {
  const confirmations = links.filter((link) => link.relation === 'confirms' && touchesEvent(link, event));
  if (confirmations.length === 0) return null;
  if (confirmations.length !== 1 || !validConfirmationLink(confirmations[0], event, mapping, canonicalTransactions)) {
    return result('needs_review', 'awaiting_bank_credit');
  }
  return result('superseded', 'confirmed_elsewhere');
}

function moneyRoleError(event: BankAlertEventInput, kind: TransactionKind): AlertReasonCode | null {
  if (kind === 'fee') {
    const separateFee = event.primaryMoneyRole === 'fee' && event.feeTreatment === 'separate';
    return separateFee ? null : 'fee_treatment_unknown';
  }
  return event.primaryMoneyRole === 'transaction' ? null : 'invalid_money';
}

function preliminaryResult(event: BankAlertEventInput, touching: readonly AlertLink[]): AlertProjectionResult | null {
  if (nonSpendingEvents.has(event.eventType)) return result('non_spending', 'non_spending_event');
  if (event.eventType === 'authorization_reversal') return reversalResult(event, touching);
  if (unknownEvents.has(event.eventType)) return result('needs_review', 'unknown_event_type');
  return null;
}

function relevantCancellations(event: BankAlertEventInput, mapping: InstrumentMapping, links: readonly AlertLink[], lifecycleEvents: AlertLifecycleEvents): readonly AllocatedLink[] | null {
  const touching = cancellationLinksTouching(event, links);
  if (!touching.length) return [];
  const validCancellations = validatedCancellationLinks(event, mapping, links, lifecycleEvents);
  const verified = touching.filter((link): link is AllocatedLink => validCancellations.has(link));
  return verified.length === touching.length ? verified : null;
}

function projectedMoney(event: BankAlertEventInput, mapping: InstrumentMapping): { money: Money; kind: PostingKind } | { reason: AlertReasonCode } {
  if (!hasLabeledMoney(event) || !event.primaryMoneyRole) return { reason: 'unresolved_money' };
  const { eventMoney } = event;
  if (!validLifecycleMoney(event, mapping)) return { reason: 'invalid_money' };

  const kind = expectedTransactionKind(event);
  if (event.direction !== postingKinds[kind].direction) return { reason: 'invalid_direction' };
  const reason = moneyRoleError(event, kind);
  return reason ? { reason } : { money: eventMoney, kind };
}

interface MappedAlert {
  event: BankAlertEventInput;
  mapping: InstrumentMapping;
  links: readonly AlertLink[];
  lifecycleEvents: AlertLifecycleEvents;
  canonicalTransactions: readonly CanonicalAlertTransaction[];
}

export function deriveAlertProjection(
  event: BankAlertEventInput,
  mapping: InstrumentMapping | null,
  links: readonly AlertLink[],
  ...evidence: [lifecycleEvents?: AlertLifecycleEvents, canonicalTransactions?: readonly CanonicalAlertTransaction[]]
): AlertProjectionResult {
  if (!mapping) return result('needs_review', 'unresolved_instrument');
  if (!validEventIdentity(event) || !supportedSource(event, mapping)) return result('needs_review', 'unsupported_source');
  const [lifecycleEvents = [], canonicalTransactions = []] = evidence;
  return deriveMappedProjection({ event, mapping, links, lifecycleEvents, canonicalTransactions });
}

function deriveMappedProjection({ event, mapping, links, lifecycleEvents, canonicalTransactions }: MappedAlert): AlertProjectionResult {
  const cancellations = relevantCancellations(event, mapping, links, lifecycleEvents);
  if (!cancellations) return result('needs_review', 'invalid_cancellation');
  const preliminary = preliminaryResult(event, cancellations);
  if (preliminary) return preliminary;

  const reportingDate = liveNotificationTime(event, mapping.reportingZone)?.reportingDate;
  if (!reportingDate) return result('needs_review', 'unresolved_time');
  const projection = projectedMoney(event, mapping);
  if ('reason' in projection) return result('needs_review', projection.reason);

  return confirmationResult(event, mapping, links, canonicalTransactions) ??
    postProvisionalAlert({ event, mapping, reportingDate, projection, cancellations });
}

interface ProvisionalAlert {
  event: BankAlertEventInput;
  mapping: InstrumentMapping;
  reportingDate: string;
  projection: { money: Money; kind: PostingKind };
  cancellations: readonly AllocatedLink[];
}

function postProvisionalAlert({ event, mapping, reportingDate, projection, cancellations }: ProvisionalAlert): AlertProjectionResult {
  const { kind, money } = projection;
  const { sign, category } = postingKinds[kind];
  const amountMinor = kind === 'expense' ? purchaseBalance(money, cancellations) : money.amountMinor;
  if (amountMinor === null) return result('needs_review', 'invalid_cancellation');
  if (amountMinor === 0) return result('voided', 'cancelled');

  const countedMoney = { currency: money.currency, amountMinor };
  const transaction: Transaction<CurrencyCode> = {
    id: event.eventId,
    accountId: mapping.accountId,
    date: reportingDate,
    merchant: event.merchant || 'Merchant unavailable',
    amountMinor: amountMinor * sign,
    currency: countedMoney.currency,
    category,
    kind,
    status: 'provisional',
    source: 'alert',
    fingerprint: `alert:${event.eventId}`,
  };
  return { state: 'provisional', reasonCodes: [], countedMoney, transaction };
}
