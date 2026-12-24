import {PulseMark} from '../PulseMark';
import { useWebLanguage } from '../i18n/web-language';
import { systemMessage } from '../../shared/i18n';
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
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
function useHeldFocusRestore(checking: boolean, epoch: number, held: RefObject<Held | null>) {
  useLayoutEffect(() => {
    if (checking) return;
    const saved = held.current;
    held.current = null;
    // A new epoch is another owner or session: nothing of the old one is kept.
    if (saved?.epoch === epoch) restoreFocus(saved);
  }, [checking, epoch, held]);
}
function useResumeBootstrap(page: RefObject<HTMLDivElement | null>, held: RefObject<Held | null>) {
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
  }, [page, held]);
}
function EntryScreen({ error }: { error: string | null }) {
  const { t } = useWebLanguage();
  return <main role="status" className="private-entry">
    <div className="brand-lockup"><PulseMark/><strong>{t('Border Ledger')}</strong></div>
    <h1>{error ? t("Could not load your private ledger") : t("Loading your private ledger")}</h1>
    {error && <><p>{systemMessage(t,error)}</p><button type="button" className="primary-button"
      onClick={() => { void ledgerSession.bootstrap(); }}>{t("Retry loading data")}</button></>}
  </main>;
}
function CheckingNotice() {
  const { t } = useWebLanguage();
  return <p role="status">{t("Verifying your private session…")}</p>;
}
function SessionNotice({ notice }: { notice: string }) {
  const { t } = useWebLanguage();
  return <div className="ledger-notice" role="status">
    <p>{systemMessage(t, notice)}</p>
    <button type="button" className="outline-button"
      onClick={() => { void ledgerSession.bootstrap(); }}>{t("Retry loading data")}</button>
  </div>;
}
export function PrivateSession({ children }: { children: ReactNode }) {
  const session = useSyncExternalStore(ledgerSession.subscribe, ledgerSession.snapshot);
  // `revision` changes after a successful retry so children depending on
  // `ledgerApi` re-run their effects and reload the failed data.
  const api = useMemo(() => ledgerSession.bind(), [session.epoch, session.revision]);
  const page = useRef<HTMLDivElement>(null);
  const held = useRef<Held | null>(null);
  useHeldFocusRestore(session.checking, session.epoch, held);
  useResumeBootstrap(page, held);
  if (!session.identity) return <EntryScreen error={session.error} />;
  return <>
    {session.checking && <CheckingNotice />}
    {!session.checking && session.notice && <SessionNotice notice={session.notice} />}
    <div ref={page} hidden={session.checking} inert={session.checking} aria-hidden={session.checking}>
      {/* Key stays the epoch only: a busy-retry must reload data via the new
          api binding, never remount (which would wipe drafts/dialog state). */}
      <ApiContext.Provider key={session.epoch} value={api}>{children}</ApiContext.Provider>
    </div>
  </>;
}
