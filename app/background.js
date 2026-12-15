/**
 * Background script for Simple Tab Plus
 *
 * AUTHENTICATION REQUIREMENT:
 * This app is strictly for authenticated users. All users must log in before using the app.
 * Unauthenticated users are automatically redirected to the auth page.
 * All data is synced to Supabase and requires a valid user session.
 */
import {
  requestSync, cancelSync, ensureLocalDataOwner, startRealtime, stopRealtime,
  ensureProfileForCurrentUser, isLocalDataBackedUp, clearLocalData,
} from './services/sync-service.js';
import {
  signUp, signIn, signInWithGoogleIdToken, signOut, getSession, validateSession, publicUser,
  requestPasswordReset, resetPassword, setPassword,
} from './services/auth-service.js';
import dataService from './services/data.js';
import { savePage, menuEntries } from './services/quick-save.js';
import { createRetryGate } from './services/retry-gate.js';
import { isPrivateHost } from './utils/domain.js';

const SYNC_ALARM = 'syncTabs';
const SYNC_INTERVAL_MINUTES = 5;

// Data changes made inside the worker (context menu, shortcut, messages)
// sync directly; the worker cannot send a runtime message to itself. Going
// through syncTabs also refreshes open pages and the right-click menu when
// the sync brings in changes.
dataService.setSyncTrigger(() => syncTabs(false));

// The worker is restarted many times a day and `onInstalled` only fires on
// install/update, so make sure the periodic sync alarm exists on every start.
chrome.alarms.get(SYNC_ALARM, (alarm) => {
  if (!alarm) chrome.alarms.create(SYNC_ALARM, { periodInMinutes: SYNC_INTERVAL_MINUTES });
});

// Check if extension context is valid
const isExtensionContextValid = () => {
  try {
    chrome.runtime.getURL('');
    return true;
  } catch (e) {
    return false;
  }
};

// Wrapper for Chrome API calls
const safeApiCall = async (apiCall) => {
  if (!isExtensionContextValid()) {
    throw new Error('Extension context invalidated');
  }
  try {
    return await apiCall();
  } catch (e) {
    console.error('Chrome API call failed:', e);
    throw e;
  }
};

const DEFAULT_PREFERENCES = {
  theme: 'light',
  colorTheme: 'purple',
  autoSaveEnabled: true
};

// Initialize extension
chrome.runtime.onInstalled.addListener((details) => {
  // Save default preferences on first install
  chrome.storage.local.get(['userPreferences'], (result) => {
    if (!result.userPreferences) {
      chrome.storage.local.set({ userPreferences: { ...DEFAULT_PREFERENCES } });
    }
  });

  // Versions up to 1.0.7 kept a list of visited pages. Nothing used it, so
  // it is no longer recorded; drop what is left of it.
  chrome.storage.local.remove(['tabHistory', 'tabHistorySyncedAt']);

  // Those versions did not note whose data is on this device either. Do it
  // now, so that another account signing in later does not inherit it.
  if (details?.reason === 'update') {
    signedInUserId()
      .then((userId) => userId && ensureLocalDataOwner(userId))
      .catch((error) => console.warn('Could not note who owns the local data:', error?.message || error));
  }

  // Build the right-click menu
  refreshContextMenu();

  // Setup alarm for periodic syncing
  chrome.alarms.create(SYNC_ALARM, { periodInMinutes: SYNC_INTERVAL_MINUTES });
});

// An icon for a page saved without opening the extension. Google is never
// asked about addresses on a private network.
const getFaviconUrl = (url) => {
  try {
    const { hostname } = new URL(url);
    if (!isPrivateHost(hostname)) return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=32`;
  } catch (e) {
    // Not an address: use our own icon
  }
  return chrome.runtime.getURL('app/assets/icons/icon16.png');
};

// --- Saving without opening the extension -----------------------------------
//
// The right-click menu ("Add to Collection" > a collection) and the
// save-current-tab keyboard shortcut. Both give their answer on the toolbar
// icon's badge, since there is no page of ours to show a message on.

const MENU_ROOT = 'add-to-collection';
const MENU_QUICK = 'add-to-collection:quick';
const MENU_COLLECTION_PREFIX = 'add-to-collection:c:';
const MENU_CONTEXTS = ['page', 'link'];

const BADGES = {
  saved: { text: '✓', color: '#2e7d32' },
  duplicate: { text: '=', color: '#616161' },
  unsupported: { text: '!', color: '#c62828' },
  failed: { text: '!', color: '#c62828' },
};
let badgeTimer = null;

function flashBadge(kind) {
  const badge = BADGES[kind] || BADGES.failed;
  try {
    chrome.action.setBadgeBackgroundColor({ color: badge.color });
    chrome.action.setBadgeText({ text: badge.text });
    clearTimeout(badgeTimer);
    badgeTimer = setTimeout(() => chrome.action.setBadgeText({ text: '' }), 2500);
  } catch (_) {
    // The badge is only feedback; saving does not depend on it.
  }
}

/** The signed-in user's id, or null. */
async function signedInUserId() {
  try {
    const { data } = await getSession();
    return data?.session?.user?.id || null;
  } catch (_) {
    return null;
  }
}

function openManagerPage() {
  return chrome.tabs.create({ url: chrome.runtime.getURL('app/pages/newtab.html') });
}

// Save a page to a collection (or to "Quick saves") and show the outcome.
async function saveFromOutside(page, collectionId = null) {
  const userId = await signedInUserId();
  if (!userId) {
    // Saved data belongs to an account; send the user to sign in instead.
    await openManagerPage();
    return;
  }
  try {
    const result = await savePage(dataService, page, collectionId, userId);
    flashBadge(result.status);
    if (result.status === 'saved') {
      notifyPages({});
      refreshContextMenu(); // "Quick saves" may have just been created
    }
  } catch (error) {
    console.error('Could not save the page:', error);
    flashBadge('failed');
  }
}

// Rebuilds run one after another: two at once would both add the same ids.
let menuBuild = Promise.resolve();
let menuTimer = null;

function refreshContextMenu() {
  clearTimeout(menuTimer);
  menuTimer = setTimeout(() => {
    menuBuild = menuBuild.then(buildContextMenu).catch((error) => {
      console.warn('Could not rebuild the right-click menu:', error?.message || error);
    });
  }, 300);
}

function addMenuItem(properties) {
  return new Promise((resolve) => {
    chrome.contextMenus.create(properties, () => {
      // Reading lastError marks it handled; a failed item is just left out.
      if (chrome.runtime.lastError) console.warn('Menu item not added:', chrome.runtime.lastError.message);
      resolve();
    });
  });
}

async function buildContextMenu() {
  await chrome.contextMenus.removeAll();
  await addMenuItem({ id: MENU_ROOT, title: 'Add to Collection', contexts: MENU_CONTEXTS });

  // Signed out, the menu is a single item that leads to the sign-in page.
  const userId = await signedInUserId();
  if (!userId) return;

  const { quickTitle, collections } = await menuEntries(dataService, { ownerId: userId });
  await addMenuItem({ id: MENU_QUICK, parentId: MENU_ROOT, title: quickTitle, contexts: MENU_CONTEXTS });
  if (collections.length === 0) return;

  await addMenuItem({ id: `${MENU_ROOT}:separator`, parentId: MENU_ROOT, type: 'separator', contexts: MENU_CONTEXTS });
  for (const collection of collections) {
    await addMenuItem({
      id: `${MENU_COLLECTION_PREFIX}${collection.id}`,
      parentId: MENU_ROOT,
      title: collection.title,
      contexts: MENU_CONTEXTS,
    });
  }
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const itemId = String(info.menuItemId);
  if (itemId !== MENU_ROOT && itemId !== MENU_QUICK && !itemId.startsWith(MENU_COLLECTION_PREFIX)) return;

  // Right-clicking a link saves the link; anywhere else saves the page.
  const page = info.linkUrl
    ? { url: info.linkUrl, title: '' }
    : { url: info.pageUrl || tab?.url, title: tab?.title, favIconUrl: getFaviconUrl(info.pageUrl || tab?.url) };
  if (info.linkUrl) page.favIconUrl = getFaviconUrl(info.linkUrl);

  const collectionId = itemId.startsWith(MENU_COLLECTION_PREFIX)
    ? itemId.slice(MENU_COLLECTION_PREFIX.length)
    : null;
  saveFromOutside(page, collectionId);
});

// Keyboard shortcuts declared in the manifest
chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command === 'open-tab-manager') {
    try {
      // Reuse a manager tab this shortcut opened earlier, if it is still there.
      const [existing] = await chrome.tabs.query({ url: chrome.runtime.getURL('app/pages/newtab.html') });
      if (existing) {
        await chrome.tabs.update(existing.id, { active: true });
        await chrome.windows.update(existing.windowId, { focused: true });
        return;
      }
    } catch (_) {
      // Fall through and open a new one
    }
    await openManagerPage();
    return;
  }

  if (command === 'save-current-tab') {
    let current = tab;
    if (!current) {
      [current] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    }
    await saveFromOutside(
      current ? { url: current.url, title: current.title, favIconUrl: getFaviconUrl(current.url) } : null
    );
  }
});

// Listen for messages from other parts of the extension
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (sender?.id && sender.id !== chrome.runtime.id) return;
  if (!isExtensionContextValid()) {
    sendResponse({ error: 'Extension context invalidated' });
    return;
  }

  const handleError = (error) => {
    console.error('Operation failed:', error);
    sendResponse({ error: error.message || 'Operation failed' });
  };

  try {
    switch (request.action) {
      case 'syncTabs':
        safeApiCall(async () => {
          // isManualSync = true indicates this is from the sync button (not background sync)
          const result = await syncTabs(true);
          sendResponse(result.ok ? { success: true } : { success: false, error: result.reason });
        }).catch(handleError);
        return true;

      case 'immediateSyncTabs':
        safeApiCall(async () => {
          // Sync triggered by a data change or a page opening (not manual)
          const result = await syncTabs(false);
          sendResponse(result.ok ? { success: true } : { success: false, error: result.reason });
        }).catch(handleError);
        return true;

      case 'updatePreferences':
        safeApiCall(async () => {
          await updateUserPreferences(request.preferences);
          sendResponse({ success: true });
        }).catch(handleError);
        return true;
    }
  } catch (error) {
    handleError(error);
  }
});

// Periodic sync: uploads anything a page could not (closed before its sync
// ran, was offline) and picks up changes made on other devices.
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === SYNC_ALARM) {
    syncTabs(false);
  }
});

// Helper functions

// Sign-in and sign-out wait for a sync, but not forever on a bad connection.
// The sync keeps running in the background either way.
function within(ms, promise, fallback) {
  return Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve(fallback), ms))]);
}

function syncWithin(ms) {
  return within(ms, requestSync(), { ok: false, reason: 'still syncing' });
}

// Tell every open extension page (new tab pages, popup) to re-read local data.
function notifyPages(message) {
  try {
    const sending = chrome.runtime.sendMessage({ action: 'refreshDataFromServer', ...message });
    // Rejects when no page is open to receive it; that is fine.
    if (sending && typeof sending.catch === 'function') sending.catch(() => {});
  } catch (_) {
    // No receivers
  }
}

async function syncTabs(isManualSync = false) {
  const result = await requestSync();
  // Every data change in a page ends up here, as does every sync that may
  // have brought in collections from another device.
  refreshContextMenu();

  if (result.ok) {
    if (isManualSync) {
      notifyPages({ showNotification: true, message: 'Sync successfully completed' });
    } else if (result.changed > 0) {
      // Background sync brought in changes from the cloud: refresh quietly.
      notifyPages({});
    }
  } else {
    console.warn('Sync failed:', result.reason);
    if (result.changed > 0 && !isManualSync) notifyPages({});
    if (isManualSync) {
      notifyPages({
        showNotification: true,
        message: `Sync failed: ${result.reason || 'Unknown error'}`,
        notificationType: 'error'
      });
    }
  }

  return result;
}

async function updateUserPreferences(preferences) {
  // Merge into what is stored, so settings this caller did not send (e.g.
  // the color theme) are kept.
  const stored = await chrome.storage.local.get(['userPreferences']);
  const userPreferences = { ...DEFAULT_PREFERENCES, ...(stored.userPreferences || {}), ...preferences };
  await chrome.storage.local.set({ userPreferences, userPreferencesDirty: Date.now() });
  await syncTabs(false);
}

// What every successful sign-in does before the page moves on.
async function afterSignIn(data) {
  // Ensure profile exists for users who might predate profile creation
  try {
    await ensureProfileForCurrentUser();
  } catch (e) {
    console.warn('Failed to ensure profile after login:', e?.message || e);
  }

  // Local data left by a different account is cleared here, not only
  // by the sync below: if that sync fails or times out, the new user
  // must still not be shown someone else's collections.
  const signedInId = data?.user?.id || data?.session?.user?.id;
  if (signedInId) {
    try {
      await ensureLocalDataOwner(signedInId);
    } catch (e) {
      console.warn('Could not check who owns the local data:', e?.message || e);
    }
  }

  // Sync before the page moves on, so the user lands on their data.
  const syncResult = await syncWithin(15000);
  if (!syncResult.ok) console.warn('Sync after login not finished:', syncResult.reason);
  refreshContextMenu();
  refreshLiveUpdates();
}

// --- Live updates ------------------------------------------------------------
//
// While a manager page is open and visible it holds a port to the worker,
// and the worker listens for changes other devices make (Supabase realtime),
// so they show up within a second or two. With no page open nobody would see
// them, so the connection is closed and the worker is free to go to sleep;
// the next page to open syncs first anyway.

const LIVE_PORT = 'live-updates';
// Switching between two manager tabs closes one port and opens another a
// moment later; the connection is kept across that.
const LIVE_STOP_DELAY_MS = 3000;
// The realtime client ignores a connect for a moment after a disconnect.
const LIVE_RESTART_GAP_MS = 300;
// A page is watching but nobody seems signed in (the session could not be
// read just now): look again after this long.
const LIVE_RECHECK_MS = 30000;

const livePorts = new Set();
let liveDispose = null;
let liveUserId = null;
let liveStoppedAt = 0;
let liveTimer = null;
let liveUpdate = Promise.resolve();

// A sync that fails can still have written to the cloud, and those writes
// come back as change events: without a pause, a sync that keeps failing
// would restart itself every second. When the cloud could not even be read
// the pauses get long; when only an upload failed they stay short, because
// changes from other devices do still arrive.
const livePullGate = createRetryGate({ baseMs: 5000, maxMs: SYNC_INTERVAL_MINUTES * 60 * 1000 });
const livePushGate = createRetryGate({ baseMs: 5000, maxMs: 30000 });
let liveCatchUp = null;

async function syncFromLiveUpdate() {
  const wait = Math.max(livePullGate.opensIn(), livePushGate.opensIn());
  if (wait > 0) {
    // One sync when the pause ends covers everything that arrives in it.
    if (!liveCatchUp) {
      liveCatchUp = setTimeout(() => {
        liveCatchUp = null;
        syncFromLiveUpdate();
      }, wait + 50);
    }
    return;
  }
  const result = await syncTabs(false);
  livePullGate.record(Boolean(result?.ok || result?.pulled));
  livePushGate.record(Boolean(result?.ok));
}

function stopLiveUpdates() {
  clearTimeout(liveCatchUp);
  liveCatchUp = null;
  if (!liveDispose) return;
  stopRealtime(liveDispose);
  liveDispose = null;
  liveUserId = null;
  liveStoppedAt = Date.now();
}

function liveRecheckIn(ms) {
  clearTimeout(liveTimer);
  liveTimer = setTimeout(() => {
    liveTimer = null;
    refreshLiveUpdates({ now: true });
  }, ms);
}

// Start, stop or restart listening to match who is signed in and whether a
// page is watching. Calls run one after another. `now` stops straight away
// instead of waiting to see whether another page takes over.
function refreshLiveUpdates({ now = false } = {}) {
  liveUpdate = liveUpdate
    .then(async () => {
      clearTimeout(liveTimer);
      liveTimer = null;

      const watched = livePorts.size > 0;
      const userId = watched ? await signedInUserId() : null;
      if (userId && userId === liveUserId) return;

      if (!userId) {
        if (watched) {
          stopLiveUpdates();
          liveRecheckIn(LIVE_RECHECK_MS);
        } else if (liveDispose && !now && (await signedInUserId())) {
          liveRecheckIn(LIVE_STOP_DELAY_MS);
        } else {
          stopLiveUpdates();
        }
        return;
      }

      stopLiveUpdates();
      const wait = liveStoppedAt + LIVE_RESTART_GAP_MS - Date.now();
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      liveDispose = startRealtime({ userId, onChange: syncFromLiveUpdate });
      liveUserId = userId;
    })
    .catch((error) => {
      console.warn('Could not update live updates:', error?.message || error);
    });
  return liveUpdate;
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== LIVE_PORT) return;
  if (port.sender?.id !== chrome.runtime.id) {
    port.disconnect();
    return;
  }
  livePorts.add(port);
  port.onDisconnect.addListener(() => {
    livePorts.delete(port);
    refreshLiveUpdates();
  });
  refreshLiveUpdates();
});

// Auth message handlers. Replies never contain the session's tokens: pages
// only need to know who is signed in.
const sessionReply = (user) => ({ success: true, data: { session: user ? { user: publicUser(user) } : null } });

async function logOut() {
  // Last chance to upload local changes while the session is valid.
  const finalSync = await syncWithin(8000);
  if (!finalSync.ok) console.warn('Sync before logout not finished:', finalSync.reason);

  // Saved collections leave this browser with the user, but only when the
  // cloud is known to hold all of them. Otherwise they stay until this user
  // signs in again; a different account signing in clears them first
  // (ensureLocalDataOwner).
  let backedUp = false;
  if (finalSync.ok) {
    try {
      backedUp = await within(5000, isLocalDataBackedUp(), false);
    } catch (error) {
      console.warn('Could not check that everything is uploaded:', error?.message || error);
    }
  }

  // A sync still running must stop before the session goes: signed out, the
  // server answers reads with "no rows" and that must never be merged as
  // "everything was deleted".
  cancelSync();
  await signOut();
  await refreshLiveUpdates({ now: true });
  if (backedUp && !(await clearLocalData())) {
    console.warn('Something changed during logout; local data is kept until the next sign-in.');
  }
  await chrome.storage.local.remove(['cachedUser']);
  refreshContextMenu();
  notifyPages({ signedOut: true });
  return { success: true };
}

const AUTH_HANDLERS = {
  async authRegister({ email, password }) {
    const { data, error, needsConfirmation } = await signUp({ email, password });
    if (error) throw new Error(error.message);
    if (needsConfirmation) return { success: true, needsConfirmation: true, data: { session: null } };
    await afterSignIn(data);
    return sessionReply(data.user);
  },
  async authLogin({ email, password }) {
    const { data, error } = await signIn({ email, password });
    if (error) throw new Error(error.message);
    await afterSignIn(data);
    return sessionReply(data.user);
  },
  async authGoogle({ token, nonce }) {
    const { data, error } = await signInWithGoogleIdToken({ token, nonce });
    if (error) throw new Error(error.message || 'Google sign-in failed.');
    await afterSignIn(data);
    return sessionReply(data.user);
  },
  async authRequestReset({ email }) {
    const { error } = await requestPasswordReset(email);
    if (error) throw new Error(error.message);
    return { success: true };
  },
  async authResetPassword({ email, code, password }) {
    const { data, error, signedIn } = await resetPassword({ email, code, password });
    // The code worked and is used up, but the password was refused: the page
    // asks for another one and sends it with authSetPassword.
    if (error) return { error: error.message, codeAccepted: Boolean(signedIn) };
    await afterSignIn(data);
    return sessionReply(data.user);
  },
  async authSetPassword({ password }) {
    const { error } = await setPassword(password);
    if (error) return { error: error.message, codeAccepted: true };
    const { data } = await getSession();
    await afterSignIn(data);
    return sessionReply(data?.session?.user);
  },
  authLogout: logOut,
  async authGetSession() {
    const { status, user } = await validateSession();
    // "Could not check" is not "signed out": pages must not treat it so.
    if (status === 'unknown') return { error: 'Could not check the session.' };
    return sessionReply(user);
  },
};

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (sender?.id && sender.id !== chrome.runtime.id) return;
  // Returning true keeps the reply channel open; only do that for messages
  // this listener answers.
  if (!Object.hasOwn(AUTH_HANDLERS, request?.action)) return;
  AUTH_HANDLERS[request.action](request).then(sendResponse, (error) =>
    sendResponse({ error: error?.message || String(error) })
  );
  return true;
});

// Sync on browser startup if already signed in
chrome.runtime.onStartup.addListener(async () => {
  try {
    const { data } = await getSession();
    if (data?.session?.user) {
      await syncTabs(false);
    }
  } catch (_) {}
});
