import { classifyTransaction } from './ledger';
import { getCurrencyMeta, parseMoneyMinor, type CurrencyRegistry, type CurrencyCode } from './currencies';
import { statementSourceIdentityKey, type StatementSourceIdentity } from './reconciliation';
import type { Currency, Transaction, TransactionSource } from './types';

export { statementSourceIdentityKey } from './reconciliation';
export { findBankReferenceMatches, matchStatementToAlert, rankStatementCandidates } from './reconciliation';
export type { StatementSourceIdentity } from './reconciliation';
export type { StatementCandidate, StatementCandidateRecord, StatementCandidateResult, StatementAlertMatch } from './reconciliation';

export interface ImportOptions {
  accountId: string;
  source: TransactionSource;
  registry?: CurrencyRegistry;
  defaultCurrency?: CurrencyCode;
  fileSha256?: string;
  bankSourceId?: string | null;
}

export interface ImportResult<Code extends CurrencyCode = Currency> {
  transactions: Transaction<Code>[];
  errors: string[];
}

function readCsvField(input: string, start: number) {
  let field = '';
  let quoted = false;
  let index = start;
  for (; index < input.length; index += 1) {
    const character = input[index];
    if (character === '"') {
      if (quoted && input[index + 1] === '"') {
        field += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
      continue;
    }
    if (!quoted && ',\r\n'.includes(character)) break;
    field += character;
  }
  return { value: field.trim(), end: index, quoted };
}

function parseCsvRows(input: string): string[][] | string {
  const rows: string[][] = [];
  let row: string[] = [];
  for (let cursor = 0; cursor <= input.length;) {
    const field = readCsvField(input, cursor);
    if (field.quoted) return `Row ${rows.length + 1}: unmatched quotation marks.`;
    row.push(field.value);
    const delimiter = input[field.end];
    cursor = field.end + (delimiter === '\r' && input[field.end + 1] === '\n' ? 2 : 1);

    if (delimiter === ',') continue;
    if (row.some(Boolean)) rows.push(row);
    row = [];
  }
  return rows;
}

function toMinorUnits(rawAmount: string, currency: CurrencyCode, registry?: CurrencyRegistry): number | null {
  const normalized = rawAmount.trim().replace(/^\(([^)]+)\)$/, '-$1').replace(/,(?=\d{3}(?:\D|$))/g, '');
  try {
    return parseMoneyMinor(normalized, currency, registry);
  } catch {
    return null;
  }
}

function makeFingerprint({ date, merchant, amountMinor, currency }: Pick<Transaction<CurrencyCode>, 'date' | 'merchant' | 'amountMinor' | 'currency'>) {
  return [date, merchant.toLowerCase().replace(/\s+/g, ' '), amountMinor, currency].join('|');
}

function normalizeHeader(value: string) {
  return value.toLowerCase().replace(/[^a-z]/g, '');
}

function statementColumns(header: string[]) {
  const headers = header.map(normalizeHeader);
  const column = (aliases: string[]) => headers.findIndex((value) => aliases.includes(value));
  return {
    date: column(['date', 'transactiondate', 'posteddate']),
    description: column(['description', 'merchant', 'name', 'details']),
    amount: column(['amount', 'transactionamount', 'value']),
    currency: column(['currency', 'ccy']),
    category: column(['category', 'type']),
    bankSource: column(['banksourceid', 'sourceid', 'banksource']),
    bankRow: column(['bankrowid', 'rowid', 'statementrowid', 'banktransactionid']),
    bankReference: column(['bankreference', 'reference', 'referencenumber', 'transactionreference']),
  };
}

type StatementColumns = ReturnType<typeof statementColumns>;

function optionalCell(value: string | null | undefined): string | undefined {
  return value?.trim() || undefined;
}

function statementIdentity(options: ImportOptions, row: { index: number; bankSource?: string; bankRow?: string }): StatementSourceIdentity | undefined {
  const { accountId, source, fileSha256 } = options;
  if (source !== 'statement' || fileSha256 === undefined) return undefined;
  const bankSourceId = optionalCell(options.bankSourceId) ?? optionalCell(row.bankSource);
  return {
    accountId,
    fileSha256,
    rowIndex: row.index,
    bankSourceId,
    bankRowId: optionalCell(row.bankRow),
  };
}

function statementValues(row: string[], columns: StatementColumns, options: ImportOptions) {
  const date = row[columns.date]?.trim() ?? '';
  const merchant = row[columns.description]?.trim() ?? '';
  const rawCurrency = columns.currency < 0 ? options.defaultCurrency : row[columns.currency];
  const currency = (rawCurrency ?? '').trim().toUpperCase();
  const validCurrency = getCurrencyMeta(currency, options.registry) !== null;
  const amountMinor = validCurrency ? toMinorUnits(row[columns.amount] ?? '', currency, options.registry) : null;
  return { date, merchant, currency, validCurrency, amountMinor };
}

function statementErrors({ values, rowNumber }: { values: ReturnType<typeof statementValues>; rowNumber: number }): string[] {
  const prefix = `Row ${rowNumber}`;
  const errors: string[] = [];
  const day = new Date(values.date + 'T00:00:00Z');
  if (!Number.isFinite(day.valueOf()) || day.toISOString().slice(0, 10) !== values.date) errors.push(`${prefix}: date must use YYYY-MM-DD.`);
  if (!values.merchant) errors.push(`${prefix}: description is empty.`);
  if (values.amountMinor === null) errors.push(`${prefix}: amount is not a valid number.`);
  if (!values.validCurrency) errors.push(`${prefix}: currency must be registered.`);
  return errors;
}

const defaultStatementCategory: Partial<Record<Transaction['kind'], string>> = {
  transfer: 'Transfers',
  refund: 'Refunds',
};

type ParsedStatementRow = { transaction: Transaction<CurrencyCode> } | { errors: string[] };

function parseStatementRow(row: string[], rowIndex: number, columns: StatementColumns, options: ImportOptions): ParsedStatementRow {
  const values = statementValues(row, columns, options);
  const errors = statementErrors({ values, rowNumber: rowIndex + 2 });
  const { date, merchant, currency, amountMinor } = values;
  if (errors.length || amountMinor === null) return { errors };

  const kind = classifyTransaction({ amountMinor, description: merchant });
  const sourceIdentity = statementIdentity(options, { index: rowIndex, bankSource: row[columns.bankSource], bankRow: row[columns.bankRow] });
  if (sourceIdentity && !isStatementIdentityValid(sourceIdentity)) {
    return { errors: [`Row ${rowIndex + 2}: statement source identity is invalid.`] };
  }

  return { transaction: {
    id: statementTransactionId({ date, rowIndex, sourceIdentity }),
    accountId: options.accountId,
    date,
    merchant,
    amountMinor,
    currency,
    category: optionalCell(row[columns.category]) ?? defaultStatementCategory[kind] ?? 'Uncategorized',
    kind,
    status: 'confirmed',
    source: options.source,
    fingerprint: makeFingerprint({ date, merchant, amountMinor, currency }),
    bankReference: columns.bankReference < 0 ? undefined : optionalCell(row[columns.bankReference]) ?? null,
    sourceIdentity,
  } };
}

function isStatementIdentityValid(identity: StatementSourceIdentity): boolean {
  try {
    statementSourceIdentityKey(identity);
    return true;
  } catch {
    return false;
  }
}

function statementTransactionId({ date, rowIndex, sourceIdentity }: { date: string; rowIndex: number; sourceIdentity?: StatementSourceIdentity }): string {
  return sourceIdentity
    ? `import-${sourceIdentity.fileSha256.toLowerCase()}-${sourceIdentity.rowIndex}-${date}`
    : `import-${rowIndex + 1}-${date}`;
}

export function parseStatementCsv(input: string, options: ImportOptions & { registry: CurrencyRegistry }): ImportResult<CurrencyCode>;
export function parseStatementCsv(input: string, options: ImportOptions): ImportResult;
export function parseStatementCsv(input: string, options: ImportOptions): ImportResult<CurrencyCode> {
  const rows = parseCsvRows(input);
  if (typeof rows === 'string') return { transactions: [], errors: [rows] };
  if (rows.length === 0) return { transactions: [], errors: ['The file has no rows.'] };
  const columns = statementColumns(rows[0]);
  if ([columns.date, columns.description, columns.amount].some((index) => index < 0)) {
    return { transactions: [], errors: ['Required columns are Date, Description, and Amount.'] };
  }

  const errors: string[] = [];
  const transactions: Transaction<CurrencyCode>[] = [];
  rows.slice(1).forEach((row, rowIndex) => {
    const parsed = parseStatementRow(row, rowIndex, columns, options);
    if ('errors' in parsed) errors.push(...parsed.errors);
    else transactions.push(parsed.transaction);
  });

  return { transactions, errors };
}
