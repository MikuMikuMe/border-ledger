// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import type { LedgerApi } from '../src/domain/api';
import { WealthImportPanel } from '../src/components/wealth/WealthImportPanel';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('shows each numbered error once and keeps portfolio errors separate', async () => {
  const error = 'Valuation invalid references an unknown account.';
  const portfolio = 'Cash balance cannot become negative.';
  const rows = [{ rowId: 'first', rowIndex: 0, error: null }, { rowId: 'second', rowIndex: 1, error }];
  const errors = [rows[1], { rowId: '__portfolio__', rowIndex: -1, error: portfolio }];
  const api = (async () => ({ previewId: 'checked', revision: 7, rows, errors })) as LedgerApi;
  const node = document.createElement('div');
  const root = createRoot(node);
  await act(async () => { root.render(createElement(WealthImportPanel, { api, onSaved: async () => {}, onNotice: () => {} })); });
  try {
    const input = node.querySelector('input[type="file"]')!;
    Object.defineProperty(input, 'files', { value: [new File(['id\nfirst\nsecond'], 'prices.csv')] });
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(Array.from(node.querySelectorAll('[role="alert"] span'), span => span.textContent)).toEqual([
      'Row 2 · ' + error, 'Portfolio · ' + portfolio,
    ]);
    expect(Array.from(node.querySelectorAll('tbody tr'), tr => tr.lastElementChild?.textContent)).toEqual(['Ready', 'Needs review']);
    expect(node.querySelector('button.primary-button:disabled')?.textContent).toBe('Resolve import row errors before committing.');
  } finally { act(() => root.unmount()); }
});

it('invalidates the previous server decision when a valuation column is changed', async () => {
  const paths: string[] = [];
  const api = (async (path: string) => {
    paths.push(path);
    return { previewId: 'checked', revision: 7, headers: ['price_minor', 'close'], rows: [
      { rowIndex: 0, rowId: 'price', recordType: 'valuation', record: { valuation: { asOf: '2026-10-31', priceMinor: 10 } } },
    ] };
  }) as LedgerApi;
  const node = document.createElement('div');
  const root = createRoot(node);
  await act(async () => { root.render(createElement(WealthImportPanel, { api, revision: 7, onSaved: async () => {}, onNotice: () => {} })); });
  try {
    const input = node.querySelector('input[type="file"]')!;
    Object.defineProperty(input, 'files', { value: [new File(['price_minor,close\n10,20'], 'closing.csv')] });
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); await new Promise(resolve => setTimeout(resolve, 0)); });
    const commit = () => Array.from(node.querySelectorAll('button')).find(button => button.textContent?.includes('Commit') && !button.disabled);
    expect(commit()).toBeTruthy();
    const select = node.querySelector<HTMLSelectElement>('select[aria-label*="Price"]')!;
    await act(async () => { select.value = 'close'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(commit()).toBeUndefined();
    expect(paths).toEqual(['/api/wealth/imports/preview']);
    const rebuild = Array.from(node.querySelectorAll('button')).find(button => button.textContent === 'Rebuild server preview');
    await act(async () => { rebuild!.click(); });
    expect(commit()).toBeTruthy();
  } finally { act(() => root.unmount()); }
});
