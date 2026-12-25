// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { LedgerApi } from '../src/domain/api';
import { snapshot, report, mount, clickButton } from './wealth-web-fixtures';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('wealth web reload', () => {
  it('keeps cash-flow lanes identical after a reload with the same server report', async () => {
    const householdCashFlows = [
      { sourceId: 'fee-linked', transactionId: 'txn-fee', linkedWealthSourceId: 'wealth-fee', date: '2026-10-12', accountId: 'brokerage', money: { currency: 'CAD', amountMinor: 100 }, bankKind: 'fee', category: 'Brokerage fee', classification: 'ambiguous', includedInPerformance: false, reason: 'Linked investment fee' },
      { sourceId: 'salary', transactionId: 'txn-salary', date: '2026-10-05', accountId: 'brokerage', money: { currency: 'CAD', amountMinor: 500000 }, bankKind: 'income', category: 'Salary', classification: 'ambiguous', includedInPerformance: false, reason: 'Household income' },
    ];
    const investmentCashFlows = [
      { sourceId: 'wealth-withholding', date: '2026-10-12', accountId: 'brokerage', money: { currency: 'CAD', amountMinor: 150 }, eventKind: 'withholding', kind: 'withdrawal', classification: 'ambiguous', includedInPerformance: false, reason: 'Recorded withholding' },
      { sourceId: 'wealth-dividend', date: '2026-10-10', accountId: 'brokerage', money: { currency: 'CAD', amountMinor: 4200 }, eventKind: 'dividend', direction: 'inflow', kind: 'contribution', classification: 'ambiguous', includedInPerformance: false, reason: 'Standalone wealth dividend' },
      { sourceId: 'wealth-fee', linkedWealthSourceId: 'wealth-fee', date: '2026-10-12', accountId: 'brokerage', money: { currency: 'CAD', amountMinor: 100 }, eventKind: 'fee', direction: 'outflow', kind: 'withdrawal', classification: 'ambiguous', includedInPerformance: false, reason: 'Linked investment fee' },
      { sourceId: 'wealth-contribution', date: '2026-10-01', accountId: 'brokerage', money: { currency: 'CAD', amountMinor: 10000 }, direction: 'inflow', kind: 'contribution', classification: 'external_contribution', includedInPerformance: true, reason: 'Explicit contribution' },
    ];
    const makeReport = (scrambled: boolean) => ({
      ...report,
      cashFlows: undefined,
      householdCashFlows: scrambled ? [...householdCashFlows].reverse() : householdCashFlows,
      investmentCashFlows: scrambled ? [...investmentCashFlows].reverse() : investmentCashFlows,
      history: scrambled ? [...report.history].reverse() : report.history,
    });
    const apiFor = (scrambled: boolean): LedgerApi => {
      const reportValue = makeReport(scrambled);
      const snapshotValue = scrambled ? { ...snapshot, accounts: [...snapshot.accounts].reverse(), positions: [...snapshot.positions].reverse(), cash: [...snapshot.cash].reverse() } : snapshot;
      return (async (path: string) => path.startsWith('/api/wealth/report') ? reportValue : snapshotValue) as LedgerApi;
    };
    const readCashFlow = async (api: LedgerApi) => {
      const view = await mount(api);
      try {
        await clickButton(view.node, 'Cash flow');
        const metrics = view.node.querySelector('.wealth-cashflow-metrics');
        const rows = [...view.node.querySelectorAll('.wealth-cashflow-panel tbody tr')].map((row) => row.textContent);
        expect(rows).toHaveLength(4);
        const dates = [...view.node.querySelectorAll('.wealth-cashflow-panel tbody tr')].map((row) => row.querySelector('th')?.textContent);
        expect(dates).toEqual([...dates].sort());
        expect(new Set(rows).size).toBe(rows.length);
        return { metrics: metrics?.textContent, rows };
      } finally { view.close(); }
    };
    const first = await readCashFlow(apiFor(false));
    expect(first.metrics).toContain('Money in$5,042.00 CAD');
    expect(first.metrics).toContain('Money out$2.50 CAD');
    expect(first.metrics).toContain('Net cash flow$5,039.50 CAD');
    expect(first.metrics).toContain('External investment flows$100.00 CAD in');
    expect(first.rows.join('\n')).toContain('Brokerage fee');
    expect(first.rows.join('\n')).toContain('Dividend');
    expect(first.rows.join('\n')).toContain('Withholding');
    expect(await readCashFlow(apiFor(false))).toEqual(first);
    expect(await readCashFlow(apiFor(true))).toEqual(first);
  });
});
