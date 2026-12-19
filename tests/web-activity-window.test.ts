// @vitest-environment jsdom
import {act, createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach, expect, it, vi} from 'vitest';
import {ActivityOutlet} from '../src/ActivityOutlet';
import type {Transaction} from '../src/domain/types';
import type {ExportFilter} from '../src/ledger-export';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
const transactions: Transaction[] = Array.from({length: 500}, (_, i) => ({
  id: String(i), date: i === 499 ? '2026-12-02' : '2026-12-01', merchant: 'Shop ' + i,
  kind: 'expense', source: 'manual', status: 'confirmed', category: 'Food',
  accountId: 'bank', amountMinor: -100, currency: 'CAD', fingerprint: String(i),
}));
const records = () => [...document.querySelectorAll<HTMLButtonElement>('.activity-record .transaction-open')];
const button = (name: string) => [...document.querySelectorAll('button')].find(node => node.textContent === name);
const more = () => button('Load more');
const search = (value: string) => act(() => {
  const input = document.querySelector('input')!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', {bubbles: true}));
});

async function renderActivity() {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const api = vi.fn(async (path: string) => {
    if (path === '/api/categories') return {categories: []};
    throw Error('Offline');
  });
  const onExport = vi.fn<(filter?: ExportFilter) => void>();
  const props = {transactions, accounts: [], api: api as never, entry: {}, onChanged: vi.fn(),
    openPayment: vi.fn(), closePayment: vi.fn(), onExport};
  const show = (key: string) => act(async () => root.render(createElement(ActivityOutlet, {...props, key})));
  await show('initial');
  return {show, api, onExport, root};
}
afterEach(() => document.body.replaceChildren());

it('limits the first paint, keeps stable date order and restores every revealed row on Back', async () => {
  const {show, api, root} = await renderActivity();
  const first = records().length;
  expect(first).toBeGreaterThan(0);
  expect(first).toBeLessThan(100);
  expect(document.querySelector('.activity-record-count')?.textContent).toBe('500 records');
  expect(records()[0].dataset.focus).toBe('payment:499');
  act(() => more()!.click());
  expect(document.activeElement).toBe(records()[first]);
  const expanded = records().length;
  await show('return');
  expect(records()).toHaveLength(expanded);
  for (let i = 0; i < 50 && records().length < 500; i++) act(() => more()!.click());
  expect(records().map(row => row.dataset.focus)).toEqual(['payment:499', ...transactions.slice(0, 499).map(tx => 'payment:' + tx.id)]);
  expect(api.mock.calls.every(([path]) => path === '/api/categories')).toBe(true);
  await act(async () => more()!.click());
  expect(api).toHaveBeenCalledWith('/api/transactions?offset=500');
  expect(document.querySelector('[role="alert"]')).toBeTruthy();
  expect(records()).toHaveLength(500);
  act(() => root.unmount());
});

it('searches and exports beyond the visible rows and resets the window after clearing a filter', async () => {
  const {onExport, root} = await renderActivity();
  const first = records().length;
  act(() => more()!.click());
  search('Shop 498');
  expect(records().map(row => row.dataset.focus)).toEqual(['payment:498']);
  search('Shop');
  act(() => button('Export filtered records')!.click());
  expect(onExport.mock.calls[0][0]!(transactions)).toHaveLength(500);
  search('');
  expect(records()).toHaveLength(first);
  act(() => root.unmount());
});
