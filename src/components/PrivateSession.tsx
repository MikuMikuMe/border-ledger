import {PulseMark} from '../PulseMark';
import { useWebLanguage } from '../i18n/web-language';
import { systemMessage } from '../../shared/i18n';
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { ledgerSession, type LedgerApi } from '../domain/api';

const ApiContext = createContext<LedgerApi | null>(null);
export function useLedgerApi(): LedgerApi {
  const context = useContext(ApiContext);
  // Standalone component tests/embeds still get an immutable binding, never a mutable global client.
  return useMemo(() => context ?? ledgerSession.bind(), [context]);
}
type Held = { epoch: number; field: HTMLElement; range: [number, number, 'forward' | 'backward' | 'none'] | null };
function selectionOf(field: HTMLElement): Held['range'] {
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return null;
  const { selectionStart: start, selectionEnd: end, selectionDirection: direction } = field;
  return start === null || end === null ? null : [start, end, direction ?? 'none'];
}
function heldFocus(page: HTMLElement | null): Held | null {
  const field = document.activeElement;
  if (!(field instanceof HTMLElement) || !page?.contains(field)) return null;
  return { epoch: ledgerSession.snapshot().epoch, field, range: selectionOf(field) };
}
function restoreFocus({ field, range }: Held) {
  // Focus that moved somewhere else during the check stays there.
  if (!field.isConnected || ![field, document.body].includes(document.activeElement as HTMLElement)) return;
  field.focus({ preventScroll: true });
  if (range) (field as HTMLInputElement).setSelectionRange(...range);
}
export function PrivateSession({ children }: { children: ReactNode }) {
  const { t } = useWebLanguage();
  const session = useSyncExternalStore(ledgerSession.subscribe, ledgerSession.snapshot);
  const api = useMemo(() => ledgerSession.bind(), [session.epoch]);
  const page = useRef<HTMLDivElement>(null);
  const held = useRef<Held | null>(null);
  useLayoutEffect(() => {
    if (session.checking) return;
    const saved = held.current;
    held.current = null;
    // A new epoch is another owner or session: nothing of the old one is kept.
    if (saved?.epoch === session.epoch) restoreFocus(saved);
  }, [session.checking, session.epoch]);
  useEffect(() => {
    const resume = () => {
      if (document.visibilityState === 'hidden') return;
      held.current = heldFocus(page.current) ?? held.current;
      void ledgerSession.bootstrap();
    };
    void ledgerSession.bootstrap();
    window.addEventListener('focus', resume);
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('pageshow', resume);
    return () => {
      ledgerSession.invalidate();
      window.removeEventListener('focus', resume);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('pageshow', resume);
    };
  }, []);
  if (!session.identity) return <main role="status" className="private-entry">
    <div className="brand-lockup"><PulseMark/><strong>{t('Border Ledger')}</strong></div>
    <h1>{session.error ? t("Could not load your private ledger") : t("Loading your private ledger")}</h1>
    {session.error && <><p>{systemMessage(t,session.error)}</p><button type="button" className="primary-button"
      onClick={() => { void ledgerSession.bootstrap(); }}>{t("Retry loading data")}</button></>}
  </main>;
  return <>
    {session.checking && <p role="status">{t("Verifying your private session…")}</p>}
    {!session.checking && session.notice && <div className="ledger-notice" role="status">
      <p>{systemMessage(t, session.notice)}</p>
      <button type="button" className="outline-button" disabled={session.checking}
        onClick={() => { void ledgerSession.bootstrap(); }}>{t("Retry loading data")}</button>
    </div>}
    <div ref={page} hidden={session.checking} inert={session.checking} aria-hidden={session.checking}>
      <ApiContext.Provider key={session.epoch} value={api}>{children}</ApiContext.Provider>
    </div>
  </>;
}
