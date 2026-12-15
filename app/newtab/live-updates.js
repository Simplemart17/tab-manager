// Live updates from other devices.
//
// While this page is visible it holds a port to the background worker. The
// worker listens for cloud changes for as long as at least one page holds
// such a port (see "Live updates" in background.js) and tells the page to
// re-read local data after each sync that brought something in, the same way
// it does for every other sync.

const PORT_NAME = 'live-updates';
const RECONNECT_MS = 5000;

let port = null;
let retryTimer = null;

function connect() {
  if (port || document.visibilityState !== 'visible') return;
  try {
    port = chrome.runtime.connect({ name: PORT_NAME });
  } catch (_) {
    // The extension was reloaded or removed; this page can no longer reach it.
    return;
  }
  port.onDisconnect.addListener(() => {
    void chrome.runtime.lastError;
    port = null;
    // The worker was restarted. Ask again, unless the page has been hidden
    // in the meantime (connect() checks).
    clearTimeout(retryTimer);
    retryTimer = setTimeout(connect, RECONNECT_MS);
  });
}

function disconnect() {
  clearTimeout(retryTimer);
  if (!port) return;
  try {
    port.disconnect();
  } catch (_) {
    // Already gone
  }
  port = null;
}

/** Call once, after the user is known to be signed in. */
export function startLiveUpdates() {
  if (typeof chrome?.runtime?.connect !== 'function') return;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') connect();
    else disconnect();
  });
  connect();
}
