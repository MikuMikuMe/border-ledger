// @vitest-environment jsdom
import { IdentityResponse as Response, privateFetchSpy } from './helpers/web-session';

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import App, { preloadViews } from '../src/App';
import { demoAccounts, demoTransactions } from '../src/domain/demo-data';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
HTMLDialogElement.prototype.showModal = function() { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close = function() { this.removeAttribute('open'); };

// Idle time preloads these screens in the app.
beforeAll(async () => { await preloadViews(); });

describe('button interactions', () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;
  let reportCalls: URL[] = [];
  let transactions: typeof demoTransactions;
  let fetchSpy: ReturnType<typeof privateFetchSpy>;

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

  function mockAccountsResponse() {
    return new Response(JSON.stringify({ accounts: demoAccounts.map((account) => ({
      id: account.id,
      name: account.name,
      institution: account.institution,
      currency: account.currency,
      kind: account.kind,
      status: account.status,
      last_synced_at: account.lastSyncedAt,
      plaid_item_id: account.plaidItemId ?? null,
    })) }), { status: 200, headers: { 'content-type': 'application/json' } });
  }

  function mockPreferencesResponse(init?: RequestInit) {
    if (init?.method === 'PATCH') {
      const body = JSON.parse(String(init.body)) as { expectedRevision: number; reportingTimezone: string; weekStart: 0 | 1; preferredCurrency: string | null };
      return new Response(JSON.stringify({ reportingTimezone: body.reportingTimezone, weekStart: body.weekStart, preferredCurrency: body.preferredCurrency, revision: body.expectedRevision + 1 }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response(JSON.stringify({ reportingTimezone: 'America/Toronto', weekStart: 1, preferredCurrency: null, revision: 0 }), { status: 200, headers: { 'content-type': 'application/json' } });
  }

  function mockSummaryResponse(url: URL) {
    reportCalls.push(url);
    const target = url.searchParams.get('reportingCurrency');
    return new Response(JSON.stringify({
      ledgerId: 'personal',
      from: '2026-10-01',
      to: '2026-10-14',
      includeProvisional: false,
      currencyTotals: [
        { currency: 'CAD', confirmedMinorUnits: 10000, provisionalMinorUnits: 0, confirmedCount: 1, provisionalCount: 0 },
        { currency: 'CNY', confirmedMinorUnits: 20000, provisionalMinorUnits: 0, confirmedCount: 1, provisionalCount: 0 },
      ],
      dailyTotals: [
        { date: '2026-10-12', currency: 'CAD', confirmedMinorUnits: 10000, provisionalMinorUnits: 0 },
        { date: '2026-10-11', currency: 'CNY', confirmedMinorUnits: 20000, provisionalMinorUnits: 0 },
      ],
      reportingCurrency: target,
      convertedTotals: target ? { confirmedMinorUnits: 30000, provisionalMinorUnits: 0, confirmedCount: 2, provisionalCount: 0 } : null,
      convertedDailyTotals: target ? [{ date: '2026-10-12', confirmedMinorUnits: 30000, provisionalMinorUnits: 0 }] : [],
      fx: { provider: 'frankfurter', complete: true, unavailableSourceCurrencies: [], lockedDateCount: 1, observedDateRange: { earliest: '2026-10-12', latest: '2026-10-12' }, chineseBankBand: null },
      reviewCount: 1,
      excludedCount: 0,
      sourceCoverage: { plaid: 1, statement: 1 },
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  }

  function mockTransactionsResponse() {
    return new Response(JSON.stringify({ transactions: transactions.map((transaction) => ({
      id: transaction.id,
      account_id: transaction.accountId,
      date: transaction.date,
      merchant: transaction.merchant,
      amount_minor: transaction.amountMinor,
      currency: transaction.currency,
      category: transaction.category,
      kind: transaction.kind,
      status: transaction.status,
      source: transaction.source,
      fingerprint: transaction.fingerprint,
      note: transaction.note,
    })) }), { status: 200, headers: { 'content-type': 'application/json' } });
  }

  async function mockWorkspaceFetch(input: RequestInfo | URL, init?: RequestInit) {
    const url = new URL(String(input), 'https://ledger.example.test');
    const handlers = new Map<string, () => Response>([
      ['/api/accounts', mockAccountsResponse],
      ['/api/review/alerts', () => new Response(JSON.stringify({ items: [], page: { nextCursor: null, limit: 50 }, reviewCount: 1 }))],
      ['/api/preferences', () => mockPreferencesResponse(init)],
      ['/api/reports/summary', () => mockSummaryResponse(url)],
    ]);
    return (handlers.get(url.pathname) ?? mockTransactionsResponse)();
  }

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-10-14T16:00:00Z'));
    reportCalls = [];
    transactions = demoTransactions;
    fetchSpy = privateFetchSpy();
    fetchSpy.mockImplementation(mockWorkspaceFetch);
  });

  async function renderApp() {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root?.render(createElement(App));
      await Promise.resolve();
    });
  }

  function clickButton(label: string) {
    const button = Array.from(container?.querySelectorAll('button') ?? []).find((item) => item.textContent?.trim() === label || item.getAttribute('aria-label') === label);
    expect(button).toBeDefined();

    act(() => {
      button?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
  }

  function openView(label: string) {
    const nav = container!.querySelector('nav[aria-label="Main navigation"]')!;
    const item = Array.from(nav.querySelectorAll('button')).find(button => button.querySelector('span')?.textContent === label);
    expect(item).toBeDefined();
    act(() => item!.click());
  }

  it('opens notifications and routes to the review desk', async () => {
    await renderApp();

    clickButton('Notifications');

    expect(container?.querySelector('[role="region"][aria-label="Notifications"]')).not.toBeNull();
    expect(container?.textContent).toContain('1 transaction needs review');

    clickButton('Open review desk');

    expect(container?.textContent).toContain('Import & review');
    expect(container?.querySelector('[role="region"][aria-label="Notifications"]')).toBeNull();
  });

  it('keeps ledger review counts separate from the statement preview', async () => {
    await renderApp();
    openView('Import & review');

    expect(container?.textContent).toContain('1 transaction needs review');
    const review = container!.querySelector('section[aria-labelledby="ledger-review-title"]');
    const reviewText = review?.textContent ?? '';
    expect(reviewText).toContain('滴滴出行');
    expect(reviewText).toContain('−CNY\u00a035.60');
    expect(reviewText).toContain('Alert needs matching against a statement row.');
    expect(reviewText).not.toContain('盒马鲜生');
    expect(container?.textContent).not.toMatch(/rows? ready|Nothing waiting yet/);
    expect(container?.querySelector('input[type="file"]')).not.toBeNull();
  });

  it('starts statement comparison for the flagged transaction account', async () => {
    await renderApp();
    openView('Import & review');
    await act(async () => container!.querySelector<HTMLButtonElement>('.ledger-review-record')!.click());
    expect(container!.querySelector('dialog[open]')?.textContent).toContain('Mainland account');
    clickButton('Compare with a statement');
    expect(container!.querySelector<HTMLSelectElement>('#statement-import select')!.value).toBe('boc-cny');
    expect(document.activeElement).toBe(container!.querySelector('input[aria-label="Statement CSV"]'));
    const writes = fetchSpy.mock.calls.filter(([,init])=>!['HEAD','GET'].includes(init?.method??'GET'));
    expect(writes.map(([path,init])=>[init?.method,path,JSON.parse(String(init?.body))])).toEqual([
      ['POST','/api/analysis/pulse',{operation:'read',version:1}],
    ]);
  });

  it('previews parsed rows and preserves the file after a failed commit', async () => {
    const fetchWorkspace = fetchSpy.getMockImplementation()!;
    let attempts = 0;
    fetchSpy.mockImplementation(async (input, init) => {
      if (!String(input).endsWith('/api/imports/commit')) return fetchWorkspace(input, init);
      attempts += 1;
      return attempts === 1
        ? new Response(JSON.stringify({ error: 'Try again.' }), { status: 503 })
        : new Response(JSON.stringify({ accepted: 1, duplicates: 0, needsReview: 0 }));
    });
    vi.spyOn(crypto.subtle, 'digest').mockResolvedValue(new Uint8Array(32).buffer);
    await renderApp();
    openView('Import & review');
    const surface = container!;
    const input = surface.querySelector<HTMLInputElement>('input[type="file"]')!;
    async function selectStatement(rows: string) {
      const csv = 'Date,Description,Amount,Currency\n' + rows;
      const file = new File([csv], 'statement.csv', { type: 'text/csv' });
      Object.defineProperty(input, 'files', { configurable: true, value: [file] });
      await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    }

    await selectStatement('2026-10-14,Example Market,-12.34,CNY\nbad-date,Bad row,-1,CNY');
    expect(surface.textContent).toContain('1 valid row');
    expect(surface.textContent).toContain('1 issue to fix');
    expect(surface.textContent).toContain('Row 3');
    expect(surface.textContent).toContain('1 transaction needs review');
    expect(attempts).toBe(0);

    await selectStatement('2026-10-14,Example Market,-12.34,CNY');
    expect(surface.textContent).toContain('1 row ready');
    expect(surface.textContent).toContain('Example Market');
    expect(attempts).toBe(0);
    await act(async () => clickButton('Commit 1 row'));
    expect(surface.textContent).toContain('Try again.');
    expect(surface.textContent).toContain('Example Market');
    openView('Transactions');
    openView('Import & review');
    expect(surface.textContent).toContain('Example Market');
    await act(async () => clickButton('Commit 1 row'));
    expect(attempts).toBe(2);
    const posted = fetchSpy.mock.calls.filter(([url]) => String(url).endsWith('/api/imports/commit'));
    expect(posted[1][1]?.body).toBe(posted[0][1]?.body);
    expect(surface.textContent).toContain('1 row saved');
  });

  it('gives every page in the menu its own icon', async () => {
    await renderApp();
    const icons = [...container!.querySelectorAll('nav[aria-label="Main navigation"] svg')].map(icon => icon.innerHTML);
    expect(icons.length).toBeGreaterThan(7);
    expect(new Set(icons).size).toBe(icons.length);
  });

  it('repeats what the bank said when linking it failed', async () => {
    const fetchWorkspace = fetchSpy.getMockImplementation()!;
    fetchSpy.mockImplementation(async (input, init) => String(input).endsWith('/api/plaid/link-token')
      ? new Response(JSON.stringify({ link_token: 'link' })) : fetchWorkspace(input, init));
    vi.stubGlobal('Plaid', { create: ({ onExit }: { onExit(error: object, metadata: object): void }) => ({
      open: () => queueMicrotask(() => onExit({ display_message: 'Your bank is not available right now.' }, {})), destroy() {},
    }) });
    try {
      await renderApp();
      openView('Accounts & settings');
      await act(async () => clickButton('Start bank connection'));
      expect(container!.textContent).toContain('Your bank is not available right now.');
    } finally { vi.unstubAllGlobals(); }
  });

  it('says why the server refused an import and keeps the file', async () => {
    const fetchWorkspace = fetchSpy.getMockImplementation()!;
    fetchSpy.mockImplementation(async (input, init) => String(input).endsWith('/api/imports/commit')
      ? new Response(JSON.stringify({ error: 'Currency USD is not approved for this account.' }), { status: 400 })
      : fetchWorkspace(input, init));
    vi.spyOn(crypto.subtle, 'digest').mockResolvedValue(new Uint8Array(32).buffer);
    await renderApp();
    openView('Import & review');
    const input = container!.querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File(['Date,Description,Amount,Currency\n2026-10-14,Example Market,-12.34,CNY'], 'statement.csv', { type: 'text/csv' });
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    await act(async () => clickButton('Commit 1 row'));
    expect(container!.textContent).toContain('Currency USD is not approved for this account.');
    expect(container!.textContent).not.toContain('Could not confirm the import');
    expect(container!.textContent).toContain('Example Market');
  });

  it('opens the profile menu with the active access boundary', async () => {
    await renderApp();

    clickButton('Open profile menu');

    expect(container?.querySelector('[role="region"][aria-label="Profile"]')).not.toBeNull();
    expect(container?.textContent).toContain('GitHub sign-in through Cloudflare Access');
  });

  it('changes the spending chart period from its menu', async () => {
    await renderApp();

    clickButton('Daily');
    expect(container?.querySelector('[role="region"][aria-label="Chart period options"]')).not.toBeNull();

    clickButton('Weekly');

    expect(container?.textContent).toContain('W1 — W2 OCT');
    expect(container?.querySelector('[role="region"][aria-label="Chart period options"]')).toBeNull();
  });

  it('responds to export and exposes additional transaction filters', async () => {
    await renderApp();
    await act(async () => openView('Transactions'));

    const tools = container!.querySelector<HTMLDetailsElement>('details.transaction-tools')!;
    const firstRecord = container!.querySelector('.transaction-open')!;
    expect(container!.querySelector('[aria-label="Search transactions"]')?.compareDocumentPosition(firstRecord)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(tools.open).toBe(false);
    act(() => tools.querySelector('summary')!.click());
    expect(tools.open).toBe(true);
    expect(tools.querySelector('select[aria-label="Source"]')).not.toBeNull();

    vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});
    await act(async()=>clickButton('Export ledger'));
    expect(container?.textContent).toContain('CSV export prepared for 12 ledger records.');
  });

  it('announces an export of exactly one record in the singular', async () => {
    transactions = demoTransactions.slice(0, 1);
    vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});
    await renderApp();
    await act(async () => openView('Transactions'));
    act(() => container!.querySelector<HTMLElement>('details.transaction-tools summary')!.click());
    await act(async()=>clickButton('Export ledger'));
    expect(container?.textContent).toContain('CSV export prepared for 1 ledger record.');
  });

  function exportPage(ledger:typeof demoTransactions,offset:number,mode:string,read:number){
    if(offset&&mode==='lost')throw Error('Lost permission');
    if(offset&&mode==='duplicate')return [ledger[0]];
    const page=ledger.slice(offset,offset+500);
    if(mode==='stale'&&read===2)page[0]={...page[0],amountMinor:900};
    return page;
  }

  function pagedLedger(){
    const original=fetchSpy.getMockImplementation()!;
    const ledger=Array.from({length:501},(_,index)=>({...demoTransactions[0],id:'row-'+index,merchant:'Merchant '+index}));
    let pageZero=0;
    let mode='complete';
    fetchSpy.mockImplementation(async(input,init)=>{
      const url=new URL(String(input),'https://ledger.example.test');
      if(url.pathname!=='/api/transactions')return original(input,init);
      const offset=Number(url.searchParams.get('offset'));
      if(offset===0)pageZero++;
      transactions=exportPage(ledger,offset,mode,pageZero);
      return original(input,init);
    });
    return (scenario:string)=>{mode=scenario;pageZero=0;};
  }

  it('only exports a complete, stable ledger and includes rows past the first 500', async()=>{
    const selectScenario=pagedLedger();
    const created=vi.fn(()=> 'blob:local');
    vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});
    vi.stubGlobal('URL',class extends URL{static createObjectURL=created;static revokeObjectURL=vi.fn();});
    try{
      await renderApp();
      await act(async()=>openView('Transactions'));
      act(()=>container!.querySelector('details.transaction-tools summary')!.dispatchEvent(new MouseEvent('click',{bubbles:true})));
      for(const mode of ['lost','duplicate','stale','complete']){
        selectScenario(mode);
        await act(async()=>clickButton('Export ledger'));
        if(mode!=='complete'){
          expect(created,mode).not.toHaveBeenCalled();
          expect(container!.textContent).toContain('Export stopped.');
        }
      }
      expect(created).toHaveBeenCalledTimes(1);
      expect(container!.textContent).toContain('CSV export prepared for 501 ledger records.');
    }finally{vi.unstubAllGlobals();}
  });

  it('responds to reporting rules and data policy controls', async () => {
    await renderApp();
    await act(async () => openView('Accounts & settings'));

    for (const sectionId of ['reporting-settings', 'category-settings', 'data-policy']) {
      expect(container?.querySelector('a[href="#' + sectionId + '"]')).not.toBeNull();
      expect(container?.querySelector('#' + sectionId)).not.toBeNull();
    }

    clickButton('Read the data policy');
    expect(container?.querySelector('[role="region"][aria-label="Data policy"]')).not.toBeNull();
    expect(container?.textContent).toContain('This browser never receives bank passwords.');
  });

  it('shows renamed categories in Transactions after cleanup from settings', async () => {
    const fetchWorkspace = fetchSpy.getMockImplementation()!;
    let category = 'Groceries';
    fetchSpy.mockImplementation(async (input, init) => {
      const path = new URL(String(input), 'https://ledger.example.test').pathname;
      if (path === '/api/categories') {
        return new Response(JSON.stringify({ categories: [{ name: category, archived: false }] }));
      }
      if (path === '/api/categories/preview') {
        return new Response(JSON.stringify({ from: 'Groceries', to: 'Food shopping', transactions: 3, budget: {}, conflicts: [], version: 'v1' }));
      }
      if (path === '/api/categories/cleanup') {
        category = 'Food shopping';
        transactions = transactions.map(transaction => transaction.category === 'Groceries' ? { ...transaction, category } : transaction);
        return new Response(JSON.stringify({ ok: true }));
      }
      return fetchWorkspace(input, init);
    });
    await renderApp();
    await act(async () => openView('Accounts & settings'));

    clickButton('More actions for Groceries');
    clickButton('Rename or merge…');
    const input = container!.querySelector<HTMLInputElement>('.category-merge-panel input')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Food shopping');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => clickButton('Preview changes'));
    expect(container!.textContent).toContain('Transactions: 3');
    await act(async () => clickButton('Confirm changes'));
    expect(container!.textContent).toContain('Category updated.');

    await act(async () => openView('Transactions'));
    const transaction = [...container!.querySelectorAll('tr')].find(row => row.textContent?.includes('Union Station Market'));
    expect(transaction?.textContent).toContain('Food shopping');
  });

  it.each([
    ['Week starts on', 'monday', 'sunday'],
    ['Time zone', 'America/Toronto', 'Asia/Shanghai'],
    ['Currency for totals', '', 'EUR'],
  ])('keeps a failed %s save visible beside the restored value until retry', async (label, initial, next) => {
    await renderApp();
    await act(async () => openView('Accounts & settings'));
    const select = container!.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
    const choose = () => act(async () => {
      select.value = next;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    fetchSpy.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await choose();
    expect(select.value).toBe(initial);
    const alert = select.closest('.settings-row')!.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('We couldn’t confirm the save');
    expect(select.getAttribute('aria-describedby')).toBe(alert?.id);
    expect(container!.querySelector('.app-notice')).toBeNull();
    await choose();
    expect(select.value).toBe(next);
    expect(container!.querySelector('#reporting-settings [role="alert"]')).toBeNull();
    expect(select.hasAttribute('aria-describedby')).toBe(false);
  });

  it('saves the selected reporting timezone and uses it in the next report', async () => {
    await renderApp();
    await act(async () => openView('Accounts & settings'));

    const select = container!.querySelector<HTMLSelectElement>('select[aria-label="Time zone"]')!;
    expect(select.value).toBe('America/Toronto');
    await act(async () => {
      select.value = 'Asia/Shanghai';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });

    expect(fetchSpy).toHaveBeenCalledWith('/api/preferences', expect.objectContaining({
      method: 'PATCH',
      body: expect.stringContaining('"reportingTimezone":"Asia/Shanghai"'),
    }));
    expect(select.value).toBe('Asia/Shanghai');
    await act(async()=>openView('Overview'));
    expect(reportCalls.some(url => url.searchParams.get('timeZone') === 'Asia/Shanghai')).toBe(true);
  });

  it('uses plain currency and date labels for both visible and spoken controls', async () => {
    await renderApp();
    openView('Accounts & settings');

    const panel = container!.querySelector('#reporting-settings')!;
    expect(panel.querySelector('h2')?.textContent).toBe('Currency and dates');
    expect(panel.textContent).not.toMatch(/reporting/i);
    expect(panel.querySelector('option[value="CAD"]')?.textContent).toBe('CAD');
    expect(panel.querySelector('option[value="America/Toronto"]')?.textContent).toBe('Toronto');
    for (const row of panel.querySelectorAll('.settings-row')) {
      expect(row.querySelector('select')?.getAttribute('aria-label')).toBe(row.querySelector('strong')?.textContent);
    }
  });

  it('persists the total spending currency and requests it as a reporting target', async () => {
    await renderApp();
    openView('Accounts & settings');

    const select = container?.querySelector<HTMLSelectElement>('select[aria-label="Currency for totals"]');
    expect(select).not.toBeNull();
    await act(async () => {
      if (select) {
        select.value = 'EUR';
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(select?.value).toBe('EUR');
    await act(async()=>openView('Overview'));
    expect(reportCalls.some((url) => url.searchParams.get('reportingCurrency') === 'EUR' && !url.searchParams.has('currency'))).toBe(true);
  });
});
