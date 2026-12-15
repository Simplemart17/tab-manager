// app/services/data.js
import dbService from './db.js';
import { generateUuid } from '../utils/uuid.js';
import { isWebUrl, siteOf } from '../utils/domain.js';
import { isUuid } from './sync-merge.js';
import {
  addCollectionDelete,
  clearCollectionDelete,
  addWorkspaceDelete,
  getPendingDeletes,
} from './pending-deletes.js';

// An icon address from a file is requested every time its tab is shown, on
// every device. Keep only images that are part of the file or that come from
// the tab's own site; for anything else the page looks the icon up by site.
function importedFavicon(favicon, url) {
  if (typeof favicon !== 'string' || !favicon) return '';
  if (favicon.startsWith('data:image/')) return favicon;
  try {
    const icon = new URL(favicon);
    const sameSite = siteOf(icon.hostname) === siteOf(new URL(url).hostname);
    return icon.protocol === 'https:' && sameSite ? favicon : '';
  } catch (_) {
    return '';
  }
}

// When a tab was saved is what the "Date added" filter looks at.
function stamped(tabs) {
  const now = Date.now();
  return (tabs || []).map((t) => (t.addedAt ? t : { ...t, addedAt: now }));
}

// Imported tabs get new ids: an id copied from a file may already belong to a
// different collection (or another account) in the cloud, where tab ids are
// unique across all collections.
function freshTabs(tabs) {
  // Only http(s) addresses may be stored, so that opening a saved tab can
  // never open javascript:, data:, file: or chrome: pages.
  const safe = (tabs || []).filter((t) => t && isWebUrl(t.url));
  return stamped(safe.map((t) => ({ ...t, id: generateUuid(), favicon: importedFavicon(t.favicon, t.url) })));
}

/** Thrown for a file that cannot be imported, before anything is stored. */
export class ImportFormatError extends Error {}

// Check the whole file first: a mistake found halfway through would leave
// part of it imported.
function checkImport(data) {
  const refuse = (message) => {
    throw new ImportFormatError(message);
  };
  const isRecord = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  const hasName = (value) => typeof value === 'string' && value.trim() !== '';

  if (!isRecord(data)) refuse('This is not a SimpleTab Plus backup.');
  if (Array.isArray(data.groups)) {
    for (const group of data.groups) {
      if (!isRecord(group)) refuse('One of the groups in the file is damaged.');
      for (const list of Array.isArray(group.lists) ? group.lists : []) {
        if (!isRecord(list)) refuse('One of the lists in the file is damaged.');
        if (list.title != null && typeof list.title !== 'string') refuse('One of the lists has an invalid title.');
      }
      if (group.name != null && typeof group.name !== 'string') refuse('One of the groups has an invalid name.');
    }
    return;
  }
  if (!Array.isArray(data.spaces) || !Array.isArray(data.collections)) {
    refuse('This is not a SimpleTab Plus backup.');
  }
  for (const space of data.spaces) {
    if (!isRecord(space) || !hasName(space.name)) refuse('One of the workspaces in the file has no name.');
  }
  for (const collection of data.collections) {
    if (!isRecord(collection)) refuse('One of the collections in the file is damaged.');
    if (collection.tabs !== undefined && !Array.isArray(collection.tabs)) {
      refuse('The tabs of one of the collections are damaged.');
    }
  }
}

// Sync bookkeeping kept on each space/collection record (see sync-service.js):
//   syncDirty - changed on this device and not uploaded yet
//   syncRev   - bumped on every local change, so an upload that finishes after
//               a newer edit does not mark that edit as uploaded
//   syncBase  - (collections) tab ids this device last knew to be in the cloud
//   remoteId  - (spaces) id of the matching Supabase workspace
function touched(record) {
  return {
    ...record,
    updatedAt: Date.now(),
    syncDirty: true,
    syncRev: (record.syncRev || 0) + 1,
  };
}

function withoutSyncFields(record) {
  const { syncDirty, syncRev, syncBase, remoteId, importSourceId, neverUploaded, uploadUnconfirmed, ...rest } = record;
  return rest;
}

class DataService {
  constructor() {
    this.initialized = false;
    this._syncTimer = null;
    this._syncTrigger = null;

    // A page that closes within the debounce window (the popup, typically)
    // would otherwise never ask for the sync it scheduled.
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('pagehide', () => {
        if (this._syncTimer) {
          clearTimeout(this._syncTimer);
          this._syncTimer = null;
          this._requestSync();
        }
      });
    }
  }

  async init() {
    if (this.initialized) return;

    await dbService.init();

    this.initialized = true;
  }

  /**
   * The service worker runs the sync itself; it cannot message itself, so it
   * registers a direct trigger here. Pages leave this unset and message the
   * worker instead.
   */
  setSyncTrigger(fn) {
    this._syncTrigger = fn;
  }

  _requestSync() {
    if (this._syncTrigger) {
      try {
        Promise.resolve(this._syncTrigger()).catch((error) => {
          console.warn('Sync failed:', error?.message || error);
        });
      } catch (error) {
        console.warn('Sync failed:', error?.message || error);
      }
      return;
    }
    try {
      chrome.runtime.sendMessage({ action: 'immediateSyncTabs' }, (response) => {
        if (chrome.runtime.lastError) {
          console.warn('Sync request failed:', chrome.runtime.lastError.message);
        } else if (response?.error) {
          console.warn('Sync failed:', response.error);
        }
      });
    } catch (error) {
      console.warn('Sync request error:', error.message);
    }
  }

  /**
   * Ask for a sync after a local change. Trailing-debounced so bursts of
   * mutations (bulk delete, smart-group, import) become one request. The
   * change itself is already safe: it is stored locally and flagged
   * `syncDirty`, so it is uploaded by the next sync even if this request is
   * lost.
   */
  immediateDualSync() {
    if (this._syncTimer) clearTimeout(this._syncTimer);
    this._syncTimer = setTimeout(() => {
      this._syncTimer = null;
      this._requestSync();
    }, 250);
  }

  /**
   * Ensure there is at least one space for the current user.
   * If none exist, create a default "Personal" space.
   * Returns the first existing space or the newly created default.
   */
  async ensureDefaultSpace() {
    await this.init();
    const spaces = await dbService.getSpaces();

    if (Array.isArray(spaces) && spaces.length > 0) {
      return spaces[0];
    }

    // Create a default "Personal" space for new users
    const defaultColor = '#914CE6';
    const defaultIcon = 'home';
    const space = await this.createSpace('Personal', defaultColor, defaultIcon);
    return space;
  }

  // Spaces methods
  async getSpaces() {
    await this.init();
    return dbService.getSpaces();
  }

  async getSpace(id) {
    await this.init();
    return dbService.getSpace(id);
  }

  async createSpace(name, color, icon = 'briefcase') {
    await this.init();
    const space = touched({
      id: generateUuid(),
      name,
      color,
      icon,
      createdAt: Date.now(),
    });
    const result = await dbService.addSpace(space);

    this.immediateDualSync();

    return result;
  }

  async updateSpace(id, updates) {
    await this.init();
    const [result] = await dbService.mutate('spaces', [id], ([space]) => {
      if (!space) throw new Error(`Space with id ${id} not found`);
      return [touched({ ...space, ...updates })];
    });

    this.immediateDualSync();

    return result;
  }

  async deleteSpace(id) {
    return this.deleteSpaceWithMigration(id, null);
  }

  /**
   * Delete a space. Its collections are moved to `targetSpaceId` when one is
   * given, otherwise they are deleted with it. The cloud copy is cleaned up
   * by the next sync from the pending-deletes list.
   */
  async deleteSpaceWithMigration(spaceId, targetSpaceId) {
    await this.init();

    const space = await dbService.getSpace(spaceId);

    // Validate that target space exists (when provided)
    if (targetSpaceId) {
      const targetSpace = await dbService.getSpace(targetSpaceId);
      if (!targetSpace) {
        throw new Error(`Target space with id ${targetSpaceId} not found`);
      }
    }

    // Record the cloud cleanup before touching local data, so a sync that
    // runs halfway through cannot re-create what is being deleted.
    if (space) {
      await addWorkspaceDelete({
        localId: spaceId,
        remoteId: space.remoteId,
        name: space.name,
        // A space saved by an older version (no sync fields at all) may be
        // in the cloud under its name without this device knowing its id.
        // For any other space, a matching name proves nothing: another
        // device may have created a workspace called the same.
        matchByName: !space.remoteId && space.syncDirty === undefined && space.syncRev === undefined,
        targetSpaceId: targetSpaceId || null,
      });
    }

    const collections = await dbService.getCollectionsBySpace(spaceId);

    for (const collection of collections) {
      if (targetSpaceId) {
        await dbService.mutate('collections', [collection.id], ([current]) =>
          current ? [touched({ ...current, spaceId: targetSpaceId })] : []
        );
      } else {
        await this._removeCollection(collection.id);
      }
    }

    const result = await dbService.deleteSpace(spaceId);

    this.immediateDualSync();

    return result;
  }

  async migrateCollectionsToSpace(sourceSpaceId, targetSpaceId) {
    await this.init();

    const targetSpace = await dbService.getSpace(targetSpaceId);
    if (!targetSpace) {
      throw new Error(`Target space with id ${targetSpaceId} not found`);
    }

    const collections = await dbService.getCollectionsBySpace(sourceSpaceId);

    for (const collection of collections) {
      await dbService.mutate('collections', [collection.id], ([current]) =>
        current ? [touched({ ...current, spaceId: targetSpaceId })] : []
      );
    }

    this.immediateDualSync();

    return collections.length;
  }

  // Collections methods
  async getCollections() {
    await this.init();
    return dbService.getCollections();
  }

  async getCollection(id) {
    await this.init();
    return dbService.getCollection(id);
  }

  async getCollectionsBySpace(spaceId) {
    await this.init();
    return dbService.getCollectionsBySpace(spaceId);
  }

  /**
   * `id` is only given for a collection whose id must be the same on every
   * device (see quick-save.js). If a collection with that id is already
   * stored it is returned unchanged.
   */
  async createCollection(name, spaceId, tabs = [], note = '', id = null) {
    await this.init();

    // A collection with this id was deleted here and the cloud does not know
    // yet. Re-using the id now would merge the new collection with the old
    // cloud copy and bring the deleted tabs back, so this one gets an id of
    // its own and the delete goes ahead.
    let fixedId = id;
    if (fixedId && (await getPendingDeletes()).collections.includes(fixedId)) fixedId = null;

    const collection = touched({
      id: fixedId || generateUuid(),
      name,
      spaceId,
      tabs: stamped(tabs),
      note,
      createdAt: Date.now(),
      syncBase: [],
      // Made here and not offered to the cloud yet. The sync engine removes
      // the mark when it first uploads the collection or finds it in the
      // cloud; see deleteCollection for what it is for.
      neverUploaded: true,
    });

    let result = collection;
    if (fixedId) {
      await dbService.mutate('collections', [fixedId], ([current]) => {
        if (!current) return [collection];
        result = current;
        return [];
      });
      if (result !== collection) return result;
    } else {
      result = await dbService.addCollection(collection);
    }

    this.immediateDualSync();

    return result;
  }

  /**
   * Read-modify-write one collection inside a single transaction.
   * `change(current)` returns the fields to overwrite, or null to leave the
   * collection untouched. Compute the new value from `current`, never from a
   * copy read earlier: a sync may have merged in tabs from another device in
   * between, and writing back an older tab list would delete them.
   */
  async _changeCollection(id, change) {
    await this.init();
    let changed = false;
    let result;
    await dbService.mutate('collections', [id], ([current]) => {
      if (!current) throw new Error(`Collection with id ${id} not found`);
      const patch = change(current);
      if (!patch) {
        result = current;
        return [];
      }
      changed = true;
      result = touched({ ...current, ...patch });
      return [result];
    });

    if (changed) this.immediateDualSync();

    return result;
  }

  /**
   * `updates` is either an object of fields to overwrite, or a function
   * `(current) => fields` for changes that depend on the stored value
   * (anything that edits `tabs`).
   */
  async updateCollection(id, updates) {
    return this._changeCollection(id, (current) =>
      typeof updates === 'function' ? updates(current) : updates
    );
  }

  /**
   * Remember the order collections are shown in. This is a display setting
   * of this device: it is stored on the records but not uploaded (the cloud
   * has nowhere to keep it), so it does not mark them as changed.
   */
  async setCollectionOrder(orderedIds) {
    await this.init();
    for (let index = 0; index < orderedIds.length; index += 1) {
      await dbService.mutate('collections', [orderedIds[index]], ([current]) =>
        (current && current.position !== index ? [{ ...current, position: index }] : [])
      );
    }
  }

  async deleteCollection(id) {
    await this.init();
    if (await this._removeCollection(id)) this.immediateDualSync();
  }

  /**
   * Delete a collection here and, where needed, queue its delete in the
   * cloud. Resolves with whether there is something to sync.
   */
  async _removeCollection(id) {
    // A collection that never left this device has nothing to delete in the
    // cloud. Queuing a delete for it anyway is not harmless: another device
    // may have created a collection with the same id on its own ("Quick
    // saves" has one id per account), and the queued delete would remove
    // that one. The check and the delete are one transaction, so a sync
    // that is just starting to upload the collection cannot slip between.
    const localOnly = await dbService.deleteIf(
      'collections',
      id,
      (current) => Boolean(current) && current.neverUploaded === true
    );
    if (localOnly) return false;

    // Remember the delete first: until the cloud copy is gone, a pull must
    // not bring this collection back.
    const current = await dbService.getCollection(id);
    const unconfirmed = current?.uploadUnconfirmed === true;
    await addCollectionDelete(id, unconfirmed ? (current.tabs || []).map((t) => t.id) : null);
    await dbService.deleteCollection(id);
    return true;
  }

  /**
   * Restore a previously-captured collection snapshot under its original id
   * (undo of a delete).
   */
  async restoreCollection(snapshot) {
    await this.init();
    const pending = await getPendingDeletes();
    const wasQueued = pending.collections.includes(snapshot.id);
    const wasUnconfirmed = Boolean(pending.unconfirmed[snapshot.id]);
    // The entry goes first: while it is listed, a sync treats the collection
    // as deleted.
    await clearCollectionDelete(snapshot.id);

    // The snapshot may be older than the upload of this collection. That a
    // cloud delete was queued says the cloud had (or may have had) it.
    const { neverUploaded, uploadUnconfirmed, ...fields } = snapshot;
    const toInsert = touched({
      ...fields,
      ...(neverUploaded && !wasQueued ? { neverUploaded } : {}),
      ...(wasUnconfirmed ? { uploadUnconfirmed: true } : {}),
      tabs: Array.isArray(snapshot.tabs) ? [...snapshot.tabs] : [],
      // The cloud delete may have run, fully or halfway (tabs gone, row
      // still there). Claim to know nothing about the cloud copy, so the
      // next sync uploads every tab instead of reading the missing ones as
      // "removed on another device".
      syncBase: [],
    });
    await dbService.mutate('collections', [toInsert.id], () => [toInsert]);
    this.immediateDualSync();
    return toInsert;
  }

  async addTabToCollection(collectionId, tab) {
    const tabToAdd = {
      id: generateUuid(),
      url: tab.url,
      title: tab.title,
      favicon: tab.favIconUrl || tab.favicon || '',
      addedAt: Date.now()
    };

    return this.addTabsToCollection(collectionId, [tabToAdd]);
  }

  /** Append already-formatted tab records (`{ id, url, title, favicon }`). */
  async addTabsToCollection(collectionId, tabs) {
    return this._changeCollection(collectionId, (collection) => ({
      tabs: [...(collection.tabs || []), ...stamped(tabs)],
    }));
  }

  async removeTabFromCollection(tabId, collectionId) {
    return this._changeCollection(collectionId, (collection) => {
      const tabs = collection.tabs || [];
      const remaining = tabs.filter((tab) => tab.id !== tabId);
      return remaining.length === tabs.length ? null : { tabs: remaining };
    });
  }

  /**
   * Move a tab to a new position within the same collection.
   * `newIndex` is clamped to the valid range.
   * No-op if `tabId` isn't in the collection or already at `newIndex`.
   */
  async reorderTabInCollection(collectionId, tabId, newIndex) {
    return this._changeCollection(collectionId, (collection) => {
      const tabs = Array.isArray(collection.tabs) ? [...collection.tabs] : [];
      const currentIndex = tabs.findIndex((t) => t.id === tabId);
      if (currentIndex === -1) return null;

      const [tab] = tabs.splice(currentIndex, 1);
      const clamped = Math.max(0, Math.min(newIndex, tabs.length));
      if (clamped === currentIndex) return null;

      tabs.splice(clamped, 0, tab);
      return { tabs };
    });
  }

  async moveTabBetweenCollections(sourceCollectionId, targetCollectionId, tabId, targetIndex = null) {
    await this.init();

    if (sourceCollectionId === targetCollectionId) {
      const collection = await dbService.getCollection(sourceCollectionId);
      const index = targetIndex === null || targetIndex === undefined
        ? (collection?.tabs || []).length
        : targetIndex;
      return this.reorderTabInCollection(sourceCollectionId, tabId, index);
    }

    // Both collections change in one transaction: the tab is never in
    // neither of them, whatever else is writing at the same time.
    const [, result] = await dbService.mutate(
      'collections',
      [sourceCollectionId, targetCollectionId],
      ([sourceCollection, targetCollection]) => {
        if (!sourceCollection) throw new Error(`Source collection with id ${sourceCollectionId} not found`);
        if (!targetCollection) throw new Error(`Target collection with id ${targetCollectionId} not found`);

        const sourceTabs = sourceCollection.tabs || [];
        const tabToMove = sourceTabs.find((tab) => tab.id === tabId);
        if (!tabToMove) throw new Error(`Tab with id ${tabId} not found in source collection`);

        // Insert into target collection. If `targetIndex` is null, append;
        // otherwise insert at the clamped position.
        const targetTabs = [...(targetCollection.tabs || [])];
        if (targetIndex === null || targetIndex === undefined) {
          targetTabs.push(tabToMove);
        } else {
          const clamped = Math.max(0, Math.min(targetIndex, targetTabs.length));
          targetTabs.splice(clamped, 0, tabToMove);
        }

        return [
          touched({ ...sourceCollection, tabs: sourceTabs.filter((tab) => tab.id !== tabId) }),
          touched({ ...targetCollection, tabs: targetTabs }),
        ];
      }
    );

    this.immediateDualSync();

    return result;
  }

  // Settings methods
  async getSettings() {
    await this.init();
    return dbService.getSettings();
  }

  async updateSettings(updates) {
    await this.init();
    const settings = await dbService.getSettings();
    const updatedSettings = { ...settings, ...updates };
    return dbService.updateSettings(updatedSettings);
  }

  // Search method
  async search(query) {
    await this.init();
    return dbService.search(query);
  }

  // Import/Export methods
  async exportData() {
    await this.init();
    const spaces = await dbService.getSpaces();
    const collections = await dbService.getCollections();
    const settings = await dbService.getSettings();

    return {
      spaces: spaces.map(withoutSyncFields),
      collections: collections.map(withoutSyncFields),
      settings,
      exportDate: new Date().toISOString()
    };
  }

  async importData(data) {
    checkImport(data);
    await this.init();

    // Get existing data for duplicate detection
    const existingSpaces = await dbService.getSpaces();
    const existingCollections = await dbService.getCollections();

    // Create maps for quick lookup
    const existingSpacesByName = {};
    const existingSpacesById = {};
    for (const space of existingSpaces) {
      existingSpacesByName[space.name.toLowerCase()] = space;
      existingSpacesById[space.id] = space;
    }

    const existingCollectionsById = {};
    for (const collection of existingCollections) {
      existingCollectionsById[collection.id] = collection;
    }
    // A collection imported earlier may live under a new id by now.
    for (const collection of existingCollections) {
      const source = collection.importSourceId;
      if (source && !existingCollectionsById[source]) existingCollectionsById[source] = collection;
    }

    let result;

    // Determine the format and process accordingly
    if (data.groups && Array.isArray(data.groups)) {
      // This is the custom format with groups, lists, and cards
      result = await this._importCustomFormat(data, existingSpacesByName, existingCollectionsById);
    } else if (data.spaces && data.collections) {
      // Create a map of old space IDs to new space IDs for handling old export formats
      const spaceIdMap = {};

      // Import spaces (skip duplicates by name)
      let spacesAdded = 0;
      for (const space of data.spaces) {
        const spaceName = space.name.toLowerCase();
        let targetSpace;

        if (existingSpacesByName[spaceName]) {
          // Space with this name already exists
          targetSpace = existingSpacesByName[spaceName];
        } else if (existingSpacesById[space.id]) {
          // Same space under a newer name (renamed since the export).
          targetSpace = existingSpacesById[space.id];
        } else {
          // Create new space with default icon if not provided
          const spaceToAdd = touched({
            ...withoutSyncFields(space),
            id: isUuid(space.id) ? space.id : generateUuid(),
            icon: space.icon || 'briefcase'
          });
          await dbService.addSpace(spaceToAdd);
          targetSpace = spaceToAdd;
          existingSpacesByName[spaceName] = spaceToAdd;
          existingSpacesById[spaceToAdd.id] = spaceToAdd;
          spacesAdded++;
        }

        // Map old space ID to new space ID (for old export formats)
        spaceIdMap[space.id] = targetSpace.id;
      }

      // Import collections (skip duplicates by ID, merge tabs)
      let collectionsAdded = 0;
      let tabsAdded = 0;
      for (const collection of data.collections) {
        const existingCollection = collection.id ? existingCollectionsById[collection.id] : undefined;

        // Handle space ID mapping for old export formats
        let collectionSpaceId = collection.spaceId;
        if (spaceIdMap[collectionSpaceId]) {
          collectionSpaceId = spaceIdMap[collectionSpaceId];
        }

        // Verify the space exists, if not find a default space
        if (!existingSpacesById[collectionSpaceId]) {
          // Try to find a space by name from the imported spaces
          const importedSpace = data.spaces.find(s => s.id === collection.spaceId);
          if (importedSpace && existingSpacesByName[importedSpace.name.toLowerCase()]) {
            collectionSpaceId = existingSpacesByName[importedSpace.name.toLowerCase()].id;
          } else {
            // Not filed under a workspace we know: use the first one.
            const fallback = existingSpaces[0] || Object.values(existingSpacesById)[0] || (await this.ensureDefaultSpace());
            existingSpacesById[fallback.id] = fallback;
            collectionSpaceId = fallback.id;
          }
        }

        if (existingCollection) {
          // Collection exists - merge tabs (avoid duplicates by URL)
          let added = 0;
          await dbService.mutate('collections', [existingCollection.id], ([current]) => {
            if (!current) return [];
            const existingTabUrls = new Set(
              (current.tabs || []).map(t => String(t.url || '').toLowerCase())
            );
            const newTabs = freshTabs(collection.tabs).filter(
              tab => !existingTabUrls.has(tab.url.toLowerCase())
            );
            added = newTabs.length;
            if (added === 0) return [];
            return [touched({ ...current, tabs: [...(current.tabs || []), ...newTabs] })];
          });
          tabsAdded += added;
        } else {
          // Not on this device: add it under the id in the file, so a backup
          // of this account's own data lines up with the cloud copy (the
          // first sync then pairs the tabs by URL; `syncBase` stays unset
          // for that). `importSourceId` remembers the file's id: if that id
          // turns out to belong to another account, the sync gives the
          // collection a new one, and a second import of the same file
          // still finds it. An id the cloud cannot store is replaced now.
          const safeTabs = freshTabs(collection.tabs);
          const keepsId = isUuid(collection.id);
          const collectionToAdd = touched({
            ...withoutSyncFields(collection),
            id: keepsId ? collection.id : generateUuid(),
            name: String(collection.name || '').trim() || 'Untitled',
            ...(collection.id ? { importSourceId: collection.id } : {}),
            ...(keepsId ? {} : { syncBase: [], neverUploaded: true }),
            tabs: safeTabs,
            spaceId: collectionSpaceId
          });
          // Deleted here a moment ago, and now wanted back: the delete that
          // is still waiting for the cloud must not take the import with it.
          if (keepsId) await clearCollectionDelete(collection.id);
          await dbService.addCollection(collectionToAdd);
          if (collection.id) existingCollectionsById[collection.id] = collectionToAdd;
          collectionsAdded++;
          tabsAdded += safeTabs.length;
        }
      }

      // Import settings if available (merge, don't overwrite)
      if (data.settings) {
        const currentSettings = await dbService.getSettings();
        await dbService.updateSettings({ ...currentSettings, ...data.settings });
      }

      result = {
        success: true,
        spacesAdded,
        collectionsAdded,
        tabsAdded,
        message: `Added ${spacesAdded} spaces, ${collectionsAdded} collections, and ${tabsAdded} tabs. Duplicates were skipped.`
      };
    } else {
      throw new Error('Unrecognized data format for import');
    }

    // Upload the imported data now (manual sync, so the page shows the result)
    try {
      chrome.runtime.sendMessage({ action: 'syncTabs' }, (response) => {
        if (chrome.runtime.lastError) {
          console.warn('Failed to sync imported data:', chrome.runtime.lastError.message);
        } else if (response?.error) {
          console.warn('Failed to sync imported data:', response.error);
        }
      });
    } catch (error) {
      console.warn('Failed to trigger sync for imported data:', error.message);
    }

    return result;
  }

  // Private method for importing custom format
  async _importCustomFormat(data, existingSpacesByName = {}, existingCollectionsById = {}) {
    await this.init();

    // Validate data structure
    if (!data.groups || !Array.isArray(data.groups)) {
      throw new Error('Invalid data format: missing or invalid groups array');
    }

    // Track created spaces and collections for reporting
    const stats = {
      spaces: 0,
      collections: 0,
      tabs: 0
    };

    // Process each group (space)
    for (const group of data.groups) {
      if (!group.name || !group.lists || !Array.isArray(group.lists)) {
        continue;
      }

      // Check if space already exists by name
      const spaceName = group.name.toLowerCase();
      let spaceId;

      if (existingSpacesByName[spaceName]) {
        // Use existing space
        spaceId = existingSpacesByName[spaceName].id;
      } else {
        // Create a new space for this group
        spaceId = generateUuid();
        const space = touched({
          id: spaceId,
          name: group.name,
          color: this.getRandomColor(),
          icon: 'briefcase',
          createdAt: Date.now()
        });

        await dbService.addSpace(space);
        existingSpacesByName[spaceName] = space;
        stats.spaces++;
      }

      // Process each list (collection) in the space
      for (const list of group.lists) {
        if (!list.title || !list.cards || !Array.isArray(list.cards)) {
          continue;
        }

        // Format tabs from cards (filter out invalid/unsafe URLs)
        const tabs = list.cards
          .filter(card => card && isWebUrl(card.url))
          .map(card => ({
            id: generateUuid(),
            url: card.url,
            title: card.title || card.url,
            favicon: importedFavicon(card.favicon, card.url),
            description: card.description || '',
            addedAt: Date.now()
          }));

        // Create a unique collection ID
        const collectionId = generateUuid();

        // Check if a collection with similar name exists in this space
        const existingCollectionInSpace = Object.values(existingCollectionsById).find(
          c => c.spaceId === spaceId && (c.name || '').toLowerCase() === list.title.toLowerCase()
        );

        if (existingCollectionInSpace) {
          // Merge tabs into existing collection (avoid duplicates by URL)
          let added = 0;
          await dbService.mutate('collections', [existingCollectionInSpace.id], ([current]) => {
            if (!current) return [];
            const existingTabUrls = new Set(
              (current.tabs || []).map(t => String(t.url || '').toLowerCase())
            );
            const newTabs = tabs.filter(tab => !existingTabUrls.has(tab.url.toLowerCase()));
            added = newTabs.length;
            if (added === 0) return [];
            return [touched({ ...current, tabs: [...(current.tabs || []), ...newTabs] })];
          });
          stats.tabs += added;
        } else {
          // Create new collection
          const collection = touched({
            id: collectionId,
            name: list.title,
            tabs,
            spaceId,
            createdAt: Date.now(),
            syncBase: [],
            neverUploaded: true
          });

          await dbService.addCollection(collection);
          existingCollectionsById[collectionId] = collection;
          stats.collections++;
          stats.tabs += tabs.length;
        }
      }
    }

    return stats;
  }

  // Helper method to generate random colors for spaces
  getRandomColor() {
    const colors = [
      '#914CE6', // Primary purple
      '#4ECDC4', // Accent teal
      '#FF6B6B', // Red
      '#FFD166', // Yellow
      '#06D6A0', // Green
      '#118AB2', // Blue
      '#5E60CE', // Indigo
      '#7209B7', // Violet
      '#F72585', // Pink
      '#3A86FF'  // Light blue
    ];

    return colors[Math.floor(Math.random() * colors.length)];
  }
}

// Create and export a singleton instance
const dataService = new DataService();
export default dataService;
