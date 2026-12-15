// Theme mode and colour, for the new tab page and the popup.
//
// The choice is stored in chrome.storage.local ("userPreferences"), which can
// only be read asynchronously. A copy in localStorage lets theme-boot.js set
// it before the page is first painted.

const root = document.documentElement;
const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
let mode = 'light';

function showMode() {
  const dark = mode === 'dark' || (mode === 'system' && systemDark.matches);
  root.setAttribute('data-theme', dark ? 'dark' : 'light');
}

systemDark.addEventListener('change', showMode);

/** Show a colour without choosing it (Settings, before Save). */
export function previewColorTheme(colorTheme) {
  root.setAttribute('data-color-theme', colorTheme);
}

export function applyTheme({ theme, colorTheme } = {}) {
  mode = theme || 'light';
  const color = colorTheme || 'purple';
  showMode();
  previewColorTheme(color);
  try {
    localStorage.setItem('theme', JSON.stringify({ theme: mode, colorTheme: color }));
  } catch (_) {
    // Only costs the next page a flash of the default theme.
  }
  return { theme: mode, colorTheme: color };
}
