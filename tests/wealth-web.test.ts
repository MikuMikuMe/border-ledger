// @vitest-environment jsdom
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import type { LedgerApi } from '../src/domain/api';
import { normalizeReport, normalizeSnapshot } from '../src/components/wealth/wealth-utils';
import { snapshot, report, emptySnapshot, emptyReport, incompleteCurrencySnapshot, incompleteCurrencyReport, aggregateBrokerageSnapshot, aggregateBrokerageReport, etfSnapshot, manualOnlySnapshot, manualOnlyReport, mount, type CapturedWrite, captureApi, revisionConflictApi, twoAccountApi, securityHistoryApi, clickButton, setInputValue, tableByCaption } from './wealth-web-fixtures';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('keeps an unavailable original currency beside the valued net worth lanes', async () => {
  const missingCurrency = { ...incompleteCurrencySnapshot,
    accounts: incompleteCurrencySnapshot.accounts.filter((account) => account.id !== 'known-cny'),
    totalByCurrency: { CAD: 35000 },
  };
  const view = await mount(captureApi([], missingCurrency, { ...report, ...missingCurrency }));
  try {
    const summary = view.node.querySelector('[aria-label="Net worth summary"]');
    expect(summary?.textContent).toMatch(/CAD.*CNY totalUnavailableIncomplete valuation/);
  } finally {
    view.close();
  }
});

describe('wealth web view', () => {
  it('does not describe a missing CAD conversion as a complete observation', async () => {
    const fx = { convertedCadMinor: null, complete:false, unavailable:['CNY'] };
    const view = await mount(captureApi([], {...snapshot,fx}, {...report,fx,
      history:report.history.map(row=>({...row,complete:true,convertedCadMinor:null})),
    }));
    try {
      await act(async () => { view.node.querySelector<HTMLInputElement>('.wealth-switch input')!.click(); });
      const note = view.node.querySelector('.wealth-observation')!;
      expect(note.textContent).not.toContain('Complete');
      expect(note.textContent).toContain('CAD estimate unavailable');
      expect(view.node.querySelector('[type="range"]')?.getAttribute('aria-valuetext')).not.toContain('Complete');
    } finally { view.close(); }
  });

  it('keeps manual prices visible after a quota refusal without reloading the report', async () => {
    const paths:string[] = [];
    const api = (async (path:string) => {
      paths.push(path);
      if (path.endsWith('/quotes/refresh')) return {status:'quota_exhausted',reason:'No more calls'};
      if (path.endsWith('/quotes/settings')) return {configured:true};
      return path.startsWith('/api/wealth/report') ? report : snapshot;
    }) as LedgerApi;
    const view = await mount(api);
    try {
      await clickButton(view.node,'Manage accounts');
      const section = view.node.querySelector<HTMLDetailsElement>('.wealth-prices');
      expect(section?.open).toBe(false);
      section!.open = true;
      await clickButton(view.node,'Refresh dated quote');
      expect(section?.textContent).toContain('Quote limit reached');
      expect(paths.filter(path=>path.startsWith('/api/wealth/report'))).toHaveLength(1);
      await clickButton(view.node,'Investments');
      expect(view.node.textContent).toContain('Price as of 2026-10-31');
    } finally { view.close(); }
  });

  it('keeps a selected observation and currency separate from the current valuation', async () => {
    const view = await mount(captureApi([], snapshot, report));
    try {
      const lane = view.node.querySelector<HTMLSelectElement>('select[aria-label="History currency"]');
      expect(lane).toBeTruthy();
      await act(async () => { lane!.value = 'CNY'; lane!.dispatchEvent(new Event('change', { bubbles: true })); });
      const date = view.node.querySelector<HTMLInputElement>('input[type="range"]')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(date, '0');
        date.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(date.getAttribute('aria-valuetext')).toMatch(/2026-10-01.*CNY.*1,200\.00/);
      expect(view.node.querySelector('.wealth-net-worth')?.textContent).toContain('As of 2026-10-31');
    } finally { view.close(); }
  });

  it('loads the overview with source-currency totals and an accessible history table', async () => {
    const paths: string[] = [];
    const api = (async (path: string) => { paths.push(path); return path.startsWith('/api/wealth/report') ? report : snapshot; }) as LedgerApi;
    const view = await mount(api);
    try { expect(paths.some((path) => path.startsWith('/api/wealth/snapshot') && path.includes('asOf='))).toBe(true); expect(paths.some((path) => path.startsWith('/api/wealth/report') && path.includes('from=') && path.includes('to=') && path.includes('asOf='))).toBe(true); expect(view.node.textContent).toContain('Net worth'); expect(view.node.textContent).toContain('As of 2026-10-31'); expect(view.node.textContent).toContain('CAD'); expect(view.node.textContent).toContain('CNY'); expect(view.node.textContent).toContain('Questrade'); expect(view.node.querySelector('table[aria-label="Net worth history"]')).toBeTruthy(); } finally { view.close(); }
  });

  it('renders the server FX source, effective date, and exact quotes beside the optional estimate', async () => {
    const fx = { convertedCadMinor: 215000, complete: true, unavailable: [], effectiveDate: '2026-10-30', provider: 'frankfurter', baseCurrency: 'EUR', rates: { CAD: '1.4821', CNY: '8.0412' } };
    const fxSnapshot = { ...snapshot, fx };
    const fxReport = { ...report, ...fxSnapshot, fx };
    expect(normalizeReport(fxReport, normalizeSnapshot(fxSnapshot)!)).toMatchObject({ fx: { effectiveDate: '2026-10-30', provider: 'frankfurter', baseCurrency: 'EUR', rates: { CAD: '1.4821', CNY: '8.0412' } } });
    const api = (async (path: string) => path.startsWith('/api/wealth/report') ? fxReport : fxSnapshot) as LedgerApi;
    const view = await mount(api);
    try {
      expect(view.node.textContent).toContain('Rate source: Frankfurter');
      expect(view.node.textContent).toContain('Effective 2026-10-30');
      expect(view.node.textContent).toContain('1 EUR = 1.4821 CAD');
      expect(view.node.textContent).toContain('1 EUR = 8.0412 CNY');
      const toggle = view.node.querySelector('input[type="checkbox"]') as HTMLInputElement | null;
      expect(toggle).toBeTruthy();
      await act(async () => { toggle?.click(); });
      expect(view.node.textContent).toContain('CAD conversion is dated 2026-10-30 by Frankfurter.');
      expect(view.node.textContent).toContain('$2,150.00');
    } finally { view.close(); }
  });

  it('keeps the CAD estimate unavailable when the server has no FX provenance', async () => {
    const fx = { convertedCadMinor: null, complete: false, unavailable: ['CNY'], effectiveDate: null, provider: null, baseCurrency: null, rates: {} };
    const fxSnapshot = { ...snapshot, fx };
    const fxReport = { ...report, ...fxSnapshot, fx };
    const api = (async (path: string) => path.startsWith('/api/wealth/report') ? fxReport : fxSnapshot) as LedgerApi;
    const view = await mount(api);
    try {
      const toggle = view.node.querySelector('input[type="checkbox"]') as HTMLInputElement | null;
      await act(async () => { toggle?.click(); });
      expect(view.node.textContent).toContain('CAD estimate unavailable');
      expect(view.node.textContent).toContain('CAD conversion unavailable for CNY.');
      expect(view.node.textContent).not.toContain('Rate source:');
      expect(view.node.textContent).not.toContain('Effective 2026-10-30');
    } finally { view.close(); }
  });

  it('preserves history completeness and labels known subtotals without presenting them as full totals', async () => {
    const workerHistory = [
      { date: '2026-10-01', totals: { CAD: 0 }, convertedCadMinor: 0, complete: false, stale: true, missingData: ['Debt account'] },
      { date: '2026-10-31', totals: { CAD: 35000 }, convertedCadMinor: 35000, complete: true, stale: false, missingData: [] },
    ];
    const workerReport = { ...report, history: workerHistory };
    const normalized = normalizeReport(workerReport, normalizeSnapshot(snapshot)!);
    expect(normalized?.history).toMatchObject([{ complete: false }, { complete: true }]);
    const api = (async (path: string) => path.startsWith('/api/wealth/report') ? workerReport : snapshot) as LedgerApi;
    const view = await mount(api);
    try {
      const table = view.node.querySelector('table[aria-label="Net worth history"]');
      expect(table?.textContent).toContain('Coverage');
      expect(table?.textContent).toContain('Incomplete · known subtotal · 1 dated observation missing');
      expect(table?.textContent).not.toContain('Debt account');
      expect(table?.textContent).toContain('Complete');
      expect(view.node.querySelector('[role="img"]')?.getAttribute('aria-label')).toContain('incomplete known subtotals');
      expect(view.node.querySelectorAll('.wealth-history-bar.is-incomplete')).toHaveLength(1);
    } finally { view.close(); }
  });

  it('does not double-count a generic valuation gap already explained by a missing account', async () => {
    const workerFx = { convertedCadMinor: null, complete: false, unavailable: [], effectiveDate: '2026-11-02', provider: 'frankfurter', baseCurrency: 'EUR', rates: { CAD: '1.5', USD: '1.1' } };
    const workerReport = {
      ...report,
      ...snapshot,
      fx: workerFx,
      missingData: ['account:debt-account', 'valuation:CAD'],
      history: [{ date: '2026-11-02', totals: { CAD: 1000 }, convertedCadMinor: null, complete: false, stale: false, missingData: ['account:debt-account', 'valuation:CAD'] }],
    };
    const normalized = normalizeReport(workerReport, normalizeSnapshot({ ...snapshot, fx: workerFx })!);
    expect(normalized?.coverage.message).toBe('1 dated value still need review.');
    expect(normalized?.history[0]?.missingData).toEqual(['account:debt-account']);
    const api = (async (path: string) => path.startsWith('/api/wealth/report') ? workerReport : { ...snapshot, fx: workerFx }) as LedgerApi;
    const view = await mount(api);
    try {
      expect(view.node.textContent).toContain('1 dated value still need review.');
      expect(view.node.textContent).not.toContain('2 dated values need review.');
      expect(view.node.textContent).not.toContain('CAD conversion unavailable');
    } finally { view.close(); }
  });

  it('plots negative net-worth history below zero instead of mirroring it positive', async () => {
    const signedReport = {
      ...report,
      history: [
        { date: '2026-10-01', totals: { CAD: -10000 }, convertedCadMinor: -10000, complete: true, stale: false, missingData: [] },
        { date: '2026-10-31', totals: { CAD: 20000 }, convertedCadMinor: 20000, complete: true, stale: false, missingData: [] },
      ],
    };
    const api = (async (path: string) => path.startsWith('/api/wealth/report') ? signedReport : snapshot) as LedgerApi;
    const view = await mount(api);
    try {
      const bars = [...view.node.querySelectorAll('.wealth-history-bar')];
      const negative = bars.find((bar) => bar.classList.contains('is-negative')) as HTMLElement | undefined;
      const positive = bars.find((bar) => !bar.classList.contains('is-negative')) as HTMLElement | undefined;
      expect(negative).toBeTruthy();
      expect(negative?.style.top).toBe('50%');
      expect(positive?.style.bottom).toBe('50%');
      expect(view.node.querySelector('.wealth-history-track.is-signed')).toBeTruthy();
      expect(view.node.querySelector('[role="img"]')?.getAttribute('aria-label')).toContain('Negative values extend below zero');
      expect(view.node.querySelector('table[aria-label="Net worth history"]')?.textContent).toContain('-$100.00');
    } finally { view.close(); }
  });

  it('shows an explicitly observed zero holdings balance without inventing one for unknown accounts', async () => {
    const zeroHoldingsSnapshot = {
      ...snapshot,
      accounts: [
        { id: 'zero-holdings', name: 'Zero holdings', kind: 'brokerage', mode: 'holdings', currency: 'CAD', amountMinor: 0 },
        { id: 'unknown-holdings', name: 'Unknown holdings', kind: 'brokerage', mode: 'holdings', currency: 'CAD', amountMinor: null },
      ],
      positions: [],
      cash: [],
      totalByCurrency: {},
      totalStatusByCurrency: {},
    };
    const zeroHoldingsReport = { ...report, ...zeroHoldingsSnapshot, history: [] };
    const api = (async (path: string) => path.startsWith('/api/wealth/report') ? zeroHoldingsReport : zeroHoldingsSnapshot) as LedgerApi;
    const view = await mount(api);
    try {
      const zeroRow = [...view.node.querySelectorAll('.wealth-account-row')].find((row) => row.textContent?.includes('Zero holdings'));
      const unknownRow = [...view.node.querySelectorAll('.wealth-account-row')].find((row) => row.textContent?.includes('Unknown holdings'));
      expect(zeroRow?.textContent).toContain('$0.00');
      expect(zeroRow?.textContent).toContain('Observed zero balance');
      expect(zeroRow?.textContent).not.toContain('Unavailable');
      expect(unknownRow?.textContent).toContain('Unavailable');
    } finally { view.close(); }
  });

  it('renders household cash-flow categories when the report provides separate flow lanes', async () => {
    const householdReport = { ...report, cashFlows: undefined, householdCashFlows: [{ sourceId: 'bank-1', date: '2026-10-12', accountId: 'brokerage', money: { currency: 'CAD', amountMinor: 4200 }, bankKind: 'expense', category: 'Groceries', classification: 'ambiguous', includedInPerformance: false, reason: 'Household category' }], investmentCashFlows: [] };
    const api = (async (path: string) => path.startsWith('/api/wealth/report') ? householdReport : snapshot) as LedgerApi;
    const view = await mount(api);
    try { const cashFlow = [...view.node.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Cash flow'); expect(cashFlow).toBeTruthy(); await act(async () => { cashFlow?.click(); }); expect(view.node.textContent).toContain('Household cash flow'); expect(view.node.textContent).toContain('Groceries'); expect(view.node.textContent).toContain('Money out'); } finally { view.close(); }
  });

  it('drills into standalone wealth events without requiring a bank transaction', async () => {
    const eventReport = { ...report, cashFlows: undefined, householdCashFlows: [{ sourceId: 'wealth-dividend-1', date: '2026-10-12', accountId: 'brokerage', money: { currency: 'CAD', amountMinor: 4200 }, eventKind: 'dividend', kind: 'contribution', classification: 'ambiguous', includedInPerformance: false, reason: 'Recorded investment income' }], investmentCashFlows: [] };
    const api = (async (path: string) => path.startsWith('/api/wealth/report') ? eventReport : snapshot) as LedgerApi; const view = await mount(api);
    try { const cashFlow = [...view.node.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Cash flow'); await act(async () => { cashFlow?.click(); }); const detail = [...view.node.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'View wealth event'); expect(detail).toBeTruthy(); await act(async () => { detail?.click(); }); expect(view.node.textContent).toContain('Wealth ledger event'); expect(view.node.textContent).toContain('dividend'); } finally { view.close(); }
  });

  it('counts standalone investment income and withholding in household cash-flow totals', async () => {
    const eventReport = {
      ...report,
      cashFlows: undefined,
      householdCashFlows: [
        { sourceId: 'wealth-dividend-1', date: '2026-10-12', accountId: 'brokerage', money: { currency: 'CAD', amountMinor: 4200 }, eventKind: 'dividend', kind: 'contribution', classification: 'ambiguous', includedInPerformance: false, reason: 'Recorded investment income' },
        { sourceId: 'wealth-withholding-1', date: '2026-10-12', accountId: 'brokerage', money: { currency: 'CAD', amountMinor: 100 }, eventKind: 'withholding', kind: 'withdrawal', classification: 'ambiguous', includedInPerformance: false, reason: 'Recorded withholding' },
      ],
      investmentCashFlows: [],
    };
    const api = (async (path: string) => path.startsWith('/api/wealth/report') ? eventReport : snapshot) as LedgerApi;
    const view = await mount(api);
    try {
      await clickButton(view.node, 'Cash flow');
      expect(view.node.textContent).toContain('Money in$42.00 CAD');
      expect(view.node.textContent).toContain('Money out$1.00 CAD');
      expect(view.node.textContent).toContain('Net cash flow$41.00 CAD');
      expect(view.node.textContent).toContain('Type');
      expect(view.node.textContent).toContain('+CAD\u00a042.00');
      expect(view.node.textContent).toContain('−CAD\u00a01.00');
      expect(view.node.textContent).toContain('Dividend');
      expect(view.node.textContent).toContain('Withholding');
      expect(view.node.textContent).toContain('Income');
      expect(view.node.textContent).toContain('Withholding');
    } finally { view.close(); }
  });

  it('adds standalone investment income and deduplicates its linked bank record', async () => {
    const eventReport = {
      ...report,
      cashFlows: undefined,
      householdCashFlows: [{ sourceId: 'bank-fee', transactionId: 'txn-fee', linkedWealthSourceId: 'wealth-fee', date: '2026-10-12', accountId: 'brokerage', money: { currency: 'CAD', amountMinor: 100 }, bankKind: 'fee', category: 'Brokerage fee', classification: 'ambiguous', includedInPerformance: false, reason: 'Linked investment fee' }],
      investmentCashFlows: [
        { sourceId: 'wealth-dividend', date: '2026-10-10', accountId: 'brokerage', money: { currency: 'CAD', amountMinor: 4200 }, eventKind: 'dividend', direction: 'inflow', kind: 'contribution', classification: 'ambiguous', includedInPerformance: false, reason: 'Standalone wealth dividend' },
        { sourceId: 'wealth-fee', linkedWealthSourceId: 'wealth-fee', date: '2026-10-12', accountId: 'brokerage', money: { currency: 'CAD', amountMinor: 100 }, eventKind: 'fee', direction: 'outflow', kind: 'withdrawal', classification: 'ambiguous', includedInPerformance: false, reason: 'Linked investment fee' },
      ],
    };
    const api = (async (path: string) => path.startsWith('/api/wealth/report') ? eventReport : snapshot) as LedgerApi;
    const view = await mount(api);
    try {
      await clickButton(view.node, 'Cash flow');
      expect(view.node.textContent).toContain('Money in$42.00 CAD');
      expect(view.node.textContent).toContain('Money out$1.00 CAD');
      expect(view.node.textContent).toContain('Net cash flow$41.00 CAD');
      expect(view.node.textContent).toContain('Dividend');
      expect(view.node.textContent).toContain('Brokerage fee');
      expect(view.node.querySelectorAll('tbody tr')).toHaveLength(2);
      const wealthDetail = [...view.node.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'View wealth event');
      expect(wealthDetail).toBeTruthy();
      await act(async () => { wealthDetail?.click(); });
      expect(view.node.textContent).toContain('Wealth ledger event');
    } finally { view.close(); }
  });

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

  it('shows explicit investment contributions from the investment flow lane', async () => {
    const investmentReport = {
      ...report,
      cashFlows: undefined,
      householdCashFlows: [],
      investmentCashFlows: [{ sourceId: 'wealth-contribution-1', date: '2026-10-12', accountId: 'brokerage', money: { currency: 'CAD', amountMinor: 10000 }, direction: 'inflow', kind: 'contribution', classification: 'external_contribution', includedInPerformance: true, reason: 'Explicit contribution' }],
    };
    const api = (async (path: string) => path.startsWith('/api/wealth/report') ? investmentReport : snapshot) as LedgerApi;
    const view = await mount(api);
    try {
      await clickButton(view.node, 'Cash flow');
      expect(view.node.textContent).toContain('External investment flows$100.00 CAD in');
    } finally { view.close(); }
  });

  it('keeps an empty ledger actionable so the first account form opens', async () => {
    const api = (async (path: string) => path.startsWith('/api/wealth/report') ? emptyReport : emptySnapshot) as LedgerApi; const view = await mount(api);
    try { const first = [...view.node.querySelectorAll('button')].find((button) => button.textContent?.includes('Add your first account')); expect(first).toBeTruthy(); await act(async () => { first?.click(); }); expect(view.node.textContent).toContain('Manual asset'); expect(view.node.querySelector('input[name="account-name"]')).toBeTruthy(); } finally { view.close(); }
  });

  it('keeps empty-ledger import reachable and preserves management after cancelling account setup', async () => {
    const api = (async (path: string) => path.startsWith('/api/wealth/report') ? emptyReport : emptySnapshot) as LedgerApi;
    const view = await mount(api);
    try {
      const importButton = [...view.node.querySelectorAll('button')].find((button) => button.textContent?.includes('Import a portfolio CSV'));
      expect(importButton).toBeTruthy();
      await act(async () => { importButton?.click(); });
      expect(view.node.textContent).toContain('Manage wealth accounts');
      expect(view.node.textContent).toContain('CSV activity import');
      const back = [...view.node.querySelectorAll('button')].find((button) => button.textContent?.includes('Back to Overview'));
      await act(async () => { back?.click(); });
      const first = [...view.node.querySelectorAll('button')].find((button) => button.textContent?.includes('Add your first account'));
      await act(async () => { first?.click(); });
      const close = view.node.querySelector('button[aria-label="Close account form"]') as HTMLButtonElement;
      expect(close).toBeTruthy();
      await act(async () => { close.click(); });
      expect(view.node.textContent).toContain('Manage wealth accounts');
      expect(view.node.textContent).toContain('CSV activity import');
      expect(view.node.querySelector('input[name="account-name"]')).toBeNull();
    } finally { view.close(); }
  });

  it('switches to investments and supports an account drilldown', async () => {
    const paths: string[] = []; const api = (async (path: string) => { paths.push(path); return path.startsWith('/api/wealth/report') ? report : snapshot; }) as LedgerApi; const view = await mount(api);
    try { const investments = [...view.node.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Investments'); expect(investments).toBeTruthy(); await act(async () => { investments?.click(); }); expect(view.node.textContent).toContain('Holdings'); expect(view.node.textContent).toContain('Modified Dietz'); const account = [...view.node.querySelectorAll('button')].find((button) => button.textContent?.includes('Questrade')); expect(account).toBeTruthy(); await act(async () => { account?.click(); await new Promise((resolve) => setTimeout(resolve, 0)); }); expect(paths.some((path) => path.startsWith('/api/wealth/events?accountId=brokerage'))).toBe(true); expect(paths.some((path) => path.startsWith('/api/wealth/valuations?accountId=brokerage'))).toBe(true); expect(view.node.textContent).toContain('SHOP'); expect(view.node.textContent).toContain('Valuation history'); } finally { view.close(); }
  });

  it('keeps known investment values available in currencies without missing prices', async () => {
    const unpriced = {
      ...etfSnapshot.positions[0],
      valuation: null,
      marketValueMinor: null,
      unrealizedGainMinor: null,
    };
    const mixed = { ...snapshot, positions: [...snapshot.positions, unpriced] };
    const view = await mount(captureApi([], mixed, { ...report, ...mixed }));
    try {
      await clickButton(view.node, 'Investments');
      const metrics = view.node.querySelector('.wealth-investment-metrics');
      expect(metrics?.textContent).toContain('$300.00 CAD');
      expect(metrics?.textContent).toContain('Unavailable USD');
      expect(metrics?.textContent).toContain('$60.00 CAD');
      const holding = [...view.node.querySelectorAll('.wealth-holding-row')].find((row) => row.textContent?.includes('VTI'));
      expect(holding?.textContent).toContain('Add a dated price');
    } finally { view.close(); }
  });

  it('scopes security drilldown history to the selected instrument', async () => {
    const view = await mount(securityHistoryApi());
    try {
      await clickButton(view.node, 'Investments');
      const holding = [...view.node.querySelectorAll('button')].find((button) => button.textContent?.includes('TSX:SHOP'));
      expect(holding).toBeTruthy();
      await act(async () => { (holding as HTMLButtonElement).click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
      const eventTable = tableByCaption(view.node, 'Account event history');
      const valuationTable = tableByCaption(view.node, 'Account valuation history');
      expect(eventTable?.textContent).toContain('SHOP');
      expect(eventTable?.textContent).not.toContain('VTI');
      expect(valuationTable?.textContent).toContain('SHOP');
      expect(valuationTable?.textContent).not.toContain('VTI');
    } finally { view.close(); }
  });

  it('requests server-scoped security history and retains its reversal controls', async () => {
    const paths: string[] = [];
    const base = securityHistoryApi();
    const api = (async (path: string) => {
      paths.push(path);
      if (path.startsWith('/api/wealth/events?accountId=brokerage')) return { revision: 7, events: [{ id: 'undo', sourceId: 'undo', date: '2026-10-03', kind: 'reversal', targetSourceId: 'shop-event' }] };
      return base(path);
    }) as LedgerApi;
    const view = await mount(api);
    try {
      await clickButton(view.node, 'Investments');
      const security = [...view.node.querySelectorAll('button')].find(button => button.textContent?.includes('SHOP'));
      await act(async () => { security?.click(); await new Promise(resolve => setTimeout(resolve, 0)); });
      expect(paths.some(path => path.includes('instrumentKey=TSX%3ASHOP%3Astock%3ACAD'))).toBe(true);
      expect(tableByCaption(view.node, 'Account event history')?.textContent).toContain('Reversal');
    } finally { view.close(); }
  });

  it('fails and retries drilldown history when endpoint revisions do not match the snapshot', async () => {
    const revision = { value: 8 };
    const view = await mount(securityHistoryApi(revision));
    try {
      await clickButton(view.node, 'Investments');
      const holding = [...view.node.querySelectorAll('button')].find((button) => button.textContent?.includes('TSX:SHOP')) as HTMLButtonElement;
      expect(holding).toBeTruthy();
      await act(async () => { holding.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
      expect(view.node.textContent).toContain('Account history changed while loading');
      const retry = [...view.node.querySelectorAll('button')].find((button) => button.textContent?.includes('Retry history')) as HTMLButtonElement;
      expect(retry).toBeTruthy();
      revision.value = 7;
      await act(async () => { retry.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
      expect(view.node.textContent).toContain('Account event history');
      expect(view.node.textContent).toContain('Valuation history');
    } finally { view.close(); }
  });

  it('opens account history from the overview account breakdown', async () => {
    const paths: string[] = []; const api = (async (path: string) => { paths.push(path); return path.startsWith('/api/wealth/report') ? report : snapshot; }) as LedgerApi; const view = await mount(api);
    try { const account = [...view.node.querySelectorAll('button')].find((button) => button.textContent?.includes('Questrade')); expect(account).toBeTruthy(); await act(async () => { account?.click(); await new Promise((resolve) => setTimeout(resolve, 0)); }); expect(paths.some((path) => path.startsWith('/api/wealth/events?accountId=brokerage'))).toBe(true); expect(view.node.textContent).toContain('Valuation history'); } finally { view.close(); }
  });

  it('renders Modified Dietz separately for each source currency', async () => {
    const dietzReport = { ...report, modifiedDietzByCurrency: { CAD: { value: 0.1, available: true, reason: null }, USD: { value: null, available: false, reason: 'incomplete_flows' } } };
    const api = (async (path: string) => path.startsWith('/api/wealth/report') ? dietzReport : snapshot) as LedgerApi; const view = await mount(api);
    try { const investments = [...view.node.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Investments'); await act(async () => { investments?.click(); }); expect(view.node.textContent).toContain('Modified Dietz · CAD'); expect(view.node.textContent).toContain('Modified Dietz · USD'); expect(view.node.textContent).toContain('10.00%'); expect(view.node.textContent).toContain('Missing incomplete flows'); } finally { view.close(); }
  });

  it('renders server-authoritative per-currency allocation coverage', async () => {
    const allocationReport = { ...report, allocations: [{ currency: 'CAD', accountId: 'brokerage', kind: 'holding', instrument: { exchange: 'TSX', ticker: 'SHOP', type: 'stock', currency: 'CAD' }, valueMinor: 30000, share: 0.25, available: true }, { currency: 'CAD', accountId: 'brokerage', kind: 'cash', instrument: null, valueMinor: 5000, share: 0.05, available: true }] };
    const api = (async (path: string) => path.startsWith('/api/wealth/report') ? allocationReport : snapshot) as LedgerApi; const view = await mount(api);
    try { const investments = [...view.node.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Investments'); await act(async () => { investments?.click(); }); expect(view.node.textContent).toContain('25.00% CAD'); expect(view.node.textContent).toContain('Cash'); expect(view.node.textContent).toContain('$300.00'); } finally { view.close(); }
  });

  it('renders aggregate account allocation rows from the Worker response shape', async () => {
    const allocationReport = { ...report, allocations: [{ currency: 'CAD', accountId: 'brokerage', kind: 'aggregate', instrument: null, valueMinor: 100000, share: 1, available: true }] };
    const api = (async (path: string) => path.startsWith('/api/wealth/report') ? allocationReport : snapshot) as LedgerApi;
    const view = await mount(api);
    try {
      await clickButton(view.node, 'Investments');
      expect(view.node.textContent).toContain('Account total');
      expect(view.node.textContent).toContain('$1,000.00');
    } finally { view.close(); }
  });

  it('scopes investment cash to the selected account', async () => {
    const view = await mount(twoAccountApi());
    try { const investments = [...view.node.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Investments'); await act(async () => { investments?.click(); }); const account = [...view.node.querySelectorAll('button')].find((button) => button.textContent?.includes('Questrade')); expect(account).toBeTruthy(); await act(async () => { account?.click(); }); const cashMetric = [...view.node.querySelectorAll('.wealth-source-metric')].find((metric) => metric.textContent?.includes('Cash balances')); expect(cashMetric?.textContent).toContain('$50.00'); expect(cashMetric?.textContent).not.toContain('$999.00'); } finally { view.close(); }
  });

  it('does not present a partial currency lane as complete when an account value is missing', async () => {
    const api = (async (path: string) => path.startsWith('/api/wealth/report') ? incompleteCurrencyReport : incompleteCurrencySnapshot) as LedgerApi;
    const view = await mount(api);
    try {
      const cnyMetric = [...view.node.querySelectorAll('.wealth-source-metric')].find((metric) => metric.textContent?.includes('CNY total'));
      expect(cnyMetric?.textContent).toContain('Unavailable');
      expect(view.node.textContent).toContain('Unvalued CNY asset');
    } finally { view.close(); }
  });

  it('labels an empty debt bucket instead of treating it as unknown valuation', async () => {
    const api = (async (path: string) => path.startsWith('/api/wealth/report') ? manualOnlyReport : manualOnlySnapshot) as LedgerApi;
    const view = await mount(api);
    try {
      const subtotals = view.node.querySelector('.wealth-overview-subtotals');
      expect(subtotals?.textContent).toContain('No debts recorded');
      expect(subtotals?.textContent).not.toContain('Unavailable');
    } finally { view.close(); }
  });

  it.each([
    ['Record event', 'wealth-event-form-title', 'input[placeholder="SHOP"]', 'VTI'],
    ['Add dated value', 'wealth-valuation-form-title', 'input[placeholder="0.00"]', '123.45'],
  ])('keeps the %s draft while switching Wealth views', async (action, formTitle, field, value) => {
    const view = await mount(captureApi([], snapshot, report));
    try {
      const input = () => view.node.querySelector<HTMLInputElement>(`form[aria-labelledby="${formTitle}"] ${field}`);
      await clickButton(view.node, 'Add data');
      await clickButton(view.node, action);
      await act(async () => { setInputValue(input()!, value); });

      for (const destination of ['Investments', 'Cash flow', 'Manage accounts', '← Back to Overview']) {
        await clickButton(view.node, destination);
        expect(input()?.value, destination).toBe(value);
      }
    } finally { view.close(); }
  });

  it('keeps an account draft when leaving and reopening management', async () => {
    const view = await mount(captureApi([], snapshot, report));
    try {
      const name = () => view.node.querySelector<HTMLInputElement>('input[name="account-name"]');
      await clickButton(view.node, 'Manage accounts');
      await clickButton(view.node, 'Edit account');
      await act(async () => { setInputValue(name()!, 'Renamed brokerage'); });

      await clickButton(view.node, '← Back to Overview');
      expect(name()?.value).toBe('Renamed brokerage');
      await clickButton(view.node, 'Manage accounts');
      expect(name()?.value).toBe('Renamed brokerage');
      await clickButton(view.node, 'Investments');
      expect(view.node.querySelector('#wealth-management-title')).toBeNull();
      expect(name()?.value).toBe('Renamed brokerage');
    } finally { view.close(); }
  });

  it('keeps an open form while validating a changed report period', async () => {
    const api = (async (path: string) => path.startsWith('/api/wealth/report') ? report : snapshot) as LedgerApi;
    const view = await mount(api);
    try {
      const accounts = [...view.node.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Manage accounts');
      await act(async () => { accounts?.click(); });
      const add = [...view.node.querySelectorAll('button')].find((button) => button.textContent?.includes('Add account'));
      await act(async () => { add?.click(); });
      const from = view.node.querySelector('input[aria-label="Report start date"]') as HTMLInputElement;
      await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(from, '2999-01-01'); from.dispatchEvent(new Event('input', { bubbles: true })); from.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((resolve) => setTimeout(resolve, 0)); });
      expect(view.node.querySelector('input[name="account-name"]')).toBeTruthy();
      expect(view.node.textContent).toContain('Choose a start date on or before the end date.');
    } finally { view.close(); }
  });

  it('fails closed when snapshot and report revisions differ', async () => {
    const api = (async (path: string) => path.startsWith('/api/wealth/report') ? { ...report, revision: 8 } : snapshot) as LedgerApi; const view = await mount(api);
    try { expect(view.node.textContent).toContain('Wealth data changed while loading'); expect(view.node.textContent).not.toContain('Net worth at a glance'); } finally { view.close(); }
  });

  it('opens the account form and sends a manual asset without echoing quote secrets', async () => {
    const writes: CapturedWrite[] = []; const view = await mount(captureApi(writes, snapshot, report));
    try {
      await clickButton(view.node, 'Manage accounts');
      await clickButton(view.node, 'Add account');
      expect(view.node.textContent).toContain('Manual asset');
      expect(view.node.textContent).toContain('Aggregate value');
      const name = view.node.querySelector('input[name="account-name"]') as HTMLInputElement;
      expect(name).toBeTruthy();
      await act(async () => { setInputValue(name, 'Home'); });
      const amount = view.node.querySelector('input[placeholder="0.00"]') as HTMLInputElement;
      await act(async () => { setInputValue(amount, '1000'); });
      const save = [...view.node.querySelectorAll('button')].find((button) => button.textContent?.includes('Save account')) as HTMLButtonElement;
      await act(async () => { save.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
      expect(writes[0]).toMatchObject({ path: '/api/wealth/accounts', body: { expectedRevision: 7 } });
      expect(writes[1]).toMatchObject({ path: '/api/wealth/valuations', body: { expectedRevision: 8, asOf: expect.any(String) } });
      expect(view.node.textContent).not.toContain('demo-alpha-vantage-secret');
    } finally { view.close(); }
  });

  it('sends a newly created aggregate value with the chosen effective date', async () => {
    const writes: CapturedWrite[] = [];
    const api = (async (path: string, init?: RequestInit) => {
      if (init) {
        writes.push({ path, body: JSON.parse(String(init.body)) as Record<string, unknown> });
        return path === '/api/wealth/accounts' ? { revision: 1, initialValuation: { asOf: '2026-11-02', priceMinor: 150000 } } : { revision: 2 };
      }
      return path.startsWith('/api/wealth/report') ? emptyReport : emptySnapshot;
    }) as LedgerApi;
    const view = await mount(api);
    try {
      await clickButton(view.node, 'Add your first account');
      const name = view.node.querySelector('input[name="account-name"]') as HTMLInputElement;
      const amount = view.node.querySelector('input[placeholder="0.00"]') as HTMLInputElement;
      const date = view.node.querySelector('form.wealth-form input[type="date"]') as HTMLInputElement;
      await act(async () => { setInputValue(name, 'Past savings'); setInputValue(amount, '1500'); setInputValue(date, '2026-11-02'); });
      await clickButton(view.node, 'Save account');
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
      expect(writes).toHaveLength(1);
      expect(writes[0]).toMatchObject({ path: '/api/wealth/accounts', body: { amountMinor: 150000, asOf: '2026-11-02' } });
    } finally { view.close(); }
  });

  it('preserves an inactive account flag when editing an account', async () => {
    const inactiveSnapshot = { ...snapshot, accounts: [{ ...snapshot.accounts[0], active: false }] };
    const inactiveReport = { ...report, ...inactiveSnapshot };
    const writes: CapturedWrite[] = [];
    const view = await mount(captureApi(writes, inactiveSnapshot, inactiveReport));
    try {
      await clickButton(view.node, 'Manage accounts');
      await clickButton(view.node, 'Edit account');
      const form = view.node.querySelector('form.wealth-form') as HTMLFormElement;
      const date = form.querySelector('input[type="date"]') as HTMLInputElement;
      await act(async () => { setInputValue(date, '2026-10-31'); });
      await clickButton(view.node, 'Save account');
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
      expect(writes[0]).toMatchObject({ path: '/api/wealth/accounts', body: { active: false } });
    } finally { view.close(); }
  });

  it('keeps debt accounts aggregate-only', async () => {
    const view = await mount(captureApi([], manualOnlySnapshot, manualOnlyReport));
    try {
      await clickButton(view.node, 'Manage accounts');
      await clickButton(view.node, 'Add account');
      const kind = [...view.node.querySelectorAll('select')].find((select) => [...select.options].some((option) => option.value === 'debt')) as HTMLSelectElement;
      await act(async () => { kind.value = 'debt'; kind.dispatchEvent(new Event('change', { bubbles: true })); });
      const representation = [...view.node.querySelectorAll('select')].find((select) => [...select.options].some((option) => option.value === 'holdings')) as HTMLSelectElement;
      expect(representation.disabled).toBe(true);
      expect(representation.value).toBe('aggregate');
    } finally { view.close(); }
  });

  it('guides an aggregate brokerage into holdings with an opening cash event', async () => {
    const writes: CapturedWrite[] = []; const view = await mount(captureApi(writes, aggregateBrokerageSnapshot, aggregateBrokerageReport));
    try {
      await clickButton(view.node, 'Manage accounts');
      await clickButton(view.node, 'Edit account');
      const mode = [...view.node.querySelectorAll('select')].find((select) => [...select.options].some((option) => option.value === 'holdings')) as HTMLSelectElement;
      await act(async () => { mode.value = 'holdings'; mode.dispatchEvent(new Event('input', { bubbles: true })); mode.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((resolve) => setTimeout(resolve, 0)); });
      expect(mode.value).toBe('holdings');
      expect(view.node.textContent).toContain('Opening cash for holdings');
      const openingCash = [...view.node.querySelectorAll('label')].find((label) => label.textContent?.startsWith('Opening cash for holdings'))?.querySelector('input') as HTMLInputElement;
      await act(async () => { setInputValue(openingCash, '2500'); await new Promise((resolve) => setTimeout(resolve, 0)); });
      await clickButton(view.node, 'Save account');
      expect(writes).toHaveLength(1);
      expect(writes[0]).toMatchObject({ path: '/api/wealth/accounts', body: { id: 'brokerage', mode: 'holdings', expectedRevision: 7, modeTransition: { effectiveDate: expect.any(String), openingCashMinor: 250000 } } });
    } finally { view.close(); }
  });

  it('supports an aggregate-to-holdings opening position without opening cash', async () => {
    const writes: CapturedWrite[] = []; const view = await mount(captureApi(writes, aggregateBrokerageSnapshot, aggregateBrokerageReport));
    try {
      await clickButton(view.node, 'Manage accounts');
      await clickButton(view.node, 'Edit account');
      const form = view.node.querySelector('form.wealth-form') as HTMLFormElement;
      const mode = [...form.querySelectorAll('select')].find((select) => [...select.options].some((option) => option.value === 'holdings')) as HTMLSelectElement;
      await act(async () => { mode.value = 'holdings'; mode.dispatchEvent(new Event('change', { bubbles: true })); });
      const ticker = form.querySelector('input[placeholder="SHOP"]') as HTMLInputElement;
      const quantity = form.querySelector('input[placeholder="0"]') as HTMLInputElement;
      const exchange = form.querySelector('input[list="wealth-opening-exchanges"]') as HTMLInputElement;
      const type = [...form.querySelectorAll('select')].find((select) => [...select.options].some((option) => option.value === 'etf')) as HTMLSelectElement;
      await act(async () => { setInputValue(exchange, 'NYSE ARCA'); setInputValue(ticker, 'VTI'); setInputValue(quantity, '3'); type.value = 'etf'; type.dispatchEvent(new Event('change', { bubbles: true })); });
      await clickButton(view.node, 'Save account');
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
      expect(writes).toHaveLength(1);
      expect(writes[0]).toMatchObject({ path: '/api/wealth/accounts', body: { mode: 'holdings', modeTransition: { effectiveDate: expect.any(String), openingPositions: [{ instrument: { exchange: 'NYSE ARCA', ticker: 'VTI', type: 'etf', currency: 'CAD' }, quantity: '3' }] } } });
      expect((writes[0].body.modeTransition as Record<string, unknown>).openingCashMinor).toBeUndefined();
    } finally { view.close(); }
  });

  it('switches holdings to aggregate with one atomic opening-value request', async () => {
    const writes: CapturedWrite[] = []; const view = await mount(captureApi(writes, snapshot, report));
    try {
      await clickButton(view.node, 'Manage accounts');
      await clickButton(view.node, 'Edit account');
      const form = view.node.querySelector('form.wealth-form') as HTMLFormElement;
      const mode = [...form.querySelectorAll('select')].find((select) => [...select.options].some((option) => option.value === 'aggregate')) as HTMLSelectElement;
      await act(async () => { mode.value = 'aggregate'; mode.dispatchEvent(new Event('change', { bubbles: true })); });
      const date = form.querySelector('input[type="date"]') as HTMLInputElement;
      const value = [...form.querySelectorAll('input[placeholder="0.00"]')].at(-1) as HTMLInputElement;
      await act(async () => { setInputValue(date, '2026-11-01'); setInputValue(value, '1800'); });
      await clickButton(view.node, 'Save account');
      expect(writes).toHaveLength(1);
      expect(writes[0]).toMatchObject({ path: '/api/wealth/accounts', body: { id: 'brokerage', mode: 'aggregate', amountMinor: 180000, expectedRevision: 7, modeTransition: { effectiveDate: '2026-11-01', openingValueMinor: 180000 } } });
    } finally { view.close(); }
  });

  it('keeps an atomic mode transition draft stable after a revision conflict', async () => {
    const writes: CapturedWrite[] = [];
    const view = await mount(revisionConflictApi(writes));
    try {
      await clickButton(view.node, 'Manage accounts');
      await clickButton(view.node, 'Edit account');
      const mode = [...view.node.querySelectorAll('select')].find((select) => [...select.options].some((option) => option.value === 'holdings')) as HTMLSelectElement;
      await act(async () => { mode.value = 'holdings'; mode.dispatchEvent(new Event('change', { bubbles: true })); });
      const openingCash = [...view.node.querySelectorAll('label')].find((label) => label.textContent?.startsWith('Opening cash for holdings'))?.querySelector('input') as HTMLInputElement;
      await act(async () => { setInputValue(openingCash, '2500'); });
      const save = [...view.node.querySelectorAll('button')].find((button) => button.textContent?.includes('Save account')) as HTMLButtonElement;
      await act(async () => { save.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
      expect(view.node.textContent).toContain('data changed while the form was open');
      await act(async () => { save.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
      expect(writes).toHaveLength(2);
      expect(writes[1].body).toEqual(writes[0].body);
      expect(writes.every((write) => write.path === '/api/wealth/accounts')).toBe(true);
    } finally { view.close(); }
  });

  it('explains permission failures and offers a retry action', async () => {
    const api = (async () => { throw new Error('Wealth access is not enabled for this ledger.'); }) as LedgerApi; const view = await mount(api);
    try { expect(view.node.textContent).toContain('Wealth access is not enabled'); expect([...view.node.querySelectorAll('button')].some((button) => button.textContent?.includes('Try again'))).toBe(true); } finally { view.close(); }
  });
});
