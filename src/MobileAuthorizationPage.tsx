import { useWebLanguage } from './i18n/web-language';
import { LanguagePicker } from './i18n/LanguagePicker';
import { useRef, useState } from 'react';
import { ArrowUpRight, CircleAlert, LoaderCircle, ShieldCheck } from 'lucide-react';

const REQUEST_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STATE_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;
const CODE_PATTERN = /^[A-Za-z0-9_-]{20,256}$/;
const CALLBACK_PATH = '/android/auth/callback';
const INVALID_CALLBACK = 'The app callback is not valid.';
const APPROVAL_REQUEST_ERROR = 'This authorization request could not be completed. Confirm your approved Access account and try again.';

const approvalMessages = [
  INVALID_CALLBACK, APPROVAL_REQUEST_ERROR,
  'The authorization response was invalid. Try again from the Android app.',
  'This authorization link is incomplete.', 'This authorization link is not valid.',
  'This authorization request could not be completed. Try again.',
] as const;

type ApprovalStatus = 'idle' | 'loading' | 'success' | 'error';

export type MobileAuthorizationFetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface MobileAuthorizationPageProps {
  requestId?: string | null;
  state?: string | null;
  fetchImpl?: MobileAuthorizationFetch;
  navigate?: (url: string) => void;
  origin?: string;
}

function defaultNavigate(url: string) {
  window.location.assign(url);
}

function currentOrigin() {
  return typeof window === 'undefined' ? '' : window.location.origin;
}

function isRequestId(value: unknown): value is string {
  return typeof value === 'string' && REQUEST_ID_PATTERN.test(value);
}

function isState(value: unknown): value is string {
  return typeof value === 'string' && STATE_PATTERN.test(value);
}

function isCode(value: unknown): value is string {
  return typeof value === 'string' && CODE_PATTERN.test(value);
}

function isExpiry(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && !Number.isNaN(Date.parse(value));
}

function isExpectedCallbackOrigin(callback: URL, expectedOrigin: string) {
  return callback.protocol === 'https:' && callback.origin === expectedOrigin;
}

function parseApprovalCallback({ url, origin }: { url: string; origin: string }) {
  let callback: URL;
  try {
    callback = new URL(url);
  } catch {
    throw new Error(INVALID_CALLBACK);
  }
  if (!isExpectedCallbackOrigin(callback, origin) || callback.pathname !== CALLBACK_PATH) throw new Error(INVALID_CALLBACK);
  const hasExtraUrlParts = [callback.username, callback.password, callback.search, callback.hash].some(Boolean);
  if (hasExtraUrlParts || url.includes('#')) throw new Error(INVALID_CALLBACK);
  return callback;
}

export function buildMobileCallbackUrl(callbackUrl: string, state: string, code: string, expectedOrigin = currentOrigin()) {
  const callback = parseApprovalCallback({ url: callbackUrl, origin: expectedOrigin });
  if (!isState(state) || !isCode(code)) throw new Error(INVALID_CALLBACK);
  callback.searchParams.set('state', state);
  callback.searchParams.set('code', code);
  return callback.toString();
}

function buildMobileCancellationUrl({ state, origin }: { state: string; origin: string }) {
  const callback = new URL(CALLBACK_PATH, origin);
  if (!isExpectedCallbackOrigin(callback, origin)) throw new Error(INVALID_CALLBACK);
  callback.searchParams.set('state', state);
  callback.searchParams.set('error', 'access_denied');
  callback.searchParams.set('error_description', 'Owner approval was cancelled.');
  return callback.toString();
}

function parseApprovalBody(body: unknown) {
  if (body === null || typeof body !== 'object') return null;
  if (Array.isArray(body)) return null;
  const { approved, code, callbackUrl, expiresAt } = body as Record<string, unknown>;
  if (approved !== true || !isExpiry(expiresAt)) return null;
  if (!isCode(code) || typeof callbackUrl !== 'string') return null;
  return { code, callbackUrl };
}

async function readApprovalResponse(response: Response) {
  const contentType = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
  if (contentType !== 'application/json') {
    throw new Error(APPROVAL_REQUEST_ERROR);
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (!response.ok) throw new Error(APPROVAL_REQUEST_ERROR);
  const approval = parseApprovalBody(body);
  if (!approval) {
    throw new Error('The authorization response was invalid. Try again from the Android app.');
  }
  return approval;
}

function readAuthorizationLink({ requestId, state }: Pick<MobileAuthorizationPageProps, 'requestId' | 'state'>) {
  if (!requestId || !state) return { request: null, linkError: 'This authorization link is incomplete.' };
  if (!isRequestId(requestId) || !isState(state)) return { request: null, linkError: 'This authorization link is not valid.' };
  return { request: { requestId, state }, linkError: null };
}

export default function MobileAuthorizationPage({
  requestId = null,
  state = null,
  fetchImpl = fetch,
  navigate = defaultNavigate,
  origin = currentOrigin(),
}: MobileAuthorizationPageProps) {
  const { t } = useWebLanguage();
  const { request, linkError } = readAuthorizationLink({ requestId, state });
  const [status, setStatus] = useState<ApprovalStatus>(linkError ? 'error' : 'idle');
  const [error, setError] = useState<string | null>(linkError);
  const approvalStarted = useRef(false);
  const busy = status === 'loading';
  const complete = status === 'success';
  const message = approvalMessages.find(item => item === error);
  const actionsAvailable = !busy && !complete;

  const approve = async () => {
    if (!actionsAvailable || approvalStarted.current) return;
    if (!request) return;
    approvalStarted.current = true;
    setStatus('loading');
    setError(null);
    try {
      const response = await fetchImpl(`/api/mobile-auth/requests/${encodeURIComponent(request.requestId)}/approval`, {
        method: 'POST',
        credentials: 'include',
        headers: { accept: 'application/json' },
      });
      const result = await readApprovalResponse(response);
      const callbackUrl = buildMobileCallbackUrl(result.callbackUrl, request.state, result.code, origin);
      setStatus('success');
      navigate(callbackUrl);
    } catch (cause) {
      setStatus('error');
      setError(cause instanceof Error ? cause.message : 'This authorization request could not be completed. Try again.');
    }
  };

  const cancel = () => {
    if (!actionsAvailable || !request) return;
    try {
      setStatus('success');
      navigate(buildMobileCancellationUrl({ state: request.state, origin }));
    } catch (cause) {
      setStatus('error');
      setError(cause instanceof Error ? cause.message : INVALID_CALLBACK);
    }
  };

  const retry = () => {
    if (!linkError) {
      approvalStarted.current = false;
      setError(null);
      setStatus('idle');
    }
  };

  return (
    <div className="mobile-authorization-page">
      <div className="mobile-authorization-wrap">
        <header className="mobile-authorization-header">
          <a className="mobile-authorization-brand" href="/" aria-label={t('Border Ledger home')}>
            <span className="brand-mark" aria-hidden="true"><span>↗</span><span>↙</span></span>
            <strong>Border Ledger</strong>
          </a>
          <LanguagePicker />
        </header>

        <main className="mobile-authorization-card" aria-labelledby="mobile-authorization-title">
          <h1 id="mobile-authorization-title">{t(linkError ? 'Restart Android sign-in' : 'Sign in to Border Ledger on Android?')}</h1>
          {!linkError && <p className="mobile-authorization-intro">
            {t('Approve this browser session to finish signing in. No bank credentials are entered here.')}
          </p>}

          {busy && (
            <div className="mobile-authorization-status" role="status" aria-live="polite">
              <LoaderCircle className="is-spinning" size={17} aria-hidden="true" />
              <span>{t('Checking your Access approval…')}</span>
            </div>
          )}
          {complete && (
            <div className="mobile-authorization-status is-success" role="status" aria-live="polite">
              <ShieldCheck size={17} aria-hidden="true" />
              <span>{t('Returning you to the app…')}</span>
            </div>
          )}
          {error && (
            <div className="mobile-authorization-error" role="alert">
              <CircleAlert size={17} aria-hidden="true" />
              <span>{message ? t(message) : error}{linkError && <> {t('Open Border Ledger on Android and choose Sign in securely.')}</>}</span>
            </div>
          )}

          {!linkError && !complete && <div className="mobile-authorization-actions">
            <button className="primary-button mobile-authorization-primary" type="button" onClick={approve} disabled={busy} aria-busy={busy}>
              {t(busy ? 'Approving…' : 'Continue to app')}
              {!busy && <ArrowUpRight size={16} aria-hidden="true" />}
            </button>
            {error && (
              <button className="outline-button mobile-authorization-retry" type="button" onClick={retry}>{t('Try again')}</button>
            )}
            <button className="text-button mobile-authorization-cancel" type="button" onClick={cancel} disabled={busy}>{t('Cancel sign-in')}</button>
          </div>}

          {!linkError && <p className="mobile-authorization-footnote">
            <ShieldCheck size={14} aria-hidden="true" />
            <span>{t('Only an approved Border Ledger Access identity can authorize this request.')}</span>
          </p>}
        </main>

        {!linkError && <footer className="mobile-authorization-footer">
          <span>{t('Requests expire automatically')}</span>
        </footer>}
      </div>
    </div>
  );
}
