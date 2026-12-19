import { describe, expect, it } from 'vitest';
import { serializeTransactionsCsv } from '../src/domain/export';
import { parseStatementCsv } from '../src/domain/imports';
import type { Transaction } from '../src/domain/types';

describe('transaction export', () => {
  it('round-trips exact original amounts at the registered scale, including the safe integer boundary', () => {
    const account = { accountId: 'card', source: 'statement' as const };
    const values = ['-1500,JPY','-1.234,KWD','88.00,CNY','-90071992547409.91,CAD'];
    const input = 'Date,Merchant,Amount,Currency\n' + values.map(value => '2026-03-08,Market,' + value).join('\n');
    const csv = serializeTransactionsCsv(parseStatementCsv(input,account).transactions);
    expect(csv.split('\n').slice(1).map(row => row.split(',').slice(5,7).join(','))).toEqual(values);
    const restored = parseStatementCsv(csv,account);
    expect(restored.errors).toEqual([]);
    expect(restored.transactions.map(row=>row.amountMinor)).toEqual([-1500,-1234,8800,-9007199254740991]);
  });
  it('serializes ledger records as an escaped CSV document', () => {
    const transaction: Transaction = {
      id: 'tx-1',
      accountId: 'rbc-chequing',
      date: '2026-10-10',
      merchant: 'Harbour, - Market',
      amountMinor: -4200,
      currency: 'CAD',
      category: 'Groceries',
      kind: 'expense',
      status: 'confirmed',
      source: 'statement',
      fingerprint: 'market-2026-10-10-4200',
      note: 'Weekly "shop"',
    };

    expect(serializeTransactionsCsv([transaction])).toBe([
      'Date,Merchant,Category,Source,State,Amount,Currency,Note',
      '2026-10-10,"Harbour, - Market",Groceries,Statement,Confirmed,-42.00,CAD,"Weekly ""shop"""',
    ].join('\n'));
  });

  it('neutralizes spreadsheet formulas and quotes carriage returns', () => {
    const transaction: Transaction = {
      id: 'tx-unsafe',
      accountId: 'rbc-chequing',
      date: '2026-10-10',
      merchant: ' =2+3',
      amountMinor: -4200,
      currency: 'CAD',
      category: '=1+1',
      kind: 'expense',
      status: 'confirmed',
      source: 'statement',
      fingerprint: 'unsafe-merchant',
      note: 'first line\rsecond line',
    };
    const csv = serializeTransactionsCsv([transaction]);

    expect(csv).toContain("2026-10-10,' =2+3,'=1+1");
    expect(csv).toContain('"first line\rsecond line"');
    expect(csv).toContain(',-42.00,CAD,');
  });
});
