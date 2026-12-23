// @vitest-environment jsdom
import { IdentityResponse as Response, privateFetchSpy } from './helpers/web-session';

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import * as branding from '../src/PulseMark';
import { LanguageSync } from '../shared/i18n/sync';
import { WebLanguageProvider } from '../src/i18n/web-language';
import { browserLanguagePorts } from '../src/i18n/web-language-ports';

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

  it('distinguishes bank sync from report refresh in each language', async () => {
    privateFetchSpy().mockImplementation(async input => emptyWorkspace(input));
    const controller = new LanguageSync({...browserLanguagePorts(), deviceLanguage:'en', saveDevice:()=>{}});
    container = document.createElement('div');
    root = createRoot(container);
    await act(async () => root?.render(createElement(WebLanguageProvider,{controller,children:createElement(App)})));
    try {
      for (const [locale,bank,report] of [
        ['en','Bank not synced yet','Report updated'],
        ['zh-Hans','银行尚未同步','报表更新于'],
        ['zh-Hant','銀行尚未同步','報表更新於'],
        ['ja','銀行は未同期','レポート更新'],
        ['fr','Banque non synchronisée','Rapport mis à jour'],
        ['es','Banco sin sincronizar','Informe actualizado'],
      ] as const) {
        act(() => controller.select(locale));
        expect(container.querySelector('.sync-label')?.textContent?.trim()).toBe(bank);
        expect(container.querySelector('.home-refresh small')?.textContent).toContain(report);
      }
    } finally {controller.dispose();}
  });

  it('keeps the latest bank sync time when the report refreshes',async()=>{
    const account={id:'a',name:'Daily',institution:'Bank',currency:'CAD',kind:'chequing',status:'connected',
      last_synced_at:new Date(Date.now()-7*60000).toISOString()};
    privateFetchSpy().mockImplementation(async input=>String(input)==='/api/accounts'
      ?jsonResponse({accounts:[account]}):emptyWorkspace(input));
    await act(async()=>renderApp());
    const bank=()=>document.querySelector('.sync-label')!.textContent.trim();
    expect(bank()).toBe('Bank synced 7 min ago');
    await act(async()=>document.querySelector<HTMLButtonElement>('.home-refresh-button')!.click());
    expect(document.querySelector('.home-refresh small')!.textContent).toMatch(/^Report updated .*\d/);
    expect(bank()).toBe('Bank synced 7 min ago');
  });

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

  it.each([
    {gesture: 'touch after pointercancel', x: 0, refreshes: 1},
    {gesture: 'horizontal', x: 120, refreshes: 0},
    {gesture: 'touchcancel', x: 0, refreshes: 0},
    {gesture: 'two stationary fingers', x: 0, refreshes: 0},
    {gesture: 'mouse selecting text', x: 0, refreshes: 0},
    {gesture: 'pen released outside', x: 0, refreshes: 1},
    {gesture: 'pen lost focus', x: 0, refreshes: 0},
  ])('handles a workspace pull with $gesture', async ({gesture, x, refreshes}) => {
    const fetchSpy = privateFetchSpy().mockImplementation(async input => emptyWorkspace(input));
    await act(async () => renderApp());
    const workspace = container!.querySelector('#workspace')!;
    const reads = () => fetchSpy.mock.calls.filter(([url]) => String(url) === '/api/transactions').length;
    const initial = reads();
    const pointerType = ['mouse', 'pen'].find(type => gesture.startsWith(type)) ?? 'touch';
    const pointer = (type: string, clientY = 0) => Object.assign(new MouseEvent(type, {clientY}), {
      pointerType, pointerId: 1,
    });
    const end = {clientX: x, clientY: 80} as Touch;
    await act(async () => {
      workspace.dispatchEvent(pointer('pointerdown'));
      if (pointerType !== 'touch') {
        document.body.dispatchEvent(pointer('pointermove', 80));
        if(gesture==='pen lost focus')window.dispatchEvent(new Event('blur'));
        document.body.dispatchEvent(pointer('pointerup', 80));
        return;
      }
      const start = {clientX: 0, clientY: 0} as Touch;
      workspace.dispatchEvent(new TouchEvent('touchstart', {touches: [start]}));
      workspace.dispatchEvent(pointer('pointercancel'));
      if (gesture === 'two stationary fingers') {
        workspace.dispatchEvent(new TouchEvent('touchstart', {touches: [start, end]}));
        workspace.dispatchEvent(new TouchEvent('touchend', {touches: [start], changedTouches: [end]}));
        workspace.dispatchEvent(new TouchEvent('touchend', {changedTouches: [start]}));
        return;
      }
      const move = new TouchEvent('touchmove', {touches: [end], cancelable: true});
      workspace.dispatchEvent(move);
      expect(move.defaultPrevented).toBe(gesture !== 'horizontal');
      if (gesture === 'touchcancel') workspace.dispatchEvent(new TouchEvent('touchcancel'));
      workspace.dispatchEvent(new TouchEvent('touchend', {changedTouches: [end]}));
    });
    expect(reads()).toBe(initial + refreshes);
  });

  it('leaves a downward swipe inside an open sheet to the sheet',async()=>{
    const fetchSpy=privateFetchSpy().mockImplementation(async input=>emptyWorkspace(input));
    await act(async()=>renderApp());
    const workspace=container!.querySelector('#workspace')!;
    const sheet=document.createElement('dialog'),row=document.createElement('p');
    sheet.append(row);workspace.append(sheet);
    const reads=()=>fetchSpy.mock.calls.filter(([url])=>String(url)==='/api/transactions').length;
    const initial=reads();
    const end={clientX:0,clientY:80} as Touch;
    const move=new TouchEvent('touchmove',{touches:[end],bubbles:true,cancelable:true});
    await act(async()=>{
      row.dispatchEvent(new TouchEvent('touchstart',{touches:[{clientX:0,clientY:0} as Touch],bubbles:true}));
      row.dispatchEvent(move);
      row.dispatchEvent(new TouchEvent('touchend',{changedTouches:[end],bubbles:true}));
    });
    sheet.remove();
    expect(move.defaultPrevented).toBe(false);
    expect(reads()).toBe(initial);
  });

  it('blocks refresh through overlapping route reads without rendering the shell as each settles',async()=>{
    let finishCategories!:(reply:Response)=>void,finishReport!:(reply:Response)=>void;
    let report!:Response,reads=0;
    privateFetchSpy().mockImplementation(async input=>{
      const path=String(input);
      if(path==='/api/accounts'){
        reads++;
        return jsonResponse({accounts:[{id:'a',name:'Daily',institution:'Bank',currency:'CAD',kind:'chequing',status:'connected'}]});
      }
      if(path==='/api/categories')return new Promise(resolve=>{finishCategories=resolve;});
      if(path.startsWith('/api/reports/summary')){
        report=emptyWorkspace(input);
        return new Promise(resolve=>{finishReport=resolve;});
      }
      return emptyWorkspace(input);
    });
    const mark=vi.spyOn(branding,'PulseMark');
    await act(async()=>renderApp());
    const button=container!.querySelector<HTMLButtonElement>('.workspace-refresh')!;
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(mark).toHaveBeenCalled();
    await act(async()=>container!.querySelector<HTMLButtonElement>('.shell-add')!.click());
    const amount=container!.querySelector('.manual-form input[inputmode=decimal]');
    expect(amount).toBeTruthy();
    mark.mockClear();
    await act(async()=>finishReport(report));
    expect(button.getAttribute('aria-disabled')).toBe('true');
    await act(async()=>button.click());
    expect(reads).toBe(1);
    await act(async()=>finishCategories(jsonResponse({categories:[]})));
    expect(button.getAttribute('aria-busy')).toBe('false');
    expect(button.getAttribute('aria-disabled')).toBe('false');
    expect(container!.querySelector('.manual-form input[inputmode=decimal]')).toBe(amount);
    expect(mark).not.toHaveBeenCalled();
  });

  it('shows the known reason when the first load is refused', async () => {
    privateFetchSpy().mockImplementation(async input => String(input) === '/api/transactions'
      ? jsonResponse({ error: 'Your ledger is being moved. Try again in an hour.' }, 503) : emptyWorkspace(input));
    await act(async () => renderApp());
    expect(container!.querySelector('.home-pulse [role=alert]')?.textContent).toContain('Your ledger is being moved. Try again in an hour.');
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
