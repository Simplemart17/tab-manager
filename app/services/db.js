// app/services/db.js
class IndexedDBService {
  constructor() {
    this.dbName = 'TabManager';
    this.dbVersion = 1;
    this.db = null;
    this._opening = null;
  }

  async init() {
    if (this.db) return this.db;
    if (this._opening) return this._opening;

    this._opening = new Promise((resolve, reject) => {
      const request = indexedDB.open(this.dbName, this.dbVersion);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;

        // Create object stores if they don't exist
        if (!db.objectStoreNames.contains('spaces')) {
          const spacesStore = db.createObjectStore('spaces', { keyPath: 'id' });
          spacesStore.createIndex('name', 'name', { unique: false });
        }

        if (!db.objectStoreNames.contains('collections')) {
          const collectionsStore = db.createObjectStore('collections', { keyPath: 'id' });
          collectionsStore.createIndex('spaceId', 'spaceId', { unique: false });
          collectionsStore.createIndex('name', 'name', { unique: false });
        }

        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'id' });
        }
      };

      request.onsuccess = (event) => {
        const db = event.target.result;
        // The browser can close the connection underneath us (storage
        // pressure, version change from another context). Forget the handle
        // so the next call reopens instead of failing forever.
        db.onclose = () => { if (this.db === db) this.db = null; };
        db.onversionchange = () => {
          db.close();
          if (this.db === db) this.db = null;
        };
        this.db = db;
        this._opening = null;
        resolve(db);
      };

      request.onerror = (event) => {
        this._opening = null;
        reject(new Error(`Database error: ${event.target.error}`));
      };
    });

    return this._opening;
  }

  // Open a transaction, reopening the database once if the cached
  // connection has gone away.
  async _transaction(storeNames, mode) {
    await this.init();
    try {
      return this.db.transaction(storeNames, mode);
    } catch (error) {
      this.db = null;
      await this.init();
      return this.db.transaction(storeNames, mode);
    }
  }

  // Spaces CRUD operations
  async getSpaces() {
    return this.getAll('spaces');
  }

  async getSpace(id) {
    return this.get('spaces', id);
  }

  async addSpace(space) {
    return this.add('spaces', space);
  }

  async updateSpace(space) {
    return this.update('spaces', space);
  }

  async deleteSpace(id) {
    return this.delete('spaces', id);
  }

  // Collections CRUD operations
  async getCollections() {
    return this.getAll('collections');
  }

  async getCollectionsBySpace(spaceId) {
    const transaction = await this._transaction(['collections'], 'readonly');
    return new Promise((resolve, reject) => {
      const store = transaction.objectStore('collections');
      const index = store.index('spaceId');
      const request = index.getAll(spaceId);

      request.onsuccess = () => {
        resolve(request.result);
      };

      request.onerror = (event) => {
        reject(new Error(`Error getting collections by space: ${event.target.error}`));
      };
    });
  }

  async getCollection(id) {
    return this.get('collections', id);
  }

  async addCollection(collection) {
    return this.add('collections', collection);
  }

  async updateCollection(collection) {
    return this.update('collections', collection);
  }

  async deleteCollection(id) {
    return this.delete('collections', id);
  }

  // Settings operations
  async getSettings() {
    const settings = await this.get('settings', 'userSettings');
    if (!settings) {
      const defaultSettings = {
        id: 'userSettings',
        theme: 'dark',
        autoSaveEnabled: true
      };
      await this.update('settings', defaultSettings);
      return defaultSettings;
    }
    return settings;
  }

  async updateSettings(settings) {
    return this.update('settings', { ...settings, id: 'userSettings' });
  }

  // Generic CRUD operations
  async getAll(storeName) {
    const transaction = await this._transaction([storeName], 'readonly');
    return new Promise((resolve, reject) => {
      const request = transaction.objectStore(storeName).getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = (event) => {
        reject(new Error(`Error getting all from ${storeName}: ${event.target.error}`));
      };
    });
  }

  async get(storeName, id) {
    const transaction = await this._transaction([storeName], 'readonly');
    return new Promise((resolve, reject) => {
      const request = transaction.objectStore(storeName).get(id);
      request.onsuccess = () => resolve(request.result);
      request.onerror = (event) => {
        reject(new Error(`Error getting from ${storeName}: ${event.target.error}`));
      };
    });
  }

  // Writes resolve when the transaction commits, not when the request
  // succeeds, so a resolved promise means the data is actually stored.
  async _write(storeName, label, run, result) {
    const transaction = await this._transaction([storeName], 'readwrite');
    return new Promise((resolve, reject) => {
      const fail = (event) => {
        const cause = transaction.error || (event && event.target && event.target.error);
        reject(new Error(`Error ${label} ${storeName}: ${cause}`));
      };
      transaction.oncomplete = () => resolve(result);
      transaction.onerror = fail;
      transaction.onabort = fail;
      run(transaction.objectStore(storeName));
    });
  }

  async add(storeName, item) {
    return this._write(storeName, 'adding to', (store) => store.add(item), item);
  }

  async update(storeName, item) {
    return this._write(storeName, 'updating in', (store) => store.put(item), item);
  }

  async delete(storeName, id) {
    return this._write(storeName, 'deleting from', (store) => store.delete(id), true);
  }

  async clear(storeName) {
    return this._write(storeName, 'clearing', (store) => store.clear(), true);
  }

  /**
   * Atomic read-modify-write. Reads the records for `ids` and calls
   * `fn(records)` inside one readwrite transaction (missing records are
   * `undefined`). `fn` returns an array of records to store; falsy entries
   * are skipped, and returning nothing writes nothing. Because the read and
   * the write share a transaction, no other context (popup, new tab page,
   * service worker) can slip a write in between them.
   * Resolves with whatever `fn` returned once the transaction commits.
   */
  async mutate(storeName, ids, fn) {
    const transaction = await this._transaction([storeName], 'readwrite');
    return new Promise((resolve, reject) => {
      const store = transaction.objectStore(storeName);
      const current = new Array(ids.length);
      let pending = ids.length;
      let output;
      let failure = null;

      const apply = () => {
        try {
          output = fn(current);
          (output || []).forEach((record) => {
            if (record) store.put(record);
          });
        } catch (error) {
          failure = error;
          transaction.abort();
        }
      };

      transaction.oncomplete = () => resolve(output);
      transaction.onerror = () => {
        if (!failure) failure = transaction.error;
      };
      transaction.onabort = () => {
        reject(failure || transaction.error || new Error(`Transaction on ${storeName} aborted`));
      };

      if (pending === 0) {
        apply();
        return;
      }
      ids.forEach((id, i) => {
        const request = store.get(id);
        request.onsuccess = () => {
          current[i] = request.result;
          pending -= 1;
          if (pending === 0) apply();
        };
      });
    });
  }

  /**
   * Delete a record only if `predicate(record)` is true for it as it is
   * right now. The check and the delete share one transaction.
   * Resolves with whether the record was deleted.
   */
  async deleteIf(storeName, id, predicate) {
    const transaction = await this._transaction([storeName], 'readwrite');
    return new Promise((resolve, reject) => {
      const store = transaction.objectStore(storeName);
      let deleted = false;
      let failure = null;
      const request = store.get(id);
      request.onsuccess = () => {
        try {
          if (request.result !== undefined && predicate(request.result)) {
            store.delete(id);
            deleted = true;
          }
        } catch (error) {
          failure = error;
          transaction.abort();
        }
      };
      transaction.oncomplete = () => resolve(deleted);
      transaction.onerror = () => {
        if (!failure) failure = transaction.error;
      };
      transaction.onabort = () => {
        reject(failure || transaction.error || new Error(`Transaction on ${storeName} aborted`));
      };
    });
  }

  /**
   * Replace a record by one with a different id. `fn(record)` returns the
   * new record, or nothing to leave everything as it is. Both halves share
   * one transaction, so the data is never in neither place.
   * Resolves with the new record, or null when nothing was replaced.
   */
  async replace(storeName, id, fn) {
    const transaction = await this._transaction([storeName], 'readwrite');
    return new Promise((resolve, reject) => {
      const store = transaction.objectStore(storeName);
      let replacement = null;
      let failure = null;
      const request = store.get(id);
      request.onsuccess = () => {
        try {
          replacement = (request.result !== undefined && fn(request.result)) || null;
          if (replacement) {
            store.delete(id);
            store.put(replacement);
          }
        } catch (error) {
          failure = error;
          transaction.abort();
        }
      };
      transaction.oncomplete = () => resolve(replacement);
      transaction.onerror = () => {
        if (!failure) failure = transaction.error;
      };
      transaction.onabort = () => {
        reject(failure || transaction.error || new Error(`Transaction on ${storeName} aborted`));
      };
    });
  }

  // Search functionality
  async search(query) {
    const collections = await this.getAll('collections');
    const results = {
      collections: [],
      tabs: []
    };

    const lowerQuery = query.toLowerCase();

    // Search in collection names
    results.collections = collections.filter(collection =>
      (collection.name || '').toLowerCase().includes(lowerQuery)
    );

    // Search in tabs
    collections.forEach(collection => {
      if (!collection.tabs) return;

      const matchingTabs = collection.tabs.filter(tab =>
        (tab.title || '').toLowerCase().includes(lowerQuery) ||
        (tab.url || '').toLowerCase().includes(lowerQuery)
      );

      if (matchingTabs.length > 0) {
        results.tabs.push(...matchingTabs.map(tab => ({
          ...tab,
          collectionId: collection.id,
          collectionName: collection.name
        })));
      }
    });

    return results;
  }
}

// Create and export a singleton instance
const dbService = new IndexedDBService();
export default dbService;
