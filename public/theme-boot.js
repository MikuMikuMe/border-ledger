// Parser-blocking and same-origin so the first paint also respects the device override.
try {
  const theme = localStorage.getItem('border-ledger-theme');
  if (theme === 'light' || theme === 'dark') {
    document.documentElement.dataset.theme = theme;
    const bar = document.getElementById('theme-color-override');
    bar.content = document.querySelector('meta[media="(prefers-color-scheme: ' + theme + ')"]').content;
    bar.media = 'all';
  }
} catch {
  // System appearance is already the default when storage is unavailable.
}
