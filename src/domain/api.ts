const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

export class LedgerApiError extends Error {
  readonly retryable: boolean;
  readonly details?: unknown;

  constructor(public readonly status: number, message: string, public readonly code = 'request_failed',
    options: boolean | { retryable: boolean; details: unknown } = false) {
    super(message);
    this.retryable = typeof options === 'boolean' ? options : options.retryable;
    this.details = typeof options === 'boolean' ? undefined : options.details;
  }
}
export type LedgerIdentity = Readonly<{ userId: string; ledgerId: string; session: string }>;
export type LedgerApi = <T>(path: string, init?: RequestInit) => Promise<T>;
export type SessionView = Readonly<{ epoch: number; revision: number; identity: LedgerIdentity | null; error: string | null; checking: boolean; notice?: string | null }>;

/** The database is briefly unavailable; the signed-in ledger and its data stay on screen. */
export const LEDGER_UNAVAILABLE_MESSAGE = 'The ledger database is busy right now. Your data is safe. Try again shortly.';

function isRetryableFailure(error: LedgerApiError): boolean {
  return error.retryable || error.code === 'ledger_unavailable' || error.status >= 500;
}
function isLedgerUnavailableResponse(response: Response, value: unknown): boolean {
  if (response.status !== 503) return false;
  const body = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return body.code === 'ledger_unavailable' || body.retryable === true || body.error === LEDGER_UNAVAILABLE_MESSAGE;
}
function isAccessDenied(error: LedgerApiError): boolean {
  if (error.status === 401) return true;
  if (error.status !== 403) return false;
  return error.code === 'access_not_enabled' || error.message === 'Access is not enabled';
}
function failureNotice(error: LedgerApiError): string {
  return isRetryableFailure(error) ? LEDGER_UNAVAILABLE_MESSAGE : error.message;
}

function responseIdentity(response: Response): LedgerIdentity | null {
  const userId = response.headers.get('X-Ledger-User');
  const ledgerId = response.headers.get('X-Ledger-Id');
  const session = response.headers.get('X-Ledger-Session');
  return userId && ledgerId && session ? Object.freeze({ userId, ledgerId, session }) : null;
}
function requiredIdentity(response: Response): LedgerIdentity {
  const identity = responseIdentity(response);
  if (!identity) throw new Error('Update Border Ledger and sign in again.');
  return identity;
}
function sameIdentity(first: LedgerIdentity | null, second: LedgerIdentity | null): boolean {
  return !!first && !!second && first.userId === second.userId && first.ledgerId === second.ledgerId && first.session === second.session;
}
async function payload(response: Response): Promise<unknown> { try { return await response.json(); } catch { return null; } }
function apiFailure(response: Response, value: unknown): LedgerApiError {
  const body = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const message = typeof body.error === 'string' ? body.error : 'The ledger could not complete that request.';
  const code = typeof body.code === 'string' ? body.code : undefined;
  return new LedgerApiError(response.status, message, code, { retryable: body.retryable === true, details: value });
}

// A lost connection reaches the page as the browser's own English text, such as "Failed to fetch".
async function send(url: string, init: RequestInit): Promise<Response> {
  try { return await fetch(url, init); }
  catch (error) { throw error instanceof TypeError ? new Error('The ledger could not be reached. Check your connection and try again.') : error; }
}
function errorMessage(error: unknown): string { return error instanceof Error ? error.message : 'Sign in again.'; }
function setBodyContentType(headers: Headers, init: RequestInit): void {
  if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');
}

/** An API closure belongs to one mounted session, including work resumed after file IO. */
export class LedgerSession {
  private view: SessionView = { epoch: 0, revision: 0, identity: null, error: null, checking: false, notice: null };
  private verification: Promise<void> | null = null;
  private listeners = new Set<() => void>();
  snapshot = (): SessionView => this.view;
  subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  invalidate(message: string | null = null): void {
    this.verification = null;
    this.view = { epoch: this.view.epoch + 1, revision: this.view.revision + 1, identity: null, error: message, checking: false, notice: null };
    this.publish();
  }
  /** Keep the signed-in page and its data; only another owner or session clears it. */
  showNotice(message: string): void {
    if (!this.view.identity) return;
    this.view = { ...this.view, notice: message };
    this.publish();
  }
  clearNotice(): void {
    if (this.view.notice === null) return;
    this.view = { ...this.view, notice: null };
    this.publish();
  }
  private publish(): void { this.listeners.forEach(listener => listener()); }
  bootstrap(): Promise<void> {
    if (this.verification) return this.verification;
    const captured = this.view;
    this.view = { ...captured, checking: true, error: captured.identity ? captured.error : null };
    this.publish();
    const verification = this.revalidate(captured).finally(() => {
      if (this.verification === verification) this.verification = null;
    });
    this.verification = verification;
    return verification;
  }
  private acceptIdentity(captured: SessionView, identity: LedgerIdentity): void {
    const epoch = sameIdentity(captured.identity, identity) ? captured.epoch : captured.epoch + 1;
    // A successful revalidation clears a busy notice and bumps the revision so
    // mounted pages re-run their effects against the fresh binding.
    this.view = epoch === captured.epoch && this.view.notice !== null
      ? { epoch, revision: this.view.revision + 1, identity, error: null, checking: false, notice: null }
      : { epoch, revision: this.view.revision, identity, error: null, checking: false, notice: epoch === captured.epoch ? this.view.notice : null };
    this.publish();
  }
  private async revalidate(captured: SessionView): Promise<void> {
    try {
      const response = await send(`${apiBaseUrl}/api/session`, { credentials: 'include', cache: 'no-store' });
      const value = await payload(response);
      if (captured.epoch !== this.view.epoch) return;
      if (!response.ok) throw apiFailure(response, value);
      this.acceptIdentity(captured, requiredIdentity(response));
    } catch (error) {
      if (captured.epoch !== this.view.epoch) return;
      if (this.keepSessionOnFailure(error)) return;
      this.invalidate(errorMessage(error));
    }
  }
  private keepSessionOnFailure(error: unknown): boolean {
    const failure = error instanceof LedgerApiError ? error : null;
    if (!failure || isAccessDenied(failure)) return false;
    if (!isRetryableFailure(failure) && this.view.identity) return false;
    // A busy database can still be checked during a later bootstrap. With a
    // session the page stays put; without one the entry screen shows the reason.
    this.view = this.view.identity
      ? { ...this.view, checking: false, notice: failureNotice(failure) }
      : { ...this.view, checking: false, error: failureNotice(failure), notice: null };
    this.publish();
    return true;
  }
  bind(): LedgerApi {
    const captured = this.view;
    return async <T>(path: string, init: RequestInit = {}): Promise<T> => {
      if (this.verification) await this.verification;
      this.assertCurrent(captured);
      const headers = new Headers(init.headers);
      headers.set('X-Ledger-Expected-Session', captured.identity!.session);
      setBodyContentType(headers, init);
      const response = await send(`${apiBaseUrl}${path}`, { ...init, headers, credentials: 'include', cache: 'no-store' });
      const value = await payload(response);
      if (this.verification) await this.verification;
      this.assertCurrent(captured);
      // A busy-database 503 may arrive without identity headers (the identity
      // lookup itself failed). It must not read as a session change.
      if (isLedgerUnavailableResponse(response, value)) {
        this.assertSuccessful(response, value);
        throw apiFailure(response, value);
      }
      if (!sameIdentity(captured.identity, responseIdentity(response))) {
        this.invalidate('Your session changed. Sign in again.');
        throw new LedgerApiError(409, 'Your session changed. Sign in again.', 'session_changed');
      }
      this.assertSuccessful(response, value);
      if (this.view.notice !== null) this.clearNotice();
      return value as T;
    };
  }
  private assertSuccessful(response: Response, value: unknown): void {
    if (response.ok) return;
    const failure = apiFailure(response, value);
    if (isAccessDenied(failure)) this.invalidate('Access is not enabled. Sign in again.');
    else this.showNotice(failureNotice(failure));
    throw failure;
  }
  private assertCurrent(captured: SessionView): void {
    if (captured.epoch !== this.view.epoch || !sameIdentity(captured.identity, this.view.identity)) throw new LedgerApiError(409, 'Your session changed. Sign in again.', 'session_changed');
  }
}
export const ledgerSession = new LedgerSession();
export const ledgerApi: LedgerApi = (path, init) => ledgerSession.bind()(path, init);
