import { useCallback, useEffect, useRef, useState } from 'react';
import NativeAppUpdate, { type UpdateSnapshot } from '../../native/specs/NativeAppUpdate';
import NativePreferences from '../../native/specs/NativePreferences';

export type UpdateCommand = 'check' | 'download' | 'later' | 'cancel' | 'install' | 'openSettings';

const failedRequest: Record<UpdateCommand, string> = {
  check: 'Could not check for updates. Check your connection and try again.',
  download: 'Could not start the download. Try again.',
  later: 'Could not save your choice. Try again.',
  cancel: 'Could not cancel the download. Try again.',
  install: 'Could not open the installer. Try again.',
  openSettings: 'Could not open Android settings. Try again.',
};

function newerVersion(snapshot: UpdateSnapshot | null) {
  const code = snapshot?.versionCode ?? '';
  if (!/^\d+$/.test(code)) return null;
  const installed = NativePreferences.getConstants().versionCode;
  return /^\d+$/.test(installed) && BigInt(code) > BigInt(installed) ? code : null;
}

function sendCommand(command: UpdateCommand) {
  return command === 'check' ? NativeAppUpdate.check(true) : NativeAppUpdate[command]();
}

export function useAppUpdate(active: boolean) {
  const [snapshot, setSnapshot] = useState<UpdateSnapshot | null>(null);
  const [working, setWorking] = useState<UpdateCommand | null>(null);
  const [manualCheck, setManualCheck] = useState(false);
  const [failure, setFailure] = useState('');
  const commandInFlight = useRef(false);
  const revision = useRef(0);

  useEffect(() => {
    const subscription = NativeAppUpdate.onChanged(next => {
      revision.current++;
      setFailure('');
      setSnapshot(next);
    });
    return () => { revision.current++; subscription.remove(); };
  }, []);

  const request = useCallback(async (operation: () => Promise<UpdateSnapshot>) => {
    const requestRevision = ++revision.current;
    const next = await operation();
    if (requestRevision === revision.current) setSnapshot(next);
  }, []);

  useEffect(() => {
    if (active) void request(() => NativeAppUpdate.check(false)).catch(() => undefined);
  }, [active, request]);

  const run = useCallback(async (command: UpdateCommand) => {
    if (commandInFlight.current) return;
    commandInFlight.current = true;
    setWorking(command);
    setFailure('');
    setManualCheck(previous => previous || command === 'check');
    try {
      await request(() => sendCommand(command));
    } catch {
      setFailure(failedRequest[command]);
    } finally {
      commandInFlight.current = false;
      setWorking(null);
    }
  }, [request]);

  return { snapshot, versionCode: newerVersion(snapshot), working, manualCheck, failure, run };
}
