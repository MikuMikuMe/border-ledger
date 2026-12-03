import { nonEmptyString, integerInRange, isRecord, isIsoDate } from './input-bounds';
import type { RecurringClassification, RecurringQuery, RecurringSummaryQuery } from '../src/domain/recurring';
import type { Currency } from '../src/domain/types';
import { getCurrencyMeta, type CurrencyCode } from '../src/domain/currencies';

export interface ValidatedPlaidExchangeInput {
  publicToken: string;
  accountIds: string[];
}

export type ValidatedRecurringListQuery = RecurringQuery;
export type ValidatedRecurringSummaryQuery = RecurringSummaryQuery;

export interface ValidatedImportTransaction {
  id: string;
  date: string;
  merchant: string;
  amountMinor: number;
  currency: CurrencyCode;
  category: string;
  kind: 'expense' | 'income' | 'transfer' | 'refund' | 'fee';
  status: 'confirmed' | 'provisional' | 'needs_review';
  source: 'statement';
  fingerprint: string;
  note: string | null;
  bankReference?: string | null;
  sourceIdentity?: {
    bankSourceId?: string | null;
    bankRowId?: string | null;
    rowIndex?: number;
  };
}

export interface ValidatedImportPayload {
  accountId: string;
  filename: string;
  transactions: ValidatedImportTransaction[];
  fileSha256?: string;
  operationId?: string;
}

export interface ValidatedAlertReviewInput {
  id: string;
  alertEventId: string;
  targetAlertEventId?: string;
  statementTransactionId?: string;
  candidateTransactionId?: string;
  relation?: 'confirms' | 'refund_of' | 'cancels' | 'partially_reverses' | 'possible_duplicate';
  allocatedCurrency?: CurrencyCode;
  allocatedAmountMinor?: number;
  evidenceBasis: 'bank_reference' | 'user_review';
  revision: number;
}

function boundedString(value: unknown, maxLength: number): value is string {
  return nonEmptyString(value, maxLength) && value.trim().length > 0;
}

const recurringClassifications: readonly RecurringClassification[] = ['unclassified', 'subscription', 'bill', 'other', 'excluded'];

function requiredDate(value: string | null, field: string) {
  if (!value) return { error: `The ${field} date is required.` };
  if (!isIsoDate(value)) return { error: `The ${field} date is not valid.` };
  return value;
}

type Filters = Pick<RecurringQuery, 'accountId' | 'currency' | 'classification'>;
function recurringFilters(params: URLSearchParams): Filters | { error: string } {
  const accountId = params.get('accountId');
  if (accountId && !boundedString(accountId, 160)) return { error: 'The recurring account filter is not valid.' };
  const currency = params.get('currency');
  if (currency && !getCurrencyMeta(currency)) return { error: 'The recurring currency filter is not valid.' };
  const classification = params.get('classification');
  if (classification && !recurringClassifications.includes(classification as RecurringClassification)) return { error: 'The recurring classification filter is not valid.' };
  return filterFields(accountId, currency as Currency | null, classification as RecurringClassification | null);
}

function filterFields(accountId: string | null, currency: Currency | null, classification: RecurringClassification | null): Filters {
  return {
    ...(accountId && { accountId: accountId.trim() }),
    ...(currency && { currency }),
    ...(classification && { classification }),
  };
}

function pageLimit(value: string | null): Pick<RecurringQuery, 'limit'> | { error: string } {
  if (value === null) return {};
  if (!/^\d+$/.test(value)) return { error: 'The recurring page limit is not valid.' };
  const limit = Number(value);
  if (!integerInRange(limit, 1, 100)) return { error: 'The recurring page limit must be between 1 and 100.' };
  return { limit };
}

export function validateRecurringListQuery(params: URLSearchParams): ValidatedRecurringListQuery | { error: string } {
  const filters = recurringFilters(params);
  if ('error' in filters) return filters;
  const page = pageLimit(params.get('limit'));
  if ('error' in page) return page;
  const cursor = params.get('cursor');
  if (cursor !== null && !/^[A-Za-z0-9_-]{1,512}$/.test(cursor)) return { error: 'The recurring cursor is not valid.' };
  const today = params.get('today');
  if (today && !isIsoDate(today)) return { error: 'The today date is not valid.' };
  return { ...page, ...listDateAndCursor(today, cursor), ...filters };
}

function listDateAndCursor(today: string | null, cursor: string | null) {
  return { ...(cursor && { cursor }), ...(today && { today }) };
}

export function validateRecurringSummaryQuery(params: URLSearchParams): ValidatedRecurringSummaryQuery | { error: string } {
  const filters = recurringFilters(params);
  if ('error' in filters) return filters;
  const start = requiredDate(params.get('start') ?? params.get('from'), 'start');
  if (typeof start !== 'string') return start;
  const end = requiredDate(params.get('end') ?? params.get('to'), 'end');
  if (typeof end !== 'string') return end;
  if (start > end) return { error: 'The recurring summary date range is not valid.' };
  const today = requiredDate(params.get('today'), 'today');
  if (typeof today !== 'string') return today;
  return {
    startDate: start,
    endDate: end,
    today,
    ...filters,
  };
}

export function validateRecurringClassification(input: unknown): { classification: RecurringClassification } | { error: string } {
  if (!isRecord(input) || !recurringClassifications.includes(input.classification as RecurringClassification)) {
    return { error: 'The recurring classification is not valid.' };
  }
  return { classification: input.classification as RecurringClassification };
}

function validPublicToken(value: unknown): value is string {
  return boundedString(value, 512) && value.trim().length >= 10;
}

export function validatePlaidExchangeInput(input: unknown): ValidatedPlaidExchangeInput | { error: string } {
  if (!isRecord(input) || !validPublicToken(input.publicToken)) {
    return { error: 'A Plaid public token is required.' };
  }
  if (!Array.isArray(input.accountIds) || input.accountIds.length === 0) {
    return { error: 'Choose at least one Plaid account before connecting.' };
  }
  if (input.accountIds.length > 20 || input.accountIds.some((value) => !boundedString(value, 128))) {
    return { error: 'The selected Plaid accounts are not valid.' };
  }
  const accountIds = input.accountIds.map((value) => (value as string).trim());
  if (new Set(accountIds).size !== accountIds.length) {
    return { error: 'Choose at least one unique Plaid account.' };
  }
  return { publicToken: input.publicToken.trim(), accountIds };
}

export function selectPlaidAccounts<T extends { account_id: string }>(accounts: T[], selectedAccountIds: string[]) {
  const available = new Set(accounts.map((account) => account.account_id));
  if (selectedAccountIds.some((accountId) => !available.has(accountId))) return null;
  const selected = new Set(selectedAccountIds);
  return accounts.filter((account) => selected.has(account.account_id));
}

class InvalidPayload extends Error {}

function requireInput(condition: unknown, message: string): asserts condition {
  if (!condition) throw new InvalidPayload(message);
}

function validated<T>(parse: () => T): T | { error: string } {
  try {
    return parse();
  } catch (error) {
    if (error instanceof InvalidPayload) return { error: error.message };
    throw error;
  }
}
type Fields = Record<string, unknown>;
type ReviewTargets = Pick<ValidatedAlertReviewInput, 'targetAlertEventId' | 'statementTransactionId' | 'candidateTransactionId'>;

function optionalString(value: unknown, max: number): value is string | undefined {
  return value === undefined || boundedString(value, max);
}

function reviewTargets(input: Fields): ReviewTargets {
  const { targetAlertEventId, statementTransactionId, candidateTransactionId } = input;
  requireInput(optionalString(targetAlertEventId, 160), 'The target alert event ID is not valid.');
  requireInput(optionalString(statementTransactionId, 160), 'The statement transaction ID is not valid.');
  requireInput(optionalString(candidateTransactionId, 160), 'The candidate transaction ID is not valid.');
  return {
    ...(targetAlertEventId && { targetAlertEventId: targetAlertEventId.trim() }),
    ...(statementTransactionId && { statementTransactionId: statementTransactionId.trim() }),
    ...(candidateTransactionId && { candidateTransactionId: candidateTransactionId.trim() }),
  };
}

function reviewRelation(input: Fields, targets: ReviewTargets): Pick<ValidatedAlertReviewInput, 'relation'> {
  const { targetAlertEventId, statementTransactionId, candidateTransactionId } = targets;
  requireInput(targetAlertEventId || statementTransactionId, 'A review target is required.');
  const hasTransaction = statementTransactionId || candidateTransactionId;
  requireInput(!targetAlertEventId || !hasTransaction, 'A review cannot target both an alert event and a transaction.');
  requireInput(!candidateTransactionId || statementTransactionId, 'A candidate review must include its statement transaction.');
  return allowedRelation(input.relation, Boolean(targetAlertEventId));
}

function allowedRelation(value: unknown, targetsAlert: boolean): Pick<ValidatedAlertReviewInput, 'relation'> {
  if (value === undefined) return {};
  const relations = ['confirms', 'refund_of', 'cancels', 'partially_reverses', 'possible_duplicate'] as const;
  const relation = value as typeof relations[number];
  requireInput(relations.includes(relation), 'The review relation is not supported.');
  const lifecycle = relation === 'cancels' || relation === 'partially_reverses';
  requireInput(!lifecycle || targetsAlert, 'Lifecycle relations require an alert-event target.');
  requireInput(lifecycle || !targetsAlert, 'Only cancellation relations may target another alert event.');
  return { relation };
}

function reviewEvidence(input: Fields): Pick<ValidatedAlertReviewInput, 'evidenceBasis' | 'revision'> {
  const { evidenceBasis, revision } = input;
  requireInput(evidenceBasis === 'bank_reference' || evidenceBasis === 'user_review', 'Review evidence must be bank_reference or user_review.');
  requireInput(integerInRange(revision, 1, Number.MAX_SAFE_INTEGER), 'The review revision must be a positive safe integer.');
  return { evidenceBasis, revision };
}

function registeredCurrency(value: unknown) {
  if (typeof value !== 'string') return null;
  const currency = value.toUpperCase();
  return getCurrencyMeta(currency) ? currency : null;
}

function reviewAllocation(input: Fields): Pick<ValidatedAlertReviewInput, 'allocatedCurrency' | 'allocatedAmountMinor'> {
  const { allocatedAmountMinor } = input;
  requireInput((input.allocatedCurrency == null) === (allocatedAmountMinor == null), 'Allocation currency and amount must be supplied together.');
  if (input.allocatedCurrency == null) return {};
  const allocatedCurrency = registeredCurrency(input.allocatedCurrency);
  requireInput(allocatedCurrency, 'The allocation currency is not registered.');
  requireInput(integerInRange(allocatedAmountMinor, 1, Number.MAX_SAFE_INTEGER), 'The allocation amount must be a positive safe integer.');
  return { allocatedCurrency, allocatedAmountMinor };
}

function reviewIds(input: Fields): Pick<ValidatedAlertReviewInput, 'id' | 'alertEventId'> {
  const allowed = new Set(['id', 'alertEventId', 'targetAlertEventId', 'statementTransactionId', 'candidateTransactionId', 'relation', 'allocatedCurrency', 'allocatedAmountMinor', 'evidenceBasis', 'revision']);
  requireInput(Object.keys(input).every(key => allowed.has(key)), 'The review contains an unknown field.');
  requireInput(boundedString(input.id, 160) && boundedString(input.alertEventId, 160), 'A review ID and alert event ID are required.');
  return { id: input.id.trim(), alertEventId: input.alertEventId.trim() };
}

export function validateAlertReviewPayload(input: unknown) {
  return validated(() => parseAlertReview(input));
}

function parseAlertReview(input: unknown): ValidatedAlertReviewInput {
  requireInput(isRecord(input), 'A review object is required.');
  const ids = reviewIds(input);
  const targets = reviewTargets(input);
  const relation = reviewRelation(input, targets);
  const evidence = reviewEvidence(input);
  const allocation = reviewAllocation(input);
  return { ...ids, ...targets, ...relation, ...allocation, ...evidence };
}

function nullableString(value: unknown, max: number): value is string | null | undefined {
  return value == null || boundedString(value, max);
}

function bankSourceIds(bankSourceId: unknown, bankRowId: unknown): Omit<NonNullable<ValidatedImportTransaction['sourceIdentity']>, 'rowIndex'> {
  requireInput(nullableString(bankSourceId, 256), 'The bank source ID is not valid.');
  requireInput(nullableString(bankRowId, 256), 'The bank row ID is not valid.');
  requireInput((bankSourceId === null) === (bankRowId === null) && (bankSourceId === undefined) === (bankRowId === undefined), 'Bank source and row IDs must be supplied together.');
  return { bankSourceId, bankRowId };
}

function sourceIdentityFields(value: unknown): Pick<ValidatedImportTransaction, 'sourceIdentity'> {
  if (value === undefined) return {};
  requireInput(isRecord(value), 'The statement source identity is not valid.');
  const { bankSourceId, bankRowId, rowIndex } = value;
  const ids = bankSourceIds(bankSourceId, bankRowId);
  requireInput(rowIndex === undefined || integerInRange(rowIndex, 0, 1_000_000), 'The statement row index is not valid.');
  return { sourceIdentity: { ...ids, rowIndex } };
}

function importAmounts(input: Fields): Pick<ValidatedImportTransaction, 'id' | 'date' | 'merchant' | 'amountMinor' | 'currency'> {
  const { id, date, merchant, amountMinor } = input;
  requireInput(boundedString(id, 160), 'Each imported transaction needs an id.');
  requireInput(isIsoDate(date), 'Each imported transaction needs a valid date.');
  requireInput(boundedString(merchant, 200), 'Each imported transaction needs a merchant.');
  requireInput(Number.isInteger(amountMinor), 'Each imported amount must be a finite integer.');
  const currency = registeredCurrency(input.currency);
  requireInput(currency, 'Each imported currency must be registered.');
  return { id, date, merchant, amountMinor: amountMinor as number, currency };
}

function importClassification(input: Fields): Pick<ValidatedImportTransaction, 'category' | 'kind' | 'status' | 'source' | 'fingerprint'> {
  const { category, source, fingerprint } = input;
  const kind = input.kind as ValidatedImportTransaction['kind'];
  const status = input.status as ValidatedImportTransaction['status'];
  requireInput(boundedString(category, 120), 'Each imported transaction needs a category.');
  requireInput(['expense', 'income', 'transfer', 'refund', 'fee'].includes(kind), 'Each imported transaction has an invalid kind.');
  requireInput(['confirmed', 'provisional', 'needs_review'].includes(status), 'Each imported transaction has an invalid status.');
  requireInput(source === 'statement', 'Imported transactions must use the statement source.');
  requireInput(boundedString(fingerprint, 256), 'Each imported transaction needs a fingerprint.');
  return { category, kind, status, source, fingerprint };
}

function importNotes(input: Fields): Pick<ValidatedImportTransaction, 'note' | 'bankReference'> {
  const { bankReference } = input;
  const note = input.note ?? null;
  const validNote = note === null || (typeof note === 'string' && note.length <= 500);
  requireInput(validNote, 'Imported notes are too long.');
  requireInput(nullableString(bankReference, 128), 'The statement bank reference is not valid.');
  if (bankReference === undefined) return { note };
  return { note, bankReference: bankReference?.trim() ?? null };
}

function importTransaction(input: unknown): ValidatedImportTransaction {
  requireInput(isRecord(input), 'Each imported transaction must be an object.');
  const amounts = importAmounts(input);
  const classification = importClassification(input);
  const notes = importNotes(input);
  const identity = sourceIdentityFields(input.sourceIdentity);
  return { ...amounts, ...classification, ...notes, ...identity };
}

function importFile(input: Fields): Pick<ValidatedImportPayload, 'filename' | 'fileSha256' | 'operationId'> {
  const { filename = 'statement.csv', fileSha256, operationId } = input;
  requireInput(boundedString(filename, 200), 'The import filename is not valid.');
  const isHash = typeof fileSha256 === 'string' && /^[a-f0-9]{64}$/i.test(fileSha256);
  requireInput(fileSha256 === undefined || isHash, 'The statement file hash is not a SHA-256 hex digest.');
  requireInput(optionalString(operationId, 160), 'The import operation ID is not valid.');
  return {
    filename: filename.trim(),
    ...(fileSha256 && { fileSha256: fileSha256.toLowerCase() }),
    ...(operationId && { operationId: operationId.trim() }),
  };
}

function hasImportRows(input: unknown): input is Fields & { accountId: string; transactions: unknown[] } {
  return isRecord(input) && boundedString(input.accountId, 128) && Array.isArray(input.transactions) && input.transactions.length > 0;
}

export function validateImportPayload(input: unknown) {
  return validated(() => parseImport(input));
}

function parseImport(input: unknown): ValidatedImportPayload {
  requireInput(hasImportRows(input), 'accountId and transactions are required');
  requireInput(input.transactions.length <= 500, 'No more than 500 transactions may be imported at once.');
  const { filename, ...fileMetadata } = importFile(input);
  const transactions = Array.from(input.transactions, importTransaction);
  return { accountId: input.accountId.trim(), filename, transactions, ...fileMetadata };
}
