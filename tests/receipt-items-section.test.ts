// @vitest-environment jsdom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import type {LedgerApi} from '../src/domain/api';
import type {ReceiptReading} from '../shared/receipt-items';
vi.mock('../src/components/ReceiptScan', () => ({
  ReceiptScan: (props: {onBegin(): void; onItems?(reading: ReceiptReading): void; onResult(value: unknown): void}) =>
    createElement('button', {type: 'button', onClick: () => {
      props.onBegin();
      props.onItems?.({
        shop: 'Shop', currency: 'CAD', total: '12.50', incomplete: false,
        items: [{printed: 'BANANAS', name: 'BANANAS', kind: 'food', foodGroup: 'fruit', quantity: 0.545, unit: 'kg', amount: '2.39', nameSource: 'printed', sure: true}],
      });
      props.onResult({merchant: 'Shop', date: null, amount: '12.50', currency: null});
    }}, 'Test scan items'),
}));
import {ReceiptItemsSection} from '../src/components/ReceiptItemsSection';
(globalThis as typeof globalThis & {IS_REACT_ACT_ENVIRONMENT: boolean}).IS_REACT_ACT_ENVIRONMENT = true;

const savedReceipt = {
  id: 'receipt-1', transactionId: 'tx1', shop: 'Shop', currency: 'CAD', toName: 0, naming: false,
  items: [
    {position: 1, printed: 'BANANAS', name: 'BANANAS', kind: 'food', foodGroup: 'fruit', quantity: 0.545, unit: 'kg', amountMinor: 239, currency: 'CAD', nameSource: 'printed', sure: true},
    {position: 2, printed: 'TEA', name: 'Green tea', kind: 'drink', foodGroup: 'coffee_tea', quantity: null, unit: null, amountMinor: null, currency: 'CAD', nameSource: 'person', sure: true},
  ],
};
const expectedItems = [
  {printed: 'BANANAS', name: 'BANANAS', kind: 'food', foodGroup: 'fruit', quantity: 0.545, unit: 'kg', amount: '2.39', nameSource: 'printed', sure: true},
  {printed: 'TEA', name: 'Green tea', kind: 'drink', foodGroup: 'coffee_tea', quantity: null, unit: null, amount: null, nameSource: 'person', sure: true},
];

afterEach(() => vi.restoreAllMocks());

function fixtureApi(withReceipt: boolean) {
  const bodies: Record<string, unknown>[] = [];
  const api: LedgerApi = async (path, init) => {
    if (path.startsWith('/api/analysis/receipt-items?')) {
      return {receipt: withReceipt ? savedReceipt : null} as never;
    }
    if (path.endsWith('/receipt-items/names')) return {result: 'nothing', receipt: null} as never;
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    bodies.push(body);
    const items = (body.items as Record<string, unknown>[] | undefined) ?? [];
    if (!items.length) return {transactionId: 'tx1', receipt: null} as never;
    return {
      transactionId: 'tx1',
      receipt: {...savedReceipt, id: 'receipt-2', items: items.map((item, index) => ({
        position: index + 1, printed: String(item.printed ?? ''), name: String(item.name ?? ''),
        kind: String(item.kind ?? 'other'), foodGroup: (item.foodGroup as string | null) ?? null,
        quantity: (item.quantity as number | null) ?? null, unit: (item.unit as string | null) ?? null,
        amountMinor: item.amount === '2.39' ? 239 : null, currency: 'CAD',
        nameSource: String(item.nameSource ?? 'printed'), sure: item.sure === true,
      }))},
    } as never;
  };
  return {api, bodies};
}

async function renderSection(api: LedgerApi) {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(createElement(ReceiptItemsSection, {api, transactionId: 'tx1'})));
  const button = (label: string) => [...host.querySelectorAll('button')].find(item => item.textContent?.trim() === label);
  const click = async (label: string) => {
    const target = button(label);
    expect(target, label).toBeTruthy();
    await act(async () => target!.click());
  };
  return {host, button, click, close: () => {act(() => root.unmount()); host.remove();}};
}

it('Undo after removing a loaded receipt saves the removed lines again', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  const {api, bodies} = fixtureApi(true);
  const screen = await renderSection(api);
  try {
    await vi.waitFor(() => expect(screen.button('Remove receipt')).toBeTruthy(), {timeout: 3000, interval: 50});
    await screen.click('Remove receipt');
    await vi.waitFor(() => expect(screen.button('Undo')).toBeTruthy());
    expect(screen.host.textContent).toContain('Receipt removed');
    await screen.click('Undo');
    await vi.waitFor(() => expect(screen.host.textContent).toContain('BANANAS'));
    expect(screen.host.textContent).not.toContain('Receipt removed');
    const saves = bodies.filter(body => Array.isArray(body.items) && (body.items as unknown[]).length > 0);
    expect(saves).toHaveLength(1);
    expect(saves[0]).toMatchObject({transactionId: 'tx1', shop: 'Shop', currency: 'CAD', items: expectedItems});
  } finally {screen.close();}
});

it('keeps a scanned reading for undo after removing a just-scanned receipt', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  const {api, bodies} = fixtureApi(false);
  const screen = await renderSection(api);
  try {
    await vi.waitFor(() => expect(screen.button('Test scan items')).toBeTruthy());
    await screen.click('Test scan items');
    await act(async () => {await new Promise(resolve => setTimeout(resolve, 20));});
    await vi.waitFor(() => expect(screen.button('Remove receipt')).toBeTruthy(), {timeout: 3000, interval: 10});
    expect(screen.host.textContent).toContain('BANANAS');
    expect(bodies.filter(body => Array.isArray(body.items) && (body.items as unknown[]).length > 0)).toHaveLength(1);
  } finally {screen.close();}
});
