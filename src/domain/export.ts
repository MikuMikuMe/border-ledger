import type { Transaction } from './types';
import { formatMoney } from './format';

const sourceLabels: Record<Transaction['source'], string> = {
  alert: 'BOC alert',
  lunchflow: 'Lunch Flow',
  manual: 'Manual',
  plaid: 'Plaid',
  statement: 'Statement',
};

const statusLabels: Record<Transaction['status'], string> = {
  confirmed: 'Confirmed',
  needs_review: 'Needs review',
  provisional: 'Provisional',
};

function escapeCsv(value: string | number, options: { numeric?: boolean } = {}) {
  const raw = String(value);
  const text = options.numeric ? raw : raw.replace(/^\s*[=+\-@]/, (formulaPrefix) => `'${formulaPrefix}`);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function serializeTransactionsCsv(transactions: Transaction[]) {
  const header = ['Date', 'Merchant', 'Category', 'Source', 'State', 'Amount', 'Currency', 'Note'];
  const rows = transactions.map((transaction) => [
    transaction.date,
    transaction.merchant,
    transaction.category,
    sourceLabels[transaction.source],
    statusLabels[transaction.status],
    formatMoney(transaction.amountMinor,transaction.currency,{style:'decimal',useGrouping:false},'en-CA'),
    transaction.currency,
    transaction.note ?? '',
  ]);

  return [header, ...rows]
    .map((row) => row.map((value, index) => escapeCsv(value, { numeric: index === 5 })).join(','))
    .join('\n');
}
