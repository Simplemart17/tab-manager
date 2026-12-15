// End-to-end checks of the sync engine against an in-memory cloud. Each test
// is a situation in which earlier versions lost or resurrected data.

import { test, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { FakeCloud, Device, createDbService, createChrome } from './helpers/fakes.mjs';

let device;
let cloud;
let userId;

const dbService = createDbService(() => device);
globalThis.chrome = createChrome(() => device);

mock.module('../app/services/db.js', { defaultExport: dbService });
mock.module('../app/services/supabaseClient.js', {
  namedExports: {
    getSupabase: () => cloud.client(),
    getCurrentUser: async () => (userId ? { id: userId, email: 'user@example.com' } : null),
  },
});

const {
  requestSync, cancelSync, startRealtime, stopRealtime, isLocalDataBackedUp, clearLocalData,
} = await import('../app/services/sync-service.js');
const { default: dataService, ImportFormatError } = await import('../app/services/data.js');
const { resolveDeleteTarget } = await import('../app/services/pending-deletes.js');
const { savePage, quickSavesId, QUICK_SAVES_NAME } = await import('../app/services/quick-save.js');
const { createRetryGate } = await import('../app/services/retry-gate.js');
// Tests decide when a sync runs.
dataService.setSyncTrigger(() => {});

const mkTab = (url) => ({ id: randomUUID(), url, title: url, favicon: '' });
const urls = (tabs) => tabs.map((t) => t.url);

async function sync(target) {
  device = target;
  return requestSync();
}

async function on(target, fn) {
  device = target;
  return fn();
}

/** A device with one space and one collection, already synced. */
async function seeded(tabCount = 3) {
  const a = new Device('A');
  const { space, collection } = await on(a, async () => {
    const space = await dataService.createSpace('Personal', '#914CE6', 'home');
    const tabs = Array.from({ length: tabCount }, (_, i) => mkTab(`https://example.com/${i}`));
    const collection = await dataService.createCollection('Reading', space.id, tabs);
    return { space, collection };
  });
  assert.equal((await sync(a)).ok, true);
  return { a, spaceId: space.id, collectionId: collection.id };
}

beforeEach(() => {
  cloud = new FakeCloud();
  cloud.signedIn = () => Boolean(userId);
  userId = '00000000-0000-4000-8000-000000000001';
});

test('a second device receives what the first one saved, with the same tab ids', async () => {
  const { a, collectionId } = await seeded(3);
  const b = new Device('B');
  const result = await sync(b);

  assert.equal(result.ok, true);
  assert.ok(result.changed > 0);
  assert.deepEqual(b.collection(collectionId).tabs.map((t) => t.id), a.collection(collectionId).tabs.map((t) => t.id));
  assert.equal(b.spaces().length, 1);
  assert.equal(b.collection(collectionId).spaceId, b.spaces()[0].id);
});

test('syncing again changes nothing and uploads nothing', async () => {
  const { a } = await seeded(3);
  cloud.log.length = 0;
  const result = await sync(a);
  assert.equal(result.ok, true);
  assert.equal(result.changed, 0);
  assert.equal(result.pushed, 0);
  assert.equal(cloud.log.some((entry) => /^(upsert|delete|insert|update):(tabs|collections|workspaces)$/.test(entry)), false);
});

test('more tabs than one server response can hold are all kept', async () => {
  // The server returns at most 1,000 rows per request.
  const a = new Device('A');
  const ids = await on(a, async () => {
    const space = await dataService.createSpace('Work', '#3A86FF');
    const out = [];
    for (let c = 0; c < 5; c++) {
      const tabs = Array.from({ length: 500 }, (_, i) => mkTab(`https://example.com/${c}/${i}`));
      out.push((await dataService.createCollection(`Collection ${c}`, space.id, tabs)).id);
    }
    return out;
  });
  assert.equal((await sync(a)).ok, true);
  assert.equal(cloud.rows('tabs').length, 2500);

  // The uploader pulls again: nothing may be trimmed.
  assert.equal((await sync(a)).ok, true);
  for (const id of ids) assert.equal(a.collection(id).tabs.length, 500);

  const b = new Device('B');
  assert.equal((await sync(b)).ok, true);
  for (const id of ids) {
    assert.equal(b.collection(id).tabs.length, 500);
    assert.deepEqual(urls(b.collection(id).tabs), urls(a.collection(id).tabs));
  }
});

test('a failed read leaves local data untouched', async () => {
  const { a, collectionId } = await seeded(4);
  const before = a.collection(collectionId);

  cloud.hook = ({ table, op }) => {
    if (table === 'tabs' && op === 'select') throw new Error('network down');
  };
  const result = await sync(a);
  cloud.hook = null;

  assert.equal(result.ok, false);
  assert.deepEqual(a.collection(collectionId), before);
});

test('an upload cut off halfway loses nothing, locally or in the cloud', async () => {
  const { a, collectionId } = await seeded(10);
  const removed = a.collection(collectionId).tabs[0];

  await on(a, async () => {
    await dataService.removeTabFromCollection(removed.id, collectionId);
    await dataService.addTabsToCollection(collectionId, [mkTab('https://new.example/1'), mkTab('https://new.example/2')]);
  });

  // Connection drops right after the collection row is written.
  let dead = false;
  cloud.hook = ({ table, op }) => {
    if (dead) throw new Error('network down');
    if (table === 'collections' && op === 'upsert') dead = true;
  };
  assert.equal((await sync(a)).ok, false);
  cloud.hook = null;

  // The cloud still has the previous, complete tab list.
  assert.equal(cloud.tabsOf(collectionId).length, 10);

  // Browser restarts and syncs (pull runs first).
  assert.equal((await sync(a)).ok, true);
  const local = a.collection(collectionId);
  assert.equal(local.tabs.length, 11);
  assert.equal(local.tabs.some((t) => t.id === removed.id), false);
  assert.deepEqual(cloud.tabsOf(collectionId).map((t) => t.id), local.tabs.map((t) => t.id));
  assert.equal(local.syncDirty, false);
});

test('a large upload interrupted between chunks is completed on the next sync', async () => {
  const a = new Device('A');
  const collectionId = await on(a, async () => {
    const space = await dataService.createSpace('Work', '#3A86FF');
    const tabs = Array.from({ length: 450 }, (_, i) => mkTab(`https://example.com/${i}`));
    return (await dataService.createCollection('Big', space.id, tabs)).id;
  });

  let tabWrites = 0;
  cloud.hook = ({ table, op }) => {
    if (table === 'tabs' && op === 'upsert' && ++tabWrites > 1) throw new Error('network down');
  };
  assert.equal((await sync(a)).ok, false);
  cloud.hook = null;
  assert.equal(cloud.tabsOf(collectionId).length, 200);

  // Another device looks at the half-uploaded collection in the meantime.
  const b = new Device('B');
  assert.equal((await sync(b)).ok, true);

  assert.equal((await sync(a)).ok, true);
  assert.equal(a.collection(collectionId).tabs.length, 450);
  assert.equal(cloud.tabsOf(collectionId).length, 450);

  assert.equal((await sync(b)).ok, true);
  assert.equal(b.collection(collectionId).tabs.length, 450);
});

test('a tab saved while a sync is running survives it', async () => {
  const { a, collectionId } = await seeded(3);
  await on(a, () => dataService.addTabsToCollection(collectionId, [mkTab('https://first.example')]));

  const late = mkTab('https://saved-mid-sync.example');
  let injected = false;
  cloud.hook = async ({ table, op }) => {
    if (!injected && table === 'tabs' && op === 'upsert') {
      injected = true;
      await dataService.addTabsToCollection(collectionId, [late]);
    }
  };
  assert.equal((await sync(a)).ok, true);
  cloud.hook = null;

  // Still there, and still flagged for upload.
  assert.ok(a.collection(collectionId).tabs.some((t) => t.id === late.id));
  assert.equal(a.collection(collectionId).syncDirty, true);

  assert.equal((await sync(a)).ok, true);
  assert.equal(a.collection(collectionId).syncDirty, false);
  assert.ok(cloud.tabsOf(collectionId).some((t) => t.id === late.id));
  assert.equal(cloud.tabsOf(collectionId).length, 5);
});

test('a tab saved while the cloud is being read survives it', async () => {
  const { a, collectionId } = await seeded(3);
  const b = new Device('B');
  await sync(b);
  await on(b, () => dataService.addTabsToCollection(collectionId, [mkTab('https://from-b.example')]));
  await sync(b);

  const late = mkTab('https://saved-during-pull.example');
  let injected = false;
  cloud.hook = async ({ table, op }) => {
    if (!injected && table === 'user_settings' && op === 'select') {
      injected = true;
      device = a;
      await dataService.addTabsToCollection(collectionId, [late]);
    }
  };
  assert.equal((await sync(a)).ok, true);
  cloud.hook = null;

  const local = a.collection(collectionId);
  assert.ok(local.tabs.some((t) => t.id === late.id));
  assert.ok(local.tabs.some((t) => t.url === 'https://from-b.example'));
  assert.equal(cloud.tabsOf(collectionId).length, 5);
});

test('a device with stale data does not overwrite newer cloud data', async () => {
  const { a, collectionId } = await seeded(3);
  const b = new Device('B');
  await sync(b);

  // A adds a tab and a whole new collection, and syncs.
  const fromA = mkTab('https://added-on-a.example');
  const otherId = await on(a, async () => {
    await dataService.addTabsToCollection(collectionId, [fromA]);
    const spaceId = a.spaces()[0].id;
    return (await dataService.createCollection('Only on A', spaceId, [mkTab('https://a-only.example')])).id;
  });
  await sync(a);

  // B has not synced since, edits the same collection, then syncs.
  const fromB = mkTab('https://added-on-b.example');
  await on(b, () => dataService.addTabsToCollection(collectionId, [fromB]));
  assert.equal((await sync(b)).ok, true);

  const cloudUrls = urls(cloud.tabsOf(collectionId));
  assert.ok(cloudUrls.includes(fromA.url));
  assert.ok(cloudUrls.includes(fromB.url));
  assert.equal(cloudUrls.length, 5);
  assert.equal(cloud.tabsOf(otherId).length, 1);

  await sync(a);
  assert.equal(a.collection(collectionId).tabs.length, 5);
  assert.equal(b.collection(collectionId).tabs.length, 5);
  assert.equal(b.collection(otherId).tabs.length, 1);
});

test('a tab another device uploads in the middle of our upload is not deleted', async () => {
  const { a, collectionId } = await seeded(3);
  const gone = a.collection(collectionId).tabs[0];
  await on(a, () => dataService.removeTabFromCollection(gone.id, collectionId));

  // After our pull, while we are uploading, another device adds a tab.
  const foreign = { id: randomUUID(), user_id: userId, collection_id: collectionId, url: 'https://from-elsewhere.example', title: 'Elsewhere', favicon: null, order_index: 99 };
  let injected = false;
  cloud.hook = ({ table, op }) => {
    if (!injected && table === 'tabs' && op === 'upsert') {
      injected = true;
      cloud.rows('tabs').push(foreign);
    }
  };
  assert.equal((await sync(a)).ok, true);
  cloud.hook = null;

  const inCloud = cloud.tabsOf(collectionId).map((t) => t.id);
  assert.ok(inCloud.includes(foreign.id));
  assert.equal(inCloud.includes(gone.id), false);
  assert.equal(inCloud.length, 3);

  await sync(a);
  assert.ok(a.collection(collectionId).tabs.some((t) => t.id === foreign.id));
  assert.equal(a.collection(collectionId).tabs.length, 3);
});

test('removing a tab on one device removes it on the other and keeps the other\'s additions', async () => {
  const { a, collectionId } = await seeded(4);
  const b = new Device('B');
  await sync(b);

  const gone = a.collection(collectionId).tabs[1];
  await on(a, () => dataService.removeTabFromCollection(gone.id, collectionId));
  await sync(a);

  const added = mkTab('https://b-new.example');
  await on(b, () => dataService.addTabsToCollection(collectionId, [added]));
  await sync(b);

  const onB = b.collection(collectionId).tabs;
  assert.equal(onB.some((t) => t.id === gone.id), false);
  assert.ok(onB.some((t) => t.id === added.id));
  assert.equal(onB.length, 4);
  assert.equal(cloud.tabsOf(collectionId).length, 4);

  await sync(a);
  assert.deepEqual(a.collection(collectionId).tabs.map((t) => t.id), onB.map((t) => t.id));
});

test('reordering and moving tabs reach the cloud and the other device', async () => {
  const { a, spaceId, collectionId } = await seeded(4);
  const targetId = await on(a, async () => (await dataService.createCollection('Target', spaceId, [mkTab('https://t.example')])).id);
  await sync(a);
  const b = new Device('B');
  await sync(b);

  const [first, second] = a.collection(collectionId).tabs;
  await on(a, async () => {
    await dataService.reorderTabInCollection(collectionId, first.id, 3);
    await dataService.moveTabBetweenCollections(collectionId, targetId, second.id, 0);
  });
  assert.equal((await sync(a)).ok, true);

  assert.equal(cloud.rows('tabs').length, 5);
  assert.deepEqual(cloud.tabsOf(collectionId).map((t) => t.id), a.collection(collectionId).tabs.map((t) => t.id));
  assert.equal(cloud.tabsOf(targetId)[0].id, second.id);

  await sync(b);
  assert.deepEqual(b.collection(collectionId).tabs.map((t) => t.id), a.collection(collectionId).tabs.map((t) => t.id));
  assert.deepEqual(b.collection(targetId).tabs.map((t) => t.id), a.collection(targetId).tabs.map((t) => t.id));
});

test('data saved by an older version is reconciled without loss or duplicates', async () => {
  // Older versions: local tab ids differ from the cloud's, no sync fields,
  // spaces matched by name. Here the cloud has also lost two tabs and gained
  // one from another device.
  const stamp = Date.now() - 60_000;
  const collectionId = randomUUID();
  const orphanId = randomUUID();
  const workspaceId = randomUUID();

  const legacy = new Device('legacy');
  legacy.putRaw('spaces', { id: 'personal', name: 'Personal', color: '#914CE6', icon: 'home', createdAt: stamp, updatedAt: stamp });
  legacy.putRaw('collections', {
    id: collectionId, name: 'Reading', spaceId: 'personal', note: '', createdAt: stamp, updatedAt: stamp,
    tabs: [1, 2, 3, 4, 5].map((n) => ({ id: randomUUID(), url: `https://example.com/${n}`, title: `T${n}`, favicon: '' })),
  });
  legacy.putRaw('collections', {
    id: orphanId, name: 'Never uploaded', spaceId: 'personal', note: '', createdAt: stamp, updatedAt: stamp,
    tabs: [{ id: 17, url: 'https://local-only.example', title: 'L', favicon: '' }],
  });

  cloud.rows('workspaces').push({ id: workspaceId, user_id: userId, name: 'Personal', color: '#914CE6', icon: 'home', updated_at: new Date(stamp).toISOString() });
  cloud.rows('collections').push({ id: collectionId, user_id: userId, workspace_id: workspaceId, name: 'Reading', note: null, created_at: new Date(stamp).toISOString(), updated_at: new Date(stamp).toISOString() });
  [1, 2, 3, 9].forEach((n, index) => cloud.rows('tabs').push({
    id: randomUUID(), user_id: userId, collection_id: collectionId, url: `https://example.com/${n}`, title: `T${n}`, favicon: null, order_index: index,
  }));

  assert.equal((await sync(legacy)).ok, true);

  const local = legacy.collection(collectionId);
  assert.deepEqual(urls(local.tabs).sort(), [1, 2, 3, 4, 5, 9].map((n) => `https://example.com/${n}`).sort());
  assert.deepEqual(cloud.tabsOf(collectionId).map((t) => t.id), local.tabs.map((t) => t.id));
  assert.equal(cloud.rows('workspaces').length, 1);
  assert.equal(legacy.spaces().length, 1);
  assert.equal(legacy.spaces()[0].remoteId, workspaceId);
  assert.equal(cloud.tabsOf(orphanId).length, 1);
  assert.equal(local.syncDirty, false);

  // And it is stable afterwards.
  const again = await sync(legacy);
  assert.equal(again.changed, 0);
  assert.equal(again.pushed, 0);
  assert.equal(legacy.collection(collectionId).tabs.length, 6);
});

test('a deleted collection is removed from the cloud and does not come back', async () => {
  const { a, collectionId } = await seeded(3);

  await on(a, () => dataService.deleteCollection(collectionId));
  // The cloud cannot be reached yet.
  cloud.hook = ({ op }) => {
    if (op === 'delete') throw new Error('network down');
  };
  await sync(a);
  cloud.hook = null;
  assert.equal(a.collection(collectionId), undefined);
  assert.equal(cloud.rows('collections').length, 1);

  assert.equal((await sync(a)).ok, true);
  assert.equal(a.collection(collectionId), undefined);
  assert.equal(cloud.rows('collections').length, 0);
  assert.equal(cloud.rows('tabs').length, 0);
});

test('undoing a delete restores the collection everywhere', async () => {
  const { a, collectionId } = await seeded(3);
  const snapshot = a.collection(collectionId);

  await on(a, () => dataService.deleteCollection(collectionId));
  await sync(a);
  assert.equal(cloud.rows('collections').length, 0);

  await on(a, () => dataService.restoreCollection(snapshot));
  assert.equal((await sync(a)).ok, true);
  assert.equal(a.collection(collectionId).tabs.length, 3);
  assert.equal(cloud.tabsOf(collectionId).length, 3);
});

test('renaming a workspace does not create a second one', async () => {
  const { a, spaceId, collectionId } = await seeded(2);
  const b = new Device('B');
  await sync(b);

  await on(a, () => dataService.updateSpace(spaceId, { name: 'Home', color: '#06D6A0' }));
  assert.equal((await sync(a)).ok, true);
  assert.equal(cloud.rows('workspaces').length, 1);
  assert.equal(cloud.rows('workspaces')[0].name, 'Home');

  await sync(b);
  assert.equal(b.spaces().length, 1);
  assert.equal(b.spaces()[0].name, 'Home');
  assert.equal(b.collection(collectionId).spaceId, b.spaces()[0].id);
});

test('deleting a workspace and moving its collections keeps every tab', async () => {
  const { a, spaceId, collectionId } = await seeded(5);
  const keepId = await on(a, async () => (await dataService.createSpace('Keep', '#3A86FF')).id);
  await sync(a);
  const b = new Device('B');
  await sync(b);

  await on(a, () => dataService.deleteSpaceWithMigration(spaceId, keepId));
  assert.equal((await sync(a)).ok, true);

  assert.equal(cloud.rows('workspaces').length, 1);
  assert.equal(cloud.rows('workspaces')[0].name, 'Keep');
  assert.equal(cloud.rows('collections')[0].workspace_id, cloud.rows('workspaces')[0].id);
  assert.equal(cloud.tabsOf(collectionId).length, 5);
  assert.equal(a.collection(collectionId).spaceId, keepId);
  assert.equal(a.spaces().length, 1);

  await sync(b);
  assert.equal(b.collection(collectionId).tabs.length, 5);
  assert.equal(b.spaces().length, 1);
  assert.equal(b.spaces()[0].name, 'Keep');
  assert.equal(b.collection(collectionId).spaceId, b.spaces()[0].id);
});

test('deleting a workspace with its collections removes them from the cloud', async () => {
  const { a, spaceId, collectionId } = await seeded(5);
  await on(a, () => dataService.createSpace('Keep', '#3A86FF'));
  await sync(a);

  await on(a, () => dataService.deleteSpaceWithMigration(spaceId, null));
  assert.equal((await sync(a)).ok, true);

  assert.equal(cloud.rows('workspaces').length, 1);
  assert.equal(cloud.rows('collections').length, 0);
  assert.equal(cloud.rows('tabs').length, 0);
  assert.equal(a.collection(collectionId), undefined);

  // Nothing is resurrected afterwards.
  await sync(a);
  assert.equal(a.spaces().length, 1);
  assert.equal(a.collections().length, 0);
});

test('signing in with another account starts from that account\'s data', async () => {
  const { a, collectionId } = await seeded(3);
  const firstUser = userId;

  userId = '00000000-0000-4000-8000-000000000002';
  assert.equal((await sync(a)).ok, true);
  assert.equal(a.collections().length, 0);
  assert.equal(a.spaces().length, 0);

  // The first account's cloud data is untouched.
  assert.equal(cloud.rows('collections').filter((c) => c.user_id === firstUser).length, 1);
  assert.equal(cloud.tabsOf(collectionId).length, 3);

  userId = firstUser;
  assert.equal((await sync(a)).ok, true);
  assert.equal(a.collection(collectionId).tabs.length, 3);
});

test('one collection failing to upload does not block the others', async () => {
  const { a, spaceId, collectionId } = await seeded(2);
  // A collection id that already belongs to someone else in the cloud.
  const takenId = randomUUID();
  cloud.rows('workspaces').push({ id: 'ws-other', user_id: 'someone-else', name: 'Theirs' });
  cloud.rows('collections').push({ id: takenId, user_id: 'someone-else', workspace_id: 'ws-other', name: 'Theirs' });

  await on(a, async () => {
    await dbService.addCollection({ id: takenId, name: 'Imported', spaceId, tabs: [mkTab('https://x.example')], createdAt: Date.now(), updatedAt: Date.now(), syncDirty: true, syncRev: 1, syncBase: [] });
    await dataService.addTabsToCollection(collectionId, [mkTab('https://fine.example')]);
  });

  const result = await sync(a);
  assert.equal(result.ok, false);
  assert.match(result.reason, /Imported/);
  assert.equal(cloud.tabsOf(collectionId).length, 3);
  assert.equal(a.collection(collectionId).syncDirty, false);
  assert.equal(a.collection(takenId).syncDirty, true);
});

test('overlapping sync requests never run two syncs at once', async () => {
  const { a, collectionId } = await seeded(2);
  await on(a, () => dataService.addTabsToCollection(collectionId, [mkTab('https://one.example')]));

  let active = 0;
  let maxActive = 0;
  let workspaceReads = 0;
  cloud.hook = async ({ table, op }) => {
    if (table === 'workspaces' && op === 'select') workspaceReads += 1;
    active += 1;
    maxActive = Math.max(maxActive, active);
    await new Promise((resolve) => setTimeout(resolve, 1));
    active -= 1;
  };
  device = a;
  const results = await Promise.all([requestSync(), requestSync(), requestSync()]);
  cloud.hook = null;

  assert.equal(maxActive, 1);
  assert.ok(results.every((r) => r.ok));
  // One run plus exactly one follow-up for the requests that arrived mid-run
  // (each run reads the workspace list twice: a page, then the empty page).
  assert.equal(workspaceReads, 4);
  assert.equal(cloud.tabsOf(collectionId).length, 3);
});

test('settings changed locally are uploaded, not overwritten by the older cloud copy', async () => {
  const { a } = await seeded(1);
  cloud.rows('user_settings').push({ user_id: userId, theme: 'light', color_theme: 'purple', auto_save_enabled: true });

  a.storage.userPreferences = { theme: 'dark', colorTheme: 'emerald', autoSaveEnabled: true };
  a.storage.userPreferencesDirty = Date.now();
  assert.equal((await sync(a)).ok, true);

  assert.equal(a.storage.userPreferences.colorTheme, 'emerald');
  assert.equal(cloud.rows('user_settings')[0].color_theme, 'emerald');
  assert.equal(cloud.rows('user_settings')[0].theme, 'dark');
  assert.equal(a.storage.userPreferencesDirty, undefined);

  const b = new Device('B');
  await sync(b);
  assert.equal(b.storage.userPreferences.colorTheme, 'emerald');
});

test('visited pages left over from an older version are never uploaded', async () => {
  const { a } = await seeded(1);
  a.storage.tabHistory = [
    { id: 1, url: 'https://a.example', title: 'A', timestamp: Date.now() - 2000 },
    { id: 2, url: 'https://b.example', title: 'B', timestamp: Date.now() - 1000 },
  ];
  await sync(a);
  await sync(a);
  assert.equal(cloud.rows('tab_history').length, 0);
});

// ---------------------------------------------------------------------------
// Deletes: racing a running sync, half-finished, and across devices
// ---------------------------------------------------------------------------

/**
 * Run `action` at the moment a sync has just read the list of pending
 * deletes, i.e. too late for the sync to know about anything it deletes.
 * Returns a function that removes the interception.
 */
function whileMerging(action) {
  const original = dbService.get;
  let fired = false;
  dbService.get = async (name, id) => {
    const out = await original(name, id);
    if (name === 'settings' && id === 'pendingDeletes' && !fired) {
      fired = true;
      await action();
    }
    return out;
  };
  return () => { dbService.get = original; };
}

const pendingDeletes = (target) => target.stores.settings.get('pendingDeletes') || { collections: [], workspaces: [] };

test('a collection deleted while a sync is merging stays deleted', async () => {
  const { a, collectionId } = await seeded(3);

  const stop = whileMerging(() => dataService.deleteCollection(collectionId));
  await sync(a);
  stop();
  assert.equal(a.collection(collectionId), undefined);

  assert.equal((await sync(a)).ok, true);
  assert.equal(a.collection(collectionId), undefined);
  assert.equal(cloud.rows('collections').length, 0);
  assert.equal(cloud.rows('tabs').length, 0);
  assert.deepEqual(pendingDeletes(a).collections, []);
});

test('a workspace deleted while a sync is merging stays deleted', async () => {
  const { a, spaceId, collectionId } = await seeded(3);
  await on(a, () => dataService.createSpace('Keep', '#111111', 'home'));
  assert.equal((await sync(a)).ok, true);

  const stop = whileMerging(() => dataService.deleteSpaceWithMigration(spaceId, null));
  await sync(a);
  stop();
  assert.equal((await sync(a)).ok, true);

  assert.deepEqual(a.spaces().map((s) => s.name), ['Keep']);
  assert.equal(a.collection(collectionId), undefined);
  assert.deepEqual(cloud.rows('workspaces').map((w) => w.name), ['Keep']);
  assert.equal(cloud.rows('collections').length, 0);
  assert.deepEqual(pendingDeletes(a).workspaces, []);
});

test('undoing a delete that only half reached the cloud keeps every tab', async () => {
  const { a, collectionId } = await seeded(3);
  const snapshot = a.collection(collectionId);
  await on(a, () => dataService.deleteCollection(collectionId));

  // The tabs are removed, then the connection drops before the collection
  // row is.
  let rowDeletes = 0;
  cloud.hook = ({ table, op }) => {
    if (table === 'collections' && op === 'delete' && ++rowDeletes === 2) throw new Error('network down');
  };
  assert.equal((await sync(a)).ok, false);
  cloud.hook = null;
  assert.equal(cloud.rows('collections').length, 1);
  assert.equal(cloud.rows('tabs').length, 0);

  await on(a, () => dataService.restoreCollection(snapshot));
  assert.equal((await sync(a)).ok, true);
  assert.equal(a.collection(collectionId).tabs.length, 3);
  assert.equal(cloud.tabsOf(collectionId).length, 3);
});

test('where the database removes tabs with their collection, a delete is one step', async () => {
  cloud = new FakeCloud({ cascadeDeletes: true });
  const { a, collectionId } = await seeded(3);
  await on(a, () => dataService.deleteCollection(collectionId));

  // Everything after the first request fails.
  let deletes = 0;
  cloud.hook = ({ op }) => {
    if (op === 'delete' && ++deletes > 1) throw new Error('network down');
  };
  await sync(a);
  cloud.hook = null;

  // No moment at which another device could read the collection without
  // its tabs.
  assert.equal(cloud.rows('collections').length, 0);
  assert.equal(cloud.rows('tabs').length, 0);
  assert.equal((await sync(a)).ok, true);
  assert.deepEqual(pendingDeletes(a).collections, []);
});

test('deleting a never-uploaded workspace does not delete another device\'s workspace of the same name', async () => {
  const { a } = await seeded(1);
  const b = new Device('B');
  assert.equal((await sync(b)).ok, true);
  const theirs = await on(b, async () => {
    const space = await dataService.createSpace('Work', '#000000', 'briefcase');
    return dataService.createCollection('Important', space.id, [mkTab('https://work.example/1'), mkTab('https://work.example/2')]);
  });
  assert.equal((await sync(b)).ok, true);

  // A has not seen B's workspace yet.
  await on(a, async () => {
    const space = await dataService.createSpace('Work', '#111111', 'briefcase');
    await dataService.deleteSpace(space.id);
  });
  assert.equal((await sync(a)).ok, true);

  assert.deepEqual(cloud.rows('workspaces').map((w) => w.name).sort(), ['Personal', 'Work']);
  assert.equal(cloud.tabsOf(theirs.id).length, 2);
  assert.equal(a.collection(theirs.id).tabs.length, 2);
  assert.deepEqual(pendingDeletes(a).workspaces, []);
});

test('a workspace saved by an older version is still found by name when deleted', async () => {
  const a = new Device('A');
  cloud.rows('workspaces').push({ id: 'ws-legacy', user_id: userId, name: 'Old', color: '#914CE6', icon: 'home' });
  a.putRaw('spaces', { id: 'old', name: 'Old', color: '#914CE6', icon: 'home', createdAt: 1, updatedAt: 1 });

  await on(a, () => dataService.deleteSpace('old'));
  assert.equal((await sync(a)).ok, true);
  assert.equal(cloud.rows('workspaces').length, 0);
  assert.equal(a.spaces().length, 0);
});

// ---------------------------------------------------------------------------
// Deletes reaching other devices (the `deleted_items` marker table)
// ---------------------------------------------------------------------------

test('a collection deleted on one device is removed from the other', async () => {
  const { a, collectionId } = await seeded(2);
  const kept = await on(a, async () => dataService.createCollection('Kept', a.spaces()[0].id, [mkTab('https://kept.example')]));
  await sync(a);
  const b = new Device('B');
  await sync(b);

  await on(a, () => dataService.deleteCollection(collectionId));
  assert.equal((await sync(a)).ok, true);
  assert.deepEqual(cloud.rows('deleted_items').map((row) => row.item_id), [collectionId]);

  const result = await sync(b);
  assert.equal(result.ok, true);
  assert.ok(result.changed > 0, 'open pages must be told to refresh');
  assert.equal(b.collection(collectionId), undefined);
  assert.equal(b.collection(kept.id).tabs.length, 1);
  // Nothing was queued or re-uploaded as a side effect.
  assert.equal(cloud.rows('collections').length, 1);
  assert.equal((await sync(b)).pushed, 0);
});

test('changes not uploaded yet win over a delete made on another device', async () => {
  const { a, collectionId } = await seeded(2);
  const b = new Device('B');
  await sync(b);

  // B adds a tab while offline; A deletes the collection.
  await on(b, () => dataService.addTabsToCollection(collectionId, [mkTab('https://offline.example')]));
  await on(a, () => dataService.deleteCollection(collectionId));
  assert.equal((await sync(a)).ok, true);
  assert.equal(cloud.rows('collections').length, 0);

  assert.equal((await sync(b)).ok, true);
  assert.equal(b.collection(collectionId).tabs.length, 3);
  assert.equal(cloud.tabsOf(collectionId).length, 3);
  assert.equal(cloud.rows('deleted_items').length, 0);

  assert.equal((await sync(a)).ok, true);
  assert.equal(a.collection(collectionId).tabs.length, 3);
});

test('undoing a delete brings the collection back on a device that had already removed it', async () => {
  const { a, collectionId } = await seeded(3);
  const snapshot = a.collection(collectionId);
  const b = new Device('B');
  await sync(b);

  await on(a, () => dataService.deleteCollection(collectionId));
  await sync(a);
  await sync(b);
  assert.equal(b.collection(collectionId), undefined);

  await on(a, () => dataService.restoreCollection(snapshot));
  assert.equal((await sync(a)).ok, true);
  assert.equal(cloud.rows('deleted_items').length, 0);
  assert.equal((await sync(b)).ok, true);
  assert.equal(b.collection(collectionId).tabs.length, 3);
});

test('a workspace deleted with its collections disappears from the other device', async () => {
  const { a, spaceId, collectionId } = await seeded(2);
  await on(a, () => dataService.createSpace('Other', '#111111', 'home'));
  await sync(a);
  const b = new Device('B');
  await sync(b);

  await on(a, () => dataService.deleteSpaceWithMigration(spaceId, null));
  assert.equal((await sync(a)).ok, true);

  assert.equal((await sync(b)).ok, true);
  assert.equal(b.collection(collectionId), undefined);
  assert.deepEqual(b.spaces().map((s) => s.name), ['Other']);
  assert.deepEqual(cloud.rows('workspaces').map((w) => w.name), ['Other']);
});

test('a delete that is only half done in the cloud is not read as an emptied collection', async () => {
  const { a, collectionId } = await seeded(3);
  const snapshot = a.collection(collectionId);
  const b = new Device('B');
  await sync(b);
  await on(b, () => dataService.addTabsToCollection(collectionId, [mkTab('https://b-only.example')]));

  // A's delete removes the tabs, then loses the connection: the collection
  // row is still listed, with no tabs.
  await on(a, () => dataService.deleteCollection(collectionId));
  let rowDeletes = 0;
  cloud.hook = ({ table, op }) => {
    if (table === 'collections' && op === 'delete' && ++rowDeletes === 2) throw new Error('network down');
  };
  await sync(a);
  cloud.hook = null;
  assert.equal(cloud.rows('collections').length, 1);
  assert.equal(cloud.rows('tabs').length, 0);

  // B has an unsaved change: it must keep all four tabs, not merge in "the
  // cloud removed three of them".
  assert.equal((await sync(b)).ok, true);
  assert.equal(b.collection(collectionId).tabs.length, 4);
  assert.equal(cloud.tabsOf(collectionId).length, 4);
  void snapshot;
});

test('a collection saved on another device into a workspace being deleted is kept', async () => {
  const { a, spaceId } = await seeded(1);
  await on(a, () => dataService.createSpace('Other', '#111111', 'home'));
  await sync(a);
  const b = new Device('B');
  await sync(b);

  // B saves a collection into "Personal"; A has not seen it and deletes
  // "Personal" together with the collections it does show.
  const personalOnB = b.spaces().find((s) => s.name === 'Personal').id;
  const unseen = await on(b, () => dataService.createCollection('Unseen', personalOnB, [mkTab('https://unseen.example')]));
  await sync(b);
  await on(a, () => dataService.deleteSpaceWithMigration(spaceId, null));

  assert.equal((await sync(a)).ok, true);
  assert.equal(cloud.tabsOf(unseen.id).length, 1);
  assert.deepEqual(cloud.rows('workspaces').map((w) => w.name), ['Other']);
  assert.equal((await sync(a)).ok, true);
  assert.equal(a.collection(unseen.id).tabs.length, 1);
  assert.equal((await sync(b)).ok, true);
  assert.equal(b.collection(unseen.id).tabs.length, 1);
});

test('deleted markers older than the retention period are cleaned up', async () => {
  const { a } = await seeded(1);
  const old = new Date(Date.now() - 120 * 24 * 60 * 60 * 1000).toISOString();
  cloud.rows('deleted_items').push(
    { user_id: userId, item_id: 'long-gone', item_type: 'collection', deleted_at: old },
    { user_id: userId, item_id: 'recent', item_type: 'collection', deleted_at: new Date().toISOString() },
    { user_id: 'someone-else', item_id: 'theirs', item_type: 'collection', deleted_at: old }
  );
  assert.equal((await sync(a)).ok, true);
  assert.deepEqual(cloud.rows('deleted_items').map((row) => row.item_id).sort(), ['recent', 'theirs']);
});

test('a marker never removes a collection saved by an older version that was not synced yet', async () => {
  const a = new Device('A');
  cloud.rows('deleted_items').push({ user_id: userId, item_id: 'legacy-collection', item_type: 'collection', deleted_at: new Date().toISOString() });
  a.putRaw('spaces', { id: 'personal', name: 'Personal', color: '#914CE6', icon: 'home', createdAt: 1, updatedAt: 1 });
  a.putRaw('collections', {
    id: 'legacy-collection', name: 'Old', spaceId: 'personal', createdAt: 1, updatedAt: 1,
    tabs: [{ id: 'not-a-uuid', url: 'https://old.example', title: 'Old' }],
  });
  await sync(a);
  assert.equal(a.collection('legacy-collection').tabs.length, 1);
});

test('without the deleted-markers table, a delete stays on the device that made it', async () => {
  // The extension must keep working before the migration is applied: deletes
  // still reach the cloud, they just are not removed from other devices.
  cloud = new FakeCloud({ deletedItems: false });
  const { a, collectionId } = await seeded(2);
  const b = new Device('B');
  await sync(b);

  await on(a, () => dataService.deleteCollection(collectionId));
  assert.equal((await sync(a)).ok, true);
  assert.equal(cloud.rows('collections').length, 0);
  assert.deepEqual(pendingDeletes(a).collections, []);

  assert.equal((await sync(b)).ok, true);
  assert.equal(b.collection(collectionId).tabs.length, 2);

  // Editing it there uploads it again.
  await on(b, () => dataService.addTabsToCollection(collectionId, [mkTab('https://new.example')]));
  assert.equal((await sync(b)).ok, true);
  assert.equal(cloud.tabsOf(collectionId).length, 3);
});

test('without markers, a workspace deleted elsewhere comes back whole once one of its collections is edited', async () => {
  cloud = new FakeCloud({ deletedItems: false });
  const { a, spaceId, collectionId } = await seeded(2);
  const second = await on(a, () => dataService.createCollection('Second', spaceId, [mkTab('https://second.example')]));
  await on(a, () => dataService.createSpace('Other', '#111111', 'home'));
  await sync(a);
  const b = new Device('B');
  await sync(b);

  await on(a, () => dataService.deleteSpaceWithMigration(spaceId, null));
  assert.equal((await sync(a)).ok, true);
  assert.deepEqual(cloud.rows('workspaces').map((w) => w.name), ['Other']);

  // B still shows the workspace and both collections; the user adds a tab.
  assert.equal((await sync(b)).ok, true);
  await on(b, () => dataService.addTabsToCollection(collectionId, [mkTab('https://new.example')]));
  const result = await sync(b);

  assert.equal(result.ok, true);
  assert.equal(cloud.tabsOf(collectionId).length, 3);
  // The untouched sibling is shown on B too, so it is backed up as well.
  assert.equal(cloud.tabsOf(second.id).length, 1);
  assert.ok(b.collections().every((c) => c.syncDirty === false));
  assert.equal((await sync(b)).pushed, 0);
});

test('deleting a workspace into one that is then deleted too still completes', async () => {
  const { a, spaceId, collectionId } = await seeded(2);
  const { w2, w3 } = await on(a, async () => ({
    w2: await dataService.createSpace('W2', '#111111', 'home'),
    w3: await dataService.createSpace('W3', '#111111', 'home'),
  }));
  await sync(a);

  await on(a, async () => {
    await dataService.deleteSpaceWithMigration(spaceId, w2.id);
    await dataService.deleteSpaceWithMigration(w2.id, w3.id);
  });
  assert.equal((await sync(a)).ok, true);

  assert.deepEqual(cloud.rows('workspaces').map((w) => w.name), ['W3']);
  assert.equal(cloud.rows('collections')[0].workspace_id, cloud.rows('workspaces')[0].id);
  assert.equal(cloud.tabsOf(collectionId).length, 2);
  assert.equal(a.collection(collectionId).spaceId, w3.id);
  assert.deepEqual(pendingDeletes(a).workspaces, []);
});

test('deleting a workspace does not get stuck on a collection another device moved into it', async () => {
  const { a, spaceId } = await seeded(2);
  const moved = await on(a, async () => {
    const other = await dataService.createSpace('Other', '#111111', 'home');
    return dataService.createCollection('In other', other.id, [mkTab('https://other.example')]);
  });
  await sync(a);
  const b = new Device('B');
  await sync(b);

  // B moves the collection into "Personal"; A, unaware, deletes "Personal".
  const personalOnB = b.spaces().find((s) => s.name === 'Personal').id;
  await on(b, () => dataService.updateCollection(moved.id, { spaceId: personalOnB }));
  assert.equal((await sync(b)).ok, true);
  await on(a, () => dataService.deleteSpaceWithMigration(spaceId, null));

  await sync(a);
  assert.equal((await sync(a)).ok, true);
  assert.deepEqual(cloud.rows('workspaces').map((w) => w.name), ['Other']);
  assert.equal(cloud.tabsOf(moved.id).length, 1);
  assert.ok(a.spaces().some((s) => s.id === a.collection(moved.id).spaceId));
  assert.deepEqual(pendingDeletes(a).workspaces, []);
});

// ---------------------------------------------------------------------------
// Moves, imports, sign-out, retries
// ---------------------------------------------------------------------------

test('a tab moved into a collection that fails to upload is not removed from the cloud', async () => {
  const { a, collectionId } = await seeded(2);
  const tabId = a.collection(collectionId).tabs[0].id;
  const target = await on(a, async () => {
    const space = await dataService.createSpace('S2', '#111111', 'home');
    const collection = await dataService.createCollection('Target', space.id, []);
    await dataService.moveTabBetweenCollections(collectionId, collection.id, tabId);
    return collection;
  });

  // The new workspace cannot be created, so the target cannot be uploaded.
  cloud.hook = ({ table, op }) => {
    if (table === 'workspaces' && op === 'insert') throw new Error('network down');
  };
  assert.equal((await sync(a)).ok, false);
  cloud.hook = null;
  assert.ok(cloud.rows('tabs').some((t) => t.id === tabId), 'the tab must still exist somewhere in the cloud');
  assert.equal(a.collection(collectionId).syncDirty, true);

  assert.equal((await sync(a)).ok, true);
  assert.deepEqual(cloud.tabsOf(target.id).map((t) => t.id), [tabId]);
  assert.equal(cloud.tabsOf(collectionId).length, 1);
  assert.equal(a.collection(collectionId).syncDirty, false);
  assert.equal(a.collection(collectionId).syncBase.length, 1);
});

test('importing a file exported from another account uploads under new ids', async () => {
  const { a, collectionId } = await seeded(2);
  const exported = await on(a, () => dataService.exportData());

  userId = '00000000-0000-4000-8000-000000000002';
  const b = new Device('B');
  await on(b, () => dataService.importData(JSON.parse(JSON.stringify(exported))));
  assert.equal((await sync(b)).ok, true);

  const mine = cloud.rows('collections').filter((c) => c.user_id === userId);
  assert.equal(mine.length, 1);
  assert.notEqual(mine[0].id, collectionId);
  assert.equal(cloud.tabsOf(mine[0].id).length, 2);
  assert.equal(cloud.tabsOf(collectionId).length, 2);
});

test('signing out while the cloud is being read does not empty local collections', async () => {
  const { a, collectionId } = await seeded(3);
  const realTabs = cloud.tables.tabs;
  // Without a session the server answers "no rows", not an error.
  cloud.hook = ({ table, op }) => {
    if (table === 'tabs' && op === 'select') {
      userId = null;
      cloud.tables.tabs = [];
    }
  };
  const result = await sync(a);
  cloud.hook = null;
  cloud.tables.tabs = realTabs;

  assert.equal(result.ok, false);
  assert.equal(a.collection(collectionId).tabs.length, 3);
});

test('a cancelled sync does not record an upload that the server ignored', async () => {
  const { a, collectionId } = await seeded(3);
  const removed = a.collection(collectionId).tabs[0].id;
  await on(a, () => dataService.removeTabFromCollection(removed, collectionId));

  // Sign-out begins just before the delete is sent; signed out, the server
  // deletes nothing and reports no error.
  const realTabs = cloud.tables.tabs;
  cloud.hook = ({ table, op }) => {
    if (table === 'tabs' && op === 'delete') {
      cancelSync();
      cloud.tables.tabs = [];
    }
  };
  const result = await sync(a);
  cloud.hook = null;
  cloud.tables.tabs = realTabs;
  assert.equal(result.ok, false);
  assert.equal(cloud.tabsOf(collectionId).length, 3);
  assert.equal(a.collection(collectionId).syncDirty, true);

  assert.equal((await sync(a)).ok, true);
  assert.equal(cloud.tabsOf(collectionId).length, 2);
  assert.equal(a.collection(collectionId).syncDirty, false);
});

test('a change made during a sync that fails is still uploaded by the follow-up run', async () => {
  const { a, collectionId } = await seeded(2);
  await on(a, () => dataService.addTabsToCollection(collectionId, [mkTab('https://late.example')]));

  let failed = false;
  cloud.hook = ({ table, op }) => {
    if (!failed && table === 'workspaces' && op === 'select') {
      failed = true;
      requestSync(); // another change asks for a sync while this one is failing
      throw new Error('network down');
    }
  };
  const result = await sync(a);
  cloud.hook = null;

  assert.equal(result.ok, true);
  assert.equal(cloud.tabsOf(collectionId).length, 3);
});

test('a sync that keeps failing stops after a few runs', async () => {
  const { a } = await seeded(1);
  let runs = 0;
  cloud.hook = ({ table, op }) => {
    if (table === 'workspaces' && op === 'select') {
      runs += 1;
      requestSync();
      throw new Error('network down');
    }
  };
  const result = await sync(a);
  cloud.hook = null;
  assert.equal(result.ok, false);
  assert.equal(runs, 3);
});

test('more than one settings row in the cloud does not stop the sync', async () => {
  const { a, collectionId } = await seeded(1);
  cloud.rows('user_settings').push(
    { user_id: userId, theme: 'light', color_theme: 'purple', auto_save_enabled: true },
    { user_id: userId, theme: 'light', color_theme: 'purple', auto_save_enabled: true }
  );
  a.storage.userPreferences = { theme: 'dark', colorTheme: 'emerald', autoSaveEnabled: true };
  a.storage.userPreferencesDirty = Date.now();
  await on(a, () => dataService.addTabsToCollection(collectionId, [mkTab('https://two.example')]));

  assert.equal((await sync(a)).ok, true);
  assert.equal(cloud.tabsOf(collectionId).length, 2);
  assert.ok(cloud.rows('user_settings').every((row) => row.theme === 'dark'));
  assert.equal(cloud.rows('user_settings').length, 2);
});

test('a collection pointing at a space that no longer exists is put back in view', async () => {
  const { a, spaceId } = await seeded(1);
  const lostId = randomUUID();
  a.putRaw('collections', {
    id: lostId, name: 'Lost', spaceId: 'no-such-space', tabs: [mkTab('https://lost.example')],
    createdAt: Date.now(), updatedAt: Date.now(), syncDirty: true, syncRev: 1, syncBase: [],
  });

  assert.equal((await sync(a)).ok, true);
  assert.equal(a.collection(lostId).spaceId, spaceId);
  assert.equal(cloud.tabsOf(lostId).length, 1);
  assert.equal(a.collection(lostId).syncDirty, false);
});

test('resolveDeleteTarget follows a chain of deleted workspaces', () => {
  const pending = {
    workspaces: [
      { localId: 'w1', targetSpaceId: 'w2' },
      { localId: 'w2', targetSpaceId: 'w3' },
      { localId: 'gone-with-contents', targetSpaceId: null },
      { localId: 'into-deleted', targetSpaceId: 'gone-with-contents' },
      { localId: 'into-unknown', targetSpaceId: 'nowhere' },
      { localId: 'loop-a', targetSpaceId: 'loop-b' },
      { localId: 'loop-b', targetSpaceId: 'loop-a' },
    ],
  };
  const existing = new Set(['w3']);
  const resolve = (localId) =>
    resolveDeleteTarget(pending.workspaces.find((w) => w.localId === localId), pending, existing);

  assert.equal(resolve('w2'), 'w3');
  assert.equal(resolve('w1'), 'w3');
  assert.equal(resolve('gone-with-contents'), null);
  assert.equal(resolve('into-deleted'), null);
  assert.equal(resolve('into-unknown'), undefined);
  assert.equal(resolve('loop-a'), undefined);
});

// ---------------------------------------------------------------------------
// Interrupted runs, sign-out timing, imports
// ---------------------------------------------------------------------------

test('a sync that dies right after re-creating a deleted collection is cleaned up by the next one', async () => {
  const { a, collectionId } = await seeded(3);
  const original = dbService.get;
  let reads = 0;
  dbService.get = async (name, id) => {
    if (name !== 'settings' || id !== 'pendingDeletes') return original(name, id);
    reads += 1;
    if (reads === 2) throw new Error('worker killed');
    const out = await original(name, id);
    if (reads === 1) await dataService.deleteCollection(collectionId);
    return out;
  };
  assert.equal((await sync(a)).ok, false);
  dbService.get = original;

  assert.equal((await sync(a)).ok, true);
  assert.equal(a.collection(collectionId), undefined);
  assert.equal(cloud.rows('collections').length, 0);
  assert.deepEqual(pendingDeletes(a).collections, []);
});

test('cancelling a sync also drops the follow-up run that was queued behind it', async () => {
  const { a } = await seeded(1);
  let workspaceReads = 0;
  cloud.hook = ({ table, op }) => {
    if (table === 'workspaces' && op === 'select' && ++workspaceReads === 1) {
      requestSync(); // sign-out waits on the running sync...
      cancelSync(); // ...gives up and cancels it
    }
  };
  const result = await sync(a);
  cloud.hook = null;
  assert.equal(result.ok, false);
  // One run only (a run reads the workspace list twice: a page, then the
  // empty page that ends it).
  assert.equal(workspaceReads, 2);
});

test('a delete sent after the session ended is not recorded as done', async () => {
  const { a, collectionId } = await seeded(3);
  await on(a, () => dataService.deleteCollection(collectionId));

  // Signed out, the server deletes nothing and reports no error.
  const real = cloud.tables;
  const signedOutView = Object.fromEntries(Object.keys(real).map((name) => [name, []]));
  cloud.hook = ({ table, op }) => {
    // The session ends as the delete starts (its first request is the marker).
    if (table === 'deleted_items' && op === 'upsert') {
      userId = null;
      cloud.tables = signedOutView;
    }
  };
  const result = await sync(a);
  cloud.hook = null;
  cloud.tables = real;
  userId = '00000000-0000-4000-8000-000000000001';

  assert.equal(result.ok, false);
  assert.deepEqual(pendingDeletes(a).collections, [collectionId]);
  assert.equal((await sync(a)).ok, true);
  assert.equal(cloud.rows('collections').length, 0);
  assert.equal(a.collection(collectionId), undefined);
});

test('importing your own backup before the first sync does not duplicate collections', async () => {
  const { a, collectionId } = await seeded(2);
  const exported = JSON.parse(JSON.stringify(await on(a, () => dataService.exportData())));

  const b = new Device('B');
  await on(b, () => dataService.importData(structuredClone(exported)));
  assert.equal((await sync(b)).ok, true);

  assert.deepEqual(b.collections().map((c) => c.id), [collectionId]);
  assert.equal(b.collection(collectionId).tabs.length, 2);
  assert.equal(cloud.rows('collections').length, 1);
  assert.equal(cloud.tabsOf(collectionId).length, 2);
});

test('importing the same file from another account twice does not duplicate collections', async () => {
  const { a } = await seeded(2);
  const exported = JSON.parse(JSON.stringify(await on(a, () => dataService.exportData())));

  userId = '00000000-0000-4000-8000-000000000002';
  const b = new Device('B');
  await on(b, () => dataService.importData(structuredClone(exported)));
  assert.equal((await sync(b)).ok, true);
  await on(b, () => dataService.importData(structuredClone(exported)));
  assert.equal((await sync(b)).ok, true);

  assert.equal(b.collections().length, 1);
  assert.equal(b.collections()[0].tabs.length, 2);
  assert.equal(cloud.rows('collections').filter((c) => c.user_id === userId).length, 1);
});

const quickSaves = (target) => target.collections().filter((c) => c.name === QUICK_SAVES_NAME);
const quickSave = (target, url) => on(target, () => savePage(dataService, { url, title: url }, null, userId));

test('two devices that each make their first quick save share one "Quick saves"', async () => {
  const { a } = await seeded(1);
  const b = new Device('B');
  assert.equal((await sync(b)).ok, true);

  // Neither has synced since, so neither knows about the other's save.
  await quickSave(a, 'https://a.example/');
  await quickSave(b, 'https://b.example/');
  assert.equal((await sync(a)).ok, true);
  assert.equal((await sync(b)).ok, true);
  assert.equal((await sync(a)).ok, true);

  for (const target of [a, b]) {
    assert.equal(quickSaves(target).length, 1, `one "Quick saves" on ${target.name}`);
    assert.deepEqual(urls(quickSaves(target)[0].tabs).sort(), ['https://a.example/', 'https://b.example/']);
  }
  const id = await quickSavesId(userId);
  assert.equal(quickSaves(a)[0].id, id);
  assert.equal(cloud.rows('collections').filter((c) => c.name === QUICK_SAVES_NAME).length, 1);
  assert.equal(cloud.tabsOf(id).length, 2);
});

test('a quick save after "Quick saves" was deleted starts a new one without the old tabs', async () => {
  const { a } = await seeded(1);
  await quickSave(a, 'https://old.example/');
  assert.equal((await sync(a)).ok, true);
  const b = new Device('B');
  assert.equal((await sync(b)).ok, true);
  const id = await quickSavesId(userId);

  // Deleted and synced, then used again: the id is free to be reused.
  await on(a, () => dataService.deleteCollection(id));
  assert.equal((await sync(a)).ok, true);
  await quickSave(a, 'https://new.example/');
  assert.equal(quickSaves(a)[0].id, id);
  assert.equal((await sync(a)).ok, true);
  assert.equal((await sync(b)).ok, true);
  for (const target of [a, b]) {
    assert.equal(quickSaves(target).length, 1);
    assert.deepEqual(urls(quickSaves(target)[0].tabs), ['https://new.example/']);
  }

  // Deleted and used again before the delete reached the cloud: the old
  // cloud copy must not be merged back in.
  await on(a, () => dataService.deleteCollection(id));
  await quickSave(a, 'https://newest.example/');
  assert.equal((await sync(a)).ok, true);
  assert.equal((await sync(b)).ok, true);
  for (const target of [a, b]) {
    assert.equal(quickSaves(target).length, 1);
    assert.deepEqual(urls(quickSaves(target)[0].tabs), ['https://newest.example/']);
  }
  assert.equal(cloud.rows('collections').filter((c) => c.name === QUICK_SAVES_NAME).length, 1);
});

test('a "Quick saves" made and deleted offline does not delete the one another device made', async () => {
  const { a } = await seeded(1);
  const b = new Device('B');
  assert.equal((await sync(b)).ok, true);
  const id = await quickSavesId(userId);

  // B makes its first quick save and deletes the collection again, all
  // before it syncs. Nothing of that ever reached the cloud.
  await quickSave(b, 'https://b.example/');
  await on(b, () => dataService.deleteCollection(id));
  assert.deepEqual(pendingDeletes(b).collections, []);

  // Meanwhile A makes its own, under the same id, and syncs.
  await quickSave(a, 'https://a1.example/');
  await quickSave(a, 'https://a2.example/');
  assert.equal((await sync(a)).ok, true);

  assert.equal((await sync(b)).ok, true);
  assert.equal((await sync(a)).ok, true);
  assert.equal(cloud.tabsOf(id).length, 2);
  for (const target of [a, b]) {
    assert.deepEqual(urls(quickSaves(target)[0].tabs), ['https://a1.example/', 'https://a2.example/']);
  }

  // Once it has been synced it is an ordinary shared collection: deleting
  // it on B deletes it everywhere.
  await on(b, () => dataService.deleteCollection(id));
  assert.deepEqual(pendingDeletes(b).collections, [id]);
  assert.equal((await sync(b)).ok, true);
  assert.equal((await sync(a)).ok, true);
  assert.equal(quickSaves(a).length, 0);
  assert.equal(cloud.rows('collections').filter((c) => c.id === id).length, 0);
});

test('a collection deleted before its first upload leaves nothing behind, one deleted after does', async () => {
  const { a, spaceId } = await seeded(1);
  const fresh = await on(a, () => dataService.createCollection('Scratch', spaceId, [mkTab('https://s.example/')]));
  await on(a, () => dataService.deleteCollection(fresh.id));
  assert.deepEqual(pendingDeletes(a).collections, []);
  assert.equal((await sync(a)).ok, true);
  assert.equal(cloud.rows('collections').some((c) => c.id === fresh.id), false);

  // An upload that got as far as the collection row and then failed still
  // counts as "the cloud may have it".
  const half = await on(a, () => dataService.createCollection('Half', spaceId, [mkTab('https://h.example/')]));
  cloud.hook = ({ table, op }) => {
    if (table === 'tabs' && op === 'upsert') throw new Error('network down');
  };
  await sync(a);
  cloud.hook = null;
  assert.equal(cloud.rows('collections').some((c) => c.id === half.id), true);
  await on(a, () => dataService.deleteCollection(half.id));
  assert.deepEqual(pendingDeletes(a).collections, [half.id]);
  assert.equal((await sync(a)).ok, true);
  assert.equal(cloud.rows('collections').some((c) => c.id === half.id), false);
});

test('a first upload under an id another account holds gets an id of its own', async () => {
  const { a } = await seeded(1);
  const id = await quickSavesId(userId);
  // Somebody else's row sits on the id this account derives for "Quick saves".
  cloud.rows('collections').push({
    id, user_id: '00000000-0000-4000-8000-000000000009', workspace_id: 'w', name: 'Taken', created_at: '', updated_at: '',
  });

  await quickSave(a, 'https://a.example/');
  assert.equal((await sync(a)).ok, true);

  assert.equal(quickSaves(a).length, 1);
  assert.notEqual(quickSaves(a)[0].id, id);
  assert.equal(cloud.tabsOf(quickSaves(a)[0].id).length, 1);
  assert.equal(cloud.rows('collections').find((c) => c.id === id).name, 'Taken');
});

// --- Live updates -----------------------------------------------------------

const liveClock = (t) => t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
const channelFor = (table) => cloud.channels.find((c) => c.name.endsWith(`:${table}`));
const changeBindings = (channel) => channel.bindings.filter((b) => b.type === 'postgres_changes');

test('live updates: a burst of changes from another device asks for one sync', (t) => {
  liveClock(t);
  let calls = 0;
  const stop = startRealtime({ userId, onChange: () => { calls += 1; } });

  assert.deepEqual(
    cloud.channels.map((c) => changeBindings(c)[0].filter.table).sort(),
    ['collections', 'deleted_items', 'tabs', 'user_settings', 'workspaces']
  );
  for (const channel of cloud.channels) {
    // Only this user's rows, and no DELETE events (those go to everyone).
    assert.deepEqual(changeBindings(channel).map((b) => b.filter.event).sort(), ['INSERT', 'UPDATE']);
    assert.ok(changeBindings(channel).every((b) => b.filter.filter === `user_id=eq.${userId}`));
  }

  // Connecting asks for one sync, to catch what happened before.
  cloud.channels.forEach((channel) => channel.status('SUBSCRIBED'));
  t.mock.timers.tick(1000);
  assert.equal(calls, 1);

  // The sync waits for the burst to end: one second after the last change.
  for (let i = 0; i < 3; i += 1) {
    channelFor('tabs').emit('INSERT');
    t.mock.timers.tick(600);
  }
  channelFor('collections').emit('UPDATE');
  t.mock.timers.tick(999);
  assert.equal(calls, 1);
  t.mock.timers.tick(1);
  assert.equal(calls, 2);

  // A burst that never pauses still gets a sync after five seconds.
  for (let i = 0; i < 12; i += 1) {
    channelFor('tabs').emit('INSERT');
    t.mock.timers.tick(500);
  }
  assert.equal(calls, 3);
  t.mock.timers.tick(1000);
  assert.equal(calls, 4);

  // Stopped: channels are closed and a change already on its way is ignored.
  channelFor('tabs').emit('INSERT');
  stopRealtime(stop);
  t.mock.timers.tick(10000);
  assert.equal(calls, 4);
  assert.equal(cloud.channels.length, 0);
});

test('live updates: a connection that fails or drops is left to reconnect, then catches up', (t) => {
  liveClock(t);
  const warn = t.mock.method(console, 'warn', () => {});
  let calls = 0;
  const stop = startRealtime({ userId, onChange: () => { calls += 1; } });

  // The very first attempt fails for every table (offline, laptop waking).
  for (let attempt = 0; attempt < 5; attempt += 1) {
    cloud.channels.forEach((channel) => channel.status('CHANNEL_ERROR'));
    cloud.channels.forEach((channel) => channel.status('TIMED_OUT'));
  }
  assert.equal(cloud.channels.length, 5);
  assert.equal(warn.mock.callCount(), 0);

  cloud.channels.forEach((channel) => channel.status('SUBSCRIBED'));
  t.mock.timers.tick(1000);
  assert.equal(calls, 1);

  // Dropped later and back again: one more catch-up sync.
  cloud.channels.forEach((channel) => channel.status('CHANNEL_ERROR'));
  t.mock.timers.tick(30000);
  assert.equal(calls, 1);
  cloud.channels.forEach((channel) => channel.status('SUBSCRIBED'));
  t.mock.timers.tick(1000);
  assert.equal(calls, 2);
  assert.equal(cloud.channels.length, 5);
  stopRealtime(stop);
});

test('live updates: a table the server keeps refusing is given up on, the others keep working', (t) => {
  liveClock(t);
  const warn = t.mock.method(console, 'warn', () => {});
  let calls = 0;
  const stop = startRealtime({ userId, onChange: () => { calls += 1; } });

  const refused = channelFor('deleted_items');
  const refusal = new Error('Unable to subscribe to changes with given parameters');
  refused.status('CHANNEL_ERROR', refusal);
  refused.status('CHANNEL_ERROR', refusal);
  assert.equal(refused.removed, false);
  refused.status('CHANNEL_ERROR', refusal);
  assert.equal(refused.removed, true);
  assert.equal(cloud.channels.length, 4);
  assert.equal(warn.mock.callCount(), 1);

  // A server that accepts and then reports the problem is logged once.
  const quiet = channelFor('user_settings');
  quiet.status('SUBSCRIBED');
  quiet.system({ status: 'error', message: 'Unable to subscribe to changes with given parameters' });
  quiet.system({ status: 'error', message: 'again' });
  quiet.system({ status: 'ok', message: 'Subscribed to PostgreSQL' });
  assert.equal(warn.mock.callCount(), 2);
  assert.equal(quiet.removed, false);

  t.mock.timers.tick(1000);
  channelFor('collections').emit('UPDATE');
  t.mock.timers.tick(1000);
  assert.equal(calls, 2);
  stopRealtime(stop);
});

test('live updates do not start without a signed-in user', () => {
  const stop = startRealtime({ userId: null, onChange: () => assert.fail('no sync expected') });
  assert.equal(cloud.channels.length, 0);
  stopRealtime(stop);
});

test('the retry gate closes for longer after each failure and reopens on success', () => {
  let clock = 0;
  const gate = createRetryGate({ baseMs: 5000, maxMs: 60000, now: () => clock });
  assert.equal(gate.isOpen(), true);

  const closedFor = [];
  for (let i = 0; i < 6; i += 1) {
    gate.record(false);
    const from = clock;
    while (!gate.isOpen()) clock += 1000;
    closedFor.push(clock - from);
  }
  assert.deepEqual(closedFor, [5000, 10000, 20000, 40000, 60000, 60000]);

  gate.record(false);
  gate.record(true);
  assert.equal(gate.isOpen(), true);
  gate.record(false);
  clock += 4999;
  assert.equal(gate.isOpen(), false);
  clock += 1;
  assert.equal(gate.isOpen(), true);
});

// --- Findings of the December 2026 review -----------------------------------

const DAY = 24 * 60 * 60 * 1000;

test('importing a backup of a collection whose delete is still waiting keeps it', async () => {
  const { a, collectionId } = await seeded(3);
  const b = new Device('B');
  await sync(b);
  const backup = await on(a, () => dataService.exportData());

  await on(a, async () => {
    await dataService.deleteCollection(collectionId);
    await dataService.importData(backup);
  });
  for (let i = 0; i < 2; i++) assert.equal((await sync(a)).ok, true);
  assert.equal((await sync(b)).ok, true);

  assert.equal(a.collection(collectionId).tabs.length, 3);
  assert.equal(b.collection(collectionId).tabs.length, 3);
  assert.equal(cloud.tabsOf(collectionId).length, 3);
});

test('deleting a workspace with a never-uploaded "Quick saves" spares the one another device made', async () => {
  const { a } = await seeded(1);
  // Somewhere for a collection this device never saw to be moved to.
  await on(a, () => dataService.createSpace('Other'));
  await sync(a);
  const b = new Device('B');
  await sync(b);

  const page = (n) => ({ url: `https://example.com/quick/${n}`, title: `Quick ${n}` });
  const id = await quickSavesId(userId);
  await on(b, async () => {
    await savePage(dataService, page(1), null, userId);
    await dataService.deleteSpace(b.collection(id).spaceId);
  });
  await on(a, () => savePage(dataService, page(2), null, userId));
  await sync(a);

  for (const target of [b, a, b]) await sync(target);
  assert.deepEqual(urls(cloud.tabsOf(id)), [page(2).url]);
  assert.deepEqual(urls(a.collection(id).tabs), [page(2).url]);
});

test('a failed read of the deleted markers stops the sync instead of undoing a delete', async () => {
  const { a, collectionId } = await seeded(2);
  const b = new Device('B');
  await sync(b);

  await on(a, () => dataService.deleteCollection(collectionId));
  cloud.hook = async ({ table, op }) => {
    if (table === 'deleted_items' && op === 'select') throw new Error('network down');
  };
  assert.equal((await sync(a)).ok, false);
  assert.equal(cloud.rows('collections').length, 1, 'nothing was deleted without a marker');

  cloud.hook = null;
  assert.equal((await sync(a)).ok, true);
  assert.equal((await sync(b)).ok, true);
  assert.equal(b.collection(collectionId), undefined);
});

test('a restored collection survives a failed read of the deleted markers', async () => {
  const { a, collectionId } = await seeded(2);
  const snapshot = a.collection(collectionId);
  await on(a, () => dataService.deleteCollection(collectionId));
  await sync(a);
  await on(a, () => dataService.restoreCollection(snapshot));

  cloud.hook = async ({ table, op }) => {
    if (table === 'deleted_items' && op === 'select') throw new Error('network down');
  };
  await sync(a);
  cloud.hook = null;
  for (let i = 0; i < 2; i++) assert.equal((await sync(a)).ok, true);

  assert.equal(a.collection(collectionId).tabs.length, 2);
  assert.equal(cloud.rows('deleted_items').length, 0);
});

test('losing the session during a first upload does not give the collection a new id', async () => {
  const { a } = await seeded(1);
  const id = await quickSavesId(userId);
  const signedInAs = userId;
  await on(a, () => savePage(dataService, { url: 'https://example.com/q', title: 'Q' }, null, userId));

  cloud.hook = async ({ table, op }) => {
    if (table === 'collections' && op === 'upsert') userId = null;
  };
  assert.equal((await sync(a)).ok, false);
  assert.ok(a.collection(id), 'still stored under its own id');
  assert.equal(a.collection(id).neverUploaded, true);

  cloud.hook = null;
  userId = signedInAs;
  assert.equal((await sync(a)).ok, true);
  assert.equal(a.collections().length, 2);
  assert.deepEqual(urls(cloud.tabsOf(id)), ['https://example.com/q']);
});

for (const [how, hook] of [
  ['is refused', 'refused'],
  ['never reaches the server', 'dropped'],
]) {
  test(`a "Quick saves" deleted after its first upload ${how} spares the one another device made`, async () => {
    const { a } = await seeded(1);
    const b = new Device('B');
    await sync(b);
    const id = await quickSavesId(userId);
    await on(b, () => savePage(dataService, { url: 'https://example.com/b', title: 'B' }, null, userId));

    if (hook === 'dropped') {
      cloud.hook = async ({ table, op }) => {
        if (table === 'collections' && op === 'upsert') throw new Error('network down');
      };
      await sync(b);
      cloud.hook = null;
    } else {
      // The workspace it belongs to vanishes just before the upload.
      const workspaces = cloud.tables.workspaces;
      cloud.hook = async ({ table, op }) => {
        if (table === 'collections' && op === 'upsert') cloud.tables.workspaces = [];
      };
      await sync(b);
      cloud.hook = null;
      cloud.tables.workspaces = workspaces;
    }

    await on(a, () => savePage(dataService, { url: 'https://example.com/a', title: 'A' }, null, userId));
    await sync(a);
    await on(b, () => dataService.deleteCollection(id));
    for (const target of [b, a]) assert.equal((await sync(target)).ok, true);

    assert.deepEqual(urls(cloud.tabsOf(id)), ['https://example.com/a']);
    assert.deepEqual(urls(a.collection(id).tabs), ['https://example.com/a']);
  });
}

test('a collection deleted after an upload whose answer was lost is deleted in the cloud too', async () => {
  const { a, spaceId } = await seeded(1);
  const made = await on(a, () => dataService.createCollection('New', spaceId, [mkTab('https://example.com/n')]));
  cloud.replyHook = async ({ table, op }) => {
    if (table === 'collections' && op === 'upsert') throw new Error('connection reset');
  };
  await sync(a);
  cloud.replyHook = null;
  assert.ok(cloud.rows('collections').some((c) => c.id === made.id), 'the server had stored it');

  await on(a, () => dataService.deleteCollection(made.id));
  for (let i = 0; i < 2; i++) assert.equal((await sync(a)).ok, true);
  assert.equal(cloud.rows('collections').some((c) => c.id === made.id), false);
  assert.equal(a.collection(made.id), undefined);
});

test('undoing a delete with a copy from before the upload does not forget the upload', async () => {
  const { a, spaceId } = await seeded(1);
  const made = await on(a, () => dataService.createCollection('New', spaceId, [mkTab('https://example.com/n')]));
  assert.equal(made.neverUploaded, true);
  await sync(a);

  await on(a, async () => {
    await dataService.deleteCollection(made.id);
    await dataService.restoreCollection(made);
    await dataService.deleteCollection(made.id);
  });
  assert.equal((await sync(a)).ok, true);
  assert.equal(a.collection(made.id), undefined);
  assert.equal(cloud.rows('collections').some((c) => c.id === made.id), false);
});

test('a collection given a new id is never in neither place, and pages are told', async () => {
  const { a, spaceId } = await seeded(1);
  const made = await on(a, () => dataService.createCollection('Mine', spaceId, [mkTab('https://example.com/m')]));
  cloud.rows('workspaces').push({ id: 'other-ws', user_id: 'someone-else', name: 'X' });
  cloud.rows('collections').push({ id: made.id, user_id: 'someone-else', workspace_id: 'other-ws', name: 'Theirs' });

  const replace = dbService.replace;
  dbService.replace = async () => { throw new Error('storage full'); };
  await sync(a);
  dbService.replace = replace;
  assert.ok(a.collection(made.id), 'a failed write leaves the original');

  const result = await sync(a);
  assert.ok(result.changed > 0);
  assert.equal(a.collection(made.id), undefined);
  const renamed = a.collections().find((c) => c.name === 'Mine');
  assert.deepEqual(urls(cloud.tabsOf(renamed.id)), ['https://example.com/m']);
});

test('a delete that stopped after writing its marker is finished before the marker goes', async () => {
  const { a, collectionId } = await seeded(3);
  cloud.rows('deleted_items').push({
    user_id: userId,
    item_id: collectionId,
    item_type: 'collection',
    deleted_at: new Date(Date.now() - 100 * DAY).toISOString(),
  });
  for (let i = 0; i < 2; i++) assert.equal((await sync(a)).ok, true);
  const b = new Device('B');
  await sync(b);
  assert.equal(b.collections().length, 0);
  assert.equal(cloud.rows('tabs').length, 0);
});

test('a file with a mistake in it is refused before anything is stored', async () => {
  const a = new Device('A');
  const file = { spaces: [{ id: '1', name: 'Good' }, { id: '2' }], collections: [] };
  await on(a, () => assert.rejects(dataService.importData(file), ImportFormatError));
  await on(a, () => assert.rejects(dataService.importData({ hello: 1 }), ImportFormatError));
  assert.equal(a.spaces().length, 0);
});

test('importing collections whose ids the cloud cannot store works, also twice', async () => {
  cloud.strictIds = true;
  const a = new Device('A');
  const file = {
    spaces: [{ id: 'space-1', name: 'Old' }],
    collections: [{ id: 'collection-17', name: 'Links', spaceId: 'space-1', tabs: [{ url: 'https://example.com/1', title: '1' }] }],
  };
  await on(a, () => dataService.importData(file));
  assert.equal((await sync(a)).ok, true);
  await on(a, () => dataService.importData(file));
  assert.equal((await sync(a)).ok, true);
  assert.equal(a.collections().length, 1);
  assert.equal(cloud.rows('collections').length, 1);
  assert.equal(cloud.rows('tabs').length, 1);
});

test('a collection already stored under an id the cloud refuses gets a usable one', async () => {
  const { a, spaceId } = await seeded(1);
  cloud.strictIds = true;
  a.putRaw('collections', {
    id: 'collection-17', name: 'Links', spaceId, tabs: [mkTab('https://example.com/x')],
    syncDirty: true, syncRev: 1, syncBase: [], createdAt: Date.now(), updatedAt: Date.now(),
  });
  assert.equal((await sync(a)).ok, true);
  assert.equal(a.collection('collection-17'), undefined);
  assert.equal(cloud.rows('collections').length, 2);
});

test('icons in an imported file are only kept when they come from the tab\'s own site', async () => {
  const a = new Device('A');
  const tab = (url, favicon) => ({ url, title: url, favicon });
  await on(a, () => dataService.importData({
    spaces: [{ id: 's', name: 'S' }],
    collections: [{
      id: 'c', name: 'C', spaceId: 's',
      tabs: [
        tab('https://docs.example.com/', 'https://static.example.com/i.png'),
        tab('https://example.com/', 'https://tracker.test/p.gif'),
        tab('https://example.com/2', 'data:image/png;base64,AA'),
        tab('javascript:alert(1)', ''),
      ],
    }],
  }));
  assert.deepEqual(a.collections()[0].tabs.map((t) => t.favicon), [
    'https://static.example.com/i.png', '', 'data:image/png;base64,AA',
  ]);
});

test('without markers, a delete caught halfway does not empty the other device\'s copy', async () => {
  cloud.deletedItems = false;
  const { collectionId } = await seeded(3);
  const b = new Device('B');
  await sync(b);

  cloud.tables.tabs = []; // the collection row is next
  await sync(b);
  assert.equal(b.collection(collectionId).tabs.length, 3);
  cloud.tables.collections = [];
  await sync(b);
  assert.equal(b.collection(collectionId).tabs.length, 3);
});

test('removing every tab of a collection still reaches the other device', async () => {
  const { a, collectionId } = await seeded(2);
  const b = new Device('B');
  await sync(b);
  await new Promise((resolve) => setTimeout(resolve, 5));
  await on(a, () => dataService.updateCollection(collectionId, { tabs: [] }));
  await sync(a);
  await sync(b);
  assert.equal(b.collection(collectionId).tabs.length, 0);
});

test('a change uploaded just after another device deleted the collection is kept', async () => {
  const { a, collectionId } = await seeded(2);
  const b = new Device('B');
  await sync(b);
  await on(b, () => dataService.updateCollection(collectionId, { name: 'Renamed' }));

  // B has read the cloud; before it uploads, A's delete goes through.
  cloud.hook = async ({ table, op }) => {
    if (table !== 'collections' || op !== 'upsert') return;
    cloud.hook = null;
    cloud.tables.tabs = [];
    cloud.tables.collections = [];
    cloud.rows('deleted_items').push({
      user_id: userId, item_id: collectionId, item_type: 'collection', deleted_at: new Date().toISOString(),
    });
  };
  for (let i = 0; i < 2; i++) assert.equal((await sync(b)).ok, true);
  assert.equal(b.collection(collectionId).name, 'Renamed');
  assert.equal(cloud.tabsOf(collectionId).length, 2);
  void a;
});

test('the profile keeps its original creation date', async () => {
  const { a } = await seeded(1);
  cloud.rows('profiles')[0].created_at = '2025-01-01T00:00:00.000Z';
  await sync(a);
  assert.equal(cloud.rows('profiles')[0].created_at, '2025-01-01T00:00:00.000Z');
});

test('local data may only be cleared when all of it is in the cloud', async () => {
  const { a, collectionId } = await seeded(2);
  assert.equal(await on(a, isLocalDataBackedUp), true);

  await on(a, () => dataService.updateCollection(collectionId, { name: 'Changed' }));
  assert.equal(await on(a, isLocalDataBackedUp), false, 'a change is waiting');
  await sync(a);
  cloud.rows('tabs').pop();
  assert.equal(await on(a, isLocalDataBackedUp), false, 'a tab is missing from the cloud');
});

test('signing back in after the local copy was cleared brings back the same order', async () => {
  const { a, spaceId, collectionId } = await seeded(1);
  const second = await on(a, () => dataService.createCollection('Second', spaceId, []));
  await on(a, () => dataService.setCollectionOrder([second.id, collectionId]));
  await sync(a);

  await on(a, clearLocalData);
  assert.equal(a.collections().length, 0);
  assert.equal((await sync(a)).ok, true);
  assert.equal(a.collection(second.id).position, 0);
  assert.equal(a.collection(collectionId).position, 1);
});

test('a sync without an answer from the server does not claim the user is signed out', async () => {
  const a = new Device('A');
  userId = null;
  assert.equal((await sync(a)).reason, 'Not signed in');

  cloud.storedSession = { user: { id: 'someone' } };
  assert.equal((await sync(a)).reason, 'The server could not be reached');
});
