// Sync between the local IndexedDB store and Supabase.
//
// Rules this module is built around (each one closes a way tabs used to be
// lost):
//
//  1. One sync at a time. Requests that arrive while a sync is running are
//     folded into a single follow-up run.
//  2. Pull first, then push. Remote changes are merged into local data
//     before anything is uploaded, so a device with stale data cannot
//     overwrite newer cloud data.
//  3. A failed or partial read never counts as "the cloud is empty". Every
//     read is checked and paged; if any of them fails, the sync stops before
//     local data is touched.
//  4. Local edits win until they are uploaded. Records changed on this
//     device carry `syncDirty`; a pull merges into them (see sync-merge.js)
//     instead of replacing them, and every local write goes through one
//     IndexedDB transaction so an edit made mid-sync cannot be overwritten.
//  5. Only changed collections are uploaded, and an upload never empties a
//     collection first: tabs are upserted, then only the tabs this device
//     knows were removed are deleted. An interrupted upload leaves extra
//     rows at worst, never missing ones.
//  6. Nothing is deleted locally because it is missing from the cloud. A
//     collection deleted on another device is removed here only when the
//     cloud holds an explicit marker for it (table `deleted_items`, see
//     supabase/migrations), and never while it has changes that are not
//     uploaded yet: those win and bring the collection back. Without that
//     table, a delete stays on the device that made it.
//  7. A sync that is cancelled, or whose user signs out part-way, stops
//     before it writes anything based on what it read.
import { getSupabase, getCurrentUser } from './supabaseClient.js';
import dbService from './db.js';
import { generateUuid } from '../utils/uuid.js';
import {
  mergeTabs,
  reconcileLegacyTabs,
  normalizeTabIds,
  sameTabOrder,
  sameTabContent,
  tabIds,
} from './sync-merge.js';
import {
  getPendingDeletes,
  clearCollectionDelete,
  clearWorkspaceDelete,
  clearAllPendingDeletes,
  resolveDeleteTarget,
} from './pending-deletes.js';

const PAGE_SIZE = 1000;
const TAB_UPSERT_CHUNK = 200;
const ID_FILTER_CHUNK = 100;
const DELETED_MARKER_DAYS = 90;
const DEFAULT_COLOR = '#914CE6';
const DEFAULT_ICON = 'briefcase';

function nowIso() { return new Date().toISOString(); }

function toIso(ms) {
  const date = new Date(ms || Date.now());
  return Number.isNaN(date.getTime()) ? nowIso() : date.toISOString();
}

function toMs(iso) {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(ms) ? Date.now() : ms;
}

function chunk(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

function check(error, what) {
  if (!error) return;
  const failure = new Error(`${what}: ${error.message || error}`);
  failure.code = error.code;
  throw failure;
}

// Thrown when a sync must stop where it is (see cancelSync). The per-item
// error handling below lets it through instead of recording it and moving on.
class SyncCancelled extends Error {}
const rethrowIfCancelled = (error) => {
  if (error instanceof SyncCancelled) throw error;
};

// Postgres error codes, as PostgREST reports them.
const FOREIGN_KEY_VIOLATION = '23503';
const PERMISSION_DENIED = '42501'; // includes row-level security refusals
const INVALID_VALUE = '22P02'; // e.g. an id that is not a UUID
// Answers that mean a table is not there for us, now or in a minute.
const TABLE_UNAVAILABLE = new Set(['PGRST205', '42P01', PERMISSION_DENIED]);

// A record exactly as a pull wrote it: no local edit has touched it since.
const untouchedByUser = (record) => Boolean(record) && !record.syncDirty && !record.syncRev;

/**
 * Read every row of a query. Supabase caps a response (1,000 rows by
 * default), so a single select silently returns a truncated list. Pages by
 * primary key, which stays correct while rows are being added or removed,
 * and stops only on an empty page so a lower server cap cannot cut it short.
 * `build` must return a fresh query that selects the `key` column, which
 * has to be unique within the rows the query matches.
 */
async function fetchAll(build, what, key = 'id') {
  const rows = [];
  let last = null;
  for (;;) {
    let query = build();
    if (last !== null) query = query.gt(key, last);
    const { data, error } = await query.order(key, { ascending: true }).limit(PAGE_SIZE);
    check(error, what);
    if (!data || data.length === 0) break;
    rows.push(...data);
    last = data[data.length - 1][key];
  }
  return rows;
}

async function ensureProfile(supabase, user) {
  if (!user) return;
  const { data, error } = await supabase
    .from('profiles')
    .select('user_id,email')
    .eq('user_id', user.id)
    .limit(1);
  check(error, 'loading the profile failed');
  const existing = data && data[0];
  if (existing && existing.email === user.email) return;
  const { error: writeError } = existing
    ? await supabase.from('profiles').update({ email: user.email }).eq('user_id', user.id)
    : await supabase.from('profiles').upsert({ user_id: user.id, email: user.email, created_at: nowIso() });
  check(writeError, 'saving the profile failed');
}

export async function ensureProfileForCurrentUser() {
  const supabase = getSupabase();
  if (!supabase) return { ok: false, reason: 'Supabase not configured' };
  const user = await getCurrentUser();
  if (!user) return { ok: false, reason: 'Not signed in' };
  await ensureProfile(supabase, user);
  return { ok: true };
}

/**
 * Local data belongs to whoever last synced on this browser profile. When a
 * different account signs in, start from an empty local store instead of
 * mixing two accounts' collections (which also made every upload fail on
 * the other account's row ids).
 */
export async function ensureLocalDataOwner(userId) {
  const { localDataOwner } = await chrome.storage.local.get(['localDataOwner']);
  if (localDataOwner === userId) return;
  if (localDataOwner) {
    await dbService.clear('collections');
    await dbService.clear('spaces');
    await clearAllPendingDeletes();
    await chrome.storage.local.remove(['tabHistory', 'tabHistorySyncedAt', 'userPreferencesDirty']);
  }
  await chrome.storage.local.set({ localDataOwner: userId });
}

async function hasUnsyncedChanges() {
  const pending = await getPendingDeletes();
  if (pending.collections.length > 0 || pending.workspaces.length > 0) return true;
  const { userPreferencesDirty } = await chrome.storage.local.get(['userPreferencesDirty']);
  if (userPreferencesDirty) return true;
  const records = [...(await dbService.getSpaces()), ...(await dbService.getCollections())];
  return records.some((record) => record.syncDirty);
}

/**
 * Whether everything stored here is in the cloud too: nothing waiting to be
 * uploaded or deleted, and every collection and tab found there. Only then
 * may the local copy be dropped. Needs a session; any doubt means "no".
 */
export async function isLocalDataBackedUp() {
  const supabase = getSupabase();
  const user = supabase && (await getCurrentUser());
  if (!user) return false;

  if (await hasUnsyncedChanges()) return false;
  const collections = await dbService.getCollections();

  const cloudCollections = await fetchAll(
    () => supabase.from('collections').select('id').eq('user_id', user.id),
    'Checking collections failed'
  );
  const cloudTabs = await fetchAll(
    () => supabase.from('tabs').select('id').eq('user_id', user.id),
    'Checking tabs failed'
  );
  const collectionIds = new Set(cloudCollections.map((row) => row.id));
  const cloudTabIds = new Set(cloudTabs.map((row) => row.id));
  return collections.every(
    (c) => collectionIds.has(c.id) && (c.tabs || []).every((t) => cloudTabIds.has(t.id))
  );
}

/**
 * Forget the signed-out user's data on this device. The order collections
 * were dragged into exists nowhere else, so it is set aside (ids only) for
 * when the same user signs in again. Resolves with false, and clears
 * nothing, when something was changed since the data was last uploaded.
 */
export async function clearLocalData() {
  if (await hasUnsyncedChanges()) return false;
  const { localDataOwner } = await chrome.storage.local.get(['localDataOwner']);
  const positions = {};
  for (const collection of await dbService.getCollections()) {
    if (typeof collection.position === 'number') positions[collection.id] = collection.position;
  }
  await dbService.clear('collections');
  await dbService.clear('spaces');
  await clearAllPendingDeletes();
  await chrome.storage.local.remove(['localDataOwner']);
  if (localDataOwner && Object.keys(positions).length > 0) {
    await chrome.storage.local.set({ savedOrder: { owner: localDataOwner, positions } });
  }
  return true;
}

function remoteTabToLocal(row) {
  return {
    id: row.id,
    url: row.url,
    title: row.title || row.url,
    favicon: row.favicon || '',
  };
}

// Remote rows only carry url/title/favicon. Keep whatever else the local
// copy of the same tab holds (addedAt, description, ...).
function withLocalExtras(remoteTabs, localTabs) {
  const localById = new Map((localTabs || []).map((t) => [t.id, t]));
  return remoteTabs.map((r) => {
    const local = localById.get(r.id);
    return local ? { ...local, ...r } : r;
  });
}

// ---------------------------------------------------------------------------
// Pull: merge the cloud into local data
// ---------------------------------------------------------------------------

let deletedMarkersWarned = false;

async function pullRemote(supabase, user, ctx) {
  // Read everything before changing anything. An error here aborts the sync
  // with local data untouched.
  const remoteWorkspaces = await fetchAll(
    () => supabase.from('workspaces').select('id,name,color,icon,updated_at').eq('user_id', user.id),
    'Loading workspaces failed'
  );
  const remoteCollections = await fetchAll(
    () => supabase.from('collections').select('id,name,note,workspace_id,created_at,updated_at').eq('user_id', user.id),
    'Loading collections failed'
  );
  const remoteTabRows = await fetchAll(
    () => supabase.from('tabs').select('id,collection_id,url,title,favicon,order_index').eq('user_id', user.id),
    'Loading tabs failed'
  );
  // Settings are not worth failing a sync over (older versions could leave
  // more than one row per user, which a single-row read rejects).
  let remoteSettings = null;
  {
    const { data, error } = await supabase
      .from('user_settings')
      .select('theme,color_theme,auto_save_enabled')
      .eq('user_id', user.id)
      .limit(1);
    if (error) console.warn('Loading settings failed:', error.message);
    else remoteSettings = (data && data[0]) || null;
  }

  // Markers for collections the user deleted on any device. The table is
  // optional: where it does not exist, deletes are simply not shared. Any
  // other failure stops the sync like every other read does; carrying on
  // without the markers would undo a delete, or delete what was restored.
  let deletedIds = null;
  try {
    const rows = await fetchAll(
      () => supabase.from('deleted_items').select('item_id,deleted_at').eq('user_id', user.id),
      'Loading deleted markers failed',
      'item_id'
    );
    deletedIds = new Set(rows.map((row) => row.item_id));
    const cutoff = Date.now() - DELETED_MARKER_DAYS * 24 * 60 * 60 * 1000;
    ctx.expiredMarkers = rows.filter((row) => toMs(row.deleted_at) < cutoff).map((row) => row.item_id);
  } catch (error) {
    if (!TABLE_UNAVAILABLE.has(error.code)) throw error;
    if (!deletedMarkersWarned) {
      deletedMarkersWarned = true;
      console.info('Deletes are not shared between devices (deleted_items unavailable):', error.message);
    }
  }
  ctx.deletedIds = deletedIds;

  // Signed out while reading? Without a session the server answers "no
  // rows" instead of an error, and that must not be merged as "everything
  // was removed".
  await ctx.confirmSession();

  const pending = await getPendingDeletes();
  let changed = 0;

  // --- Workspaces -> local spaces -----------------------------------------
  const localSpaces = await dbService.getSpaces();
  const spaceByRemoteId = new Map();
  const unlinkedByName = new Map();
  const anyByName = new Map();
  for (const space of localSpaces) {
    if (space.remoteId) spaceByRemoteId.set(space.remoteId, space);
    else if (!unlinkedByName.has(space.name)) unlinkedByName.set(space.name, space);
    if (!anyByName.has(space.name)) anyByName.set(space.name, space);
  }

  const localSpaceIdByWorkspace = new Map();
  const doomedWorkspaces = new Set();
  const localSpaceIds = new Set(localSpaces.map((s) => s.id));

  // Where a deleted workspace's collections go: a local space id, or null
  // when they were deleted with it.
  const applyWorkspaceDelete = (tombstone, workspaceId, deletes) => {
    const target = resolveDeleteTarget(tombstone, deletes, localSpaceIds);
    if (target === null) doomedWorkspaces.add(workspaceId);
    else if (target) localSpaceIdByWorkspace.set(workspaceId, target);
    else localSpaceIdByWorkspace.delete(workspaceId);
  };

  for (const ws of remoteWorkspaces) {
    // A workspace deleted here but not yet removed from the cloud must not
    // come back. Its collections follow the user's choice at delete time.
    const tombstone = pending.workspaces.find(
      (w) => (w.remoteId ? w.remoteId === ws.id : w.matchByName && w.name === ws.name)
    );
    if (tombstone && !spaceByRemoteId.has(ws.id) && !unlinkedByName.has(ws.name)) {
      applyWorkspaceDelete(tombstone, ws.id, pending);
      continue;
    }

    const color = ws.color || DEFAULT_COLOR;
    const icon = ws.icon || DEFAULT_ICON;

    let local = spaceByRemoteId.get(ws.id);
    if (!local && unlinkedByName.has(ws.name)) {
      // Same name, never linked: this is the same workspace (older versions
      // matched by name only).
      local = unlinkedByName.get(ws.name);
      unlinkedByName.delete(ws.name);
    }

    if (local) {
      await dbService.mutate('spaces', [local.id], ([current]) => {
        if (!current) return [];
        const next = { ...current, remoteId: ws.id };
        if (!current.syncDirty) {
          next.name = ws.name;
          next.color = color;
          next.icon = icon;
        }
        const same =
          current.remoteId === next.remoteId &&
          current.name === next.name &&
          current.color === next.color &&
          current.icon === next.icon;
        if (same) return [];
        changed += 1;
        return [next];
      });
      localSpaceIdByWorkspace.set(ws.id, local.id);
    } else if (anyByName.has(ws.name)) {
      // A second cloud workspace with a name that is already linked locally
      // (left behind by older versions). Show its collections in the
      // existing space rather than a confusing twin.
      localSpaceIdByWorkspace.set(ws.id, anyByName.get(ws.name).id);
    } else {
      const space = {
        id: ws.id,
        remoteId: ws.id,
        name: ws.name,
        color,
        icon,
        createdAt: Date.now(),
        updatedAt: toMs(ws.updated_at),
        syncDirty: false,
        syncRev: 0,
      };
      await dbService.mutate('spaces', [space.id], ([current]) => (current ? [] : [space]));
      anyByName.set(ws.name, space);
      localSpaceIds.add(space.id);
      localSpaceIdByWorkspace.set(ws.id, space.id);
      changed += 1;
    }
  }

  // --- Collections + tabs ---------------------------------------------------
  const tabsByCollection = new Map();
  for (const row of remoteTabRows) {
    const list = tabsByCollection.get(row.collection_id);
    if (list) list.push(row);
    else tabsByCollection.set(row.collection_id, [row]);
  }
  for (const list of tabsByCollection.values()) {
    list.sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0) || (a.id < b.id ? -1 : 1));
  }

  const deletedCollections = new Set(pending.collections);
  const fallbackSpaceId = (await dbService.getSpaces())[0]?.id;
  const remoteCollectionIds = new Set();
  const { savedOrder } = await chrome.storage.local.get(['savedOrder']);
  const savedPositions = savedOrder?.owner === user.id ? savedOrder.positions || {} : {};

  for (const rc of remoteCollections) {
    remoteCollectionIds.add(rc.id);
    if (deletedCollections.has(rc.id)) continue;
    // Marked as deleted but still listed: the delete is in progress on
    // another device, so its tabs may be half gone. Don't merge that in.
    // A copy here with unsaved changes is uploaded again by the push.
    if (deletedIds && deletedIds.has(rc.id)) continue;

    const remoteTabs = (tabsByCollection.get(rc.id) || []).map(remoteTabToLocal);
    const remoteIds = tabIds(remoteTabs);
    const mappedSpaceId = localSpaceIdByWorkspace.get(rc.workspace_id);
    const remoteUpdatedAt = toMs(rc.updated_at);

    const mergeRemote = (current) => {
      // Not on this device yet.
      if (!current) {
        if (doomedWorkspaces.has(rc.workspace_id)) return [];
        changed += 1;
        return [{
          id: rc.id,
          name: rc.name,
          note: rc.note || '',
          spaceId: mappedSpaceId || fallbackSpaceId,
          tabs: remoteTabs,
          createdAt: toMs(rc.created_at),
          updatedAt: remoteUpdatedAt,
          syncDirty: false,
          syncRev: 0,
          syncBase: remoteIds,
          ...(typeof savedPositions[rc.id] === 'number' ? { position: savedPositions[rc.id] } : {}),
        }];
      }

      // Saved by an older version: ids don't line up and we don't know what
      // was last synced. Keep everything either side has.
      if (!Array.isArray(current.syncBase)) {
        const localNewer = (current.updatedAt || 0) > remoteUpdatedAt;
        const tabs = reconcileLegacyTabs(current.tabs, remoteTabs);
        const next = {
          ...current,
          tabs,
          syncBase: remoteIds,
          syncRev: current.syncRev || 0,
          syncDirty: Boolean(current.syncDirty) || localNewer || !sameTabOrder(tabs, remoteTabs),
        };
        if (!localNewer && !current.syncDirty) {
          next.name = rc.name;
          next.note = rc.note || '';
          next.spaceId = mappedSpaceId || current.spaceId;
        }
        changed += 1;
        return [next];
      }

      // Unsynced local edits: merge, local wins on name/note/space.
      if (current.syncDirty) {
        const tabs = mergeTabs(current.tabs, remoteTabs, current.syncBase);
        const sameBase =
          current.syncBase.length === remoteIds.length &&
          current.syncBase.every((id, i) => id === remoteIds[i]);
        if (sameBase && sameTabOrder(tabs, current.tabs)) return [];
        if (!sameTabOrder(tabs, current.tabs)) changed += 1;
        return [{ ...current, tabs, syncBase: remoteIds }];
      }

      // Every tab is gone but the collection was not touched since the last
      // sync. Removing tabs always updates the collection, so this is a
      // delete caught halfway (or one that was interrupted), seen where
      // there are no deleted markers. Keep the copy here, and claim to know
      // nothing about the cloud's.
      if (remoteTabs.length === 0 && (current.tabs || []).length > 0 && remoteUpdatedAt === current.updatedAt) {
        return current.syncBase.length === 0 ? [] : [{ ...current, syncBase: [] }];
      }

      // In sync locally: take the cloud version.
      const next = {
        ...current,
        name: rc.name,
        note: rc.note || '',
        spaceId: mappedSpaceId || current.spaceId,
        tabs: withLocalExtras(remoteTabs, current.tabs),
        updatedAt: remoteUpdatedAt,
        syncBase: remoteIds,
      };
      const same =
        current.name === next.name &&
        (current.note || '') === next.note &&
        current.spaceId === next.spaceId &&
        sameTabContent(current.tabs, next.tabs);
      if (same) {
        const sameBase =
          current.syncBase.length === remoteIds.length &&
          current.syncBase.every((id, i) => id === remoteIds[i]);
        return sameBase ? [] : [{ ...current, syncBase: remoteIds }];
      }
      changed += 1;
      return [next];
    };

    await dbService.mutate('collections', [rc.id], ([stored]) => {
      if (!stored || !(stored.neverUploaded || stored.uploadUnconfirmed)) return mergeRemote(stored);
      // Created here, and the cloud turns out to hold a collection with the
      // same id (made on another device, or our own upload whose answer got
      // lost): from now on it is a shared one.
      const { neverUploaded, uploadUnconfirmed, ...current } = stored;
      const merged = mergeRemote(current);
      return merged.length > 0 ? merged : [current];
    });
  }

  // A delete made on this device while the loops above were running was not
  // in the list read at the start, so the item may just have been re-created
  // (and a sync that died at this point leaves such a record behind for the
  // next one). Every delete writes its entry before it removes the record,
  // so reading the list again now sees all of them. Only records exactly as
  // a pull wrote them are removed: anything the user restored or edited has
  // local changes and is left alone.
  const latest = await getPendingDeletes();
  for (const id of latest.collections) {
    if (await dbService.deleteIf('collections', id, untouchedByUser)) changed += 1;
  }
  for (const tombstone of latest.workspaces) {
    if (!tombstone.remoteId) continue;
    const ghosts = (await dbService.getSpaces()).filter(
      (space) => space.remoteId === tombstone.remoteId && untouchedByUser(space)
    );
    for (const ghost of ghosts) {
      localSpaceIds.delete(ghost.id);
      const target = resolveDeleteTarget(tombstone, latest, localSpaceIds);
      for (const collection of await dbService.getCollectionsBySpace(ghost.id)) {
        if (target) {
          await dbService.mutate('collections', [collection.id], ([current]) =>
            (untouchedByUser(current) && current.spaceId === ghost.id ? [{ ...current, spaceId: target }] : [])
          );
        } else if (target === null) {
          await dbService.deleteIf(
            'collections',
            collection.id,
            (current) => untouchedByUser(current) && current.spaceId === ghost.id
          );
        }
      }
      if (await dbService.deleteIf('spaces', ghost.id, untouchedByUser)) changed += 1;
    }
  }

  // Collections the user deleted on another device. Only a copy with nothing
  // left to upload is removed; one with local changes is kept, and the push
  // below puts it back in the cloud and clears the marker.
  if (deletedIds && deletedIds.size > 0) {
    const inSync = (record) => Boolean(record) && !record.syncDirty && Array.isArray(record.syncBase);
    for (const local of await dbService.getCollections()) {
      if (!deletedIds.has(local.id)) continue;
      if (await dbService.deleteIf('collections', local.id, inSync)) changed += 1;
    }
  }

  // Local collections the cloud doesn't have. Ones from an older version
  // were never uploaded (or the upload failed): queue them. Ones that were
  // in sync are left alone; see rule 6.
  const localCollections = await dbService.getCollections();
  for (const local of localCollections) {
    if (remoteCollectionIds.has(local.id) || Array.isArray(local.syncBase)) continue;
    await dbService.mutate('collections', [local.id], ([current]) => {
      if (!current || Array.isArray(current.syncBase)) return [];
      return [{ ...current, syncBase: [], syncDirty: true, syncRev: current.syncRev || 0 }];
    });
  }

  // A space whose cloud workspace is gone (deleted on another device) and
  // that holds no collections here has nothing left to lose: remove it.
  const remoteWorkspaceIds = new Set(remoteWorkspaces.map((ws) => ws.id));
  const spaceIdsInUse = new Set((await dbService.getCollections()).map((c) => c.spaceId));
  for (const space of await dbService.getSpaces()) {
    if (!space.remoteId || space.syncDirty) continue;
    if (remoteWorkspaceIds.has(space.remoteId) || spaceIdsInUse.has(space.id)) continue;
    const removed = await dbService.deleteIf(
      'spaces',
      space.id,
      (current) => Boolean(current) && !current.syncDirty && current.remoteId === space.remoteId
    );
    if (removed) changed += 1;
  }

  // A collection pointing at a space that no longer exists is shown in no
  // workspace at all, which looks exactly like lost tabs. Put it in the
  // first space and upload the move.
  const spacesNow = await dbService.getSpaces();
  if (spacesNow.length > 0) {
    const existing = new Set(spacesNow.map((s) => s.id));
    for (const collection of await dbService.getCollections()) {
      if (existing.has(collection.spaceId)) continue;
      await dbService.mutate('collections', [collection.id], ([current]) => {
        if (!current || existing.has(current.spaceId)) return [];
        changed += 1;
        return [{
          ...current,
          spaceId: spacesNow[0].id,
          syncDirty: true,
          syncRev: (current.syncRev || 0) + 1,
        }];
      });
    }
  }

  // --- Settings -------------------------------------------------------------
  if (remoteSettings) {
    const stored = await chrome.storage.local.get(['userPreferences', 'userPreferencesDirty']);
    if (!stored.userPreferencesDirty) {
      const currentPrefs = stored.userPreferences || {};
      const nextPrefs = {
        ...currentPrefs,
        theme: remoteSettings.theme || currentPrefs.theme || 'light',
        colorTheme: remoteSettings.color_theme || currentPrefs.colorTheme || 'purple',
        autoSaveEnabled: remoteSettings.auto_save_enabled !== false,
      };
      const samePrefs =
        currentPrefs.theme === nextPrefs.theme &&
        currentPrefs.colorTheme === nextPrefs.colorTheme &&
        currentPrefs.autoSaveEnabled === nextPrefs.autoSaveEnabled;
      if (!samePrefs) await chrome.storage.local.set({ userPreferences: nextPrefs });
    }
  }

  if (savedOrder) await chrome.storage.local.remove(['savedOrder']);

  ctx.remoteCollectionIds = remoteCollectionIds;
  return { changed, remoteWorkspaceIds };
}

// ---------------------------------------------------------------------------
// Push: upload what changed on this device
// ---------------------------------------------------------------------------

async function pushSpaces(supabase, user, errors, ctx) {
  const spaces = await dbService.getSpaces();
  // A workspace deleted on another device leaves the space here pointing at
  // a row that is gone. As soon as one of its collections has changes to
  // upload, the workspace is needed again: create it again instead of
  // failing that upload on every sync.
  const spacesWithUploads = new Set(
    (await dbService.getCollections()).filter((c) => c.syncDirty).map((c) => c.spaceId)
  );
  for (const space of spaces) {
    const goneFromCloud =
      Boolean(space.remoteId) &&
      !ctx.remoteWorkspaceIds.has(space.remoteId) &&
      spacesWithUploads.has(space.id);
    if (space.remoteId && !space.syncDirty && !goneFromCloud) continue;
    try {
      ctx.live();
      const fields = {
        name: space.name || 'Workspace',
        color: space.color || DEFAULT_COLOR,
        icon: space.icon || DEFAULT_ICON,
        updated_at: nowIso(),
      };
      let remoteId = space.remoteId || null;

      if (remoteId) {
        const { data, error } = await supabase
          .from('workspaces')
          .update(fields)
          .eq('id', remoteId)
          .eq('user_id', user.id)
          .select('id');
        check(error, 'update failed');
        // Gone from the cloud (deleted elsewhere): create it again below.
        if (!data || data.length === 0) remoteId = null;
      }

      if (!remoteId) {
        // Adopt an existing workspace of the same name rather than
        // creating a duplicate.
        const { data, error } = await supabase
          .from('workspaces')
          .select('id')
          .eq('user_id', user.id)
          .eq('name', fields.name)
          .order('id', { ascending: true })
          .limit(1);
        check(error, 'lookup failed');
        if (data && data.length) {
          remoteId = data[0].id;
          const { error: updateError } = await supabase
            .from('workspaces')
            .update(fields)
            .eq('id', remoteId)
            .eq('user_id', user.id);
          check(updateError, 'update failed');
        }
      }

      if (!remoteId) {
        const { data, error } = await supabase
          .from('workspaces')
          .insert({ user_id: user.id, ...fields })
          .select('id')
          .single();
        check(error, 'create failed');
        remoteId = data.id;
      }

      ctx.live();
      await dbService.mutate('spaces', [space.id], ([current]) => {
        if (!current) return [];
        const unchangedSincePush = (current.syncRev || 0) === (space.syncRev || 0);
        return [{
          ...current,
          remoteId,
          syncDirty: unchangedSincePush ? false : Boolean(current.syncDirty),
        }];
      });
      ctx.remoteWorkspaceIds.add(remoteId);

      // The workspace had been deleted elsewhere and is back because this
      // device still uses it. Its other collections are shown here too, but
      // no longer exist in the cloud: upload them as well, so that what the
      // user sees in this workspace is what is backed up.
      if (goneFromCloud) {
        for (const sibling of await dbService.getCollectionsBySpace(space.id)) {
          await dbService.mutate('collections', [sibling.id], ([current]) => {
            if (!current || current.syncDirty || current.spaceId !== space.id) return [];
            return [{ ...current, syncDirty: true, syncBase: [] }];
          });
        }
      }
    } catch (error) {
      rethrowIfCancelled(error);
      errors.push(`Workspace "${space.name}": ${error.message}`);
    }
  }
}

async function pushCollections(supabase, user, errors, ctx) {
  const spaces = await dbService.getSpaces();
  const spaceById = new Map(spaces.map((s) => [s.id, s]));
  const fallbackWorkspaceId = spaces.find((s) => s.remoteId)?.remoteId || null;

  const allCollections = await dbService.getCollections();
  const dirty = allCollections.filter((c) => c.syncDirty);
  let uploaded = [];
  let pushed = 0;

  // Tab ids are unique across the whole `tabs` table. If two local
  // collections ever hold the same tab id, uploading the second would move
  // the cloud row out of the first. The first collection to hold an id keeps
  // it; any other gets a new id for that tab.
  const tabOwner = new Map();
  for (const collection of allCollections) {
    for (const tab of collection.tabs || []) {
      if (!tabOwner.has(tab.id)) tabOwner.set(tab.id, collection.id);
    }
  }

  // Pass 1: upsert collection rows and their tabs. Nothing is removed yet,
  // so a tab that moved between two collections exists in the cloud at
  // every point of the upload.
  for (const stored of dirty) {
    let snapshot = stored;
    try {
      ctx.live();
      const takenElsewhere = new Set();
      for (const tab of snapshot.tabs || []) {
        const owner = tabOwner.get(tab.id);
        if (owner && owner !== snapshot.id) takenElsewhere.add(tab.id);
      }
      const normalized = normalizeTabIds(snapshot.tabs, generateUuid, takenElsewhere);
      if (normalized.changed) {
        let rewritten = null;
        await dbService.mutate('collections', [snapshot.id], ([current]) => {
          if (!current || (current.syncRev || 0) !== (snapshot.syncRev || 0)) return [];
          rewritten = { ...current, tabs: normalized.tabs };
          return [rewritten];
        });
        // Edited while we were looking at it: the next run picks it up.
        if (!rewritten) continue;
        snapshot = rewritten;
      }

      // A collection whose space exists but is not uploaded yet waits for
      // it; filing it under another workspace would move it on the next
      // pull. Only a collection pointing at no space at all uses a fallback.
      const space = spaceById.get(snapshot.spaceId);
      const workspaceId = space ? space.remoteId : fallbackWorkspaceId;
      if (!workspaceId) throw new Error('its workspace is not uploaded yet');

      // Deleted on another device, but changed here since (or the delete was
      // undone here): the local copy wins. The marker goes first, so that
      // nobody sees the collection uploaded and marked deleted at once.
      if (ctx.deletedIds && ctx.deletedIds.has(snapshot.id)) {
        const { error: markerError } = await supabase
          .from('deleted_items')
          .delete()
          .eq('user_id', user.id)
          .eq('item_id', snapshot.id);
        check(markerError, 'clearing its deleted marker failed');
        ctx.deletedIds.delete(snapshot.id);
      }

      // From here until the answer arrives, the cloud may or may not hold
      // this collection; deleting it locally now has to check there too
      // (see DataService.deleteCollection).
      const neverUploaded = snapshot.neverUploaded === true;
      const firstUpload = neverUploaded || snapshot.uploadUnconfirmed === true;
      const setUploadState = async (state) => {
        let stillHere = false;
        await dbService.mutate('collections', [snapshot.id], ([current]) => {
          if (!current) return [];
          stillHere = true;
          const { neverUploaded: _never, uploadUnconfirmed: _unconfirmed, ...known } = current;
          return [{ ...known, ...state }];
        });
        return stillHere;
      };
      // Gone: deleted a moment ago, with nothing queued for the cloud.
      if (neverUploaded && !(await setUploadState({ uploadUnconfirmed: true }))) continue;

      const { error: collectionError } = await supabase.from('collections').upsert({
        id: snapshot.id,
        user_id: user.id,
        workspace_id: workspaceId,
        name: snapshot.name || 'Untitled',
        note: snapshot.note || null,
        created_at: toIso(snapshot.createdAt),
        updated_at: toIso(snapshot.updatedAt),
      });
      // An error code is an answer: the row was not written. (A dropped
      // connection has none, and then the outcome stays unknown.)
      if (collectionError?.code && neverUploaded) await setUploadState({ neverUploaded: true });
      const unusableId =
        collectionError?.code === INVALID_VALUE ||
        (collectionError?.code === PERMISSION_DENIED && (snapshot.importSourceId === snapshot.id || firstUpload));
      if (unusableId) {
        // Its id belongs to another account (imported from a file, or a
        // first upload under an id somebody else already holds) or is one
        // the database cannot store. Give it an id of its own; the next run
        // uploads it. Being signed out is refused in the same words, so
        // rule that out first.
        await ctx.confirmSession();
        const { uploadUnconfirmed, ...rest } = snapshot;
        const renamed = await dbService.replace('collections', snapshot.id, (current) =>
          ((current.syncRev || 0) === (snapshot.syncRev || 0)
            ? {
                ...rest,
                id: generateUuid(),
                tabs: (snapshot.tabs || []).map((t) => ({ ...t, id: generateUuid() })),
                syncBase: [],
                syncDirty: true,
                neverUploaded: true,
              }
            : null)
        );
        // Open pages still show the old id.
        if (renamed) ctx.changed += 1;
        ctx.needsAnotherRun = true;
        continue;
      }
      check(collectionError, 'saving the collection failed');
      if (firstUpload) await setUploadState({});

      const tabs = Array.isArray(snapshot.tabs) ? snapshot.tabs : [];
      const rows = tabs.map((t, index) => ({
        id: t.id,
        user_id: user.id,
        collection_id: snapshot.id,
        url: t.url || '',
        title: t.title || t.url || '',
        favicon: t.favicon || null,
        order_index: index,
      }));
      for (const part of chunk(rows, TAB_UPSERT_CHUNK)) {
        const { error: tabsError } = await supabase.from('tabs').upsert(part);
        check(tabsError, 'saving its tabs failed');
      }

      uploaded.push(snapshot);
    } catch (error) {
      rethrowIfCancelled(error);
      errors.push(`Collection "${stored.name}": ${error.message}`);
    }
  }

  // Another device may have deleted one of these while it was being
  // uploaded. The changes made here win (rule 6), so its marker has to go,
  // or the next sync would remove the copy that was just saved.
  if (ctx.deletedIds && uploaded.length > 0) {
    try {
      await clearOvertakenMarkers(supabase, user, uploaded.map((c) => c.id));
    } catch (error) {
      rethrowIfCancelled(error);
      // Nothing is marked as uploaded: the next sync does all of this again.
      errors.push(`Checking for deleted collections: ${error.message}`);
      uploaded = [];
    }
  }

  // A tab that moved into a collection whose upload did not go through is
  // still filed under its old collection in the cloud. Deleting it there
  // would leave it nowhere, so that delete waits for the other upload.
  const uploadedIds = new Set(uploaded.map((c) => c.id));
  const waitingElsewhere = new Set();
  for (const collection of dirty) {
    if (uploadedIds.has(collection.id)) continue;
    for (const tab of collection.tabs || []) waitingElsewhere.add(tab.id);
  }

  // Pass 2: remove the tabs this device deleted. Only ids we knew were in
  // the cloud (syncBase) and no longer hold locally. Tabs another device
  // added are not in syncBase and are never touched here. Scoped to the
  // collection, so a tab that moved elsewhere in pass 1 is left alone.
  for (const snapshot of uploaded) {
    try {
      const localIds = tabIds(snapshot.tabs);
      const keep = new Set(localIds);
      const gone = (snapshot.syncBase || []).filter((id) => !keep.has(id));
      const removed = gone.filter((id) => !waitingElsewhere.has(id));
      const deferred = gone.filter((id) => waitingElsewhere.has(id));
      for (const part of chunk(removed, ID_FILTER_CHUNK)) {
        const { error } = await supabase
          .from('tabs')
          .delete()
          .eq('collection_id', snapshot.id)
          .eq('user_id', user.id)
          .in('id', part);
        check(error, 'removing deleted tabs failed');
      }

      // Without a session a delete removes nothing and reports no error.
      if (removed.length > 0) await ctx.confirmSession();
      ctx.live();
      await dbService.mutate('collections', [snapshot.id], ([current]) => {
        if (!current) return [];
        const unchangedSincePush = (current.syncRev || 0) === (snapshot.syncRev || 0);
        return [{
          ...current,
          // Deferred ids stay in the base, and the collection stays marked
          // for upload, so the delete is retried once the tab has landed in
          // its new collection.
          syncBase: [...localIds, ...deferred],
          syncDirty: unchangedSincePush && deferred.length === 0 ? false : Boolean(current.syncDirty),
        }];
      });
      pushed += 1;
    } catch (error) {
      rethrowIfCancelled(error);
      errors.push(`Collection "${snapshot.name}": ${error.message}`);
    }
  }

  return pushed;
}

// Remove the deleted markers of collections that are in the cloud. A marker
// whose collection is gone stays: that delete came after the upload.
async function clearOvertakenMarkers(supabase, user, collectionIds) {
  for (const part of chunk(collectionIds, ID_FILTER_CHUNK)) {
    const { data: markers, error } = await supabase
      .from('deleted_items')
      .select('item_id')
      .eq('user_id', user.id)
      .in('item_id', part);
    check(error, 'reading markers failed');
    if (!markers || markers.length === 0) continue;

    const { data: rows, error: rowsError } = await supabase
      .from('collections')
      .select('id')
      .eq('user_id', user.id)
      .in('id', markers.map((m) => m.item_id));
    check(rowsError, 'reading collections failed');
    if (!rows || rows.length === 0) continue;

    const { error: deleteError } = await supabase
      .from('deleted_items')
      .delete()
      .eq('user_id', user.id)
      .in('item_id', rows.map((row) => row.id));
    check(deleteError, 'removing markers failed');
  }
}

async function deleteRemoteCollections(supabase, user, collectionIds, ctx) {
  for (const part of chunk(collectionIds, ID_FILTER_CHUNK)) {
    // The marker goes first: once the rows are gone, it is the only way
    // another device can tell this was a delete.
    if (ctx.deletedIds) {
      const deletedAt = nowIso();
      const { error } = await supabase.from('deleted_items').upsert(
        part.map((id) => ({ user_id: user.id, item_id: id, item_type: 'collection', deleted_at: deletedAt })),
        { onConflict: 'user_id,item_id' }
      );
      check(error, 'recording the delete failed');
    }

    const deleteRows = () => supabase.from('collections').delete().in('id', part).eq('user_id', user.id);
    const deleteTabs = () => supabase.from('tabs').delete().in('collection_id', part).eq('user_id', user.id);

    // Row first: where the database removes a collection's tabs with it,
    // the collection disappears in one step and no other device can ever
    // see it with its tabs half gone.
    const first = await deleteRows();
    if (first.error && first.error.code !== FOREIGN_KEY_VIOLATION) {
      check(first.error, 'removing collections failed');
    }
    const { error: tabsError } = await deleteTabs();
    check(tabsError, 'removing tabs failed');
    if (first.error) {
      // The database refuses to drop a collection that still has tabs.
      const { error } = await deleteRows();
      check(error, 'removing collections failed');
    }
  }
}

async function moveRemoteCollections(supabase, user, collectionIds, workspaceId) {
  for (const part of chunk(collectionIds, ID_FILTER_CHUNK)) {
    const { error } = await supabase
      .from('collections')
      .update({ workspace_id: workspaceId })
      .in('id', part)
      .eq('user_id', user.id);
    check(error, 'moving collections failed');
  }
}

async function pushDeletes(supabase, user, errors, ctx) {
  const pending = await getPendingDeletes();

  // An entry is only in this list while the delete stands: undo removes it
  // before it puts the collection back.
  for (const collectionId of pending.collections) {
    try {
      // A copy with changes to save is on this device all the same. Never
      // take away its cloud copy; the entry is settled once that is sorted
      // out (the local copy deleted, or the entry cleared by a restore).
      const local = await dbService.getCollection(collectionId);
      if (local?.syncDirty) continue;

      // This device never heard whether its upload arrived. If the cloud
      // holds tabs it never had, another device made that collection.
      const knownTabIds = pending.unconfirmed[collectionId];
      if (knownTabIds) {
        const known = new Set(knownTabIds);
        const rows = await fetchAll(
          () => supabase.from('tabs').select('id').eq('user_id', user.id).eq('collection_id', collectionId),
          'checking its tabs failed'
        );
        await ctx.confirmSession();
        if (rows.some((row) => !known.has(row.id))) {
          await clearCollectionDelete(collectionId);
          ctx.needsAnotherRun = true; // to fetch it
          continue;
        }
      }

      await deleteRemoteCollections(supabase, user, [collectionId], ctx);
      // Without a session a delete removes nothing and reports no error.
      await ctx.confirmSession();
      await clearCollectionDelete(collectionId);
    } catch (error) {
      rethrowIfCancelled(error);
      if (error.code === INVALID_VALUE) {
        // Not an id the cloud can hold, so there is nothing to delete.
        await clearCollectionDelete(collectionId);
        continue;
      }
      errors.push(`Deleting a collection: ${error.message}`);
    }
  }

  if (pending.workspaces.length === 0) return;
  const spaces = await dbService.getSpaces();
  const spaceById = new Map(spaces.map((s) => [s.id, s]));
  const localSpaceIds = new Set(spaces.map((s) => s.id));
  const linkedRemoteIds = new Set(spaces.map((s) => s.remoteId).filter(Boolean));
  // Collections are only ever re-homed into a workspace the cloud is known
  // to have (read at the start of this sync, or uploaded since).
  const inCloud = (space) => (space && ctx.remoteWorkspaceIds.has(space.remoteId) ? space.remoteId : null);
  const fallbackRemoteId = spaces.map(inCloud).find(Boolean) || null;

  for (const entry of pending.workspaces) {
    try {
      let remoteId = entry.remoteId;
      // Only a space saved by an older version can be in the cloud without
      // this device knowing its id. A name alone is never enough to delete
      // a workspace otherwise: another device may own one of that name.
      if (!remoteId && entry.matchByName && entry.name) {
        const { data, error } = await supabase
          .from('workspaces')
          .select('id')
          .eq('user_id', user.id)
          .eq('name', entry.name)
          .order('id', { ascending: true })
          .limit(1);
        check(error, 'lookup failed');
        remoteId = data && data.length ? data[0].id : null;
      }

      // Never uploaded, or a space on this device uses that cloud workspace
      // again (re-created with the same name): nothing to remove.
      if (!remoteId || linkedRemoteIds.has(remoteId)) {
        ctx.live();
        await clearWorkspaceDelete(entry.localId);
        continue;
      }

      // Decide collection by collection what happens to whatever the cloud
      // still files under this workspace.
      const rows = await fetchAll(
        () => supabase.from('collections').select('id').eq('user_id', user.id).eq('workspace_id', remoteId),
        'listing collections failed'
      );
      const deletes = await getPendingDeletes();
      const queuedForDelete = new Set(deletes.collections);
      const target = resolveDeleteTarget(entry, deletes, localSpaceIds);
      const localById = new Map((await dbService.getCollections()).map((c) => [c.id, c]));

      const doomed = [];
      const moves = new Map(); // cloud workspace id -> collection ids
      const moveTo = (workspaceId, id) => {
        if (!workspaceId) throw new Error('there is no uploaded workspace to move its collections to');
        if (!moves.has(workspaceId)) moves.set(workspaceId, []);
        moves.get(workspaceId).push(id);
      };
      for (const { id } of rows) {
        const local = localById.get(id);
        if (local) {
          // Still on this device: it lives wherever it is shown here.
          const space = spaceById.get(local.spaceId);
          if (space && !space.remoteId) throw new Error('the workspace its collections moved to is not uploaded yet');
          moveTo(inCloud(space) || fallbackRemoteId, id);
        } else if (queuedForDelete.has(id) || (target === null && !fallbackRemoteId)) {
          doomed.push(id);
        } else {
          // Not on this device. When the workspace was deleted together
          // with its collections, the user confirmed that for the ones
          // shown here; one saved on another device since then is kept and
          // moved rather than deleted unseen.
          const space = target ? spaceById.get(target) : null;
          if (space && !space.remoteId) throw new Error('the workspace its collections moved to is not uploaded yet');
          moveTo(inCloud(space) || fallbackRemoteId, id);
        }
      }

      for (const [workspaceId, ids] of moves) {
        await moveRemoteCollections(supabase, user, ids, workspaceId);
      }
      await deleteRemoteCollections(supabase, user, doomed, ctx);

      const { error: workspaceError } = await supabase
        .from('workspaces')
        .delete()
        .eq('id', remoteId)
        .eq('user_id', user.id);
      check(workspaceError, 'removing the workspace failed');
      await ctx.confirmSession();
      await clearWorkspaceDelete(entry.localId);
    } catch (error) {
      rethrowIfCancelled(error);
      errors.push(`Deleting workspace "${entry.name || ''}": ${error.message}`);
    }
  }
}

// A marker only has to outlive the longest time a device stays offline. A
// device away for longer keeps its copy, as it would without markers.
async function pruneDeletedMarkers(supabase, user, ctx) {
  if (!ctx.deletedIds || ctx.expiredMarkers.length === 0) return;

  // A delete that stopped after writing its marker left the collection's
  // rows behind. Finish it now: without the marker they would come back.
  // (This renews the marker, so it outlives the rows again.)
  const unfinished = ctx.expiredMarkers.filter((id) => ctx.deletedIds.has(id) && ctx.remoteCollectionIds.has(id));
  if (unfinished.length > 0) {
    try {
      for (const part of chunk(unfinished, ID_FILTER_CHUNK)) {
        // Only those still marked: the collection may have been restored.
        const { data, error } = await supabase
          .from('deleted_items')
          .select('item_id')
          .eq('user_id', user.id)
          .in('item_id', part);
        check(error, 'reading markers failed');
        await deleteRemoteCollections(supabase, user, (data || []).map((row) => row.item_id), ctx);
      }
    } catch (error) {
      rethrowIfCancelled(error);
      console.warn('Finishing an old delete failed:', error.message);
      return;
    }
  }

  const cutoff = toIso(Date.now() - DELETED_MARKER_DAYS * 24 * 60 * 60 * 1000);
  const { error } = await supabase
    .from('deleted_items')
    .delete()
    .eq('user_id', user.id)
    .lt('deleted_at', cutoff);
  if (error) console.warn('Removing old deleted markers failed:', error.message);
}

async function pushSettings(supabase, user, errors) {
  const stored = await chrome.storage.local.get(['userPreferences', 'userPreferencesDirty']);
  const prefs = stored.userPreferences;
  if (!prefs || !stored.userPreferencesDirty) return;
  const fields = {
    theme: prefs.theme || 'light',
    color_theme: prefs.colorTheme || 'purple',
    auto_save_enabled: prefs.autoSaveEnabled !== false,
    updated_at: nowIso(),
  };
  // Update, then insert if there was nothing to update. An upsert would need
  // a unique key on user_id, which the table is not known to have.
  const { data: updated, error: updateError } = await supabase
    .from('user_settings')
    .update(fields)
    .eq('user_id', user.id)
    .select('user_id');
  let error = updateError;
  if (!error && (!updated || updated.length === 0)) {
    ({ error } = await supabase.from('user_settings').insert({ user_id: user.id, ...fields }));
  }
  if (error) {
    errors.push(`Settings: ${error.message}`);
    return;
  }
  // Only clear the flag if the settings were not changed again meanwhile.
  const after = await chrome.storage.local.get(['userPreferencesDirty']);
  if (after.userPreferencesDirty === stored.userPreferencesDirty) {
    await chrome.storage.local.remove(['userPreferencesDirty']);
  }
}

async function pushLocal(supabase, user, ctx) {
  const errors = [];
  // Order matters: workspaces must exist before collections reference
  // them, and collections must be re-homed before a workspace is removed.
  await pushSpaces(supabase, user, errors, ctx);
  const pushed = await pushCollections(supabase, user, errors, ctx);
  await pushDeletes(supabase, user, errors, ctx);
  ctx.live();
  await pruneDeletedMarkers(supabase, user, ctx);
  await pushSettings(supabase, user, errors);
  return { pushed, errors };
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

let syncGeneration = 0;
let activeSync = null;
let rerunRequested = false;

/**
 * Stop the sync in progress, if any, before it writes anything else. Call
 * this before signing out: once the session is gone the server answers
 * reads with "no rows" and accepts deletes that remove nothing, and neither
 * may be recorded as the truth.
 */
export function cancelSync() {
  syncGeneration += 1;
  // A follow-up run asked for before the cancel would start right away,
  // exactly while the session is going. Requests made after it still run.
  rerunRequested = false;
}

async function runSync() {
  const supabase = getSupabase();
  if (!supabase) return { ok: false, reason: 'Supabase not configured' };
  const user = await getCurrentUser();
  if (!user) {
    // No user and still a session: nobody answered, which is not a sign-out.
    const { data } = await supabase.auth.getSession();
    return { ok: false, reason: data?.session ? 'The server could not be reached' : 'Not signed in' };
  }

  const generation = syncGeneration;
  const live = () => {
    if (generation !== syncGeneration) throw new SyncCancelled('Sync cancelled');
  };
  const ctx = {
    live,
    async confirmSession() {
      live();
      const current = await getCurrentUser();
      live();
      if (!current || current.id !== user.id) throw new SyncCancelled('Signed out during sync');
    },
    remoteWorkspaceIds: new Set(),
    // Ids marked as deleted in the cloud; null when the marker table is not
    // available.
    deletedIds: null,
    expiredMarkers: [],
    remoteCollectionIds: new Set(),
    // Local records the push changed in a way open pages have to show.
    changed: 0,
    // Set when this run changed something locally that only a further run
    // can upload.
    needsAnotherRun: false,
  };

  await ensureLocalDataOwner(user.id);
  try {
    await ensureProfile(supabase, user);
  } catch (error) {
    console.warn('Profile check failed:', error?.message || error);
  }

  const pulled = await pullRemote(supabase, user, ctx);
  ctx.remoteWorkspaceIds = pulled.remoteWorkspaceIds;
  const { pushed, errors } = await pushLocal(supabase, user, ctx);

  if (errors.length) {
    console.warn('Sync finished with errors:', errors);
    return {
      ok: false,
      pulled: true,
      changed: pulled.changed + ctx.changed,
      pushed,
      errors,
      reason: errors.length === 1 ? errors[0] : `${errors[0]} (+${errors.length - 1} more)`,
      again: ctx.needsAnotherRun,
    };
  }
  return { ok: true, pulled: true, changed: pulled.changed + ctx.changed, pushed, again: ctx.needsAnotherRun };
}

// A request that arrives during a sync earns one more run, also after a
// failed one (the change that asked for it still has to be uploaded). The
// cap keeps a sync that fails every time from looping.
const MAX_RUNS_PER_REQUEST = 3;

/**
 * Run a sync, or join the one in progress. A request made while a sync is
 * running schedules one more run after it, so changes made mid-sync are
 * picked up without two syncs ever overlapping. Never rejects.
 * Resolves with `{ ok, pulled, changed, pushed, reason? }`. `changed` counts
 * local records an open page has to re-read (0 means it is already current);
 * `pulled` is true when the cloud was read, even if an upload failed after.
 */
export function requestSync() {
  if (activeSync) {
    rerunRequested = true;
    return activeSync;
  }
  activeSync = (async () => {
    let changed = 0;
    let result;
    let runs = 0;
    do {
      rerunRequested = false;
      runs += 1;
      try {
        result = await runSync();
      } catch (error) {
        console.error('Sync failed:', error);
        result = { ok: false, reason: error?.message || String(error) };
      }
      changed += result.changed || 0;
    } while ((rerunRequested || result.again) && runs < MAX_RUNS_PER_REQUEST);
    const { again, ...outcome } = result;
    return { ...outcome, changed };
  })().finally(() => {
    activeSync = null;
    rerunRequested = false;
  });
  return activeSync;
}

// Tables whose changes mean "another device saved something". A removed
// collection arrives as a new row in `deleted_items`, a removed tab as an
// update of its collection. DELETE events are left out on purpose: the
// server sends those to every signed-in user, whoever owns the row. The
// price is that a removal can show up one sync late (the row may go a moment
// after the update that announces it, and deleting an empty workspace
// announces nothing); the regular sync catches those.
const REALTIME_TABLES = ['workspaces', 'collections', 'tabs', 'user_settings', 'deleted_items'];
const REALTIME_EVENTS = ['INSERT', 'UPDATE'];
// A sync starts this long after the last change of a burst...
const REALTIME_QUIET_MS = 1000;
// ...but a burst that never pauses does not hold it back longer than this.
const REALTIME_MAX_WAIT_MS = 5000;
// A table the server keeps refusing is given up on after this many tries.
const REALTIME_REFUSALS = 3;

/**
 * Listen for changes other devices make to this user's rows and call
 * `onChange` shortly after one arrives (a burst collapses into one call),
 * and every time the connection comes up, to catch what was missed while it
 * was down.
 *
 * Each table has its own channel, so one the server refuses (it is not in
 * the `supabase_realtime` publication, see the realtime migration) does not
 * take the others with it. A dropped connection is left to the client to
 * re-establish. Without any of this the periodic sync still runs; live
 * updates are an extra.
 *
 * Returns a function that stops listening.
 */
export function startRealtime({ userId, onChange = requestSync } = {}) {
  const supabase = getSupabase();
  if (!supabase || !userId) return () => {};

  let stopped = false;
  let timer = null;
  let firstEventAt = 0;
  const fire = () => {
    timer = null;
    firstEventAt = 0;
    if (!stopped) onChange();
  };
  const schedule = () => {
    if (stopped) return;
    const now = Date.now();
    if (!firstEventAt) firstEventAt = now;
    const wait = Math.max(0, Math.min(REALTIME_QUIET_MS, firstEventAt + REALTIME_MAX_WAIT_MS - now));
    clearTimeout(timer);
    timer = setTimeout(fire, wait);
  };

  const channels = new Map();
  const drop = (table) => {
    const channel = channels.get(table);
    if (!channel) return;
    channels.delete(table);
    try { supabase.removeChannel(channel); } catch (_) {}
  };

  for (const table of REALTIME_TABLES) {
    const channel = supabase.channel(`simple-tab-sync:${table}`);
    for (const event of REALTIME_EVENTS) {
      channel.on(
        'postgres_changes',
        { event, schema: 'public', table, filter: `user_id=eq.${userId}` },
        schedule
      );
    }
    // Some servers accept the subscription and then say, in a system
    // message, that there is nothing to listen to.
    let warned = false;
    const warnOnce = (reason) => {
      if (warned) return;
      warned = true;
      console.warn(`Live updates are not available for "${table}":`, reason);
    };
    channel.on('system', {}, (payload) => {
      if (payload?.status === 'error') warnOnce(payload.message || 'the server reported an error');
    });
    channels.set(table, channel);

    let everConnected = false;
    let refusals = 0;
    channel.subscribe((status, error) => {
      if (stopped) return;
      if (status === 'SUBSCRIBED') {
        everConnected = true;
        refusals = 0;
        schedule();
        return;
      }
      // An answer from the server saying "no" comes with an Error; a lost
      // or failed connection does not, and the client retries those itself.
      if (status === 'CHANNEL_ERROR' && error instanceof Error && !everConnected) {
        refusals += 1;
        if (refusals >= REALTIME_REFUSALS) {
          warnOnce(error.message);
          drop(table);
        }
      }
    });
  }

  return () => {
    stopped = true;
    clearTimeout(timer);
    timer = null;
    [...channels.keys()].forEach(drop);
  };
}

export function stopRealtime(dispose) {
  if (typeof dispose === 'function') try { dispose(); } catch (_) {}
}
