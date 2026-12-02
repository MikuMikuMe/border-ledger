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
