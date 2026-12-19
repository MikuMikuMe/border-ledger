// @vitest-environment jsdom
import { IdentityResponse as Response, privateFetchSpy } from './helpers/web-session';

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('private workspace data states', () => {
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
  });

  function renderApp() {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root?.render(createElement(App)));
  }

  function jsonResponse(value: unknown, status = 200) {
    return new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
  }

  function emptyWorkspace(input:RequestInfo | URL) {
    const {pathname,searchParams}=new URL(String(input),'https://ledger.test');
    if(pathname==='/api/reports/summary')return jsonResponse({
      ledgerId:'personal',from:searchParams.get('from'),to:searchParams.get('to'),
      currencyTotals:[],dailyTotals:[],reviewCount:0,excludedCount:0,
    });
    return jsonResponse({accounts:[],transactions:[]});
  }

  it('does not show demo transactions while private data is still loading', () => {
    let resolveAccounts: ((response: Response) => void) | undefined;
    const accountsResponse = new Promise<Response>((resolve) => { resolveAccounts = resolve; });
    const fetchMock = privateFetchSpy().mockImplementation((input) => {
      if (String(input).endsWith('/api/accounts')) return accountsResponse;
      return Promise.resolve(jsonResponse({ transactions: [] }));
    });

    renderApp();

    expect(container?.textContent).toContain('Loading your private ledger');
    expect(container?.textContent).not.toContain('Union Station Market');
    expect(fetchMock).toHaveBeenCalled();
    resolveAccounts?.(jsonResponse({ accounts: [] }));
  });

  it('shows an actionable error when private reads fail', async () => {
    const fetchSpy = privateFetchSpy().mockImplementation(async () => { throw new Error('network unavailable'); });
    renderApp();

    await act(async () => { await Promise.resolve(); });

    expect(container?.textContent).toContain('Could not load spending');
    const retry = Array.from(container?.querySelectorAll('button') ?? [])
      .find((button) => button.textContent==='Retry');
    expect(retry).toBeDefined();

    fetchSpy.mockImplementation(async input => emptyWorkspace(input));
    await act(async () => { retry?.click(); });

    expect(container?.textContent).toContain('No spending in this period');
  });

  it('shows a valid empty result as zero activity instead of demo data', async () => {
    privateFetchSpy().mockImplementation(async input => emptyWorkspace(input));
    renderApp();

    await act(async () => { await Promise.resolve(); });

    expect(container?.textContent).toContain('No spending in this period');
    expect(container?.textContent).not.toContain('Union Station Market');
  });

  it('coalesces a refresh flood, preserves authorized rows on failure and retries the current entry',async()=>{
    let hold=false,reads=0,revision=1;
    let finish!:(reply:Response)=>void;
    privateFetchSpy().mockImplementation(async input=>{
      if(String(input)!=='/api/transactions')return emptyWorkspace(input);
      reads++;
      if(hold)return new Promise(resolve=>{finish=resolve;});
      return jsonResponse({transactions:[],reviewCount:revision});
    });
    await act(async()=>renderApp());
    const refresh=container!.querySelector<HTMLButtonElement>('.workspace-refresh');
    const count=()=>container!.querySelector('.nav-count')?.textContent;
    expect(count()).toBe('1');
    expect(refresh).toBeTruthy();
    hold=true;
    await act(async()=>{for(let i=0;i<20;i++)refresh!.click();});
    expect(reads).toBe(2);
    expect(refresh!.getAttribute('aria-busy')).toBe('true');
    expect(count()).toBe('1');
    await act(async()=>finish(jsonResponse({transactions:null})));
    expect(count()).toBe('1');
    expect(container?.textContent).toContain('No spending in this period');
    expect(container!.querySelector('.workspace-refresh-error')).toBeTruthy();
    hold=false;revision=2;
    await act(async()=>refresh!.click());
    expect(count()).toBe('2');
    expect(container!.querySelector('.workspace-refresh-error')).toBeNull();
  });
});
