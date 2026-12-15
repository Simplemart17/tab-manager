// In-memory stand-ins for Supabase, IndexedDB and chrome.storage, so the sync
// engine can be exercised end to end without a browser or a network.

import { randomUUID } from 'node:crypto';

const clone = (value) => (value === undefined ? undefined : structuredClone(value));

// ---------------------------------------------------------------------------
// Cloud
// ---------------------------------------------------------------------------

const PRIMARY_KEY = {
  workspaces: 'id',
  collections: 'id',
  tabs: 'id',
  user_settings: 'user_id',
  profiles: 'user_id',
  tab_history: 'id',
  deleted_items: 'user_id,item_id',
};

export class FakeCloud {
  /**
   * @param {object} [options]
   * @param {number} [options.maxRows] rows the server returns per response
   * @param {boolean} [options.deletedItems] whether the `deleted_items`
   *   table exists (it is optional for the extension)
   * @param {boolean} [options.cascadeDeletes] deleting a collection removes
   *   its tabs too (ON DELETE CASCADE) instead of being refused while it
   *   still has tabs
   */
  constructor({ maxRows = 1000, cascadeDeletes = false, deletedItems = true } = {}) {
    this.maxRows = maxRows;
    this.cascadeDeletes = cascadeDeletes;
    // false: the `deleted_items` migration has not been applied.
    this.deletedItems = deletedItems;
    this.tables = {};
    for (const name of Object.keys(PRIMARY_KEY)) this.tables[name] = [];
    this.hook = null; // async ({ table, op }) => void; may throw
    // Runs after the server did its work; throwing loses the reply.
    this.replyHook = null;
    // Whether the request carries a session. Without one, row-level security
    // shows no rows, changes none, and refuses new ones.
    this.signedIn = () => true;
    // true: ids must be UUIDs, as in a `uuid` column.
    this.strictIds = false;
    this.log = [];
    this.channels = []; // open realtime channels
  }

  rows(table) {
    return this.tables[table];
  }

  tabsOf(collectionId) {
    return this.tables.tabs
      .filter((t) => t.collection_id === collectionId)
      .sort((a, b) => a.order_index - b.order_index);
  }

  client() {
    return {
      // Kept on the device, so it is known without reaching the server.
      auth: { getSession: async () => ({ data: { session: this.storedSession ?? null } }) },
      from: (table) => new Query(this, table),
      channel: (name) => {
        const channel = new FakeChannel(name);
        this.channels.push(channel);
        return channel;
      },
      removeChannel: (channel) => {
        channel.removed = true;
        this.channels = this.channels.filter((c) => c !== channel);
      },
    };
  }
}

/** A realtime channel: tests deliver changes and connection states by hand. */
export class FakeChannel {
  constructor(name) {
    this.name = name;
    this.bindings = [];
    this.onStatus = null;
    this.removed = false;
  }

  on(type, filter, callback) {
    this.bindings.push({ type, filter, callback });
    return this;
  }

  subscribe(onStatus) {
    this.onStatus = onStatus;
    return this;
  }

  /** The server reports a connection state (SUBSCRIBED, CHANNEL_ERROR, ...). */
  status(status, error) {
    this.onStatus?.(status, error);
  }

  /** The server reports a changed row. */
  emit(event) {
    this.bindings
      .filter((b) => b.type === 'postgres_changes' && b.filter.event === event)
      .forEach((b) => b.callback({ eventType: event }));
  }

  /** The server sends a system message (e.g. "nothing to subscribe to"). */
  system(payload) {
    this.bindings.filter((b) => b.type === 'system').forEach((b) => b.callback(payload));
  }
}

class Query {
  constructor(cloud, table) {
    this.cloud = cloud;
    this.table = table;
    this.op = 'select';
    this.filters = [];
    this.orderBy = null;
    this.limitTo = null;
    this.payload = null;
    this.options = {};
    this.returning = false;
    this.shape = 'many';
  }

  select() {
    if (this.op !== 'select') this.returning = true;
    return this;
  }
  insert(payload) { this.op = 'insert'; this.payload = payload; return this; }
  upsert(payload, options = {}) { this.op = 'upsert'; this.payload = payload; this.options = options; return this; }
  update(payload) { this.op = 'update'; this.payload = payload; return this; }
  delete() { this.op = 'delete'; return this; }

  eq(column, value) { this.filters.push((row) => row[column] === value); return this; }
  in(column, values) { this.filters.push((row) => values.includes(row[column])); return this; }
  gt(column, value) { this.filters.push((row) => row[column] > value); return this; }
  lt(column, value) { this.filters.push((row) => row[column] < value); return this; }
  order(column, { ascending = true } = {}) { this.orderBy = { column, ascending }; return this; }
  limit(count) { this.limitTo = count; return this; }
  maybeSingle() { this.shape = 'maybeSingle'; return this; }
  single() { this.shape = 'single'; return this; }

  then(resolve, reject) {
    return this.run().then(resolve, reject);
  }

  async run() {
    const answer = await this.execute();
    if (this.cloud.replyHook) await this.cloud.replyHook({ table: this.table, op: this.op });
    return answer;
  }

  async execute() {
    const { cloud, table } = this;
    cloud.log.push(`${this.op}:${table}`);
    if (cloud.hook) await cloud.hook({ table, op: this.op });

    if (table === 'deleted_items' && !cloud.deletedItems) {
      return {
        data: null,
        error: { code: 'PGRST205', message: "Could not find the table 'public.deleted_items' in the schema cache" },
      };
    }

    const rows = cloud.tables[table];
    const match = (row) => this.filters.every((f) => f(row));
    const fail = (message) => ({
      data: null,
      error: {
        message,
        ...(message.includes('foreign key') ? { code: '23503' } : {}),
        ...(message.includes('row-level security') ? { code: '42501' } : {}),
        ...(message.includes('invalid input syntax') ? { code: '22P02' } : {}),
      },
    });

    if (!cloud.signedIn()) {
      return this.op === 'insert' || this.op === 'upsert'
        ? fail('new row violates row-level security policy')
        : this.finish([]);
    }

    if (this.op === 'select') {
      let out = rows.filter(match);
      if (this.orderBy) {
        const { column, ascending } = this.orderBy;
        out = [...out].sort((a, b) => (a[column] < b[column] ? -1 : a[column] > b[column] ? 1 : 0));
        if (!ascending) out.reverse();
      }
      // The server caps every response, whatever the client asks for.
      out = out.slice(0, Math.min(this.limitTo ?? Infinity, cloud.maxRows));
      return this.finish(out);
    }

    if (this.op === 'insert' || this.op === 'upsert') {
      const list = Array.isArray(this.payload) ? this.payload : [this.payload];
      const keyColumns = (this.options.onConflict || PRIMARY_KEY[table]).split(',');
      const keyOf = (row) => keyColumns.map((column) => row[column]).join('|');
      const written = [];
      const seen = new Set();
      for (const input of list) {
        const row = { ...input };
        if (keyColumns.length === 1 && row[keyColumns[0]] === undefined) row[keyColumns[0]] = randomUUID();
        if (table !== 'tab_history' && seen.has(keyOf(row))) {
          return fail('ON CONFLICT DO UPDATE command cannot affect row a second time');
        }
        seen.add(keyOf(row));
        if (cloud.strictIds && PRIMARY_KEY[table] === 'id' && !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(row.id)) {
          return fail(`invalid input syntax for type uuid: "${row.id}"`);
        }
        if (table === 'tabs' && !cloud.tables.collections.some((c) => c.id === row.collection_id)) {
          return fail('insert or update on table "tabs" violates foreign key constraint');
        }
        if (table === 'collections' && !cloud.tables.workspaces.some((w) => w.id === row.workspace_id)) {
          return fail('insert or update on table "collections" violates foreign key constraint');
        }
        const existing = rows.find((r) => keyOf(r) === keyOf(row));
        if (existing) {
          if (this.op === 'insert') return fail('duplicate key value violates unique constraint');
          if (existing.user_id && row.user_id && existing.user_id !== row.user_id) {
            return fail('new row violates row-level security policy');
          }
          Object.assign(existing, row);
          written.push(existing);
        } else {
          rows.push(row);
          written.push(row);
        }
      }
      return this.finish(written);
    }

    if (this.op === 'update') {
      const hit = rows.filter(match);
      if (table === 'collections' && this.payload.workspace_id &&
          !cloud.tables.workspaces.some((w) => w.id === this.payload.workspace_id)) {
        return fail('update on table "collections" violates foreign key constraint');
      }
      hit.forEach((row) => Object.assign(row, this.payload));
      return this.finish(hit);
    }

    if (this.op === 'delete') {
      const hit = rows.filter(match);
      if (table === 'collections' && cloud.cascadeDeletes) {
        const gone = new Set(hit.map((c) => c.id));
        cloud.tables.tabs = cloud.tables.tabs.filter((t) => !gone.has(t.collection_id));
      } else if (table === 'collections' && hit.some((c) => cloud.tables.tabs.some((t) => t.collection_id === c.id))) {
        return fail('update or delete on table "collections" violates foreign key constraint on table "tabs"');
      }
      if (table === 'workspaces' && hit.some((w) => cloud.tables.collections.some((c) => c.workspace_id === w.id))) {
        return fail('update or delete on table "workspaces" violates foreign key constraint on table "collections"');
      }
      cloud.tables[table] = rows.filter((row) => !hit.includes(row));
      return this.finish(hit);
    }

    throw new Error(`unsupported op ${this.op}`);
  }

  finish(rows) {
    const data = clone(rows);
    if (this.shape === 'maybeSingle') {
      return data.length > 1
        ? { data: null, error: { message: 'JSON object requested, multiple (or no) rows returned' } }
        : { data: data[0] ?? null, error: null };
    }
    if (this.shape === 'single') {
      return data.length === 1
        ? { data: data[0], error: null }
        : { data: null, error: { message: 'expected exactly one row' } };
    }
    if (this.op !== 'select' && !this.returning) return { data: null, error: null };
    return { data, error: null };
  }
}

// ---------------------------------------------------------------------------
// One browser profile: an IndexedDB-like store plus chrome.storage.local
// ---------------------------------------------------------------------------

export class Device {
  constructor(name) {
    this.name = name;
    this.stores = { spaces: new Map(), collections: new Map(), settings: new Map() };
    this.storage = {};
  }

  collection(id) {
    return clone(this.stores.collections.get(id));
  }

  collections() {
    return [...this.stores.collections.values()].map(clone);
  }

  spaces() {
    return [...this.stores.spaces.values()].map(clone);
  }

  /** Seed a record the way an older version of the extension stored it. */
  putRaw(store, record) {
    this.stores[store].set(record.id, clone(record));
  }
}

/**
 * A `dbService` replacement that reads and writes whichever device is
 * current, with the same method surface as app/services/db.js.
 */
export function createDbService(getDevice) {
  const store = (name) => getDevice().stores[name];
  const db = {
    async init() {},
    async getAll(name) { return [...store(name).values()].map(clone); },
    async get(name, id) { return clone(store(name).get(id)); },
    async add(name, item) {
      if (store(name).has(item.id)) throw new Error(`Error adding to ${name}: key already exists`);
      store(name).set(item.id, clone(item));
      return item;
    },
    async update(name, item) { store(name).set(item.id, clone(item)); return item; },
    async delete(name, id) { store(name).delete(id); return true; },
    async clear(name) { store(name).clear(); return true; },
    async mutate(name, ids, fn) {
      // Synchronous between read and write, like a single IDB transaction.
      const target = store(name);
      const output = fn(ids.map((id) => clone(target.get(id))));
      (output || []).forEach((record) => { if (record) target.set(record.id, clone(record)); });
      return output;
    },
    async deleteIf(name, id, predicate) {
      const target = store(name);
      if (!target.has(id) || !predicate(clone(target.get(id)))) return false;
      target.delete(id);
      return true;
    },
    async replace(name, id, fn) {
      const target = store(name);
      const replacement = (target.has(id) && fn(clone(target.get(id)))) || null;
      if (replacement) {
        target.delete(id);
        target.set(replacement.id, clone(replacement));
      }
      return replacement;
    },
    getSpaces() { return db.getAll('spaces'); },
    getSpace(id) { return db.get('spaces', id); },
    addSpace(space) { return db.add('spaces', space); },
    updateSpace(space) { return db.update('spaces', space); },
    deleteSpace(id) { return db.delete('spaces', id); },
    getCollections() { return db.getAll('collections'); },
    getCollection(id) { return db.get('collections', id); },
    async getCollectionsBySpace(spaceId) {
      return (await db.getAll('collections')).filter((c) => c.spaceId === spaceId);
    },
    addCollection(collection) { return db.add('collections', collection); },
    updateCollection(collection) { return db.update('collections', collection); },
    deleteCollection(id) { return db.delete('collections', id); },
    async getSettings() {
      return (await db.get('settings', 'userSettings')) || { id: 'userSettings', theme: 'dark', autoSaveEnabled: true };
    },
    updateSettings(settings) { return db.update('settings', { ...settings, id: 'userSettings' }); },
  };
  return db;
}

export function createChrome(getDevice) {
  const storage = () => getDevice().storage;
  return {
    runtime: {
      id: 'test',
      lastError: undefined,
      sendMessage: (_message, callback) => { if (callback) callback({ success: true }); },
      getURL: (path) => path,
    },
    storage: {
      local: {
        async get(keys) {
          const out = {};
          for (const key of Array.isArray(keys) ? keys : [keys]) {
            if (key in storage()) out[key] = clone(storage()[key]);
          }
          return out;
        },
        async set(values) { Object.assign(storage(), clone(values)); },
        async remove(keys) {
          for (const key of Array.isArray(keys) ? keys : [keys]) delete storage()[key];
        },
      },
    },
  };
}
