// Runs in <head>, before the page is painted: without it, dark-theme users
// see a white flash every time a page opens. See theme.js.
(() => {
  try {
    const { theme, colorTheme } = JSON.parse(localStorage.getItem('theme')) || {};
    const dark =
      theme === 'dark' ||
      (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    if (colorTheme) document.documentElement.setAttribute('data-color-theme', colorTheme);
  } catch (_) {
    // Nothing stored yet
  }
})();
