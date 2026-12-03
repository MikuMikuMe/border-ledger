import { getCurrencyMeta } from '../src/domain/currencies';
import type { StatementCommitRow } from './reconciliation-store';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const KINDS = new Set(['expense', 'income', 'transfer', 'refund', 'fee']);
const STATUSES = new Set(['confirmed', 'provisional', 'needs_review']);

export interface ImportRowInput {
  rowId: string;
  rowIndex: number;
  accountId: string;
  date: string;
  merchant: string;
  amountMinor: number;
  currency: string;
  category: string;
  kind: 'expense' | 'income' | 'transfer' | 'refund' | 'fee';
  status: 'confirmed' | 'provisional' | 'needs_review';
  source: 'statement';
  fingerprint: string;
  note?: string | null;
  bankReference?: string | null;
  sourceIdentity?: {
    bankSourceId?: string | null;
    bankRowId?: string | null;
  };
}

export interface ImportRowValidation {
  code: string;
  message: string;
}

export function isImportRowObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  return !Array.isArray(value);
}

export function isBoundedRowText(value: unknown, max: number): value is string {
  if (typeof value !== 'string' || value.length === 0) return false;
  return value.length <= max;
}

function validRowIndex(value: number | undefined) {
  if (value === undefined || !Number.isSafeInteger(value)) return false;
  return value >= 0 && value <= 1_000_000;
}

function validDate(value: unknown) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  return !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`));
}

function validMerchant(value: unknown) {
  return isBoundedRowText(value, 200) && value.trim().length > 0;
}

function validateIdentityFields(row: Partial<ImportRowInput>, accountId: string): ImportRowValidation | null {
  if (row.accountId !== accountId) return { code: 'account_mismatch', message: 'Every row must use the selected account.' };
  if (!isBoundedRowText(row.rowId, 160)) return { code: 'invalid_row_id', message: 'The row ID is not bounded.' };
  if (!validRowIndex(row.rowIndex)) return { code: 'invalid_row_index', message: 'The row index is not valid.' };
  if (!validDate(row.date)) return { code: 'invalid_date', message: 'The statement date is not valid.' };
  if (!validMerchant(row.merchant)) return { code: 'invalid_merchant', message: 'The merchant is not bounded.' };
  return null;
}

function isCurrency(value: unknown) {
  return typeof value === 'string' && getCurrencyMeta(value) !== null;
}

function isAllowedValue(value: unknown, allowed: ReadonlySet<string>) {
  return typeof value === 'string' && allowed.has(value);
}

function validateTransactionFields(row: Partial<ImportRowInput>): ImportRowValidation | null {
  if (!Number.isSafeInteger(row.amountMinor)) return { code: 'invalid_amount', message: 'Amounts must be safe integer minor units.' };
  if (!isCurrency(row.currency)) return { code: 'invalid_currency', message: 'Currency must be a registered uppercase ISO code.' };
  if (!isBoundedRowText(row.category, 120)) return { code: 'invalid_category', message: 'The category is not bounded.' };
  if (!isAllowedValue(row.kind, KINDS)) return { code: 'invalid_kind', message: 'The row kind is not supported.' };
  if (!isAllowedValue(row.status, STATUSES)) return { code: 'invalid_status', message: 'The row status is not supported.' };
  if (row.source !== 'statement') return { code: 'invalid_source', message: 'Only statement rows can be imported.' };
  return null;
}

function validOptionalText(value: unknown, max: number) {
  if (value == null) return true;
  return typeof value === 'string' && value.length <= max;
}

function validateSourceIdentity(identity: ImportRowInput['sourceIdentity']): ImportRowValidation | null {
  if (identity === undefined) return null;
  if (identity === null || typeof identity !== 'object') return { code: 'invalid_source_identity', message: 'The source identity is not valid.' };
  if (Boolean(identity.bankSourceId) !== Boolean(identity.bankRowId)) return { code: 'invalid_source_identity', message: 'Bank source and row IDs must be supplied together.' };
  return null;
}

function validateExtraFields(row: Partial<ImportRowInput>): ImportRowValidation | null {
  if (!isBoundedRowText(row.fingerprint, 256)) return { code: 'invalid_fingerprint', message: 'The row fingerprint is not bounded.' };
  if (!validOptionalText(row.note, 4096)) return { code: 'invalid_note', message: 'The row note is not bounded.' };
  if (!validOptionalText(row.bankReference, 256)) return { code: 'invalid_bank_reference', message: 'The bank reference is not bounded.' };
  return validateSourceIdentity(row.sourceIdentity);
}

export function validateImportRowShape(value: unknown, accountId: string): ImportRowValidation | null {
  if (!isImportRowObject(value)) return { code: 'invalid_row', message: 'Each import row must be an object.' };
  return validateIdentityFields(value, accountId)
    ?? validateTransactionFields(value)
    ?? validateExtraFields(value);
}

export function toStatementCommitRow(preview: { account_id: string; file_sha256: string }, row: ImportRowInput): StatementCommitRow {
  return {
    id: row.rowId,
    accountId: row.accountId,
    date: row.date,
    merchant: row.merchant,
    amountMinor: row.amountMinor,
    currency: row.currency,
    category: row.category,
    kind: row.kind,
    status: row.status,
    source: 'statement',
    fingerprint: row.fingerprint,
    note: row.note,
    bankReference: row.bankReference,
    sourceIdentity: {
      accountId: preview.account_id,
      fileSha256: preview.file_sha256,
      rowIndex: row.rowIndex,
      bankSourceId: row.sourceIdentity?.bankSourceId ?? null,
      bankRowId: row.sourceIdentity?.bankRowId ?? null,
    },
  };
}
