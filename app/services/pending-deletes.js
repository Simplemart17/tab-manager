// Deletions that still have to reach the cloud.
//
// A local delete is recorded here before anything else happens. The sync
// engine removes the matching rows from Supabase and only then clears the
// entry. Until it is cleared, a pull must not re-create the item, which is
// how a delete made offline (or interrupted) stays deleted.
//
// Stored as one record in the IndexedDB `settings` store so that every
// extension context (popup, new tab page, service worker) sees the same list.
import dbService from './db.js';

const KEY = 'pendingDeletes';

function normalize(record) {
  return {
    id: KEY,
    collections: Array.isArray(record?.collections) ? [...record.collections] : [],
    workspaces: Array.isArray(record?.workspaces) ? [...record.workspaces] : [],
    // For a collection whose first upload was never confirmed: the tab ids
    // it had here. See addCollectionDelete.
    unconfirmed: { ...(record?.unconfirmed || {}) },
  };
}

async function change(fn) {
  await dbService.mutate('settings', [KEY], ([current]) => {
    const next = normalize(current);
    fn(next);
    return [next];
  });
}

export async function getPendingDeletes() {
  return normalize(await dbService.get('settings', KEY));
}

/**
 * `unconfirmedTabIds` is given when this device tried to upload the
 * collection but never heard whether that worked. The cloud may then hold
 * nothing, this device's copy, or (for an id that is the same on every
 * device, like "Quick saves") a collection another device made. The tab ids
 * let the sync engine tell the last case apart and leave it alone.
 */
export function addCollectionDelete(collectionId, unconfirmedTabIds = null) {
  return change((pending) => {
    if (!pending.collections.includes(collectionId)) pending.collections.push(collectionId);
    if (unconfirmedTabIds) pending.unconfirmed[collectionId] = [...unconfirmedTabIds];
    else delete pending.unconfirmed[collectionId];
  });
}

export function clearCollectionDelete(collectionId) {
  return change((pending) => {
    pending.collections = pending.collections.filter((id) => id !== collectionId);
    delete pending.unconfirmed[collectionId];
  });
}

/**
 * @param {{ localId: string, remoteId?: string, name?: string, matchByName?: boolean, targetSpaceId?: string|null }} entry
 *   `targetSpaceId` is the local space its collections were moved into, or
 *   null when the collections were deleted together with the workspace.
 *   `matchByName` allows finding the cloud workspace by name when no
 *   `remoteId` is known; only safe for spaces saved by older versions.
 */
export function addWorkspaceDelete(entry) {
  return change((pending) => {
    pending.workspaces = pending.workspaces.filter((w) => w.localId !== entry.localId);
    pending.workspaces.push({
      localId: entry.localId,
      remoteId: entry.remoteId || null,
      name: entry.name || null,
      matchByName: Boolean(entry.matchByName) && !entry.remoteId,
      targetSpaceId: entry.targetSpaceId || null,
    });
  });
}

export function clearWorkspaceDelete(localId) {
  return change((pending) => {
    pending.workspaces = pending.workspaces.filter((w) => w.localId !== localId);
  });
}

export function clearAllPendingDeletes() {
  return change((pending) => {
    pending.collections = [];
    pending.workspaces = [];
    pending.unconfirmed = {};
  });
}

/**
 * Where the collections of a deleted workspace belong now.
 * Follows the chain when the space they were moved into was deleted as well.
 * @param {object} entry a workspace entry from the pending list
 * @param {{ workspaces: object[] }} pending the whole pending list
 * @param {Set<string>} localSpaceIds ids of the spaces that exist locally
 * @returns {string|null|undefined} a local space id; `null` when the
 *   collections were deleted with the workspace; `undefined` when the space
 *   they were moved into is gone without a record of where its contents went.
 */
export function resolveDeleteTarget(entry, pending, localSpaceIds) {
  const visited = new Set();
  let current = entry;
  while (current) {
    if (!current.targetSpaceId) return null;
    if (localSpaceIds.has(current.targetSpaceId)) return current.targetSpaceId;
    if (visited.has(current.targetSpaceId)) return undefined;
    visited.add(current.targetSpaceId);
    const next = current.targetSpaceId;
    current = pending.workspaces.find((w) => w.localId === next);
  }
  return undefined;
}
