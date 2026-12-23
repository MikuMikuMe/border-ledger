// @vitest-environment jsdom
import { IdentityResponse as Response, privateFetchSpy } from './helpers/web-session';

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import App, { preloadViews } from '../src/App';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const stream = {
  id: 'item-1:stream-1',
  itemId: 'item-1',
  streamId: 'stream-1',
  accountId: 'account-cad',
  merchantName: 'Transit pass',
  merchantEntityId: null,
  currency: 'CAD' as const,
  sourceStatus: 'MATURE',
  sourceFrequency: 'MONTHLY',
  frequency: 'MONTHLY' as const,
  isOutflow: true,
  firstDate: '2026-01-01',
  lastDate: '2026-10-01',
  predictedNextDate: '2026-10-20',
  averageAmountMinor: -1234,
  lastAmountMinor: -1234,
  predictedAmountMinor: -1234,
  memberships: [],
  sourceUpdatedAt: '2026-10-13T14:00:00.000Z',
  classification: 'unclassified' as const,
};

const page = {
  streams: [stream],
  nextCursor: null,
  state: 'ready' as const,
  checkedAt: '2026-10-13T15:00:00.000Z',
  sourceUpdatedAt: '2026-10-13T14:00:00.000Z',
  lastError: null,
  coverageWarnings: [],
};

const summary = {
  monthlyByCurrency: { CAD: -1234, CNY: 0 },
  yearlyByCurrency: { CAD: -14808, CNY: 0 },
  subscriptionByCurrency: { CAD: 0, CNY: 0 },
  upcoming: [{ ...stream, nextExpectedAmountMinor: -1234 }],
  latestPaymentChanges: [],
  actualCostByCurrency: { CAD: 1234, CNY: 0 },
  streamCount: 1,
  coverageWarnings: [],
  checkedAt: page.checkedAt,
  sourceUpdatedAt: page.sourceUpdatedAt,
  lastError: null,
  state: 'ready' as const,
};

// Idle time preloads these screens in the app.
beforeAll(async () => { await preloadViews(); });

describe('recurring workspace view', () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  afterEach(() => {
    if (root) act(() => root?.unmount());
    root = null;
    container?.remove();
    container = null;
    vi.restoreAllMocks();
  });

  function jsonResponse(value: unknown, status = 200) {
    return new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
  }

  function textAt(selector: string) {
    return container?.querySelector(selector)?.textContent ?? '';
  }

  async function renderApp(fetchMock: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) {
    privateFetchSpy().mockImplementation(fetchMock);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(createElement(App));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const navButton = Array.from(container?.querySelectorAll('button') ?? []).find((button) => button.textContent?.includes('Recurring'));
    expect(navButton).toBeDefined();
    act(() => navButton?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  }

  function renderRecurringResponses(responses: Record<string, unknown>, requests: string[] = []) {
    const routes: Record<string, unknown> = {
      '/api/accounts': { accounts: [] },
      '/api/transactions': { transactions: [] },
      '/api/recurring-plans': { plans: [] },
      '/api/recurring-plans/occurrences': { occurrences: [] },
      ...responses,
    };
    return renderApp(async (input) => {
      const url = new URL(String(input), 'https://fixture.test');
      requests.push(url.href);
      if (!Object.hasOwn(routes, url.pathname)) return jsonResponse({ error: 'not found' }, 404);
      const response = routes[url.pathname];
      return jsonResponse(typeof response === 'function' ? response(url) : response);
    });
  }

  async function clickButton(name: string) {
    const button = Array.from(container?.querySelectorAll('button') ?? []).find((item) => item.textContent?.includes(name));
    expect(button).toBeDefined();
    await act(async () => { button?.click(); });
  }

  it('loads the private recurring feed, exposes filters, and opens detail history', async () => {
    const calls: string[] = [];
    const payment = { providerTransactionId: 'posted-1', pendingProviderTransactionId: null, date: '2026-10-01', amountMinor: -1234, currency: 'CAD', status: 'posted', kind: 'expense' };
    await renderRecurringResponses({
      '/api/recurring': page,
      '/api/recurring/summary': summary,
      '/api/recurring/item-1%3Astream-1': { stream: { ...stream, memberships: [payment] }, history: [payment], nextCursor: null, classification: 'unclassified' },
    }, calls);

    expect(container?.textContent).toContain('Recurring payments');
    expect(container?.textContent).toContain('Monthly run-rate');
    expect(container?.textContent).toContain('Transit pass');
    expect(container?.querySelector('select[aria-label="Recurring currency"]')).not.toBeNull();

    await clickButton('Transit pass');
    expect(container?.textContent).toContain('Payment history');
    expect(calls.some((url) => url.includes('/api/recurring/item-1%3Astream-1'))).toBe(true);
  });

  it('opens a changed charge beyond page one and compares only posted expenses', async () => {
    const payment = { providerTransactionId: 'last', date: '2026-10-05', amountMinor: -1500, currency: 'CAD', status: 'posted', kind: 'expense' };
    const history = [
      { ...payment, providerTransactionId: 'pending', date: '2026-10-07', status: 'pending', amountMinor: -9000 },
      payment, { ...payment, providerTransactionId: 'first', date: '2026-09-05', amountMinor: -1200 },
    ];
    await renderRecurringResponses({
      '/api/recurring': { ...page, streams: [], nextCursor: 'more' },
      '/api/recurring/summary': { ...summary, upcoming: [], latestPaymentChanges: [stream] },
      '/api/recurring/item-1%3Astream-1': { stream, history, nextCursor: null, classification: 'unclassified' },
    });
    await clickButton('Transit pass');
    const comparison = textAt('.recurring-comparison');
    expect(comparison).toContain('+CAD\u00a03.00');
    expect(comparison).toContain('Sep 5, 2026');
    expect(comparison).toContain('Oct 5, 2026');
    expect(comparison).not.toContain('90.00');
    expect(textAt('.recurring-history-list')).toContain('Pending source member');
  });

  it('renders a private waiting state without inventing recurring data', async () => {
    await renderApp(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/accounts')) return jsonResponse({ accounts: [] });
      if (url.endsWith('/api/transactions')) return jsonResponse({ transactions: [] });
      if (url.includes('/api/recurring/summary')) return jsonResponse({ ...summary, streams: undefined, streamCount: 0, state: 'waiting', monthlyByCurrency: { CAD: 0, CNY: 0 }, yearlyByCurrency: { CAD: 0, CNY: 0 }, actualCostByCurrency: { CAD: 0, CNY: 0 }, upcoming: [] });
      if (url.includes('/api/recurring?')) return jsonResponse({ ...page, streams: [], state: 'waiting' });
      return jsonResponse({ error: 'not found' }, 404);
    });

    expect(container?.textContent).toContain('Waiting for the first recurring snapshot');
    expect(container?.textContent).not.toContain('Transit pass');
  });

  it.each([
    { state: 'unavailable', checkedAt: null, lastError: null, amount: 'Unavailable' },
    { state: 'empty', checkedAt: page.checkedAt, lastError: null, amount: '$0.00' },
    { state: 'stale', checkedAt: page.checkedAt, lastError: null, amount: '$0.00' },
    { state: 'error', checkedAt: null, lastError: 'Synthetic provider error', amount: 'Unavailable' },
    { state: 'error', checkedAt: page.checkedAt, lastError: 'Synthetic provider error', amount: '$0.00' },
  ] as const)('reports $state with last snapshot $checkedAt beside the saved local plan', async ({ state, checkedAt, lastError, amount }) => {
    const totals = { CAD: 0, CNY: 0 };
    await renderRecurringResponses({
      '/api/recurring-plans': { plans: [{ id: 'local', accountId: 'account-cad', currency: 'CAD', merchant: 'Planned transit', direction: 'expense', amountMinor: 1250, frequency: 'monthly', startDate: '2026-10-01', endDate: null, enabled: true, revision: 0 }] },
      '/api/recurring/summary': { ...summary, state, checkedAt, lastError, monthlyByCurrency: totals, yearlyByCurrency: totals, actualCostByCurrency: totals, streamCount: 0, upcoming: [] },
      '/api/recurring': { ...page, state, checkedAt, lastError, streams: [] },
    });

    expect(textAt('section[aria-labelledby="plans-title"]')).toContain('Planned transit');
    expect(textAt('.recurring-summary-total strong')).toBe(amount);
    const notice = textAt('.recurring-state-panel strong');
    expect(notice).toBeTruthy();
    expect(textAt('.recurring-empty-state')).not.toContain(notice);
    expect(textAt('.recurring-summary-meta')).toBe(checkedAt ? 'Last good snapshot Oct 13, 2026' : '');
  });

  it.each([
    { monthly: 0, observed: [], missing: ['CAD'], amount: 'Unavailable', status: 'CAD estimate unavailable' },
    { monthly: 0, observed: ['CAD'], missing: ['CAD'], amount: '$0.00', status: 'CAD partial estimate' },
    { monthly: 0, observed: ['CAD'], missing: [], amount: '$0.00', status: 'CAD source estimate' },
    { monthly: -390, observed: ['CAD'], missing: ['CAD'], amount: '$3.90', status: 'CAD partial estimate' },
  ])('renders $status from the aggregate coverage in a dated snapshot', async ({ monthly, observed, missing, amount, status }) => {
    await renderRecurringResponses({
      '/api/recurring': { ...page, nextCursor: 'another-page' },
      '/api/recurring/summary': {
        ...summary,
        monthlyByCurrency: { CAD: monthly, CNY: 0 },
        observedMonthlyEstimateCurrencies: observed,
        missingMonthlyEstimateCurrencies: missing,
        actualCostByCurrency: { CAD: 0, CNY: 0 },
      },
    });

    expect(textAt('.recurring-summary-total strong')).toBe(amount);
    expect(textAt('.recurring-summary-total span')).toBe(status);
    expect(textAt('.recurring-summary-cell.actual')).toBe('CAD · Confirmed cost$0.00');
  });

  it('keeps a missing typical amount unavailable in provider stream details', async () => {
    const unknown = { ...stream, lastAmountMinor: null, averageAmountMinor: null };
    await renderRecurringResponses({
      '/api/recurring/summary': summary,
      '/api/recurring/item-1%3Astream-1': { stream: unknown, history: [], nextCursor: null, classification: 'unclassified' },
      '/api/recurring': { ...page, streams: [unknown] },
    });

    await clickButton('Transit pass');
    expect(textAt('.recurring-detail-summary')).toContain('Typical amountUnavailable');
  });

  it('reveals the change before opening detail and loads the next page of linked history', async () => {
    const current = {providerTransactionId:'latest',date:'2026-10-01',amountMinor:-1500,currency:'CAD',status:'posted',kind:'expense'};
    const previous = {...current,providerTransactionId:'prior',date:'2026-09-01',amountMinor:-1200};
    const changed = {...stream,memberships:[current,previous]};
    await renderRecurringResponses({
      '/api/recurring': page,
      '/api/recurring/summary': {...summary, latestPaymentChanges:[changed]},
      '/api/recurring/item-1%3Astream-1': (url:URL) => url.searchParams.get('cursor')==='older'
        ? {stream:changed,history:[previous],nextCursor:null,classification:'unclassified'}
        : {stream:changed,history:[current],nextCursor:'older',classification:'unclassified'},
    });
    expect(textAt('.recurring-changes')).toContain('+CAD\u00a03.00');
    await clickButton('Compare charges');
    expect(textAt('.recurring-comparison')).toBe('');
    await clickButton('Load more history');
    expect(textAt('.recurring-comparison')).toContain('+CAD\u00a03.00');
    expect(container?.querySelectorAll('.recurring-history-row')).toHaveLength(2);
  });

  it('retains the last authorized amounts while refreshing the same view', async () => {
    let refresh!: (value:Response) => void;
    const pending = new Promise<Response>(resolve => { refresh=resolve; });
    let reads=0;
    await renderApp(async input => {
      const {pathname}=new URL(String(input),'https://fixture.test');
      if(pathname==='/api/recurring')return ++reads===1?jsonResponse(page):pending;
      if(pathname==='/api/recurring/summary')return jsonResponse(summary);
      return jsonResponse({accounts:[],transactions:[],plans:[],occurrences:[]});
    });
    await clickButton('Refresh recurring feed');
    expect(textAt('.recurring-stream-row')).toContain('Transit pass');
    await act(async()=>{refresh(jsonResponse({...page,streams:[{...stream,merchantName:'Refreshed transit'}]}));});
    expect(textAt('.recurring-stream-row')).toContain('Refreshed transit');
    expect(reads).toBe(2);
  });

  it('drops a delayed next page after the currency filter changes', async () => {
    let resolvePage!: (value:Response) => void;
    const late = new Promise<Response>(resolve => { resolvePage=resolve; });
    const cny = {...stream,id:'other',merchantName:'Current CNY',currency:'CNY'};
    await renderApp(async input => {
      const url = new URL(String(input),'https://fixture.test');
      if (url.searchParams.has('cursor')) return late;
      if (url.pathname==='/api/recurring') return jsonResponse(url.searchParams.get('currency')==='CNY'
        ? {...page,streams:[cny]} : {...page,nextCursor:'active'});
      if (url.pathname==='/api/recurring/summary') return jsonResponse({...summary,upcoming:[]});
      return jsonResponse({accounts:[],transactions:[],plans:[],occurrences:[]});
    });
    await clickButton('Load more streams');
    const filter=container?.querySelector<HTMLSelectElement>('select[aria-label="Recurring currency"]');
    await act(async()=>{if(filter){filter.value='CNY'; filter.dispatchEvent(new Event('change',{bubbles:true}));}});
    expect(textAt('.recurring-stream-list')).toContain('Current CNY');
    await act(async()=>{resolvePage(jsonResponse({...page,streams:[{...stream,id:'late',merchantName:'Former CAD'}]}));});
    expect(container?.textContent).not.toContain('Former CAD');
  });

  it('loads the next bounded page without replacing the first page', async () => {
    const calls: string[] = [];
    const second = { ...page, streams: [{ ...stream, id: 'item-1:stream-2', streamId: 'stream-2', merchantName: 'Gym membership' }], nextCursor: null };
    await renderRecurringResponses({
      '/api/recurring': (url: URL) => url.searchParams.get('cursor') === 'cursor-1' ? second : { ...page, nextCursor: 'cursor-1' },
      '/api/recurring/summary': summary,
    }, calls);

    await clickButton('Load more streams');
    expect(container?.textContent).toContain('Transit pass');
    expect(container?.textContent).toContain('Gym membership');
    expect(calls.some((url) => url.includes('cursor=cursor-1'))).toBe(true);
  });
});
