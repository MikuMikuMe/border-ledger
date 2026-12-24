// @vitest-environment jsdom
import { act, createElement, useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LedgerSession, type SessionView } from '../src/domain/api';
import { useLedgerApi } from '../src/components/PrivateSession';
import { ManualTransactions } from '../src/components/ManualTransactions';
import { PrivateSession } from '../src/components/PrivateSession';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BUSY = 'The ledger database is busy right now. Your data is safe. Try again shortly.';
const IDENTIFIED = { 'X-Ledger-User': 'a', 'X-Ledger-Id': 'a-ledger', 'X-Ledger-Session': 'a-session' };

function identified(body: unknown = {}) {
  return new Response(JSON.stringify(body), { headers: IDENTIFIED });
}
function identifiedError(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: IDENTIFIED });
}
function unavailableError() {
  return identifiedError(503, { error: BUSY, code: 'ledger_unavailable', retryable: true });
}
/** The real worker's 503 from identity resolution carries no identity headers. */
function headerlessUnavailableError() {
  return new Response(JSON.stringify({ error: BUSY, code: 'ledger_unavailable', retryable: true }), { status: 503 });
}

let root: Root | undefined;
let host: HTMLDivElement | undefined;
let session: LedgerSession | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  host?.remove();
  host = undefined;
  session?.invalidate();
  session = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function signedIn() {
  const fetcher = vi.spyOn(globalThis, 'fetch').mockResolvedValue(identified());
  session = new LedgerSession();
  await session.bootstrap();
  expect(session.snapshot().identity).toEqual({ userId: 'a', ledgerId: 'a-ledger', session: 'a-session' });
  return { fetcher, api: session.bind() };
}

function expectSessionKeptAfterBusy(invalidate: ReturnType<typeof vi.spyOn>, epoch: number) {
  expect(invalidate).not.toHaveBeenCalled();
  expect(session!.snapshot().identity).toEqual({ userId: 'a', ledgerId: 'a-ledger', session: 'a-session' });
  expect(session!.snapshot().epoch).toBe(epoch);
  expect(session!.snapshot().notice).toContain(BUSY);
  expect(session!.snapshot().notice).not.toContain('Access is not enabled');
  expect(session!.snapshot().error).toBeNull();
}

describe('web clear failures', () => {
  it.each([
    ['retryable 503 from /api/accounts', () => unavailableError()],
    ['headerless real-worker 503 from a page request', () => headerlessUnavailableError()],
  ])('keeps the session on a %s and records a visible notice', async (_label, makeError) => {
    const { fetcher, api } = await signedIn();
    const invalidate = vi.spyOn(session!, 'invalidate');
    const epoch = session!.snapshot().epoch;
    fetcher.mockResolvedValueOnce(makeError());
    await expect(api('/api/accounts')).rejects.toMatchObject({
      status: 503,
      code: 'ledger_unavailable',
      retryable: true,
      message: BUSY,
    });
    expectSessionKeptAfterBusy(invalidate, epoch);
  });

  it('keeps the session on a headerless real-worker 503 from bootstrap', async () => {
    const { fetcher } = await signedIn();
    const invalidate = vi.spyOn(session!, 'invalidate');
    const epoch = session!.snapshot().epoch;
    fetcher.mockResolvedValueOnce(headerlessUnavailableError());
    await session!.bootstrap();
    expectSessionKeptAfterBusy(invalidate, epoch);
  });

  it('clears the notice and bumps the revision after a successful retry', async () => {
    const { fetcher, api } = await signedIn();
    fetcher.mockResolvedValueOnce(headerlessUnavailableError());
    await expect(api('/api/accounts')).rejects.toMatchObject({ status: 503 });
    expect(session!.snapshot().notice).toBe(BUSY);
    const revisionBeforeRetry = session!.snapshot().revision;
    fetcher.mockResolvedValueOnce(identified());
    await session!.bootstrap();
    expect(session!.snapshot().identity).not.toBeNull();
    expect(session!.snapshot().notice).toBeNull();
    expect(session!.snapshot().revision).toBeGreaterThan(revisionBeforeRetry);
    const freshApi = session!.bind();
    fetcher.mockResolvedValueOnce(identified({ accounts: [] }));
    await expect(freshApi('/api/accounts')).resolves.toEqual({ accounts: [] });
  });

  it('keeps the session on a plain 500 and records the busy message', async () => {
    const { fetcher, api } = await signedIn();
    const invalidate = vi.spyOn(session!, 'invalidate');
    fetcher.mockResolvedValueOnce(identifiedError(500, { error: 'The ledger could not complete that request.' }));
    await expect(api('/api/accounts')).rejects.toMatchObject({ status: 500 });
    expect(invalidate).not.toHaveBeenCalled();
    expect(session!.snapshot().identity).not.toBeNull();
    expect(session!.snapshot().notice).toBe(BUSY);
  });

  it('still invalidates with the existing message on 401', async () => {
    const { fetcher, api } = await signedIn();
    fetcher.mockResolvedValueOnce(identifiedError(401, { error: 'Ledger API access is not configured.' }));
    await expect(api('/api/accounts')).rejects.toMatchObject({ status: 401 });
    expect(session!.snapshot().identity).toBeNull();
    expect(session!.snapshot().error).toBe('Access is not enabled. Sign in again.');
  });

  it('still invalidates on 403 when the code is access_not_enabled', async () => {
    const { fetcher, api } = await signedIn();
    fetcher.mockResolvedValueOnce(identifiedError(403, { error: 'Access is not enabled', code: 'access_not_enabled' }));
    await expect(api('/api/accounts')).rejects.toMatchObject({ status: 403, code: 'access_not_enabled' });
    expect(session!.snapshot().identity).toBeNull();
    expect(session!.snapshot().error).toBe('Access is not enabled. Sign in again.');
  });

  it('still invalidates on 403 with the legacy Access is not enabled body', async () => {
    const { fetcher, api } = await signedIn();
    fetcher.mockResolvedValueOnce(identifiedError(403, { error: 'Access is not enabled' }));
    await expect(api('/api/accounts')).rejects.toMatchObject({ status: 403 });
    expect(session!.snapshot().identity).toBeNull();
    expect(session!.snapshot().error).toBe('Access is not enabled. Sign in again.');
  });

  it('keeps the session on another 403 and surfaces its own message', async () => {
    const { fetcher, api } = await signedIn();
    const invalidate = vi.spyOn(session!, 'invalidate');
    fetcher.mockResolvedValueOnce(
      identifiedError(403, { error: 'A same-origin request is required.', code: 'forbidden' }),
    );
    await expect(api('/api/accounts')).rejects.toMatchObject({
      status: 403,
      code: 'forbidden',
      message: 'A same-origin request is required.',
    });
    expect(invalidate).not.toHaveBeenCalled();
    expect(session!.snapshot().identity).not.toBeNull();
    expect(session!.snapshot().notice).toBe('A same-origin request is required.');
  });

  it('bootstrap on 503 shows the busy reason without invalidating an existing identity', async () => {
    const { fetcher } = await signedIn();
    const invalidate = vi.spyOn(session!, 'invalidate');
    const epoch = session!.snapshot().epoch;
    fetcher.mockResolvedValueOnce(unavailableError());
    await session!.bootstrap();
    expectSessionKeptAfterBusy(invalidate, epoch);
    expect(session!.snapshot().checking).toBe(false);
  });

  it('bootstrap on 503 with no identity keeps the busy reason as the entry error', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(unavailableError());
    session = new LedgerSession();
    await session.bootstrap();
    expect(session.snapshot().identity).toBeNull();
    expect(session.snapshot().error).toBe(BUSY);
    expect(session.snapshot().error).not.toContain('Access is not enabled');
  });

  it('renders the busy notice with Retry while keeping the page mounted', async () => {
    const { fetcher, api } = await signedIn();
    fetcher.mockResolvedValue(unavailableError());
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    // The global singleton is what PrivateSession renders; seed it through the
    // same mocked fetch boundary so the component sees the real session shape.
    const { ledgerSession } = await import('../src/domain/api');
    session = ledgerSession;
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(identified());
    await act(async () => {
      ledgerSession.invalidate();
      await ledgerSession.bootstrap();
    });
    expect(ledgerSession.snapshot().identity).not.toBeNull();
    fetcher.mockResolvedValue(unavailableError());
    const bound = ledgerSession.bind();
    await expect(bound('/api/accounts')).rejects.toMatchObject({ status: 503, code: 'ledger_unavailable' });
    await act(async () => {
      root!.render(createElement(PrivateSession, { children: createElement('div', { id: 'ledger-page' }, 'Ledger page') }));
    });
    expect(host.querySelector('#ledger-page')?.textContent).toBe('Ledger page');
    expect(host.textContent).toContain(BUSY);
    expect(host.textContent).not.toContain('Access is not enabled');
    const retry = [...host.querySelectorAll('button')].find(button => button.textContent === 'Retry loading data');
    expect(retry).toBeTruthy();
    expect(api).toBeTypeOf('function');
    void (undefined satisfies SessionView | undefined);
  });

  function PageData() {
    const api = useLedgerApi();
    const [data, setData] = useState<string | null>(null);
    const [draft, setDraft] = useState('');
    const [dialogOpen, setDialogOpen] = useState(false);
    useEffect(() => {
      let live = true;
      void api<{ accounts: Array<{ id: string }> }>('/api/accounts')
        .then((value) => { if (live) setData(value.accounts[0]?.id ?? null); })
        .catch(() => { /* the session notice carries the busy reason */ });
      return () => { live = false; };
    }, [api]);
    return createElement('div', { id: 'page-data' },
      createElement('span', { id: 'page-loaded' }, data ?? 'no data yet'),
      createElement('span', { id: 'draft-state' }, draft),
      createElement('input', {
        id: 'draft-field', value: draft, 'aria-label': 'Draft',
        onInput: (event: { target: HTMLInputElement }) => setDraft(event.target.value),
      }),
      createElement('button', { id: 'open-dialog', type: 'button', onClick: () => setDialogOpen(true) }, 'Open'),
      dialogOpen ? createElement('div', { id: 'draft-dialog', role: 'dialog' }, 'Dialog open') : null,
    );
  }

  async function mountBusyPage(accountId: string) {
    const { ledgerSession } = await import('../src/domain/api');
    session = ledgerSession;
    const url = (input: unknown) => String(input);
    let accountsCalls = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: unknown) => {
      if (url(input).endsWith('/api/session')) return identified();
      if (url(input).endsWith('/api/accounts')) {
        accountsCalls += 1;
        return accountsCalls === 1 ? headerlessUnavailableError() : identified({ accounts: [{ id: accountId }] });
      }
      return identified();
    });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      ledgerSession.invalidate();
      await ledgerSession.bootstrap();
    });
    await act(async () => {
      root!.render(createElement(PrivateSession, null, createElement(PageData)));
    });
    expect(host.querySelector('#page-loaded')?.textContent).toBe('no data yet');
    expect(host.textContent).toContain(BUSY);
    expect(accountsCalls).toBe(1);
    expect(ledgerSession.snapshot().identity).not.toBeNull();
    return { ledgerSession, calls: () => accountsCalls };
  }

  async function typeDraft(text: string) {
    const field = host!.querySelector<HTMLInputElement>('#draft-field');
    expect(field).toBeTruthy();
    await act(async () => {
      field!.focus();
      field!.value = text;
      field!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(host!.querySelector('#draft-state')?.textContent).toBe(text);
  }

  it('Retry reloads the failed page data and clears the notice', async () => {
    const { ledgerSession, calls } = await mountBusyPage('acct-1');
    // Type an unsaved draft and open a dialog before the retry: neither may
    // be wiped by the successful revalidation that follows.
    await typeDraft('unsaved coffee draft');
    await act(async () => { host!.querySelector<HTMLButtonElement>('#open-dialog')!.click(); });
    expect(host!.querySelector('#draft-dialog')?.textContent).toBe('Dialog open');
    const retry = [...host!.querySelectorAll('button')].find(button => button.textContent === 'Retry loading data');
    expect(retry).toBeTruthy();
    await act(async () => { retry!.click(); });
    await act(async () => { await ledgerSession.bootstrap(); });
    expect(ledgerSession.snapshot().notice).toBeNull();
    expect(calls()).toBe(2);
    expect(host!.querySelector('#page-loaded')?.textContent).toBe('acct-1');
    expect(host!.textContent).not.toContain(BUSY);
    // Draft state and open dialog survived: the tree was not remounted.
    expect(host!.querySelector('#draft-state')?.textContent).toBe('unsaved coffee draft');
    expect(host!.querySelector<HTMLInputElement>('#draft-field')?.value).toBe('unsaved coffee draft');
    expect(host!.querySelector('#draft-dialog')?.textContent).toBe('Dialog open');
  });

  it('focus bootstrap after a busy notice keeps draft state and refetches', async () => {
    const { ledgerSession, calls } = await mountBusyPage('acct-2');
    await typeDraft('focus draft');
    // The focus/visibility bootstrap path (not the Retry button) must also
    // clear the notice, refetch, and keep the draft.
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      await ledgerSession.bootstrap();
    });
    expect(ledgerSession.snapshot().notice).toBeNull();
    expect(calls()).toBe(2);
    expect(host!.querySelector('#page-loaded')?.textContent).toBe('acct-2');
    expect(host!.querySelector('#draft-state')?.textContent).toBe('focus draft');
    expect(host!.querySelector<HTMLInputElement>('#draft-field')?.value).toBe('focus draft');
  });

  function PageWithManual() {
    const api = useLedgerApi();
    return createElement(ManualTransactions, {
      accounts: [{ id: 'acct-1', name: 'Chequing', institution: 'Bank', currency: 'CAD' }],
      api, onChanged: async () => {},
    });
  }

  const matchRow = {
    manualId: 'manual-1', bankId: 'bank-1', accountId: 'acct-1', manualDate: '2026-11-07',
    bankDate: '2026-11-08', manualMerchant: 'Coffee Manual', bankMerchant: 'Coffee Bank',
    amountMinor: -1234, currency: 'CAD', bankAmountMinor: -1234, bankCurrency: 'CAD',
    category: 'Food', note: null, decision: 'open', revision: 0,
  };

  async function mountBusyManual() {
    const { ledgerSession } = await import('../src/domain/api');
    session = ledgerSession;
    const url = (input: unknown) => String(input);
    let matchesCalls = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: unknown) => {
      const target = url(input);
      if (target.endsWith('/api/session')) return identified();
      if (target.includes('/api/transactions/manual-matches')) {
        matchesCalls += 1;
        return matchesCalls === 1 ? headerlessUnavailableError() : identified({ matches: [matchRow] });
      }
      if (target.includes('/api/categories')) return identified({ categories: [] });
      if (target.includes('/api/transactions')) return identified({ transactions: [] });
      return identified({});
    });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      ledgerSession.invalidate();
      await ledgerSession.bootstrap();
    });
    await act(async () => {
      root!.render(createElement(PrivateSession, null, createElement(PageWithManual)));
    });
    expect(host!.textContent).toContain('Could not load possible duplicates. Refresh and try again.');
    expect(host!.textContent).toContain(BUSY);
    const callsAfterBusy = matchesCalls;
    expect(callsAfterBusy).toBeGreaterThanOrEqual(1);
    expect(ledgerSession.snapshot().notice).not.toBeNull();
    expect(ledgerSession.snapshot().identity).not.toBeNull();
    return { ledgerSession, callsAfterBusy, matches: () => matchesCalls };
  }

  async function typeMerchantDraft(text: string) {
    await act(async () => {
      [...host!.querySelectorAll('button')].find(button => button.textContent === 'Add transaction')!.click();
    });
    const merchant = [...host!.querySelectorAll('input')].find(field => field.closest('label')?.textContent?.startsWith('Merchant'));
    expect(merchant).toBeTruthy();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(merchant, text);
      merchant!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(merchant!.value).toBe(text);
  }

  it('real ManualTransactions refetches matches after Retry without losing the entry draft', async () => {
    const { ledgerSession, callsAfterBusy, matches } = await mountBusyManual();
    // Open the entry form and type a merchant: this draft must survive Retry.
    await typeMerchantDraft('Draft merchant');
    // Retry: session bootstrap (the busy-notice Retry button) bumped the
    // binding; the matches effect keyed on it must refetch while the entry
    // draft stays open in the same tree.
    await act(async () => { ledgerSession.showNotice(BUSY); });
    await act(async () => { await ledgerSession.bootstrap(); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    // The refetch effect runs after the new binding renders.
    await act(async () => {});
    expect(ledgerSession.snapshot().notice).toBeNull();
    expect(matches()).toBe(callsAfterBusy + 1);
    expect(host!.textContent).not.toContain('Could not load possible duplicates. Refresh and try again.');
    expect(host!.textContent).toContain('Coffee Manual');
    expect(host!.textContent).toContain('Coffee Bank');
    // The entry form/draft was not remounted away by the retry/bootstrap.
    const merchantAfter = [...host!.querySelectorAll('input')].find(field => field.closest('label')?.textContent?.startsWith('Merchant'));
    expect(merchantAfter?.value).toBe('Draft merchant');
    expect(host!.querySelector('dialog') ?? host!.querySelector('.manual-form')).toBeTruthy();
  });
});
