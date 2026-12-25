// @vitest-environment jsdom
import {act, createElement} from 'react';
import type React from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach, expect, it, vi} from 'vitest';
import {ledgerSession} from '../src/domain/api';
import type {EvidenceScope} from '../shared/pulse-navigation';
import {march, report, today} from './fixtures/pulse-chart';
import {ActivityOutlet} from '../src/ActivityOutlet';
import type {Transaction} from '../src/domain/types';
import {useLedgerExport, type ExportFilter} from '../src/ledger-export';
import type {AppAccount} from '../src/workspace-records';
import {translatePlural} from '../shared/i18n';
import type {Locale} from '../shared/i18n/locales';
import {ActivityRecords} from '../src/components/TransactionRecords';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
const transactions: Transaction[] = Array.from({length: 500}, (_, i) => ({
  id: String(i), date: i === 499 ? '2026-12-02' : '2026-12-01', merchant: 'Shop ' + i,
  kind: 'expense', source: 'manual', status: 'confirmed', category: 'Food',
  accountId: 'bank', amountMinor: -100, currency: 'CAD', fingerprint: String(i),
}));
const records = () => [...document.querySelectorAll<HTMLButtonElement>('.activity-record .transaction-open')];
const button = (name: string) => [...document.querySelectorAll('button')].find(node => node.textContent?.trim() === name);
const more = () => button('Load more');
const search = (value: string) => act(() => {
  const input = document.querySelector('input')!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', {bubbles: true}));
});

type Download = boolean | {onFinish?: (count: number | null) => void};

function activityApi(evidence?: EvidenceScope) {
  return vi.fn(async (path: string): Promise<unknown> => {
    if (path === '/api/categories') return {categories: []};
    if (evidence && path.startsWith('/api/reports/summary?')) return report(march, today);
    throw Error('Offline');
  });
}

type ActivityProps = React.ComponentProps<typeof ActivityOutlet>;

function activityHost(props: ActivityProps, download: Download, onFinish?: (count: number | null) => void) {
  return function Host({rows, available}: {rows: Transaction[]; available: AppAccount[]}) {
    const ledgerExport = useLedgerExport(props.api, count => onFinish?.(count));
    return createElement(ActivityOutlet, {...props, transactions:rows, accounts:available,
      cancelExport:ledgerExport.busy ? ledgerExport.cancel : undefined, onExport:download ? ledgerExport.save : props.onExport});
  };
}

async function renderActivity(initial = transactions, evidence?: EvidenceScope, accounts: AppAccount[] = [], download: Download = false) {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const api = activityApi(evidence);
  const onExport = vi.fn<(filter?: ExportFilter) => void>();
  const onFinish = typeof download === 'object' ? download.onFinish : undefined;
  const props: ActivityProps = {transactions: initial, accounts, api: api as never, entry: {evidence}, onChanged: async () => {}, openPayment: () => {}, closePayment: () => {}, onExport};
  const Host = activityHost(props, download, onFinish);
  const show = (key: string, rows = initial, available = accounts) =>
    act(async () => root.render(createElement(Host, {key, rows, available})));
  await show('initial');
  return {show, api, onExport, root};
}
afterEach(() => document.body.replaceChildren());

const recordStatus = (status: string) => [...document.querySelectorAll(`.activity-record-completeness[data-completeness="${status}"]`)];
const incomplete = () => recordStatus('incomplete');
const exhausted = () => recordStatus('exhausted');

async function renderRecords({transactions: rows, hasMore = false, failed = false}: {
  transactions: Transaction[]; hasMore?: boolean; failed?: boolean;
}) {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(createElement(ActivityRecords, {
    transactions: rows, hasMore, onOpen: vi.fn(),
    failedText: failed ? 'Could not load more records. Select Load more to try again.' : undefined,
  })));
  const html = host.innerHTML;
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = html;
  return html;
}

it('keeps an incomplete 500-cap list distinct from an exhausted one', async () => {
  await renderRecords({transactions, hasMore: true});
  expect(incomplete()).toHaveLength(1);
  expect(incomplete()[0].textContent).toContain('More matching records exist than are shown.');
  expect(document.querySelector('.activity-record-count')?.textContent).toBe('500 records');
  expect(exhausted()).toHaveLength(0);
});

it('keeps a failed page distinct from both incomplete and exhausted with the existing load control', async () => {
  await renderRecords({transactions, hasMore: true, failed: true});
  expect(incomplete()).toHaveLength(1);
  expect(document.body.textContent).toContain('Could not load more records. Select Load more to try again.');
  expect(exhausted()).toHaveLength(0);
});

it('marks every matching record as exhausted once the final page is loaded', async () => {
  await renderRecords({transactions, hasMore: false});
  expect(exhausted()).toHaveLength(1);
  expect(exhausted()[0].textContent).toContain('All matching records are shown.');
  expect(document.querySelector('.activity-record-count')?.textContent).toBe('500 records');
  expect(incomplete()).toHaveLength(0);
});

it('shows no completeness line for an empty exhausted search', async () => {
  await renderRecords({transactions: [], hasMore: false});
  expect(document.querySelector('.activity-record-completeness')).toBeNull();
  expect(document.querySelector('.activity-record-empty')?.textContent).toContain('No records match that filter.');
});

it('does not call an incomplete empty search exhausted', async () => {
  await renderRecords({transactions: [], hasMore: true});
  expect(incomplete()).toHaveLength(1);
  expect(document.querySelector('.activity-record-count')?.textContent).toBe('No matches in the records loaded so far.');
  expect(document.body.textContent).not.toContain('No records match that filter.');
});

it('respects focus moved after CSV done and creates only one download for rapid presses', async () => {
  const created = vi.fn(() => 'blob:local');
  const downloads: string[] = [];
  vi.stubGlobal('URL', class extends URL {static createObjectURL = created; static revokeObjectURL = vi.fn();});
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { downloads.push(this.download); });
  const finish = vi.fn<(count: number | null) => void>();
  let release!: (value: unknown) => void;
  const pending = new Promise<unknown>(resolve => { release = resolve; });
  const {root, api} = await renderActivity(transactions.slice(0, 1), undefined, [], {onFinish: finish});
  try {
    search('Shop');
    act(() => document.querySelector<HTMLElement>('.transaction-tools summary')!.click());
    api.mockImplementation(async (path: string) => {
      if (path === '/api/categories') return {categories: []};
      if (path.includes('offset=')) return pending;
      throw Error(path);
    });
    const trigger = button('Export filtered records')!;
    const ledger = button('Export ledger')!;
    trigger.focus();
    act(() => trigger.click());
    act(() => ledger.click());
    act(() => trigger.click());
    const input = document.querySelector('input')!;
    input.focus();
    const row = {...transactions[0], account_id: 'bank', amount_minor: -100};
    await act(async () => release({transactions: [row]}));
    expect(api.mock.calls.filter(([path]) => path.includes('offset=')).length).toBe(1);
    expect(created).toHaveBeenCalledOnce();
    expect(downloads).toEqual(['border-ledger.csv']);
    expect(document.activeElement).toBe(input);
    expect(finish).toHaveBeenCalledWith(1);
  } finally { act(() => root.unmount()); click.mockRestore(); vi.unstubAllGlobals(); }
});

const exportForms = {
  one: 'CSV export prepared for {count} ledger record.',
  other: 'CSV export prepared for {count} ledger records.',
} as const;
it.each(['en', 'zh-Hans', 'zh-Hant', 'ja', 'fr', 'es'] as Locale[])('confirms a single-record export in the singular in %s', locale => {
  expect(translatePlural(locale, exportForms, 1)).not.toBe(translatePlural(locale, exportForms, 2));
  expect(translatePlural(locale, exportForms, 1)).toContain('1');
  if (locale === 'en') expect(translatePlural(locale, exportForms, 1)).toBe('CSV export prepared for 1 ledger record.');
});

it.each(['cancel', 'failure', 'moved', 'cleared'])('keeps export focus and blocks duplicate requests on %s', async outcome => {
  const {root, api} = await renderActivity(transactions, undefined, [], true);
  try {
    search('Shop');
    act(() => document.querySelector<HTMLElement>('.transaction-tools summary')!.click());
    const filtered = button('Export filtered records')!;
    const ledger = button('Export ledger')!;
    const trigger = outcome === 'failure' ? ledger : filtered;
    let fail!: () => void;
    api.mockReturnValueOnce(new Promise((_, reject) => {fail = () => reject(Error('Offline'));}));
    trigger.focus();
    act(() => trigger.click());
    expect(document.activeElement).toBe(trigger);
    expect(document.body.textContent).toContain('Preparing CSV…');
    for (const action of [filtered, ledger]) {
      expect(action.getAttribute('aria-disabled')).toBe('true');
      act(() => action.click());
    }
    expect(api.mock.calls.filter(([path]) => path.includes('offset='))).toHaveLength(1);
    const input = document.querySelector('input')!;
    if (outcome === 'moved') input.focus();
    if (outcome === 'cleared') search('');
    if (outcome === 'cancel' || outcome === 'cleared') {
      button('Cancel')!.focus();
      act(() => button('Cancel')!.click());
    }
    await act(async () => fail());
    expect(button('Cancel')).toBeUndefined();
    const expected: Record<string, HTMLElement> = {moved:input, cleared:ledger, cancel:filtered, failure:ledger};
    expect(document.activeElement).toBe(expected[outcome]);
  } finally { act(() => root.unmount()); }
});

it('clears active filters together while retaining search, focus and the filtered export scope', async () => {
  const {onExport, root} = await renderActivity();
  try {
    search('Shop 498');
    const summary = document.querySelector<HTMLElement>('.transaction-tools summary')!;
    act(() => summary.click());
    const fields = [...document.querySelectorAll<HTMLSelectElement>('.filter-selects select')];
    act(() => fields.forEach(field => {
      field.selectedIndex = 1;
      field.dispatchEvent(new Event('change', {bubbles: true}));
    }));
    expect(summary.textContent).toContain('4 active');
    expect(records()).toHaveLength(0);
    act(() => button('Clear filters')!.click());
    expect(fields.map(field => field.value)).toEqual(['all','all','all','all']);
    expect(document.activeElement).toBe(summary);
    expect(button('Clear filters')).toBeUndefined();
    expect(records().map(row => row.dataset.focus)).toEqual(['payment:498']);
    act(() => button('Export filtered records')!.click());
    expect(onExport.mock.calls[0][0]!(transactions)).toEqual([transactions[498]]);
  } finally { act(() => root.unmount()); }
});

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

it('keeps server pagination focused on failure and focuses the first new payment after retry', async () => {
  const {root, api} = await renderActivity();
  try {
    search('Shop 498');
    const trigger = more()!;
    trigger.focus();
    await act(async () => trigger.click());
    expect(document.querySelector('[role=alert]')?.textContent).toBe('Could not load more records. Select Load more to try again.');
    expect(document.activeElement).toBe(trigger);
    const row = {...transactions[498], id:'new', date:'2026-12-03', account_id:'bank', amount_minor:-100};
    api.mockResolvedValueOnce({transactions:[row]});
    await act(async () => trigger.click());
    expect(records().map(node => node.dataset.focus)).toEqual(['payment:new', 'payment:498']);
    expect(document.activeElement).toBe(records()[0]);
    expect(more()).toBeUndefined();
    expect(document.body.textContent).not.toContain('No records match that filter.');
  } finally { act(() => root.unmount()); }
});

it('keeps the busy button focusable and hands off to the record count on an empty final page', async () => {
  const {root, api} = await renderActivity();
  try {
    search('absent');
    expect(document.querySelector('.activity-record-count')?.textContent).toBe('No matches in the records loaded so far.');
    expect(document.body.textContent).not.toContain('No records match that filter.');
    const trigger = more()!;
    trigger.focus();
    let finish!: () => void;
    api.mockReturnValueOnce(new Promise(resolve => {finish = () => resolve({transactions:[]});}));
    act(() => trigger.click());
    expect(trigger.getAttribute('aria-disabled')).toBe('true');
    expect(trigger.disabled).toBe(false);
    act(() => trigger.click());
    expect(api.mock.calls.filter(([path]) => path.includes('offset='))).toHaveLength(1);
    await act(async () => finish());
    expect(document.body.textContent).toContain('No records match that filter.');
    expect(more()).toBeUndefined();
    expect(document.activeElement).toBe(document.querySelector('.activity-record-count'));
  } finally { act(() => root.unmount()); }
});

it('hands off to local pagination when the visible window is full', async () => {
  const {root, api} = await renderActivity(transactions.map((row, index) => ({
    ...row, merchant:index < 32 ? 'Match' : 'Other',
  })));
  try {
    search('Match');
    const trigger = more()!;
    trigger.focus();
    const row = {...transactions[0], merchant:'Match', id:'late', account_id:'bank', amount_minor:-100};
    api.mockResolvedValueOnce({transactions:[row]});
    await act(async () => trigger.click());
    expect(document.activeElement).toBe(more());
    act(() => more()!.click());
    expect(document.activeElement).toBe(records()[32]);
  } finally { act(() => root.unmount()); }
});

it('respects focus moved to search while a server page is pending', async () => {
  const {root, api} = await renderActivity();
  try {
    search('Shop 498');
    const trigger = more()!;
    trigger.focus();
    const input = document.querySelector<HTMLInputElement>('[data-focus=search]')!;
    api.mockResolvedValueOnce({transactions:[{...transactions[498], id:'new', account_id:'bank', amount_minor:-100}]});
    await act(async () => {
      trigger.click();
      input.focus();
    });
    expect(records()).toHaveLength(2);
    expect(document.activeElement).toBe(input);
  } finally { act(() => root.unmount()); }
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

it('keeps a category and currency that vanish on refresh selected until filters are cleared', async () => {
  const before = transactions.slice(0, 2);
  const after = transactions.slice(2, 4).map(row => ({...row, category: 'Rent', currency: 'USD'}));
  const {show, root, onExport} = await renderActivity(before);
  const fields = () => [...document.querySelectorAll<HTMLSelectElement>('.filter-selects select')];
  try {
    search('Shop');
    act(() => document.querySelector<HTMLElement>('.transaction-tools summary')!.click());
    const choose = (index: number, value: string) => act(() => {
      const field = fields()[index];
      field.value = value;
      field.dispatchEvent(new Event('change', {bubbles: true}));
    });
    choose(0, 'CAD');
    choose(1, 'Food');
    expect(fields().map(field => field.value)).toEqual(['CAD', 'Food', 'all', 'all']);
    expect(records()).toHaveLength(2);
    await show('initial', after);
    expect(fields().map(field => field.value)).toEqual(['CAD', 'Food', 'all', 'all']);
    expect(records()).toHaveLength(0);
    act(() => button('Export filtered records')!.click());
    expect(onExport.mock.calls[0][0]!([...before, ...after])).toEqual(before);
    act(() => button('Clear filters')!.click());
    expect(fields().map(field => field.value)).toEqual(['all', 'all', 'all', 'all']);
    expect(document.querySelector<HTMLInputElement>('input')!.value).toBe('Shop');
    expect(records()).toHaveLength(2);
  } finally { act(() => root.unmount()); }
});

function applyDates(start: string, end: string) {
  const fields = [...document.querySelectorAll<HTMLInputElement>('.filter-selects input[type=date]')];
  expect(fields.map(field => field.labels![0].textContent)).toEqual(['Start date', 'End date']);
  act(() => fields.forEach((field, index) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, index ? end : start);
    field.dispatchEvent(new Event('input', {bubbles: true}));
  }));
  act(() => button('Apply range')!.click());
}

it('narrows ledger dates inclusively, preserves search and restores dates and pagination on Back', async () => {
  const {show, api, root, onExport} = await renderActivity();
  const original = structuredClone(transactions);
  try {
    search('Shop');
    act(() => document.querySelector<HTMLElement>('.transaction-tools summary')!.click());
    applyDates('2026-12-01', '2026-12-01');
    expect(document.activeElement).toBe(document.querySelector('.transaction-tools summary'));
    expect(records()[0].dataset.focus).toBe('payment:0');
    act(() => more()!.click());
    const expanded = records().length;
    await show('return');
    expect(records()).toHaveLength(expanded);
    expect(document.querySelector('.transaction-tools summary')!.textContent).toContain('1 active');
    act(() => button('Export filtered records')!.click());
    expect(onExport.mock.calls[0][0]!(transactions)).toEqual(original.slice(0, 499));
    applyDates('2026-12-02', '2026-12-01');
    expect(button('Apply range')!.disabled).toBe(true);
    expect(document.querySelector('[role=alert]')!.textContent).toContain('start on or before the end');
    expect(records()).toHaveLength(expanded);
    applyDates('2026-12-01', '2026-12-02');
    act(() => button('Export filtered records')!.click());
    expect(onExport.mock.calls[1][0]!(transactions)).toEqual(original);
    applyDates('2027-01-01', '2027-01-01');
    expect(records()).toHaveLength(0);
    expect(more()).toBeTruthy();
    const row = {...transactions[0], account_id:'bank', amount_minor:-100};
    api.mockResolvedValueOnce({transactions:[{...row, id:'500', date:'2027-01-01'}, {...row, id:'501'}]});
    await act(async () => more()!.click());
    expect(api).toHaveBeenCalledWith('/api/transactions?offset=500');
    expect(records().map(node => node.dataset.focus)).toEqual(['payment:500']);
    await show('back');
    expect(records().map(node => node.dataset.focus)).toEqual(['payment:500']);
    act(() => button('Clear filters')!.click());
    expect(document.querySelector<HTMLInputElement>('input')!.value).toBe('Shop');
    expect(records()[0].dataset.focus).toBe('payment:500');
    expect(records().length).toBeLessThan(expanded);
    expect(api.mock.calls.every(([path]) => path === '/api/categories' || path === '/api/transactions?offset=500')).toBe(true);
    expect(transactions).toEqual(original);
  } finally { act(() => root.unmount()); }
});

it('keeps the report day and account scope through midnight, wider dates, clear and filtered export', async () => {
  const snapshot = vi.spyOn(ledgerSession, 'snapshot').mockReturnValue({
    epoch: 1, revision: 0, checking: false, error: null, identity: {userId: march.ownerId, ledgerId: march.ledgerId, session: 'test'},
  });
  const rail: Transaction = {...transactions[0], id:'rail', merchant:'rail', accountId:march.accountIds[0],
    amountMinor:-18000, category:'Travel', editRevision:2, annotationRevision:1, date:'2026-03-08',
    sourceTime:{kind:'bank', time:'2026-03-09T00:00:00Z', precision:'second', zone:'UTC'}};
  const items = [rail, {...rail, accountId:'unrelated'}, {...rail, id:'return', kind:'refund' as const,
    date:march.to, amountMinor:1000}];
  const {root, show, onExport} = await renderActivity(items, {selection:march, day:rail.date}, [account(rail.accountId), account('unrelated')]);
  try {
    act(() => document.querySelector<HTMLElement>('.transaction-tools summary')!.click());
    expect([...accountField().options].map(option => option.value)).toEqual(['', rail.accountId]);
    chooseAccount(rail.accountId);
    applyDates(march.to, march.to);
    expect(records()).toHaveLength(0);
    applyDates(march.from, march.to);
    expect(records().map(row => row.dataset.focus)).toEqual(['payment:rail']);
    act(() => button('Clear filters')!.click());
    expect(records().map(row => row.dataset.focus)).toEqual(['payment:rail']);
    act(() => button('Export filtered records')!.click());
    expect(onExport.mock.calls[0][0]!(items)).toEqual([rail]);
    chooseAccount(rail.accountId);
    snapshot.mockReturnValue({epoch:2, revision:0, checking:false, error:null, identity:{userId:'other',ledgerId:march.ledgerId,session:'other'}});
    await show('owner-change');
    expect(records()).toHaveLength(0);
    expect(accountField()).toBeNull();
    expect(button('Export filtered records')).toBeUndefined();
  } finally { act(() => root.unmount()); snapshot.mockRestore(); }
});

const account = (id: AppAccount['id']): AppAccount => ({
  id, name: 'Everyday', institution: 'Bank', currency: 'CAD', kind: 'chequing',
  status: 'connected', provider: null, lastSyncedAt: null,
});
const accountField = () => document.querySelector<HTMLSelectElement>('.filter-selects select[aria-label="Account"]')!;
function chooseAccount(id: AppAccount['id']) {
  act(() => {
    const field = accountField();
    field.value = id;
    field.dispatchEvent(new Event('change', {bubbles: true}));
  });
}

it('keeps a duplicate-name account by ID through paging, Back and the downloaded CSV', async () => {
  const accounts = [account('bank'), account('all')];
  const {root, show, api} = await renderActivity(transactions, undefined, accounts, true);
  const created = vi.fn((_blob: Blob) => 'blob:local');
  const downloads: string[] = [];
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function(this: HTMLAnchorElement) {
    downloads.push(this.download);
  });
  vi.stubGlobal('URL', class extends URL {static createObjectURL = created; static revokeObjectURL = vi.fn();});
  try {
    const summary = document.querySelector<HTMLElement>('.transaction-tools summary')!;
    act(() => summary.click());
    const labels = [...accountField().options].map(option => option.textContent);
    expect(labels).toEqual(['All','1 · Bank · Everyday','2 · Bank · Everyday']);
    expect(accountField().options[1].value).toBe('all');
    expect(labels.join(' ')).not.toContain('bank');
    chooseAccount('all');
    search('Shop');
    applyDates('2026-12-01', '2026-12-01');
    expect(summary.textContent).toContain('2 active');
    expect(records()).toHaveLength(0);
    const first = transactions.map(row => ({...row, account_id:row.accountId, amount_minor:row.amountMinor}));
    const second = [{...first[0], account_id:'all', id:'500', merchant:'Shop late', amount_minor:-1234},
      {...first[499], account_id:'all', id:'501'}, {...first[0], account_id:'all', id:'502', merchant:'Cafe'}];
    api.mockRejectedValueOnce(Error('Interrupted'));
    await act(async () => more()!.click());
    expect(document.querySelector('[role=alert]')).toBeTruthy();
    expect(accountField().value).toBe('all');
    api.mockResolvedValueOnce({transactions:second});
    await act(async () => more()!.click());
    expect(api).toHaveBeenCalledWith('/api/transactions?offset=500');
    await show('back', transactions, [...accounts].reverse());
    expect(accountField().value).toBe('all');
    expect([...accountField().options].map(option => option.textContent)).toEqual(labels);
    expect(records().map(node => node.dataset.focus)).toEqual(['payment:500']);
    for (const page of [first, second, first, second]) api.mockResolvedValueOnce({transactions:page});
    const trigger = button('Export filtered records')!;
    trigger.focus();
    await act(async () => trigger.click());
    expect(document.activeElement).toBe(trigger);
    expect(downloads).toEqual(['border-ledger.csv']);
    const file = new FileReader();
    const csv = new Promise(resolve => { file.onload = () => resolve(file.result); });
    file.readAsText(created.mock.calls[0][0]);
    expect(await csv).toBe('Date,Merchant,Category,Source,State,Amount,Currency,Note\n2026-12-01,Shop late,Food,Manual,Confirmed,-12.34,CAD,');
    await show('back', transactions, [accounts[0]]);
    expect(accountField().selectedOptions[0].textContent).toBe('Account unavailable');
    expect(records()).toHaveLength(0);
    act(() => button('Clear filters')!.click());
    expect(accountField().value).toBe('');
    expect(document.querySelector<HTMLInputElement>('input')!.value).toBe('Shop');
    expect(records().length).toBeGreaterThan(0);
    expect(document.activeElement).toBe(document.querySelector('.transaction-tools summary'));
  } finally { act(() => root.unmount()); click.mockRestore(); vi.unstubAllGlobals(); }
});

it('says that payments are loading or could not be loaded instead of blaming a filter', async () => {
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  const props = {accounts: [], transactions: [], api: vi.fn(async () => ({categories: []})) as never, entry: {},
    onChanged: vi.fn(), openPayment: vi.fn(), closePayment: vi.fn(), onExport: vi.fn()};
  const show = (status: 'loading' | 'error' | 'ready') => act(async () => root.render(createElement(ActivityOutlet, {...props, status})));
  try {
    await show('loading');
    expect(document.body.textContent).toContain('Loading…');
    expect(document.body.textContent).not.toContain('No records match');
    await show('error');
    expect(document.body.textContent).toContain('Your payments could not be loaded.');
    await show('ready');
    expect(document.body.textContent).toContain('No records match that filter.');
  } finally { act(() => root.unmount()); }
});

it('names the day a list from Overview is limited to', async () => {
  const snapshot = vi.spyOn(ledgerSession, 'snapshot').mockReturnValue({
    ...ledgerSession.snapshot(), identity: {userId: march.ownerId, ledgerId: march.ledgerId, session: 'test'},
  });
  const {root} = await renderActivity(transactions, {selection: march, day: '2026-03-08'});
  try {
    expect(document.querySelector('.activity-scope')?.textContent).toContain('Mar 8, 2026');
  } finally { act(() => root.unmount()); snapshot.mockRestore(); }
});
