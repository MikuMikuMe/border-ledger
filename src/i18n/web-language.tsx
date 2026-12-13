import { createContext, useContext, useLayoutEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { translatorFor } from '../../shared/i18n';
import { LanguageSync } from '../../shared/i18n/sync';
import { ledgerSession } from '../domain/api';
import { browserLanguagePorts } from './web-language-ports';

const Context = createContext<LanguageSync | null>(null);
// Standalone components and server previews render in the device language.
const standalone = new LanguageSync(browserLanguagePorts());

export function WebLanguageProvider({ children, account = false, controller }: {
  children: ReactNode; account?: boolean; controller?: LanguageSync;
}) {
  const [sync] = useState(() => controller ?? new LanguageSync(browserLanguagePorts()));
  const view = useSyncExternalStore(sync.subscribe, sync.getSnapshot, sync.getSnapshot);
  useLayoutEffect(() => { document.documentElement.lang = view.language; }, [view.language]);
  useLayoutEffect(() => {
    const update = () => {
      const session = ledgerSession.snapshot();
      sync.setActive(document.visibilityState !== 'hidden' && (!account || !session.checking));
      sync.setOnline(navigator.onLine !== false);
      sync.setIdentity(account ? session.identity?.userId ?? null : null);
    };
    update();
    const unbind = account ? ledgerSession.subscribe(update) : () => {};
    const wake = () => { update(); sync.refresh(); };
    window.addEventListener('focus', wake);
    window.addEventListener('pageshow', wake);
    window.addEventListener('online', wake);
    window.addEventListener('offline', update);
    document.addEventListener('visibilitychange', wake);
    return () => {
      unbind();
      sync.setActive(false);
      sync.setIdentity(null);
      window.removeEventListener('focus', wake);
      window.removeEventListener('pageshow', wake);
      window.removeEventListener('online', wake);
      window.removeEventListener('offline', update);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [sync, account]);
  return <Context.Provider value={sync}>{children}</Context.Provider>;
}

export function useWebLanguage() {
  const sync = useContext(Context) ?? standalone;
  const view = useSyncExternalStore(sync.subscribe, sync.getSnapshot, sync.getSnapshot);
  const t = useMemo(() => translatorFor('web', view.language), [view.language]);
  return { ...view, sync, t };
}
