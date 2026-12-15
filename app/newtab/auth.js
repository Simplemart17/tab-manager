// Authentication helpers for the newtab page and the popup

import { showNotification } from '../components/notifications.js';

const CHECK_TIMEOUT_MS = 5000;
const MONITOR_INTERVAL_MS = 5 * 60 * 1000;

// One question to the worker: `{ status: 'signed-in' | 'signed-out' | 'unknown', user }`.
async function askWorker() {
  let timer;
  try {
    const response = await Promise.race([
      chrome.runtime.sendMessage({ action: 'authGetSession' }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Session check timeout')), CHECK_TIMEOUT_MS);
      }),
    ]);
    if (!response?.success) throw new Error(response?.error || 'No answer');
    const user = response.data?.session?.user || null;
    return { status: user ? 'signed-in' : 'signed-out', user };
  } catch (error) {
    console.warn('Session check failed:', error?.message || error);
    return { status: 'unknown', user: null };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Who is using this page. Every user must be signed in, but a check that
 * could not be made (offline, server trouble) says nothing about that: then
 * the last known user keeps working with the data on this device, and
 * `offline` is true. `signedOut` is only true when there is no one to show
 * data for, or the session is known to be over.
 */
export async function checkAuthentication() {
  const { cachedUser } = await chrome.storage.local.get(['cachedUser']);
  if (navigator.onLine) {
    // With a known user the page can open after one failed check; without
    // one there is nothing to show, so it is worth asking again.
    const attempts = cachedUser ? 1 : 3;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      const { status, user } = await askWorker();
      if (status !== 'unknown') return { signedOut: status === 'signed-out', user, offline: false };
      if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  return { signedOut: !cachedUser, user: cachedUser || null, offline: true };
}

export function goToSignIn() {
  window.location.href = chrome.runtime.getURL('app/pages/auth.html');
}

/** Send the user to the sign-in page when the session ends for good. */
export function startSessionMonitoring() {
  setInterval(async () => {
    if (!navigator.onLine) return;
    const { status } = await askWorker();
    if (status !== 'signed-out') return;
    showNotification('Your session has expired. Please log in again.', 'warning');
    setTimeout(goToSignIn, 2000);
  }, MONITOR_INTERVAL_MS);
}
