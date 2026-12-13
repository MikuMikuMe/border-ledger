import {systemMessage} from '../../i18n/system-message';
import {useMobileLanguage} from '../../i18n/mobile-language';
import React, { useEffect, useRef, useState } from 'react';
import { AppState, Keyboard } from 'react-native';
import { DetailModal } from '../../components/ui/DetailModal';
import { AppUpdateContext, releasePresentation, UpdateRelease } from './UpdateControls';
import { useAppUpdate, type UpdateCommand } from './useAppUpdate';

function useWindowAvailable() {
  const [focused, setFocused] = useState(true);
  const [keyboard, setKeyboard] = useState(() => Keyboard.isVisible());
  useEffect(() => {
    const listeners = [
      AppState.addEventListener('focus', () => setFocused(true)),
      AppState.addEventListener('blur', () => setFocused(false)),
      Keyboard.addListener('keyboardDidShow', () => setKeyboard(true)),
      Keyboard.addListener('keyboardDidHide', () => setKeyboard(false)),
    ];
    return () => listeners.forEach(listener => listener.remove());
  }, []);
  return focused && !keyboard;
}

type Props = React.PropsWithChildren<{ dark: boolean; active: boolean; sensitive: boolean; about: boolean }>;

function useUpdateDialog(versionCode: string | null, release: ReturnType<typeof releasePresentation>, windowAvailable: boolean) {
  const version = release ? versionCode : null;
  const [opened, setOpened] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);

  useEffect(() => {
    if (!version) setOpened(null);
    else if (windowAvailable) setOpened(version);
  }, [version, windowAvailable]);

  return {
    release: opened !== null && opened === version && dismissed !== version ? release : undefined,
    dismiss: () => setDismissed(version),
  };
}

function useInstallHandoff(update: ReturnType<typeof useAppUpdate>, allowed: boolean) {
  const { snapshot, versionCode, working, run } = update;
  const accepted = useRef<string | null>(null);
  const readyVersion = snapshot?.phase === 'ready' && !working ? versionCode : null;

  useEffect(() => {
    if (!readyVersion || accepted.current !== readyVersion) return;
    accepted.current = null;
    if (allowed) void run('install');
  }, [allowed, readyVersion, run]);

  return {
    run: (command: UpdateCommand) => {
      if (command === 'download') accepted.current = versionCode;
      if (command === 'cancel') accepted.current = null;
      return run(command);
    },
    clear: () => { accepted.current = null; },
  };
}

export function AppUpdateCenter({ dark, active, sensitive, about, children }: Props) {
  const update = useAppUpdate(active);
  const windowAvailable = useWindowAvailable();
  const canInterrupt = active && !sensitive;
  const release = canInterrupt && !about ? releasePresentation(update) : undefined;
  const dialog = useUpdateDialog(update.versionCode, release, windowAvailable);
  const handoff = useInstallHandoff(update, canInterrupt && (Boolean(dialog.release) || (about && windowAvailable)));
  const controls = { ...update, run: handoff.run };
  return (
    <AppUpdateContext.Provider value={controls}>
      {children}
      {dialog.release ? <UpdateDialog dark={dark} title={dialog.release.title} update={controls} dismiss={() => {
        handoff.clear();
        dialog.dismiss();
      }} /> : null}
    </AppUpdateContext.Provider>
  );
}

function UpdateDialog({ dark, title, update, dismiss }: { dark: boolean; title: string; update: ReturnType<typeof useAppUpdate>; dismiss(): void }) {
  const {t:translateUi}=useMobileLanguage();
  const available = update.snapshot?.phase === 'available';
  function close() {
    if (update.working) return;
    if (available) void update.run('later');
    dismiss();
  }
  return (
    <DetailModal dark={dark} title={systemMessage(translateUi,title)} onClose={close} compactClose={!available}>
      <UpdateRelease dark={dark} update={update} />
    </DetailModal>
  );
}
