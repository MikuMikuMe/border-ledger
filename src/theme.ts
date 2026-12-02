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
  const root = document.documentElement;
  root.dataset.theme = theme;
  const meta = document.querySelector<HTMLMetaElement>('#theme-color-override');
  if (meta) {
    meta.content = getComputedStyle(root).backgroundColor;
    meta.media = theme === 'system' ? 'not all' : 'all';
  }
}

export function setTheme(theme: Theme) {
  applyTheme(theme);
  try {
    localStorage.setItem(key, theme);
  } catch {
    return;
  }
}
