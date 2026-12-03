// @vitest-environment jsdom
import { IdentityResponse as Response, privateFetchSpy } from './helpers/web-session';

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function jsonResponse(value: unknown) {
  return new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } });
}

function partialConversionReport(url: URL) {
  const target = url.searchParams.get('reportingCurrency');
  return {
    ledgerId: 'personal',
    asOf: '2026-10-14T12:00:00.000Z',
    timeBasis: 'accounting_date',
    timeZone: 'America/Toronto',
    from: url.searchParams.get('from'),
    to: url.searchParams.get('to'),
    includeProvisional: url.searchParams.get('includeProvisional') === 'true',
    currencyTotals: [
      { currency: 'USD', confirmedMinorUnits: 8000, provisionalMinorUnits: 0, confirmedCount: 1, provisionalCount: 0 },
      { currency: 'JPY', confirmedMinorUnits: 2000, provisionalMinorUnits: 0, confirmedCount: 1, provisionalCount: 0 },
    ],
    dailyTotals: [
      { date: '2026-10-10', currency: 'USD', confirmedMinorUnits: 8000, provisionalMinorUnits: 0 },
      { date: '2026-10-11', currency: 'JPY', confirmedMinorUnits: 2000, provisionalMinorUnits: 0 },
    ],
    reportingCurrency: target,
    convertedTotals: target ? { confirmedMinorUnits: 3456, provisionalMinorUnits: 0, confirmedCount: 1, provisionalCount: 0 } : null,
    convertedDailyTotals: target ? [{ date: '2026-10-10', confirmedMinorUnits: 3456, provisionalMinorUnits: 0 }] : [],
    fx: {
      provider: 'frankfurter', complete: false,
      unavailableSourceCurrencies: ['JPY'],
      lockedDateCount: 2,
      observedDateRange: { earliest: '2026-10-10', latest: '2026-10-10' },
      chineseBankBand: target ? { eligible: true, currency: 'CAD', baseMinorUnits: 3400, lowerMinorUnits: 3350, upperMinorUnits: 3450, percentageBasisPoints: 150 } : null,
    },
    reviewCount: 0,
    excludedCount: 0,
    sourceCoverage: { statement: 2 },
  };
}

function installPartialConversionFetch(reportCalls: URL[], override?: (report: ReturnType<typeof partialConversionReport>) => ReturnType<typeof partialConversionReport>) {
  privateFetchSpy().mockImplementation(async (input) => {
    const url = new URL(String(input), 'https://ledger.example.test');
    if (url.pathname === '/api/accounts') return jsonResponse({ accounts: [{ id: 'usd-account', name: 'USD account', institution: 'Bank of China', currency: 'USD', kind: 'chequing', status: 'import_only', last_synced_at: null, plaid_item_id: null }] });
    if (url.pathname === '/api/preferences') return jsonResponse({ reportingTimezone: 'America/Toronto', weekStart: 1, preferredCurrency: 'CAD', revision: 4 });
    if (url.pathname === '/api/reports/summary') {
      reportCalls.push(url);
      const report = partialConversionReport(url);
      return jsonResponse(report.reportingCurrency && override ? override(report) : report);
    }
    return jsonResponse({ transactions: [
      { id: 'usd-row', account_id: 'usd-account', date: '2026-10-10', merchant: 'USD row', amount_minor: -8000, currency: 'USD', category: 'Other', kind: 'expense', status: 'confirmed', source: 'statement', fingerprint: 'usd-row' },
      { id: 'jpy-row', account_id: 'usd-account', date: '2026-10-11', merchant: 'JPY row', amount_minor: -2000, currency: 'JPY', category: 'Other', kind: 'expense', status: 'confirmed', source: 'statement', fingerprint: 'jpy-row' },
    ] });
  });
}

async function renderOverview(root: Root, settleCount: number) {
  await act(async () => {
    root.render(createElement(App));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  for (let attempt = 0; attempt < settleCount; attempt += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

function assertPartialConversionOverview(container: HTMLDivElement, reportCalls: URL[]) {
  expect(reportCalls.some((url) => url.searchParams.get('reportingCurrency') === 'CAD')).toBe(true);
  const primaryAmount = container.querySelector('.spending-summary > .spending-amounts dd');
  expect(primaryAmount).not.toBeNull();
  expect(primaryAmount!.textContent).toBe('34.56');
  const chartLegend = container.querySelector('.chart-legend');
  expect(chartLegend).not.toBeNull();
  expect(chartLegend!.textContent).toContain('CAD');
  const sourceNote = container.querySelector('.currency-conversion-note');
  expect(sourceNote).not.toBeNull();
  expect(container.querySelector('.spending-summary .currency-conversion-note')).toBe(sourceNote);
  expect(sourceNote!.textContent).toContain('Covered source amounts');
  expect(sourceNote!.textContent).toContain('USD');
  expect(sourceNote!.textContent).toContain('80.00');
  expect(sourceNote!.textContent).toContain('Some entries in JPY lack dated rates');
  expect([...container.querySelectorAll('.spending-source .spending-amount-row')].map((row) => row.textContent)).toEqual(['JPY2,000', 'USD80.00']);
  expect(container.textContent).toContain('Partial conversion');
  expect(container.textContent).toContain('Unavailable source currencies: JPY');
  const fxBand = container.querySelector('.fx-band');
  expect(fxBand).not.toBeNull();
  expect(fxBand!.textContent).toContain('$33.50 – $34.50 CAD');
  expect(fxBand!.textContent).toContain('±1.5% Chinese bank settlement estimate; CNY spending excluded');
  expect(fxBand!.getAttribute('aria-label')).toContain('CNY spending excluded');
}

describe('full-window Overview report', () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  afterEach(() => {
    if (root) {
      act(() => root?.unmount());
      root = null;
    }
    container?.remove();
    container = null;
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  async function settle() {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  it('uses full-window totals and daily data instead of the bounded transaction list', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true }).setSystemTime(new Date('2026-10-14T16:00:00Z'));
    const reportCalls: URL[] = [];
    privateFetchSpy().mockImplementation(async (input) => {
      const url = new URL(String(input), 'https://ledger.example.test');
      if (url.pathname === '/api/accounts') {
        return jsonResponse({ accounts: [{ id: 'usd-account', name: 'USD account', institution: 'Synthetic bank', currency: 'USD', kind: 'chequing', status: 'import_only', last_synced_at: null, plaid_item_id: null }] });
      }
      if (url.pathname === '/api/reports/summary') {
        reportCalls.push(url);
        const includeProvisional = url.searchParams.get('includeProvisional') === 'true';
        const provisionalAmount = (amount: number) => includeProvisional ? amount : 0;
        return jsonResponse({
          ledgerId: 'personal',
          asOf: '2026-10-14T12:00:00.000Z',
          timeBasis: 'accounting_date',
          timeZone: 'America/Toronto',
          from: url.searchParams.get('from'),
          to: url.searchParams.get('to'),
          includeProvisional,
          currencyTotals: [
            { currency: 'CAD', confirmedMinorUnits: 100_000, provisionalMinorUnits: provisionalAmount(3_000), confirmedCount: 501, provisionalCount: provisionalAmount(1) },
            { currency: 'USD', confirmedMinorUnits: 20_000, provisionalMinorUnits: provisionalAmount(500), confirmedCount: 1, provisionalCount: provisionalAmount(1) },
          ],
          dailyTotals: [
            { date: '2026-10-05', currency: 'USD', confirmedMinorUnits: 20_000, provisionalMinorUnits: provisionalAmount(500) },
            { date: '2026-10-12', currency: 'CAD', confirmedMinorUnits: 100_000, provisionalMinorUnits: provisionalAmount(3_000) },
          ],
          reviewCount: 7,
          excludedCount: 4,
          sourceCoverage: { statement: 501 },
        });
      }
      return jsonResponse({ transactions: [{ id: 'bounded-row', account_id: 'usd-account', date: '2026-10-12', merchant: 'Only visible page row', amount_minor: -100, currency: 'CAD', category: 'Other', kind: 'expense', status: 'confirmed', source: 'statement', fingerprint: 'bounded-row' }] });
    });

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(createElement(App));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await settle();

    expect(reportCalls).toHaveLength(1);
    expect(reportCalls[0].pathname).toBe('/api/reports/summary');
    expect(reportCalls[0].searchParams.get('from')).toMatch(/^\d{4}-\d{2}-01$/);
    expect(reportCalls[0].searchParams.get('to')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(reportCalls[0].searchParams.get('timeZone')).toBe('America/Toronto');
    expect(reportCalls[0].searchParams.get('includeProvisional')).toBe('false');
    expect(container.querySelector('.spending-amount-row dd')!.textContent).toBe('1,000.00');
    expect(container.querySelector('.spending-amounts')!.textContent).toContain('USD200.00');
    expect(container.querySelector('.chart-legend')!.textContent).toContain('USD');
    expect(container.querySelector('.review-callout')!.textContent).toBe('7 records need review');

    const provisionalToggle = container.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(provisionalToggle).not.toBeNull();
    await act(async () => {
      provisionalToggle?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await settle();

    expect(reportCalls).toHaveLength(2);
    expect(reportCalls[1].searchParams.get('includeProvisional')).toBe('true');
    expect(container.querySelector('.spending-amount-row dd')!.textContent).toBe('1,030.00');
  });

  it('makes a partial converted total primary while summarizing covered and unavailable source amounts', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true }).setSystemTime(new Date('2026-10-14T16:00:00Z'));
    const reportCalls: URL[] = [];
    installPartialConversionFetch(reportCalls);

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await renderOverview(root, 4);
    assertPartialConversionOverview(container, reportCalls);
  });

  it('shows unavailable conversion for the selected range and month when no records are covered', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true }).setSystemTime(new Date('2026-10-14T16:00:00Z'));
    installPartialConversionFetch([], (report) => ({
      ...report,
      convertedTotals: { confirmedMinorUnits: 0, provisionalMinorUnits: 0, confirmedCount: 0, provisionalCount: 0 },
      convertedDailyTotals: [],
      fx: { ...report.fx, unavailableSourceCurrencies: ['JPY', 'USD'], chineseBankBand: null },
    }));
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await renderOverview(root, 4);

    expect(container.querySelector('.spending-amount-row')!.textContent).toBe('CADUnavailable');
    expect(container.querySelector('.fx-report-status')!.textContent).toContain('JPY, USD');
    expect(container.querySelector('.chart-panel')!.textContent).toContain('Chart unavailable');
    expect(container.querySelector('.chart-data-table')).toBeNull();

    const dialog = container.querySelector('dialog.period-dialog')! as HTMLDialogElement;
    dialog.showModal = () => { dialog.open = true; };
    dialog.close = () => { dialog.open = false; };
    await act(async () => container!.querySelector<HTMLButtonElement>('.period-trigger')!.click());
    await act(async () => dialog.querySelector<HTMLButtonElement>('.period-options button')!.click());
    await settle();
    expect(container.querySelector('.summary-month')!.textContent).toBe('This month: unavailable');
  });

  it('keeps a valid zero for covered same-currency spending', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true }).setSystemTime(new Date('2026-10-14T16:00:00Z'));
    installPartialConversionFetch([], (report) => ({
      ...report,
      currencyTotals: [{ currency: 'CAD', confirmedMinorUnits: 0, provisionalMinorUnits: 0, confirmedCount: 2, provisionalCount: 0 }],
      convertedTotals: { confirmedMinorUnits: 0, provisionalMinorUnits: 0, confirmedCount: 2, provisionalCount: 0 },
      convertedDailyTotals: [{ date: '2026-10-10', confirmedMinorUnits: 0, provisionalMinorUnits: 0 }],
      fx: { ...report.fx, complete: true, unavailableSourceCurrencies: [], chineseBankBand: null },
    }));
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await renderOverview(root, 4);

    expect(container.querySelector('.spending-amount-row dd')!.textContent).toBe('0.00');
    expect(container.querySelector('.spending-summary')!.textContent).toContain('Complete conversion');
  });

  it('keeps refund direction in the chart and exposes a signed accessible data table', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true }).setSystemTime(new Date('2026-10-14T16:00:00Z'));
    privateFetchSpy().mockImplementation(async (input) => {
      const url = new URL(String(input), 'https://ledger.example.test');
      if (url.pathname === '/api/accounts') {
        return jsonResponse({ accounts: [{ id: 'cad-account', name: 'CAD account', institution: 'Synthetic bank', currency: 'CAD', kind: 'chequing', status: 'import_only', last_synced_at: null, plaid_item_id: null }] });
      }
      if (url.pathname === '/api/reports/summary') {
        return jsonResponse({
          ledgerId: 'personal', asOf: '2026-10-14T12:00:00.000Z', timeBasis: 'accounting_date', timeZone: 'America/Toronto',
          from: url.searchParams.get('from'), to: url.searchParams.get('to'), includeProvisional: false,
          currencyTotals: [{ currency: 'CAD', confirmedMinorUnits: -500, provisionalMinorUnits: 0, confirmedCount: 1, provisionalCount: 0 }],
          dailyTotals: [{ date: '2026-10-12', currency: 'CAD', confirmedMinorUnits: -500, provisionalMinorUnits: 0 }],
          reviewCount: 0, excludedCount: 0, sourceCoverage: { statement: 1 },
        });
      }
      return jsonResponse({ transactions: [{ id: 'refund-row', account_id: 'cad-account', date: '2026-10-12', merchant: 'Refund row', amount_minor: 500, currency: 'CAD', category: 'Other', kind: 'refund', status: 'confirmed', source: 'statement', fingerprint: 'refund-row' }] });
    });

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(createElement(App));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    for (let attempt = 0; attempt < 3; attempt += 1) await settle();

    expect(container.querySelector('.refund-bar')!.getAttribute('data-direction')).toBe('refund');
    const table = container.querySelector('.chart-data-table')!.textContent;
    expect(table).toContain('Refund');
    expect(table).toContain('-$5.00');
  });
});

