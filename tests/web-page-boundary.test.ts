// @vitest-environment jsdom
import { IdentityResponse as Response, privateFetchSpy } from './helpers/web-session';

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({fail: true, mounts: 0}));
vi.mock('../src/components/wealth/WealthView', async () => {
  const React = await import('react');
  return {
    WealthView: function WealthView() {
      React.useEffect(() => { state.mounts += 1; }, []);
      if (state.fail) throw new Error('cannot draw');
      return React.createElement('p', null, 'Wealth page content');
    },
  };
});

import App, { preloadViews } from '../src/App';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('web page error boundary', () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  afterEach(() => {
    if (root) { act(() => root?.unmount()); root = null; }
    container?.remove(); container = null;
    vi.restoreAllMocks(); state.fail = true; state.mounts = 0;
  });

  function jsonResponse(value: unknown) {
    return new Response(JSON.stringify(value), {headers: {'content-type': 'application/json'}});
  }

  function emptyWorkspace(input: RequestInfo | URL) {
    const {pathname, searchParams} = new URL(String(input), 'https://ledger.test');
    if (pathname === '/api/reports/summary') return jsonResponse({
      ledgerId: 'personal', from: searchParams.get('from'), to: searchParams.get('to'),
      currencyTotals: [], dailyTotals: [], reviewCount: 0, excludedCount: 0,
    });
    return jsonResponse({accounts: [], transactions: []});
  }

  it('keeps the navigation when one page throws and redraws it on Try again or on return', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    privateFetchSpy().mockImplementation(async input => emptyWorkspace(input));
    await preloadViews();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root?.render(createElement(App)));
    for (let tick = 0; tick < 5; tick += 1) await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
    const nav = (label: string) => Array.from(container!.querySelectorAll('button')).find(button => button.textContent?.trim() === label)!;
    expect(container.querySelector('.app-nav'), container.innerHTML.slice(0, 300)).toBeTruthy();

    await act(async () => { nav('Wealth').click(); await Promise.resolve(); });
    expect(container.querySelector('.page-fallback')?.textContent).toContain('This page could not be shown.');
    expect(container.querySelector('.page-fallback')?.getAttribute('role')).toBe('alert');
    expect(container.textContent).not.toContain('cannot draw');
    expect(container.querySelector('.app-nav')).toBeTruthy();
    expect(nav('Overview')).toBeTruthy();

    state.fail = false;
    await act(async () => { container!.querySelector<HTMLButtonElement>('.page-fallback button')!.click(); });
    expect(container.querySelector('.page-fallback')).toBeNull();
    expect(container.textContent).toContain('Wealth page content');

    await act(async () => { nav('Overview').click(); await Promise.resolve(); });
    state.fail = true;
    await act(async () => { nav('Wealth').click(); await Promise.resolve(); });
    expect(container.querySelector('.page-fallback')).toBeTruthy();
    const mountsBefore = state.mounts;
    state.fail = false;
    await act(async () => { nav('Overview').click(); await Promise.resolve(); });
    await act(async () => { nav('Wealth').click(); await Promise.resolve(); });
    expect(container.querySelector('.page-fallback')).toBeNull();
    expect(container.textContent).toContain('Wealth page content');
    expect(state.mounts).toBeGreaterThan(mountsBefore);
    expect(quiet).toHaveBeenCalled();
  });
});
