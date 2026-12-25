// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import type { LedgerApi } from '../src/domain/api';
import { WealthImportPanel } from '../src/components/wealth/WealthImportPanel';
import { buildEventBody, type EventDraft } from '../src/components/wealth/wealth-event-utils';
import { normalizeEventHistory } from '../src/components/wealth/wealth-utils';
import { snapshot, report, aggregateBrokerageSnapshot, aggregateBrokerageReport, etfSnapshot, etfReport, manualOnlySnapshot, manualOnlyReport, twoAccountSnapshot, twoAccountReport, mount, type CapturedWrite, captureApi, correctionHistoryApi, correctionEventApi, clickButton, setInputValue, tableByCaption } from './wealth-web-fixtures';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const reloadEvents = [
  { sourceId: 'evt-buy-late', date: '2026-10-20', kind: 'buy', accountId: 'brokerage', instrument: { exchange: 'TSX', ticker: 'SHOP', type: 'stock', currency: 'CAD' }, quantity: '1', consideration: { currency: 'CAD', amountMinor: 12000 } },
  { sourceId: 'evt-open', date: '2026-10-01', kind: 'opening_cash', accountId: 'brokerage', money: { currency: 'CAD', amountMinor: 500000 } },
  { sourceId: 'evt-dividend-a', date: '2026-10-20', kind: 'dividend', accountId: 'brokerage', money: { currency: 'CAD', amountMinor: 4200 } },
  { sourceId: 'evt-sell', date: '2026-10-05', kind: 'sell', accountId: 'brokerage', instrument: { exchange: 'TSX', ticker: 'SHOP', type: 'stock', currency: 'CAD' }, quantity: '1', proceeds: { currency: 'CAD', amountMinor: 11000 } },
];
const reloadValuations = [
  { id: 'val-2', accountId: 'brokerage', asOf: '2026-10-31', instrument: { exchange: 'TSX', ticker: 'SHOP', type: 'stock', currency: 'CAD' }, priceMinor: 12500, source: 'manual' },
  { id: 'val-1', accountId: 'brokerage', asOf: '2026-10-01', instrument: null, priceMinor: 100000, source: 'manual' },
];

function reloadHistoryApi(scrambled: boolean): LedgerApi {
  const events = scrambled ? [...reloadEvents].reverse() : reloadEvents;
  const valuations = scrambled ? [...reloadValuations].reverse() : reloadValuations;
  return (async (path: string) => {
    if (path.startsWith('/api/wealth/events?accountId=brokerage')) return { revision: 7, events };
    if (path.startsWith('/api/wealth/valuations?accountId=brokerage')) return { revision: 7, valuations };
    return path.startsWith('/api/wealth/report') ? report : snapshot;
  }) as LedgerApi;
}

async function readAccountHistory(scrambled: boolean) {
  const view = await mount(reloadHistoryApi(scrambled));
  try {
    const account = [...view.node.querySelectorAll('button')].find((button) => button.textContent?.includes('Questrade'));
    expect(account).toBeTruthy();
    await act(async () => { account?.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    const eventTable = tableByCaption(view.node, 'Account event history');
    const valuationTable = tableByCaption(view.node, 'Account valuation history');
    expect(eventTable).toBeTruthy();
    expect(valuationTable).toBeTruthy();
    const eventRows = [...eventTable!.querySelectorAll('tbody tr')];
    const valuationRows = [...valuationTable!.querySelectorAll('tbody tr')];
    const dates = eventRows.map((row) => row.querySelector('th')?.textContent);
    expect(dates).toEqual([...dates].sort());
    expect(new Set(eventRows.map((row) => row.textContent)).size).toBe(eventRows.length);
    return { events: eventRows.map((row) => row.textContent), valuations: valuationRows.map((row) => row.textContent), dates, eventCount: eventRows.length, valuationCount: valuationRows.length };
  } finally { view.close(); }
}

describe('wealth web view', () => {
  it('saves an ETF valuation with its existing NYSE Arca instrument and reflects the price', async () => {
    const writes: CapturedWrite[] = [];
    let currentSnapshot: any = etfSnapshot;
    let currentReport: any = etfReport;
    const api = (async (path: string, init?: RequestInit) => {
      if (init) {
        const body = JSON.parse(String(init.body)) as Record<string, any>;
        writes.push({ path, body });
        if (path === '/api/wealth/valuations') {
          currentSnapshot = { ...currentSnapshot, positions: [{ ...currentSnapshot.positions[0], valuation: { ...currentSnapshot.positions[0].valuation, priceMinor: 13000 }, marketValueMinor: 32500, unrealizedGainMinor: 7500 },], totalByCurrency: { USD: 37500 } };
          currentReport = { ...currentReport, ...currentSnapshot };
        }
        return { revision: 8 };
      }
      return path.startsWith('/api/wealth/report') ? currentReport : currentSnapshot;
    }) as LedgerApi;
    const view = await mount(api);
    try {
      await clickButton(view.node, 'Add data');
      await clickButton(view.node, 'Add dated value');
      const holding = [...view.node.querySelectorAll('select')].find((select) => [...select.options].some((option) => option.textContent?.includes('VTI'))) as HTMLSelectElement;
      expect(holding).toBeTruthy();
      expect(holding?.options[1]?.textContent).toContain('NYSE ARCA');
      await act(async () => { holding.value = holding.options[1].value; holding.dispatchEvent(new Event('change', { bubbles: true })); });
      expect((view.node.querySelector('input[placeholder="TSX or NYSE ARCA"]') as HTMLInputElement).value).toBe('NYSE ARCA');
      const securityType = [...view.node.querySelectorAll('.wealth-form select[disabled]')].find((select) => [...(select as HTMLSelectElement).options].some((option) => option.value === 'etf')) as HTMLSelectElement;
      expect(securityType.value).toBe('etf');
      const price = view.node.querySelector('input[placeholder="0.00"]') as HTMLInputElement;
      await act(async () => { setInputValue(price, '130'); await new Promise((resolve) => setTimeout(resolve, 0)); });
      await clickButton(view.node, 'Save dated value');
      expect(writes[0]).toMatchObject({ path: '/api/wealth/valuations', body: { instrument: { exchange: 'NYSE ARCA', ticker: 'VTI', type: 'etf', currency: 'USD' }, priceMinor: 13000 } });
      expect(view.node.textContent).toContain('US$375.00');
    } finally { view.close(); }
  });

  it('keeps a past valuation date when date and aggregate value change in one batch', async () => {
    const writes: CapturedWrite[] = [];
    const view = await mount(captureApi(writes, aggregateBrokerageSnapshot, aggregateBrokerageReport));
    try {
      await clickButton(view.node, 'Add data');
      await clickButton(view.node, 'Add dated value');
      const form = view.node.querySelector('form.wealth-form') as HTMLFormElement;
      const date = form.querySelector('input[type="date"]') as HTMLInputElement;
      const value = form.querySelector('input[placeholder="0.00"]') as HTMLInputElement;
      await act(async () => { setInputValue(date, '2026-11-02'); setInputValue(value, '300'); });
      await clickButton(view.node, 'Save dated value');
      expect(writes[0]).toMatchObject({ path: '/api/wealth/valuations', body: { asOf: '2026-11-02', priceMinor: 30000 } });
    } finally { view.close(); }
  });

  it('keeps a past event date when date and amount change in one batch', async () => {
    const writes: CapturedWrite[] = [];
    const view = await mount(captureApi(writes, snapshot, report));
    try {
      await clickButton(view.node, 'Add data');
      await clickButton(view.node, 'Record event');
      const kind = [...view.node.querySelectorAll('select')].find((select) => [...select.options].some((option) => option.value === 'contribution')) as HTMLSelectElement;
      await act(async () => { kind.value = 'contribution'; kind.dispatchEvent(new Event('change', { bubbles: true })); });
      const form = view.node.querySelector('form.wealth-form') as HTMLFormElement;
      const date = form.querySelector('input[type="date"]') as HTMLInputElement;
      const amount = form.querySelector('input[placeholder="0.00"]') as HTMLInputElement;
      await act(async () => { setInputValue(date, '2026-11-02'); setInputValue(amount, '300'); });
      await clickButton(view.node, 'Save event');
      expect(writes.find((write) => write.path === '/api/wealth/events')?.body).toMatchObject({ event: { date: '2026-11-02', money: { amountMinor: 30000 } } });
    } finally { view.close(); }
  });

  it('links an event to a confirmed Activity record without exposing its id', async () => {
    const writes: CapturedWrite[] = [];
    const api = captureApi(writes, snapshot, report, { '/api/transactions?currency=all': { transactions: [{ id: 'bank-tx-1', date: '2026-10-12', merchant: 'Questrade funding', account_id: 'bank', amount_minor: -50000, currency: 'CAD', status: 'confirmed', category: 'Transfer', source: 'statement' }] } });
    const view = await mount(api, [{ id: 'bank', name: 'Everyday chequing', currency: 'CAD' }]);
    try {
      await clickButton(view.node, 'Add data');
      await clickButton(view.node, 'Record event');
      const kind = [...view.node.querySelectorAll('select')].find((select) => [...select.options].some((option) => option.value === 'contribution')) as HTMLSelectElement;
      await act(async () => { kind.value = 'contribution'; kind.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((resolve) => setTimeout(resolve, 0)); });
      expect(view.node.textContent).toContain('Already recorded in Activity?');
      expect(view.node.textContent).toContain('Questrade funding');
      expect(view.node.textContent).toContain('Everyday chequing');
      expect(view.node.textContent).toContain('2026-10-12');
      expect(view.node.textContent).not.toContain('bank-tx-1');
      const link = [...view.node.querySelectorAll('select')].find((select) => [...select.options].some((option) => option.textContent?.includes('Questrade funding'))) as HTMLSelectElement;
      await act(async () => { link.value = 'bank-tx-1'; link.dispatchEvent(new Event('change', { bubbles: true })); });
      const amount = view.node.querySelector('input[placeholder="0.00"]') as HTMLInputElement;
      await act(async () => { setInputValue(amount, '500'); await new Promise((resolve) => setTimeout(resolve, 0)); });
      await clickButton(view.node, 'Save event');
      expect(writes.find((write) => write.path === '/api/wealth/events')?.body).toMatchObject({ event: { kind: 'contribution', linkedBankSourceId: 'bank-tx-1' } });
    } finally { view.close(); }
  });

  it('opens the cash flow of currencies without cents and of one with three decimals', async () => {
    const flow = (currency: string, direction: string) => ({ sourceId: currency, date: '2026-12-05', accountId: 'usd-brokerage', money: { amountMinor: 1234, currency }, bankKind: 'expense', direction, classification: 'ambiguous', includedInPerformance: false, reason: 'Household' });
    const flows = [flow('JPY', 'outflow'), flow('KRW', 'inflow'), flow('KWD', 'outflow')];
    const shown = { ...twoAccountReport, cashFlows: flows, householdCashFlows: flows };
    const view = await mount((async (path: string) => path.startsWith('/api/wealth/report') ? shown : twoAccountSnapshot) as LedgerApi);
    try {
      await clickButton(view.node, 'Cash flow');
      const rows = [...view.node.querySelectorAll('.wealth-cashflow-panel tbody tr')].map((row) => row.textContent);
      expect(rows).toEqual([expect.stringMatching(/−JPY\s1,234/), expect.stringMatching(/\+KRW\s1,234/), expect.stringMatching(/−KWD\s1\.234/)]);
    } finally { view.close(); }
  });

  it('shows a saved dividend once, as money in, in its own currency after reading again', async () => {
    let stored: Record<string, any> | undefined;
    const api = (async (path: string, init?: RequestInit) => {
      if (init) { stored = JSON.parse(String(init.body)).event; return { revision: 8 }; }
      if (!path.startsWith('/api/wealth/report')) return twoAccountSnapshot;
      if (!stored) return twoAccountReport;
      const flow = { sourceId: stored.sourceId, date: stored.date, accountId: stored.accountId, money: stored.money, eventKind: stored.kind, bankKind: 'income', direction: 'inflow', classification: 'ambiguous', includedInPerformance: false, reason: 'Recorded investment income' };
      return { ...twoAccountReport, cashFlows: [flow], householdCashFlows: [flow], investmentCashFlows: [flow] };
    }) as LedgerApi;
    const view = await mount(api);
    try {
      await clickButton(view.node, 'Add data');
      await clickButton(view.node, 'Record event');
      const kind = [...view.node.querySelectorAll('select')].find((select) => [...select.options].some((option) => option.value === 'dividend')) as HTMLSelectElement;
      await act(async () => { kind.value = 'dividend'; kind.dispatchEvent(new Event('change', { bubbles: true })); });
      const account = [...view.node.querySelectorAll('select')].find((select) => [...select.options].some((option) => option.value === 'usd-brokerage')) as HTMLSelectElement;
      await act(async () => { account.value = 'usd-brokerage'; account.dispatchEvent(new Event('change', { bubbles: true })); });
      await act(async () => { setInputValue(view.node.querySelector('input[placeholder="0.00"]') as HTMLInputElement, '25'); });
      await clickButton(view.node, 'Save event');
      await clickButton(view.node, 'Cash flow');
      expect(view.node.textContent).toContain('Money inUS$25.00 USD');
      expect(view.node.textContent).toMatch(/\+USD\s25\.00/);
      expect(view.node.querySelectorAll('.wealth-cashflow-panel tbody tr')).toHaveLength(1);
    } finally { view.close(); }
  });

  it('keeps an event’s currency aligned with the selected account', async () => {
    const writes: CapturedWrite[] = [];
    const view = await mount(captureApi(writes, twoAccountSnapshot, twoAccountReport));
    try {
      await clickButton(view.node, 'Add data');
      await clickButton(view.node, 'Record event');
      const kind = [...view.node.querySelectorAll('select')].find((select) => [...select.options].some((option) => option.value === 'opening_cash')) as HTMLSelectElement;
      await act(async () => { kind.value = 'opening_cash'; kind.dispatchEvent(new Event('change', { bubbles: true })); });
      const account = [...view.node.querySelectorAll('select')].find((select) => [...select.options].some((option) => option.textContent?.includes('US brokerage'))) as HTMLSelectElement;
      expect([...account.options].some((option) => option.textContent?.includes('Questrade · CAD'))).toBe(true);
      expect([...account.options].some((option) => option.textContent?.includes('US brokerage · USD'))).toBe(true);
      await act(async () => { account.value = 'usd-brokerage'; account.dispatchEvent(new Event('change', { bubbles: true })); });
      const amount = view.node.querySelector('input[placeholder="0.00"]') as HTMLInputElement;
      await act(async () => { setInputValue(amount, '25'); });
      await clickButton(view.node, 'Save event');
      expect(writes.find((write) => write.path === '/api/wealth/events')?.body).toMatchObject({ event: { accountId: 'usd-brokerage', money: { currency: 'USD', amountMinor: 2500 } } });
    } finally { view.close(); }
  });

  it('rejects holdings events for aggregate accounts before writing', async () => {
    const writes: CapturedWrite[] = []; const view = await mount(captureApi(writes, manualOnlySnapshot, manualOnlyReport));
    try { await clickButton(view.node, 'Add data'); await clickButton(view.node, 'Record event'); const kind = [...view.node.querySelectorAll('select')].find((select) => [...select.options].some((option) => option.value === 'contribution')) as HTMLSelectElement; await act(async () => { kind.value = 'contribution'; kind.dispatchEvent(new Event('change', { bubbles: true })); }); await clickButton(view.node, 'Save event'); expect(view.node.textContent).toContain('needs a holdings account'); expect(writes).toHaveLength(0); } finally { view.close(); }
  });

  it('uses a human-readable event selector for reversals instead of exposing source ids', async () => {
    const writes: CapturedWrite[] = [];
    const view = await mount(captureApi(writes, snapshot, report, { '/api/wealth/events?limit=500': { events: [{ sourceId: 'source-buy', date: '2026-10-01', kind: 'buy', accountId: 'brokerage', instrument: { exchange: 'TSX', ticker: 'SHOP' } }] } }));
    try {
      await clickButton(view.node, 'Add data');
      await clickButton(view.node, 'Record event');
      const kind = [...view.node.querySelectorAll('select')].find((select) => [...select.options].some((option) => option.value === 'reversal')) as HTMLSelectElement;
      expect(kind).toBeTruthy();
      await act(async () => { kind.value = 'reversal'; kind.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((resolve) => setTimeout(resolve, 0)); });
      expect(view.node.textContent).toContain('Event to reverse');
      expect(view.node.textContent).not.toContain('source-buy');
      expect([...view.node.querySelectorAll('option')].some((option) => option.textContent?.includes('buy · Questrade'))).toBe(true);
      const target = [...view.node.querySelectorAll('select')].find((select) => [...select.options].some((option) => option.value === 'source-buy')) as HTMLSelectElement;
      await act(async () => { target.value = 'source-buy'; target.dispatchEvent(new Event('change', { bubbles: true })); });
      expect(view.node.textContent).toContain('The original record stays in the audit history.');
      const save = [...view.node.querySelectorAll('button')].find((button) => button.textContent?.includes('Save event'));
      await act(async () => { save?.click(); });
      expect(writes.find((write) => write.path === '/api/wealth/events')?.body).toMatchObject({ expectedRevision: 7, event: { kind: 'reversal', targetSourceId: 'source-buy' } });
    } finally { view.close(); }
  });

  it('submits a typed correction replacement with the selected Activity link', async () => {
    const writes: CapturedWrite[] = [];
    const target = { id: 'event-buy', sourceId: 'source-buy', date: '2026-10-01', kind: 'buy', accountId: 'brokerage', instrument: { exchange: 'TSX', ticker: 'SHOP', type: 'stock', currency: 'CAD' }, quantity: '2', consideration: { currency: 'CAD', amountMinor: 24000 }, fee: { currency: 'CAD', amountMinor: 100 }, linkedBankSourceId: 'bank-tx-1', memo: 'Original purchase' };
    const api = correctionEventApi(writes, target, true);
    const view = await mount(api, [{ id: 'bank', name: 'Everyday chequing', currency: 'CAD' }]);
    try {
      await clickButton(view.node, 'Add data');
      await clickButton(view.node, 'Record event');
      const kind = [...view.node.querySelectorAll('select')].find((select) => [...select.options].some((option) => option.value === 'correction')) as HTMLSelectElement;
      await act(async () => { kind.value = 'correction'; kind.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((resolve) => setTimeout(resolve, 0)); });
      const targetSelect = [...view.node.querySelectorAll('select')].find((select) => [...select.options].some((option) => option.textContent?.includes('buy · Questrade'))) as HTMLSelectElement;
      expect(targetSelect).toBeTruthy();
      expect(view.node.textContent).not.toContain('source-buy');
      await act(async () => { targetSelect.value = 'source-buy'; targetSelect.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((resolve) => setTimeout(resolve, 0)); });
      const replacementKind = view.node.querySelector('select[aria-label="Replacement event type"]') as HTMLSelectElement;
      expect(replacementKind.value).toBe('buy');
      expect([...replacementKind.options].some((option) => option.value === 'correction' || option.value === 'reversal')).toBe(false);
      const link = [...view.node.querySelectorAll('select')].find((select) => [...select.options].some((option) => option.textContent?.includes('Questrade funding'))) as HTMLSelectElement;
      expect(link.value).toBe('bank-tx-1');
      await act(async () => { link.value = 'bank-tx-2'; link.dispatchEvent(new Event('change', { bubbles: true })); });
      await clickButton(view.node, 'Save event');
      expect(view.node.textContent).toContain('temporary event write failure');
      await clickButton(view.node, 'Save event');
      const eventWrites = writes.filter((write) => write.path === '/api/wealth/events');
      expect(eventWrites).toHaveLength(2);
      expect(eventWrites[1].body).toEqual(eventWrites[0].body);
      expect(eventWrites[0].body).toMatchObject({ expectedRevision: 7, event: { kind: 'correction', targetSourceId: 'source-buy', replacement: { kind: 'buy', date: '2026-10-01', accountId: 'brokerage', instrument: { exchange: 'TSX', ticker: 'SHOP', type: 'stock', currency: 'CAD' }, quantity: '2', consideration: { currency: 'CAD', amountMinor: 24000 }, fee: { currency: 'CAD', amountMinor: 100 }, linkedBankSourceId: 'bank-tx-2' } } });
    } finally { view.close(); }
  });

  it('keeps event identity stable across a retry and rejects blank money', () => {
    const draft: EventDraft = { id: 'event-stable', sourceId: 'source-stable', kind: 'contribution', accountId: 'brokerage', date: '2026-10-31', ticker: '', exchange: 'TSX', instrumentType: 'stock', currency: 'CAD', quantity: '', amount: '25', fee: '', memo: '', targetSourceId: '', linkedBankSourceId: '', transferKind: 'cash', toAccountId: '', basisKnown: true };
    const first = buildEventBody(draft, 7); const second = buildEventBody(draft, 7);
    expect(first.error).toBeNull(); expect(second.body).toMatchObject({ id: 'event-stable', sourceId: 'source-stable' }); expect(second.body).toEqual(first.body);
    expect(buildEventBody({ ...draft, amount: '' }, 7).error).toContain('valid amount');
  });

  it('builds a typed correction replacement without nesting another control', () => {
    const draft: EventDraft = {
      id: 'correction-stable', sourceId: 'correction-source-stable', kind: 'correction', accountId: 'brokerage', date: '2026-11-03',
      replacementKind: 'buy', replacementDate: '2026-10-01', ticker: 'SHOP', exchange: 'TSX', instrumentType: 'stock', currency: 'CAD',
      quantity: '3', amount: '360', fee: '', memo: 'Corrected quantity', targetSourceId: 'source-buy', linkedBankSourceId: 'bank-tx-1', transferKind: 'cash', toAccountId: '', basisKnown: true,
    };
    const first = buildEventBody(draft, 7);
    const second = buildEventBody(draft, 7);
    expect(first.error).toBeNull();
    expect(second.body).toEqual(first.body);
    expect(first.body).toMatchObject({
      id: 'correction-stable', sourceId: 'correction-source-stable', kind: 'correction', date: '2026-11-03', targetSourceId: 'source-buy',
      replacement: { kind: 'buy', date: '2026-10-01', accountId: 'brokerage', instrument: { exchange: 'TSX', ticker: 'SHOP', type: 'stock', currency: 'CAD' }, quantity: '3', consideration: { currency: 'CAD', amountMinor: 36000 }, linkedBankSourceId: 'bank-tx-1' },
    });
    expect(first.body?.instrument).toBeUndefined();
    expect((first.body?.replacement as Record<string, unknown>).targetSourceId).toBeUndefined();
  });

  it('renders correction lineage from Worker-shaped history without exposing source ids', async () => {
    const original = { id: 'event-buy', sourceId: 'source-buy', date: '2026-10-01', kind: 'buy', accountId: 'brokerage', instrument: { exchange: 'TSX', ticker: 'SHOP', type: 'stock', currency: 'CAD' }, quantity: '2', consideration: { currency: 'CAD', amountMinor: 24000 }, memo: 'Original purchase' };
    const correction = { id: 'event-correction', sourceId: 'source-correction', date: '2026-11-03', kind: 'correction', targetSourceId: 'source-buy', replacement: { kind: 'buy', date: '2026-10-01', accountId: 'brokerage', instrument: { exchange: 'TSX', ticker: 'SHOP', type: 'stock', currency: 'CAD' }, quantity: '3', consideration: { currency: 'CAD', amountMinor: 36000 }, memo: 'Corrected purchase' } };
    const normalized = normalizeEventHistory({ events: [original, correction] });
    expect(normalized[1]).toMatchObject({ kind: 'correction', targetSourceId: 'source-buy', replacement: { kind: 'buy', date: '2026-10-01', quantity: '3' } });
    const api = correctionHistoryApi(original, correction);
    const view = await mount(api);
    try {
      const account = [...view.node.querySelectorAll('button')].find((button) => button.textContent?.includes('Questrade'));
      await act(async () => { account?.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
      const eventTable = tableByCaption(view.node, 'Account event history');
      expect(eventTable?.textContent).toContain('Correction');
      expect(eventTable?.textContent).toContain('Original Buy');
      expect(eventTable?.textContent).toContain('Corrected Buy');
      expect(eventTable?.textContent).not.toContain('source-buy');
    } finally { view.close(); }
  });

  it('reports canonical export failures without downloading a partial snapshot', async () => {
    const api = (async (path: string) => { if (path === '/api/wealth/export?format=json') throw new Error('Canonical wealth export is unavailable.'); return path.startsWith('/api/wealth/report') ? report : snapshot; }) as LedgerApi; const view = await mount(api);
    try { await clickButton(view.node, 'Export'); await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); expect(view.node.textContent).toContain('Canonical wealth export is unavailable.'); } finally { view.close(); }
  });

  it('keeps account events identical after a reload', async () => {
    const first = await readAccountHistory(false);
    expect(first.eventCount).toBe(reloadEvents.length);
    expect(first.valuationCount).toBe(reloadValuations.length);
    expect(first.events.join('\n')).toContain('Buy');
    expect(first.events.join('\n')).toContain('Dividend');
    expect(await readAccountHistory(false)).toEqual(first);
    const scrambled = await readAccountHistory(true);
    expect(scrambled.events).toEqual(first.events);
    expect(scrambled.valuations).toEqual(first.valuations);
    expect(scrambled.dates).toEqual(first.dates);
  });

  it('keeps CSV preview rows stable after a reload', async () => {
    const previewRows = [
      { rowId: 'row-dividend', rowIndex: 1, recordType: 'event', record: { recordType: 'event', event: { sourceId: 'import-dividend', date: '2026-10-12', kind: 'dividend', accountId: 'brokerage' } }, event: { sourceId: 'import-dividend', date: '2026-10-12', kind: 'dividend', accountId: 'brokerage' }, error: null, duplicateOf: null },
      { rowId: 'row-open', rowIndex: 0, recordType: 'event', record: { recordType: 'event', event: { sourceId: 'import-open', date: '2026-10-01', kind: 'opening_cash', accountId: 'brokerage' } }, event: { sourceId: 'import-open', date: '2026-10-01', kind: 'opening_cash', accountId: 'brokerage' }, error: null, duplicateOf: null },
      { rowId: 'row-buy', rowIndex: 2, recordType: 'event', record: { recordType: 'event', event: { sourceId: 'import-buy', date: '2026-10-20', kind: 'buy', accountId: 'brokerage' } }, event: { sourceId: 'import-buy', date: '2026-10-20', kind: 'buy', accountId: 'brokerage' }, error: null, duplicateOf: null },
    ];
    const readCsvPreview = async (scrambled: boolean) => {
      const rows = scrambled ? [...previewRows].reverse() : previewRows;
      const sortedRows = [...rows].sort((a, b) => a.rowIndex - b.rowIndex);
      const api = (async (path: string, init?: RequestInit) => {
        if (init && path === '/api/wealth/imports/preview') {
          return { previewId: 'preview-reload', revision: 7, headers: ['record_type', 'date', 'kind', 'account_id'], rows, errors: [], duplicates: [] };
        }
        return snapshot;
      }) as LedgerApi;
      const node = document.createElement('div'); const root = createRoot(node); document.body.append(node);
      await act(async () => { root.render(createElement(WealthImportPanel, { api, onSaved: async () => undefined, onNotice: () => undefined })); });
      try {
        const input = node.querySelector('input[type="file"]') as HTMLInputElement;
        const file = new File(['record_type,date,kind,account_id\nevent,2026-10-01,opening_cash,brokerage\nevent,2026-10-12,dividend,brokerage\nevent,2026-10-20,buy,brokerage\n'], 'wealth.csv', { type: 'text/csv' });
        Object.defineProperty(input, 'files', { configurable: true, value: [file] });
        await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((resolve) => setTimeout(resolve, 0)); });
        const table = [...node.querySelectorAll('table')].find((candidate) => candidate.querySelector('caption')?.textContent.includes('CSV'));
        expect(table).toBeTruthy();
        const renderedRows = [...table!.querySelectorAll('tbody tr')].map((row) => row.textContent);
        const commit = [...node.querySelectorAll('button')].find((button) => button.textContent?.includes('Commit'));
        return { renderedRows, count: sortedRows.length, commitLabel: commit?.textContent, rowKeys: sortedRows.map((row) => row.rowId), text: node.textContent };
      } finally { act(() => root.unmount()); node.remove(); }
    };
    const firstCsv = await readCsvPreview(false);
    expect(firstCsv.count).toBe(3);
    expect(firstCsv.renderedRows).toHaveLength(3);
    expect(firstCsv.commitLabel).toContain('Commit 3 valid rows');
    expect(new Set(firstCsv.renderedRows).size).toBe(firstCsv.renderedRows.length);
    expect(await readCsvPreview(false)).toEqual(firstCsv);
    const scrambledCsv = await readCsvPreview(true);
    const normalizeRows = (rows: readonly (string | null | undefined)[]) => rows.map((row) => row?.replace(/\s+/g, ' ').trim()).sort();
    expect(scrambledCsv.count).toBe(firstCsv.count);
    expect(scrambledCsv.commitLabel).toContain('Commit 3 valid rows');
    expect(normalizeRows(scrambledCsv.renderedRows)).toEqual(normalizeRows(firstCsv.renderedRows));
    expect(scrambledCsv.text).toContain('3 server rows previewed');
  });

  it('maps source columns through a fresh server preview without exposing import JSON', async () => {
    const writes: CapturedWrite[] = [];
    let previewCount = 0;
    const api = (async (path: string, init?: RequestInit) => {
      if (init) {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        writes.push({ path, body });
        if (path === '/api/wealth/imports/preview') {
          previewCount += 1;
          return { previewId: `preview-${previewCount}`, revision: 7, headers: ['record_type', 'when', 'kind', 'account'], rows: [], errors: [], duplicates: [] };
        }
        return { revision: 8 };
      }
      return snapshot;
    }) as LedgerApi;
    const node = document.createElement('div'); const root = createRoot(node); document.body.append(node);
    await act(async () => { root.render(createElement(WealthImportPanel, { api, onSaved: async () => undefined, onNotice: () => undefined })); });
    try {
      const input = node.querySelector('input[type="file"]') as HTMLInputElement;
      const file = new File(['record_type,when,kind,account\nevent,2026-10-01,contribution,brokerage\n'], 'wealth.csv', { type: 'text/csv' });
      Object.defineProperty(input, 'files', { configurable: true, value: [file] });
      await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((resolve) => setTimeout(resolve, 0)); });
      expect(node.textContent).toContain('Match source columns');
      expect((node.querySelector('details.wealth-import-mapping') as HTMLDetailsElement | null)?.open).toBe(false);
      const date = node.querySelector('select[aria-label="Source column for Event date"]') as HTMLSelectElement;
      await act(async () => { date.value = 'when'; date.dispatchEvent(new Event('change', { bubbles: true })); });
      const rebuild = [...node.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Rebuild server preview');
      expect(rebuild).toBeTruthy();
      await act(async () => { rebuild?.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
      expect(writes).toHaveLength(2);
      expect(writes[0].body).toMatchObject({ operationId: expect.any(String) });
      expect(writes[1].body).toMatchObject({ mapping: { date: 'when' }, operationId: expect.any(String) });
      expect(writes[1].body.operationId).not.toBe(writes[0].body.operationId);
      expect(node.textContent).not.toContain('preview-2');
    } finally { act(() => root.unmount()); node.remove(); }
  });

  it('allows the same CSV file to be selected again after clearing the file input', async () => {
    let previewCount = 0;
    const api = (async (path: string, init?: RequestInit) => {
      if (init && path === '/api/wealth/imports/preview') {
        previewCount += 1;
        return { previewId: `preview-${previewCount}`, revision: 7, headers: ['record_type'], rows: [], errors: [], duplicates: [] };
      }
      return snapshot;
    }) as LedgerApi;
    const node = document.createElement('div'); const root = createRoot(node); document.body.append(node);
    await act(async () => { root.render(createElement(WealthImportPanel, { api, onSaved: async () => undefined, onNotice: () => undefined })); });
    try {
      const input = node.querySelector('input[type="file"]') as HTMLInputElement;
      const file = new File(['record_type\nevent\n'], 'wealth.csv', { type: 'text/csv' });
      const choose = async () => {
        Object.defineProperty(input, 'files', { configurable: true, value: [file] });
        await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((resolve) => setTimeout(resolve, 0)); });
      };
      await choose();
      expect(input.value).toBe('');
      expect(previewCount).toBe(1);
      await choose();
      expect(previewCount).toBe(2);
    } finally { act(() => root.unmount()); node.remove(); }
  });

  it('resolves valuation account labels from accounts created in the same preview', async () => {
    const api = (async (path: string, init?: RequestInit) => {
      if (init && path === '/api/wealth/imports/preview') {
        return {
          previewId: 'preview-account-labels',
          revision: 7,
          headers: ['record_type', 'id', 'name', 'account_id', 'as_of', 'price_minor', 'currency', 'account_kind', 'account_mode'],
          rows: [
            { rowId: 'account-row', rowIndex: 0, recordType: 'account', record: { recordType: 'account', account: { id: 'new-brokerage', name: 'Imported brokerage', kind: 'brokerage', mode: 'aggregate', currency: 'CAD' } }, event: null, error: null, duplicateOf: null },
            { rowId: 'value-row', rowIndex: 1, recordType: 'valuation', record: { recordType: 'valuation', valuation: { id: 'value-1', accountId: 'new-brokerage', asOf: '2026-10-31', priceMinor: 12300, instrument: null } }, event: null, error: null, duplicateOf: null },
          ],
          errors: [],
          duplicates: [],
        };
      }
      return snapshot;
    }) as LedgerApi;
    const node = document.createElement('div'); const root = createRoot(node); document.body.append(node);
    await act(async () => { root.render(createElement(WealthImportPanel, { api, onSaved: async () => undefined, onNotice: () => undefined })); });
    try {
      const input = node.querySelector('input[type="file"]') as HTMLInputElement;
      const file = new File(['record_type,id,name,account_id,as_of,price_minor,currency,account_kind,account_mode\naccount,new-brokerage,Imported brokerage,,,,CAD,brokerage,aggregate\nvaluation,value-1,,new-brokerage,2026-10-31,12300,CAD,,\n'], 'wealth.csv', { type: 'text/csv' });
      Object.defineProperty(input, 'files', { configurable: true, value: [file] });
      await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((resolve) => setTimeout(resolve, 0)); });
      expect(node.textContent).toContain('Imported brokerage');
      expect(node.textContent).not.toContain('Unknown account');
    } finally { act(() => root.unmount()); node.remove(); }
  });

  it('renders and commits mode transition preview rows from the transition payload', async () => {
    const writes: CapturedWrite[] = [];
    const api = (async (path: string, init?: RequestInit) => {
      if (init) {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        writes.push({ path, body });
        if (path === '/api/wealth/imports/preview') {
          return {
            previewId: 'preview-transition',
            revision: 7,
            rows: [{
              rowId: 'transition-row', rowIndex: 0, recordType: 'mode_transition',
              record: { recordType: 'mode_transition', transition: {
                id: 'mode-transition-brokerage-2026-11-02', accountId: 'brokerage', fromMode: 'aggregate', toMode: 'holdings',
                effectiveDate: '2026-11-02', openingCashMinor: 250000, openingValueMinor: null, openingPositions: [], accountCurrency: 'CAD',
              } }, event: null, error: null, duplicateOf: null,
            }],
            errors: [], duplicates: [],
          };
        }
        return { revision: 8, committed: 1 };
      }
      return snapshot;
    }) as LedgerApi;
    const node = document.createElement('div'); const root = createRoot(node); document.body.append(node);
    await act(async () => { root.render(createElement(WealthImportPanel, { api, accounts: [{ id: 'brokerage', name: 'Questrade', kind: 'brokerage', mode: 'holdings', currency: 'CAD' } as const], revision: 7, onSaved: async () => undefined, onNotice: () => undefined })); });
    try {
      const input = node.querySelector('input[type="file"]') as HTMLInputElement;
      const file = new File(['record_type,account_id,effective_date,from_mode,to_mode,opening_cash_minor\nmode_transition,brokerage,2026-11-02,aggregate,holdings,250000\n'], 'transition.csv', { type: 'text/csv' });
      Object.defineProperty(input, 'files', { configurable: true, value: [file] });
      await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((resolve) => setTimeout(resolve, 0)); });
      expect(node.textContent).toContain('2026-11-02');
      expect(node.textContent).toContain('Mode transition');
      expect(node.textContent).toContain('Aggregate value → Holdings + cash');
      expect(node.textContent).toContain('Questrade');
      expect(node.textContent).not.toContain('mode_transition');
      await clickButton(node, 'Commit 1 valid rows');
      expect(writes.find((write) => write.path === '/api/wealth/imports/preview')).toBeTruthy();
      expect(writes.find((write) => write.path === '/api/wealth/imports/preview-transition/commit')?.body).toMatchObject({ expectedRevision: 7, rowIds: ['transition-row'] });
    } finally { act(() => root.unmount()); node.remove(); }
  });
});
