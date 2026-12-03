export const unmodifiedAlert = `NOT EXISTS (SELECT 1 FROM annotation_revisions annotation WHERE annotation.transaction_id = ? AND annotation.ledger_id = transactions.ledger_id)
  AND NOT EXISTS (SELECT 1 FROM transaction_overrides overrides WHERE overrides.transaction_id = transactions.id AND overrides.ledger_id = transactions.ledger_id)`;

export class ReconciliationConflictError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'ReconciliationConflictError';
    this.code = code;
  }
}

export function isReconciliationUniqueConflict(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return /unique constraint failed|sqlite_constraint.*unique|constraint failed.*unique/i.test(message);
}

export class ReconciliationReviewError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'ReconciliationReviewError';
    this.code = code;
  }
}

export function sameBankReference(left?: string | null, right?: string | null) {
  const normalized = left?.trim().toLowerCase();
  if (!normalized) return false;
  return normalized === right?.trim().toLowerCase();
}

export function bounded(value: string, { field, max }: { field: string; max: number }) {
  if (typeof value !== 'string') throw new RangeError(`${field} is not bounded.`);
  const trimmed = value.trim();
  if (trimmed.length === 0 || value.length > max) throw new RangeError(`${field} is not bounded.`);
  return trimmed;
}
