import {light, dark, type as scale, space, shape, focus, icon, motion} from '../shared/ui/pulse';

export function installPulse() {
  const root = document.documentElement.style;
  for (const role of Object.keys(light) as (keyof typeof light)[]) {
    root.setProperty('--' + role, 'light-dark(' + light[role] + ', ' + dark[role] + ')');
  }
  for (const [group, tokens] of Object.entries({space, shape, focus, icon, motion})) {
    for (const [name, value] of Object.entries(tokens)) {
      root.setProperty('--' + group + '-' + name, value + (group === 'motion' ? 'ms' : 'px'));
    }
  }
  for (const [name, {size, line, weight}] of Object.entries(scale)) {
    const rem = size / 16 + 'rem';
    const fontSize = name === 'hero' ? 'clamp(2.5rem, 12.3vw, 3.75rem)' : rem;
    root.setProperty('--type-' + name, weight + ' ' + fontSize + '/' + (line / size) + ' var(--font-body)');
  }
}

export type Theme = 'system' | 'light' | 'dark';

const key = 'border-ledger-theme';

export function readTheme(): Theme {
  try {
    const value = localStorage.getItem(key);
    if (value === 'light' || value === 'dark') return value;
  } catch {
    return 'system';
  }
  return 'system';
}

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  const override = document.querySelector<HTMLMetaElement>('#theme-color-override');
  if (!override) return;
  const source = document.querySelector<HTMLMetaElement>(`meta[name="theme-color"][media="(prefers-color-scheme: ${theme})"]`);
  override.content = source?.content ?? '';
  override.media = source ? 'all' : 'not all';
}

export function setTheme(theme: Theme) {
  applyTheme(theme);
  try {
    localStorage.setItem(key, theme);
  } catch {
    return;
  }
}
