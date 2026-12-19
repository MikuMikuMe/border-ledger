import {dark, light} from '../../../../shared/ui/pulse';
import {createContext} from 'react';
export const ReducedMotionContext=createContext(false);
export const LOGIN_ACTION_COLORS = { background: light.accent, foreground: light.onAccent } as const;
export const DARK_TEXT_COLORS = { muted: dark.muted, accent: dark.accent, warning: dark.attention, error: dark.danger } as const;

export function statusBarStyle(_screen: 'login' | 'about' | 'shell', dark: boolean): 'light-content' | 'dark-content' {
  return dark ? 'light-content' : 'dark-content';
}

type MotionPort = {
  isReduceMotionEnabled(): Promise<boolean>;
  addEventListener(event: 'reduceMotionChanged', listener: (value: boolean) => void): { remove(): void };
};

/** Keep the system preference separate from the persisted device preference. */
export function watchSystemReducedMotion(port: MotionPort, listener: (value: boolean) => void) {
  let disposed = false;
  let changed = false;
  const subscription = port.addEventListener('reduceMotionChanged', (value) => {
    if (disposed) return;
    changed = true;
    listener(value);
  });
  void port.isReduceMotionEnabled().then((value) => {
    if (!disposed && !changed) listener(value);
  }).catch(() => undefined);
  return { remove() { disposed = true; subscription.remove(); } };
}
