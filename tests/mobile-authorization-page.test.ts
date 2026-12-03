// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import MobileAuthorizationPage, { type MobileAuthorizationFetch } from '../src/MobileAuthorizationPage';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const REQUEST_ID = '6ba7b810-9dad-41d1-80b4-00c04fd430c8';
const STATE = 'eW91LXN0YXRlLXRva2VuXzEyMzQ1Njc4OTA';
const CODE = 'Y29kZS1vbmNlLXRva2VuXzEyMzQ1Njc4OTA';
const ORIGIN = 'https://pf.example.test';
const CALLBACK_URL = `${ORIGIN}/android/auth/callback`;
const EXPIRES_AT = '2026-10-15T12:02:00.000Z';
const APPROVAL_BODY = { approved: true, code: CODE, callbackUrl: CALLBACK_URL, expiresAt: EXPIRES_AT };
const CALLBACK_ERROR = 'callback is not valid';
const RESPONSE_ERROR = 'response was invalid';

describe('mobile Access authorization page', () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  afterEach(() => {
    if (root) {
      act(() => root?.unmount());
      root = null;
    }
    container?.remove();
    container = null;
  });

  function renderPage(props: Partial<React.ComponentProps<typeof MobileAuthorizationPage>> = {}) {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root?.render(createElement(MobileAuthorizationPage, {
        requestId: REQUEST_ID,
        state: STATE,
        origin: ORIGIN,
        ...props,
      }));
    });
  }

  function button(label: string) {
    const found = Array.from(container?.querySelectorAll('button') ?? []).find((item) => item.textContent?.trim() === label);
    expect(found).toBeDefined();
    return found as HTMLButtonElement;
  }

  it('fails closed when the authorization link is incomplete', () => {
    const fetchImpl = vi.fn<MobileAuthorizationFetch>();
    renderPage({ requestId: null, state: null, fetchImpl });

    const page = container!;
    expect(page.querySelector('[role="alert"]')?.textContent).toBe('This authorization link is incomplete. Open Border Ledger on Android and choose Sign in securely.');
    expect(page.querySelector('h1')?.textContent).toBe('Restart Android sign-in');
    expect(page.querySelectorAll('main button')).toHaveLength(0);
    expect(page.textContent).not.toContain('Approve this browser session');
    expect(page.textContent).not.toContain('Requests expire automatically');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('approves the request once and returns to the exact callback with the original state', async () => {
    const fetchImpl = vi.fn<MobileAuthorizationFetch>().mockResolvedValue(new Response(JSON.stringify(APPROVAL_BODY), {
      status: 200,
      headers: { 'content-type': 'Application/JSON; charset=UTF-8' },
    }));
    const navigate = vi.fn();
    renderPage({ fetchImpl, navigate });

    expect(container?.querySelector('h1')?.textContent).toBe('Sign in to Border Ledger on Android?');
    expect(container?.textContent).toContain('Only an approved Border Ledger Access identity can authorize this request.');
    expect(container?.textContent).toContain('Requests expire automatically');

    await act(async () => {
      button('Continue to app').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith(`/api/mobile-auth/requests/${REQUEST_ID}/approval`, expect.objectContaining({
      method: 'POST',
      credentials: 'include',
    }));
    expect(navigate).toHaveBeenCalledWith(`${ORIGIN}/android/auth/callback?state=${STATE}&code=${CODE}`);
    expect(container?.textContent).toContain('Returning you to the app');
    expect(container?.textContent).not.toContain(STATE);
    expect(container?.textContent).not.toContain(CODE);
  });

  it('does not submit twice while the Access approval is pending', async () => {
    let resolveApproval!: (response: Response) => void;
    const pendingApproval = new Promise<Response>((resolve) => {
      resolveApproval = resolve;
    });
    const fetchImpl = vi.fn<MobileAuthorizationFetch>(() => pendingApproval);
    renderPage({ fetchImpl, navigate: vi.fn() });
    const continueButton = button('Continue to app');

    await act(async () => {
      continueButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      continueButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(continueButton.disabled).toBe(true);
    expect(continueButton.getAttribute('aria-busy')).toBe('true');

    resolveApproval(new Response(JSON.stringify(APPROVAL_BODY), { status: 200, headers: { 'content-type': 'application/json' } }));
    await act(async () => {
      await pendingApproval;
    });
  });

  it('can retry after a transient approval response failure', async () => {
    const fetchImpl = vi.fn<MobileAuthorizationFetch>()
      .mockRejectedValueOnce(new Error('temporary network failure'))
      .mockResolvedValueOnce(new Response(JSON.stringify(APPROVAL_BODY), { status: 200, headers: { 'content-type': 'application/json' } }));
    const navigate = vi.fn();
    renderPage({ fetchImpl, navigate });

    await act(async () => {
      button('Continue to app').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container?.querySelector('[role="alert"]')?.textContent).toContain('temporary network failure');

    await act(async () => {
      button('Try again').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      button('Continue to app').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(navigate).toHaveBeenCalledWith(`${ORIGIN}/android/auth/callback?state=${STATE}&code=${CODE}`);
  });

  it('returns a cancellation result to the app without contacting the Worker', () => {
    const fetchImpl = vi.fn<MobileAuthorizationFetch>();
    const navigate = vi.fn();
    renderPage({ fetchImpl, navigate });

    act(() => {
      button('Cancel sign-in').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledTimes(1);
    const callback = new URL(navigate.mock.calls[0][0]);
    expect(callback.origin).toBe(ORIGIN);
    expect(callback.pathname).toBe('/android/auth/callback');
    expect(callback.searchParams.get('state')).toBe(STATE);
    expect(callback.searchParams.get('error')).toBe('access_denied');
  });

  it.each([
    { name: 'a callback with a different origin', body: { callbackUrl: 'https://other.example/android/auth/callback' }, error: CALLBACK_ERROR },
    { name: 'a callback with HTTP', origin: 'http://pf.example.test', body: { callbackUrl: 'http://pf.example.test/android/auth/callback' }, error: CALLBACK_ERROR },
    { name: 'a callback with a different path', body: { callbackUrl: `${CALLBACK_URL}/other` }, error: CALLBACK_ERROR },
    { name: 'a callback with credentials', body: { callbackUrl: 'https://user:pass@pf.example.test/android/auth/callback' }, error: CALLBACK_ERROR },
    { name: 'a callback with a query', body: { callbackUrl: `${CALLBACK_URL}?extra=value` }, error: CALLBACK_ERROR },
    { name: 'a callback with an empty fragment', body: { callbackUrl: `${CALLBACK_URL}#` }, error: CALLBACK_ERROR },
    { name: 'a malformed callback URL', body: { callbackUrl: '/android/auth/callback' }, error: CALLBACK_ERROR },
    { name: 'an approval without an expiry', body: { expiresAt: undefined }, error: RESPONSE_ERROR },
    { name: 'an approval with an invalid code', body: { code: 'short' }, error: RESPONSE_ERROR },
    { name: 'a response with malformed JSON', rawBody: '{', error: RESPONSE_ERROR },
    { name: 'a response with a non-JSON content type', contentType: 'text/html', error: 'could not be completed' },
  ])('rejects $name before redirecting', async ({ origin = ORIGIN, body, rawBody, contentType = 'application/json', error }) => {
    const navigate = vi.fn();
    const responseBody = rawBody ?? JSON.stringify({ ...APPROVAL_BODY, ...body });
    const fetchImpl = vi.fn<MobileAuthorizationFetch>().mockResolvedValue(new Response(responseBody, {
      status: 200,
      headers: { 'content-type': contentType },
    }));
    renderPage({ origin, fetchImpl, navigate });

    await act(async () => {
      button('Continue to app').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(navigate).not.toHaveBeenCalled();
    expect(container?.querySelector('[role="alert"]')?.textContent).toContain(error);
  });

  it('shows a useful error when the approval endpoint returns non-JSON failure content', async () => {
    const fetchImpl = vi.fn<MobileAuthorizationFetch>().mockResolvedValue(new Response('<html>Access denied</html>', { status: 502, headers: { 'content-type': 'text/html' } }));
    renderPage({ fetchImpl });

    await act(async () => {
      button('Continue to app').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(container?.querySelector('[role="alert"]')?.textContent).toContain('could not be completed');
    expect(container?.textContent).not.toContain('Access denied');
  });
});
