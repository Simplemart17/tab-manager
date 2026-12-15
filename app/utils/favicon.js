// Favicon URL helper.
//
// The extension's CSP only allows images over `https:` or `data:` (see
// manifest.json `img-src`). Chrome sometimes hands us `http://` favicons from
// legacy sites — loading those directly triggers a CSP violation and shows an
// ugly broken-image. Route every untrusted URL through this helper, which:
//   - passes `https:`, `data:`, and extension-bundled paths through unchanged
//   - converts `http://host/...` to `https://www.google.com/s2/favicons?...`,
//     except for hosts on a private network, which get the default icon
//   - returns the bundled default icon for anything unparsable

import { isPrivateHost } from './domain.js';

let cachedDefaultIcon = null;

function getDefaultIcon() {
  if (cachedDefaultIcon) return cachedDefaultIcon;
  try {
    cachedDefaultIcon = chrome.runtime.getURL('app/assets/icons/icon16.png');
  } catch (_) {
    cachedDefaultIcon = '';
  }
  return cachedDefaultIcon;
}

export function safeFaviconSrc(url) {
  if (!url) return getDefaultIcon();
  if (typeof url !== 'string') return getDefaultIcon();

  // Extension-relative paths and chrome-extension:// URLs are fine.
  if (url.startsWith('chrome-extension://')) return url;
  if (url.startsWith(getDefaultIcon())) return url;
  if (url.startsWith('data:image/')) return url;

  let parsed;
  try {
    parsed = new URL(url);
  } catch (_) {
    return getDefaultIcon();
  }

  if (parsed.protocol === 'https:') return url;

  if (parsed.protocol === 'http:' && !isPrivateHost(parsed.hostname)) {
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(parsed.hostname)}&sz=32`;
  }

  // javascript:, file:, ftp:, etc — never load.
  return getDefaultIcon();
}
