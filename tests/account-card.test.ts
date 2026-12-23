// @vitest-environment jsdom
import { IdentityResponse as Response, privateFetchSpy } from './helpers/web-session';

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import App, { preloadViews } from '../src/App';
import { openPlaidLink } from '../src/plaid-link';
import { demoAccounts, demoTransactions } from '../src/domain/demo-data';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function buttonWithText(container: HTMLElement, text: string) {
  return Array.from(container.querySelectorAll('button')).find((button) => button.textContent.includes(text));
}

function mockLunchFlowAccountApp(plaidRequests: string[]) {
  return privateFetchSpy().mockImplementation(async (input) => {
    const path = new URL(String(input), 'https://ledger.example.test').pathname;
    if (path === '/api/accounts') {
      return new Response(JSON.stringify({ accounts: [{
        id: 'lunchflow-rbc-chequing',
        name: 'Everyday Chequing',
        institution: 'RBC Royal Bank',
        currency: 'CAD',
        kind: 'chequing',
        status: 'connected',
        provider: 'lunchflow',
        balanceMinor: '-1234', balanceStale:true, balanceObservedAt:'2026-10-20T11:50:00Z',
        last_synced_at: '2026-10-22T14:00:00.000Z',
        plaid_item_id: 'should-not-be-used',
      }] }));
    }
    if (path === '/api/transactions') return new Response(JSON.stringify({ transactions: [] }));
    if (path === '/api/preferences') return new Response(JSON.stringify({ reportingTimezone: 'America/Toronto', weekStart: 1, preferredCurrency: null, revision: 0 }));
    if (path === '/api/lunchflow/accounts') return new Response(JSON.stringify({ configured: true, accounts: [] }));
    if (path.startsWith('/api/plaid/')) plaidRequests.push(path);
    return new Response(JSON.stringify({ queued: [], accounts: 0 }));
  });
}

// Idle time preloads these screens in the app.
beforeAll(async () => { await preloadViews(); });

describe('account card options', () => {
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
    delete window.Plaid;
  });

  it('opens account options when the three-dot button is clicked', async () => {
    privateFetchSpy().mockImplementation(async (input) => {
      if (String(input).endsWith('/api/accounts')) return new Response(JSON.stringify({ accounts: demoAccounts.map((account) => ({ ...account, last_synced_at: account.lastSyncedAt, plaid_item_id: account.plaidItemId ?? null })) }));
      return new Response(JSON.stringify({ transactions: demoTransactions.map((transaction) => ({ ...transaction, account_id: transaction.accountId, amount_minor: transaction.amountMinor })) }));
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root!.render(createElement(App));
      await Promise.resolve();
    });

    const accountsNavigation = buttonWithText(container, 'Accounts & settings');
    expect(accountsNavigation).toBeDefined();

    act(() => {
      accountsNavigation!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const optionsButton = container.querySelector<HTMLButtonElement>('button[aria-label$=" options"]');
    expect(optionsButton).not.toBeNull();

    act(() => {
      optionsButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(optionsButton?.getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelector('[role="region"]')).not.toBeNull();
    expect(container.textContent).toContain('Account options');
  });

  it('allows a fresh Link script after a failed load',async()=>{
    const load=()=>openPlaidLink({token:'link',onSuccess:vi.fn(),onExit:vi.fn()});
    for(let attempt=0;attempt<2;attempt++){
      const pending=load();
      const script=document.querySelector('#plaid-link-script')!;
      script.dispatchEvent(new Event('error'));
      await expect(pending).rejects.toThrow('could not be loaded');
      expect(script.isConnected).toBe(false);
    }
  });

  it('waits for explicit account selection after Plaid Link succeeds', async () => {
    let plaidOptions: any = null;
    const fetchMock = privateFetchSpy().mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/plaid/link-token')) return new Response(JSON.stringify({ link_token: 'link-token' }), { status: 200 });
      if (url.endsWith('/api/accounts')) return new Response(JSON.stringify({ accounts: [] }), { status: 200 });
      return new Response(JSON.stringify({ itemId: 'item-1', institution: 'RBC Royal Bank', queued: true }), { status: 201 });
    });
    window.Plaid = {
      create: (options) => {
        plaidOptions = options;
        return { open: () => undefined, exit: () => undefined, destroy: () => undefined };
      },
    };

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root!.render(createElement(App));
    });

    const accountsNavigation = buttonWithText(container, 'Accounts & settings');
    act(() => accountsNavigation!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    const connectButton = buttonWithText(container, 'Start bank connection');
    expect(connectButton).toBeDefined();
    await act(async () => connectButton!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await act(async () => plaidOptions.onSuccess('public-sandbox-token', {
      institution: { name: 'RBC Royal Bank' },
      accounts: [{ id: 'plaid-acct-1', name: 'Everyday Chequing', mask: '1234', type: 'depository', subtype: 'checking' }],
    }));

    expect(container.querySelector('section[aria-labelledby="plaid-account-selection-title"]')).not.toBeNull();
    expect(container.textContent).toContain('Choose which accounts to connect');
    expect(container.querySelector<HTMLInputElement>('.plaid-account-option input')!.checked).toBe(false);
    expect(buttonWithText(container,'Connect 0 accounts')!.disabled).toBe(true);
    act(()=>buttonWithText(container!,'Cancel')!.click());
    await act(async()=>plaidOptions.onSuccess('public-sandbox-token',{accounts:[{id:'old',name:'Stale account',type:'credit'}]}));
    expect(container.textContent).not.toContain('Stale account');
    expect(fetchMock.mock.calls.some(([input]) => String(input).endsWith('/api/plaid/exchange'))).toBe(false);
  });

  it('does not claim revocation when the provider has not acknowledged this exact item',async()=>{
    const api=privateFetchSpy().mockImplementation(async input=>{
      if(String(input).endsWith('/api/accounts'))return new Response(JSON.stringify({accounts:[{
        id:'one',name:'Checking',institution:'Bank',currency:'CAD',kind:'chequing',provider:'plaid',plaid_item_id:'real-item',status:'needs_attention',
      }]}));
      if(String(input).endsWith('/api/transactions'))return new Response(JSON.stringify({transactions:[]}));
      if(String(input).endsWith('/api/plaid/disconnect'))return new Response(JSON.stringify({disconnected:true,itemId:'different-item'}));
      return new Response('{}');
    });
    vi.spyOn(window,'confirm').mockReturnValue(true);
    container=document.createElement('div');
    document.body.appendChild(container);
    root=createRoot(container);
    await act(async()=>root!.render(createElement(App)));
    await act(async()=>buttonWithText(container!,'Accounts & settings')!.click());
    act(()=>container!.querySelector<HTMLButtonElement>('button[aria-label="Open Checking options"]')!.click());
    await act(async()=>buttonWithText(container!,'Disconnect Plaid connection')!.click());
    const request=api.mock.calls.find(([path])=>String(path).endsWith('/api/plaid/disconnect'));
    expect(request).toBeDefined();
    expect(JSON.parse(String(request![1]!.body))).toEqual({itemId:'real-item'});
    expect(container.textContent).toContain('Access removal is unconfirmed');
    expect(container.textContent).not.toContain('was revoked');
  });

  it('keeps Lunch Flow accounts out of Plaid card controls', async () => {
    const plaidRequests: string[] = [];
    mockLunchFlowAccountApp(plaidRequests);

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root!.render(createElement(App));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const accountsNavigation = buttonWithText(container, 'Accounts & settings');
    act(() => accountsNavigation!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(container.textContent).toContain('12.34');
    expect(container.textContent).toContain('Previous balance');
    expect(container.textContent).toContain('Last synced');
    const optionsButton = container.querySelector<HTMLButtonElement>('button[aria-label="Open Everyday Chequing options"]');
    expect(optionsButton).not.toBeNull();
    act(() => optionsButton!.dispatchEvent(new MouseEvent('click', { bubbles: true })));

    const accountRegion = container.querySelector('[role="region"]');
    expect(accountRegion?.textContent).toContain('Lunch Flow');
    expect(accountRegion?.textContent).not.toContain('Refresh Plaid bank data');
    expect(accountRegion?.textContent).not.toContain('Disconnect Plaid connection');
    expect(container.textContent).toContain('Refresh Plaid bank data');
    expect(plaidRequests).toEqual([]);
  });
});
