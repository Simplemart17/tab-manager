// Signing in and out, seen from the background worker: what pages are told,
// and what stays in the browser afterwards.

import { test, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { FakeCloud, Device, createDbService, createChrome } from './helpers/fakes.mjs';

const USER = { id: '00000000-0000-4000-8000-000000000001', email: 'user@example.com', user_metadata: {} };
const OTHER = { id: '00000000-0000-4000-8000-000000000002', email: 'other@example.com', user_metadata: {} };
const SECRETS = { access_token: 'secret-access', refresh_token: 'secret-refresh' };

let device = new Device('A');
let cloud = new FakeCloud();
let session = null;
let signOutError = null;
let sessionError = null;
let auth = {};
let forgotten = 0;
const pageMessages = [];

// --- The parts of Chrome the worker uses -------------------------------------

const listeners = { message: [], installed: [], connect: [] };
const event = (into) => ({ addListener: (fn) => into && into.push(fn) });
const base = createChrome(() => device);
globalThis.chrome = {
  ...base,
  storage: base.storage,
  runtime: {
    ...base.runtime,
    id: 'this-extension',
    getURL: (path) => `chrome-extension://this-extension/${path}`,
    sendMessage: async (message) => { pageMessages.push(message); },
    onMessage: event(listeners.message),
    onInstalled: event(listeners.installed),
    onConnect: event(listeners.connect),
    onStartup: event(),
  },
  alarms: { get: () => {}, create: () => {}, onAlarm: event() },
  contextMenus: { removeAll: async () => {}, create: (_, done) => done(), onClicked: event() },
  commands: { onCommand: event() },
  tabs: {},
  windows: {},
  action: { setBadgeText() {}, setBadgeBackgroundColor() {} },
};

const client = () => ({
  ...cloud.client(),
  auth: {
    getSession: async () => ({ data: { session: sessionError ? null : session }, error: sessionError }),
    signOut: async (options) => {
      auth.signOutScope = options?.scope;
      if (signOutError) return { error: signOutError };
      session = null;
      return { error: null };
    },
    signInWithPassword: async ({ email }) => {
      const user = email === OTHER.email ? OTHER : USER;
      session = { user, ...SECRETS };
      return { data: { user, session }, error: null };
    },
    signUp: async () => auth.signUp,
    resetPasswordForEmail: async () => ({ error: auth.resetError || null }),
    verifyOtp: async ({ token, type }) => {
      if (token !== '123456' || type !== 'recovery') {
        return { data: {}, error: { status: 403, code: 'otp_expired', message: 'Token has expired' } };
      }
      session = { user: USER, ...SECRETS };
      return { data: { user: USER, session }, error: null };
    },
    updateUser: async ({ password }) =>
      password === 'weak'
        ? { error: { status: 422, code: 'weak_password', message: 'Password is too weak.' } }
        : { error: null },
  },
});

mock.module('../app/services/db.js', { defaultExport: createDbService(() => device) });
mock.module('../app/services/supabaseClient.js', {
  namedExports: {
    getSupabase: client,
    getCurrentUser: async () => session?.user || null,
    forgetStoredSession: async () => { forgotten += 1; session = null; },
  },
});

await import('../app/background.js');
const { default: dataService } = await import('../app/services/data.js');
dataService.setSyncTrigger(() => {});

/** Send a message the way a page does; resolves with the reply. */
function ask(message, sender = { id: 'this-extension' }) {
  return new Promise((resolve) => {
    const open = listeners.message.map((listener) => listener(message, sender, resolve));
    if (!open.includes(true)) resolve(undefined);
  });
}

const stored = (keys) => chrome.storage.local.get(keys);

async function signedInWithData() {
  await ask({ action: 'authLogin', email: USER.email, password: 'x' });
  const space = await dataService.createSpace('Work', '#000000');
  return dataService.createCollection('Reading', space.id, [
    { id: '00000000-0000-4000-8000-0000000000aa', url: 'https://example.com/', title: 'Example', favicon: '' },
  ]);
}

beforeEach(() => {
  device = new Device('A');
  cloud = new FakeCloud();
  cloud.signedIn = () => Boolean(session);
  session = null;
  signOutError = null;
  sessionError = null;
  auth = {};
  forgotten = 0;
  pageMessages.length = 0;
});

test('pages never receive session tokens', async () => {
  for (const message of [
    { action: 'authLogin', email: USER.email, password: 'x' },
    { action: 'authGetSession' },
  ]) {
    const reply = await ask(message);
    assert.equal(reply.data.session.user.id, USER.id);
    assert.equal(JSON.stringify(reply).includes('secret'), false);
  }
});

test('messages from anywhere else are ignored', async () => {
  assert.equal(await ask({ action: 'authGetSession' }, { id: 'another-extension' }), undefined);
  assert.equal(await ask({ action: 'getCollections' }), undefined);
});

test('logging out removes the saved collections once they are in the cloud', async () => {
  const collection = await signedInWithData();
  assert.deepEqual(await ask({ action: 'authLogout' }), { success: true });

  assert.equal(session, null);
  assert.equal(auth.signOutScope, 'local', 'other computers stay signed in');
  assert.equal(device.collections().length, 0);
  assert.equal(cloud.tabsOf(collection.id).length, 1);
  assert.equal((await stored(['cachedUser'])).cachedUser, undefined);
  assert.ok(pageMessages.some((message) => message.signedOut), 'other open pages are told');

  await ask({ action: 'authLogin', email: USER.email, password: 'x' });
  assert.equal(device.collection(collection.id).tabs.length, 1);
});

test('logging out offline ends the session here and keeps what was not uploaded', async () => {
  const collection = await signedInWithData();
  cloud.hook = async () => { throw new Error('network down'); };
  signOutError = { name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' };

  assert.deepEqual(await ask({ action: 'authLogout' }), { success: true });
  assert.equal(forgotten, 1);
  assert.equal((await ask({ action: 'authGetSession' })).data.session, null);
  assert.equal(device.collection(collection.id).tabs.length, 1);

  // Somebody else signs in on this computer.
  cloud.hook = null;
  await ask({ action: 'authLogin', email: OTHER.email, password: 'x' });
  assert.equal(device.collections().length, 0);
  assert.equal(cloud.rows('collections').length, 0);
});

test('"could not check" is not reported as signed out', async () => {
  await signedInWithData();
  await ask({ action: 'authGetSession' }); // a page opens and works
  sessionError = { name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' };
  const unknown = await ask({ action: 'authGetSession' });
  assert.ok(unknown.error);
  assert.equal(unknown.data, undefined);
  assert.ok((await stored(['cachedUser'])).cachedUser, 'the page can still open offline');

  sessionError = { name: 'AuthApiError', status: 400, message: 'Invalid Refresh Token' };
  assert.equal((await ask({ action: 'authGetSession' })).data.session, null);
  assert.equal((await stored(['cachedUser'])).cachedUser, undefined);
});

test('signing up says when the address must be confirmed, and not that it is taken', async () => {
  auth.signUp = { data: { user: USER, session: null }, error: null };
  assert.equal((await ask({ action: 'authRegister', email: 'a@b.c', password: 'secret1' })).needsConfirmation, true);

  auth.signUp = { data: {}, error: { status: 422, code: 'user_already_exists', message: 'User already registered' } };
  const refused = await ask({ action: 'authRegister', email: 'a@b.c', password: 'secret1' });
  assert.doesNotMatch(refused.error, /already registered/i);
});

test('a forgotten password is reset with the emailed code', async () => {
  auth.resetError = { status: 400, message: 'User not found' };
  assert.deepEqual(await ask({ action: 'authRequestReset', email: 'nobody@example.com' }), { success: true });

  const reset = { action: 'authResetPassword', email: USER.email, password: 'better-password' };
  assert.match((await ask({ ...reset, code: '000000' })).error, /not valid or has expired/);

  const weak = await ask({ ...reset, code: '123456', password: 'weak' });
  assert.equal(weak.codeAccepted, true);
  const second = await ask({ action: 'authSetPassword', password: 'better-password' });
  assert.equal(second.data.session.user.id, USER.id);
  assert.equal((await stored(['localDataOwner'])).localDataOwner, USER.id);
});

test('an update notes whose data is on this device and drops the old browsing list', async () => {
  session = { user: USER, ...SECRETS };
  await chrome.storage.local.set({ tabHistory: [{ url: 'https://example.com' }] });
  listeners.installed.forEach((listener) => listener({ reason: 'update' }));
  await new Promise((resolve) => setTimeout(resolve, 20));
  const after = await stored(['localDataOwner', 'tabHistory']);
  assert.equal(after.localDataOwner, USER.id);
  assert.equal(after.tabHistory, undefined);
});
