import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect } from 'vitest';
import type { LedgerApi } from '../src/domain/api';
import { WealthView } from '../src/components/wealth/WealthView';

export const snapshot = {
  asOf: '2026-10-31',
  accounts: [{ id: 'brokerage', name: 'Questrade', kind: 'brokerage', mode: 'holdings', currency: 'CAD' }],
  positions: [{
    accountId: 'brokerage', instrument: { exchange: 'TSX', ticker: 'SHOP', type: 'stock', currency: 'CAD' }, quantity: '2.5', costBasisMinor: 25000, basisKnown: true, realizedGainMinor: 1000,
    valuation: { accountId: 'brokerage', instrument: { exchange: 'TSX', ticker: 'SHOP', type: 'stock', currency: 'CAD' }, asOf: '2026-10-31', priceMinor: 12000, source: 'manual' }, marketValueMinor: 30000, unrealizedGainMinor: 5000,
  }],
  cash: [{ accountId: 'brokerage', currency: 'CAD', amountMinor: 5000 }], totalByCurrency: { CAD: 35000, CNY: 120000 }, totalStatusByCurrency: { CAD: 'complete', CNY: 'complete' }, revision: 7, fx: { convertedCadMinor: 215000, complete: true, unavailable: [] },
};
export const report = {
  ...snapshot,
  cashFlows: [{ sourceId: 'flow-1', date: '2026-10-01', accountId: 'brokerage', money: { currency: 'CAD', amountMinor: 1000 }, classification: 'external_contribution', includedInPerformance: true, reason: 'Explicit contribution' }],
  investmentCashFlows: [],
  modifiedDietz: { value: 0.12, available: true, reason: null },
  history: [{ date: '2026-10-01', totals: { CAD: 30000, CNY: 120000 }, convertedCadMinor: 210000 }, { date: '2026-10-31', totals: { CAD: 35000, CNY: 120000 }, convertedCadMinor: 215000 }],
};
export const emptySnapshot = { ...snapshot, accounts: [], positions: [], cash: [], totalByCurrency: {}, totalStatusByCurrency: {}, revision: 0 };
export const emptyReport = { ...report, ...emptySnapshot, cashFlows: [], history: [], modifiedDietz: { value: null, available: false, reason: 'missing_start_valuation' } };
export const incompleteCurrencySnapshot = {
  ...snapshot,
  accounts: [
    ...snapshot.accounts,
    { id: 'unvalued-cny', name: 'Unvalued CNY asset', kind: 'manual_asset', mode: 'aggregate', currency: 'CNY', valueState: 'missing', valueMinor: null },
    { id: 'known-cny', name: 'Known CNY asset', kind: 'manual_asset', mode: 'aggregate', currency: 'CNY', valueState: 'fresh', valueMinor: 10000 },
  ],
  totalByCurrency: { ...snapshot.totalByCurrency, CNY: 10000 },
  totalStatusByCurrency: { ...snapshot.totalStatusByCurrency, CNY: 'complete' },
};
export const incompleteCurrencyReport = { ...report, ...incompleteCurrencySnapshot };
export const aggregateBrokerageSnapshot = {
  ...snapshot,
  accounts: [{ id: 'brokerage', name: 'Questrade', kind: 'brokerage', mode: 'aggregate', currency: 'CAD', valueMinor: 100000, valueState: 'fresh', valueObservedAt: '2026-10-01' }],
  positions: [],
  cash: [],
  totalByCurrency: { CAD: 100000 },
  totalStatusByCurrency: { CAD: 'complete' },
};
export const aggregateBrokerageReport = { ...report, ...aggregateBrokerageSnapshot, cashFlows: [], householdCashFlows: [], investmentCashFlows: [], history: [] };
export const etfSnapshot = {
  ...snapshot,
  accounts: [{ id: 'brokerage', name: 'Questrade', kind: 'brokerage', mode: 'holdings', currency: 'USD' }],
  positions: [{ ...snapshot.positions[0], instrument: { exchange: 'NYSE ARCA', ticker: 'VTI', type: 'etf', currency: 'USD' }, valuation: { accountId: 'brokerage', instrument: { exchange: 'NYSE ARCA', ticker: 'VTI', type: 'etf', currency: 'USD' }, asOf: '2026-10-31', priceMinor: 12000, source: 'manual' }, marketValueMinor: 30000 }],
  cash: [{ accountId: 'brokerage', currency: 'USD', amountMinor: 5000 }],
  totalByCurrency: { USD: 35000 },
  totalStatusByCurrency: { USD: 'complete' },
};
export const etfReport = { ...report, ...etfSnapshot, cashFlows: [], householdCashFlows: [], investmentCashFlows: [], history: [] };
export const manualOnlySnapshot = { ...snapshot, accounts: [{ id: 'savings', name: 'Emergency savings', kind: 'manual_asset', mode: 'aggregate', currency: 'CAD', valueMinor: 150000, valueState: 'fresh' }], positions: [], cash: [], totalByCurrency: { CAD: 150000 }, totalStatusByCurrency: { CAD: 'complete' } };
export const manualOnlyReport = { ...report, ...manualOnlySnapshot, cashFlows: [], householdCashFlows: [], investmentCashFlows: [], history: [] };
export const twoAccountSnapshot = {
  ...snapshot,
  accounts: [...snapshot.accounts, { id: 'usd-brokerage', name: 'US brokerage', kind: 'brokerage', mode: 'holdings', currency: 'USD' }],
  cash: [...snapshot.cash, { accountId: 'usd-brokerage', currency: 'USD', amountMinor: 99900 }],
  totalByCurrency: { CAD: 35000, USD: 99900 },
  totalStatusByCurrency: { CAD: 'complete', USD: 'complete' },
};
export const twoAccountReport = { ...report, ...twoAccountSnapshot, cashFlows: [], householdCashFlows: [], investmentCashFlows: [], history: [] };

export function mount(api: LedgerApi, linkedAccounts: readonly { id: string; name: string; currency?: string }[] = []) {
  const node = document.createElement('div'); const root = createRoot(node); document.body.append(node);
  return act(async () => { root.render(createElement(WealthView, { api, linkedAccounts })); await new Promise((resolve) => setTimeout(resolve, 0)); return { node, close: () => { act(() => root.unmount()); node.remove(); } }; });
}

export type CapturedWrite = { path: string; body: Record<string, unknown> };

export function captureApi(writes: CapturedWrite[], snapshotValue: unknown, reportValue: unknown, responses: Record<string, unknown> = {}): LedgerApi {
  return (async (path: string, init?: RequestInit) => {
    if (init) { writes.push({ path, body: JSON.parse(String(init.body)) as Record<string, unknown> }); return { revision: 8 }; }
    if (Object.hasOwn(responses, path)) return responses[path];
    return path.startsWith('/api/wealth/report') ? reportValue : snapshotValue;
  }) as LedgerApi;
}

export function revisionConflictApi(writes: CapturedWrite[]): LedgerApi {
  let attempts = 0;
  return (async (path: string, init?: RequestInit) => {
    if (init && path === '/api/wealth/accounts') {
      writes.push({ path, body: JSON.parse(String(init.body)) as Record<string, unknown> });
      attempts += 1;
      if (attempts === 1) throw new Error('revision conflict');
      return { revision: 8 };
    }
    return path.startsWith('/api/wealth/report') ? aggregateBrokerageReport : aggregateBrokerageSnapshot;
  }) as LedgerApi;
}

export function twoAccountApi(): LedgerApi {
  return (async (path: string) => path.startsWith('/api/wealth/report') ? twoAccountReport : twoAccountSnapshot) as LedgerApi;
}

export function securityHistoryApi(revision: { value: number } = { value: 7 }): LedgerApi {
  return (async (path: string) => {
    const selected = new URL(path, 'https://fixture.test').searchParams.get('instrumentKey');
    const matches = (entry: { instrument: { exchange: string; ticker: string; type: string; currency: string } }) => !selected || Object.values(entry.instrument).join(':') === selected;
    if (path.startsWith('/api/wealth/events?accountId=brokerage')) return { revision: revision.value, events: [{ sourceId: 'shop-event', date: '2026-10-01', kind: 'buy', accountId: 'brokerage', instrument: { exchange: 'TSX', ticker: 'SHOP', type: 'stock', currency: 'CAD' } }, { sourceId: 'vti-event', date: '2026-10-02', kind: 'buy', accountId: 'brokerage', instrument: { exchange: 'NYSE ARCA', ticker: 'VTI', type: 'etf', currency: 'USD' } }].filter(matches) };
    if (path.startsWith('/api/wealth/valuations?accountId=brokerage')) return { revision: revision.value, valuations: [{ id: 'shop-value', accountId: 'brokerage', asOf: '2026-10-01', instrument: { exchange: 'TSX', ticker: 'SHOP', type: 'stock', currency: 'CAD' }, priceMinor: 12000, source: 'manual' }, { id: 'vti-value', accountId: 'brokerage', asOf: '2026-10-02', instrument: { exchange: 'NYSE ARCA', ticker: 'VTI', type: 'etf', currency: 'USD' }, priceMinor: 22000, source: 'manual' }].filter(matches) };
    return path.startsWith('/api/wealth/report') ? report : snapshot;
  }) as LedgerApi;
}

export function correctionHistoryApi(original: Record<string, unknown>, correction: Record<string, unknown>): LedgerApi {
  return (async (path: string) => {
    if (path.startsWith('/api/wealth/events?accountId=brokerage')) return { revision: 7, events: [original, correction] };
    if (path.startsWith('/api/wealth/valuations?accountId=brokerage')) return { revision: 7, valuations: [] };
    return path.startsWith('/api/wealth/report') ? report : snapshot;
  }) as LedgerApi;
}

function correctionWriteFailure(path: string, failFirstWrite: boolean, attempts: { value: number }): boolean {
  if (!failFirstWrite || path !== '/api/wealth/events') return false;
  const first = attempts.value === 0;
  attempts.value += 1;
  return first;
}

export function correctionEventApi(writes: CapturedWrite[], target: Record<string, unknown>, failFirstWrite = false): LedgerApi {
  const attempts = { value: 0 };
  const responses = new Map<string, unknown>([
    ['/api/wealth/events?limit=500', { events: [target], revision: 7 }],
    ['/api/transactions?currency=all', { transactions: [{ id: 'bank-tx-1', date: '2026-10-01', merchant: 'Questrade funding', account_id: 'bank', amount_minor: -24100, currency: 'CAD', status: 'confirmed' }, { id: 'bank-tx-2', date: '2026-10-02', merchant: 'Replacement funding', account_id: 'bank', amount_minor: -24100, currency: 'CAD', status: 'confirmed' }] }],
  ]);
  return (async (path: string, init?: RequestInit) => {
    if (init) {
      writes.push({ path, body: JSON.parse(String(init.body)) as Record<string, unknown> });
      if (correctionWriteFailure(path, failFirstWrite, attempts)) throw new Error('temporary event write failure');
      return { revision: 8 };
    }
    return responses.get(path) ?? (path.startsWith('/api/wealth/report') ? report : snapshot);
  }) as LedgerApi;
}

export async function clickButton(node: HTMLElement, label: string): Promise<HTMLButtonElement> {
  const button = [...node.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === label) as HTMLButtonElement | undefined;
  expect(button).toBeTruthy();
  await act(async () => { button?.click(); });
  return button!;
}

export function setInputValue(input: HTMLInputElement, value: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

export function tableByCaption(node: HTMLElement, caption: string): HTMLTableElement | undefined {
  return [...node.querySelectorAll('table')].find((table) => table.querySelector('caption')?.textContent === caption) as HTMLTableElement | undefined;
}
