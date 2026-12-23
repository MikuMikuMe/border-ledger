// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LedgerSession, type SessionView } from '../src/domain/api';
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

describe('web clear failures', () => {
  it('keeps the session on a retryable 503 from /api/accounts and records a visible notice', async () => {
    const { fetcher, api } = await signedIn();
    const invalidate = vi.spyOn(session!, 'invalidate');
    const epoch = session!.snapshot().epoch;
    fetcher.mockResolvedValueOnce(unavailableError());
    await expect(api('/api/accounts')).rejects.toMatchObject({
      status: 503,
      code: 'ledger_unavailable',
      retryable: true,
      message: BUSY,
    });
    expect(invalidate).not.toHaveBeenCalled();
    expect(session!.snapshot().identity).toEqual({ userId: 'a', ledgerId: 'a-ledger', session: 'a-session' });
    expect(session!.snapshot().epoch).toBe(epoch);
    expect(session!.snapshot().notice).toContain(BUSY);
    expect(session!.snapshot().notice).not.toContain('Access is not enabled');
    expect(session!.snapshot().error).toBeNull();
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
    const epoch = session!.snapshot().epoch;
    fetcher.mockResolvedValueOnce(unavailableError());
    await session!.bootstrap();
    expect(session!.snapshot().identity).toEqual({ userId: 'a', ledgerId: 'a-ledger', session: 'a-session' });
    expect(session!.snapshot().epoch).toBe(epoch);
    expect(session!.snapshot().checking).toBe(false);
    expect(session!.snapshot().error).toBeNull();
    expect(session!.snapshot().notice).toBe(BUSY);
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
});
