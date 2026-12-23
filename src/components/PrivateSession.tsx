import {PulseMark} from '../PulseMark';
import { useWebLanguage } from '../i18n/web-language';
import { systemMessage } from '../../shared/i18n';
import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { ledgerSession, type LedgerApi } from '../domain/api';

const ApiContext = createContext<LedgerApi | null>(null);
export function useLedgerApi(): LedgerApi {
  const context = useContext(ApiContext);
  // Standalone component tests/embeds still get an immutable binding, never a mutable global client.
  return useMemo(() => context ?? ledgerSession.bind(), [context]);
}
export function PrivateSession({ children }: { children: ReactNode }) {
  const { t } = useWebLanguage();
  const session = useSyncExternalStore(ledgerSession.subscribe, ledgerSession.snapshot);
  const api = useMemo(() => ledgerSession.bind(), [session.epoch]);
  useEffect(() => {
    const resume = () => { if (document.visibilityState !== 'hidden') void ledgerSession.bootstrap(); };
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
    <div hidden={session.checking} inert={session.checking} aria-hidden={session.checking}>
      <ApiContext.Provider key={session.epoch} value={api}>{children}</ApiContext.Provider>
    </div>
  </>;
}
