import React, {createContext, useContext, useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore} from 'react';
import {AppState} from 'react-native';
import {translatorFor, type Locale} from '../../../shared/i18n';
import type {LanguageSync, LanguageSnapshot} from '../../../shared/i18n/sync';
import type {Spec} from '../native/specs/NativePreferences';
import {androidLanguage} from './android-language';

type Language = {
  language: Locale;
  t: ReturnType<typeof translatorFor>;
  status: LanguageSnapshot['status'];
  sync?: LanguageSync;
};
const Context = createContext<Language>({language:'en', t:translatorFor('mobile', 'en'), status:'idle'});
export const useMobileLanguage = () => useContext(Context);

type Props = {bridge:Spec; epoch:string|null; active:boolean; children:React.ReactNode};

export function MobileLanguageProvider(props: Props) {
  const {bridge} = props;
  const available = typeof bridge.getDeviceLocales === 'function';
  const [controller, setController] = useState<LanguageSync>();
  useEffect(() => {
    if (!available) return;
    let disposed = false;
    let current: LanguageSync | undefined;
    void androidLanguage(bridge).then(sync => {
      if (disposed) return sync.dispose();
      current = sync;
      setController(sync);
    });
    return () => { disposed = true; current?.dispose(); };
  }, [available, bridge]);
  if (!available) return props.children;
  return controller ? <BoundLanguage {...props} sync={controller}/> : null;
}

function BoundLanguage({sync, bridge, epoch, active, children}: Props & {sync:LanguageSync}) {
  const {language, status, userId} = useSyncExternalStore(sync.subscribe, sync.getSnapshot);
  useLayoutEffect(() => {
    let live = true;
    let observed = false;
    sync.setOnline(false);
    const focus = AppState.addEventListener('focus', () => sync.refresh());
    const subscription = bridge.onLanguageOnline(online => {
      observed = true;
      sync.setOnline(online);
    });
    const initialize = (online:boolean) => { if (live && !observed) sync.setOnline(online); };
    void bridge.isLanguageOnline().then(initialize, () => initialize(true));
    return () => { live = false; focus.remove(); subscription.remove(); };
  }, [bridge, sync]);
  useLayoutEffect(() => {
    if (!active) sync.setActive(false);
    sync.setIdentity(epoch);
    if (active) sync.setActive(true);
  }, [active, epoch, sync]);
  useEffect(() => {
    if (!active || epoch !== userId) return;
    // A refresh can temporarily revoke owner work. Reapply on resume.
    void bridge.setActiveLanguage(epoch ?? '', language).catch(() => {});
  }, [active, bridge, epoch, userId, language]);
  const value = useMemo(() => ({language, status, sync, t:translatorFor('mobile', language)}), [language, status, sync]);
  // Never render the previous owner's snapshot during a route handoff.
  return userId === epoch ? <Context.Provider value={value}>{children}</Context.Provider> : null;
}
