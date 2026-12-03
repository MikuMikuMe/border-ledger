import type { CurrencyCode } from './db-types';
import { bounded, ReconciliationConflictError } from './reconciliation-shared';

export interface StatementSourceIdentity {
  accountId: string;
  fileSha256: string;
  rowIndex: number;
  bankSourceId?: string | null;
  bankRowId?: string | null;
}

export interface StatementCommitRow {
  id: string;
  accountId: string;
  date: string;
  merchant: string;
  amountMinor: number;
  currency: CurrencyCode;
  category: string;
  kind: 'expense' | 'income' | 'transfer' | 'refund' | 'fee';
  status: 'confirmed' | 'provisional' | 'needs_review';
  source: 'statement';
  fingerprint: string;
  note?: string | null;
  sourceIdentity: StatementSourceIdentity;
  contentDigest?: string;
  bankReference?: string | null;
}

export function statementFileHash(value: string) {
  const fileSha256 = bounded(value, { field: 'statement file hash', max: 128 }).toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(fileSha256)) throw new RangeError('Statement file hash must be a SHA-256 hex digest.');
  return fileSha256;
}

function validRowIndex(index: number) {
  return Number.isInteger(index) && index >= 0 && index <= 1_000_000;
}

function bankRowIdentity(identity: StatementSourceIdentity) {
  const [bankSourceId, bankRowId] = [identity.bankSourceId, identity.bankRowId].map((id) => (id ?? '').trim());
  if (Boolean(bankSourceId) !== Boolean(bankRowId)) throw new RangeError('Bank source and row IDs must be supplied together.');
  if (bankSourceId.length > 256) throw new RangeError('Bank source ID is too long.');
  if (bankRowId.length > 256) throw new RangeError('Bank row ID is too long.');
  return bankSourceId ? `${bankSourceId}:${bankRowId}` : null;
}

export function statementSourceIdentityKey(identity: StatementSourceIdentity) {
  const accountId = bounded(identity.accountId, { field: 'statement account id', max: 128 });
  const fileSha256 = statementFileHash(identity.fileSha256);
  if (!validRowIndex(identity.rowIndex)) throw new RangeError('Statement row index is not valid.');
  const bankIdentity = bankRowIdentity(identity);
  return `statement:${accountId}:${bankIdentity ?? `${fileSha256}:${identity.rowIndex}`}`;
}

function canonicalStatement(row: StatementCommitRow) {
  return JSON.stringify({
    accountId: row.accountId,
    date: row.date,
    merchant: row.merchant.trim(),
    amountMinor: row.amountMinor,
    currency: row.currency,
    category: row.category.trim(),
    kind: row.kind,
    fingerprint: row.fingerprint.trim(),
    note: row.note ?? null,
    bankReference: row.bankReference ?? null,
  });
}

export async function contentDigest(row: StatementCommitRow) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalStatement(row)));
  const computed = [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('');
  const supplied = row.contentDigest?.trim();
  if (supplied && supplied.toLowerCase() !== computed) throw new ReconciliationConflictError('content_digest_conflict', 'The supplied statement content digest does not match the row content.');
  return computed;
}
