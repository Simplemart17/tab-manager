// Rules for saving a page from the keyboard shortcut or the right-click menu.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  savePage,
  menuEntries,
  findOrCreateQuickSaves,
  quickSavesId,
  titleFromUrl,
  QUICK_SAVES_NAME,
} from '../app/services/quick-save.js';
import { uuidFromName } from '../app/utils/uuid.js';
import { isWebUrl } from '../app/utils/domain.js';

const USER = '00000000-0000-4000-8000-000000000001';
const OTHER_USER = '00000000-0000-4000-8000-000000000002';

// The handful of data-service methods quick-save uses, kept in memory.
function fakeData({ spaces = [], collections = [] } = {}) {
  let nextId = 1;
  const data = {
    spaces: spaces.map((s) => ({ ...s })),
    collections: collections.map((c) => ({ tabs: [], ...c })),
    async getSpaces() { return data.spaces; },
    async getCollections() { return data.collections; },
    async getCollection(id) { return data.collections.find((c) => c.id === id); },
    async ensureDefaultSpace() {
      if (data.spaces.length === 0) data.spaces.push({ id: 'space-default', name: 'Personal' });
      return data.spaces[0];
    },
    async createCollection(name, spaceId, tabs, _note = '', id = null) {
      const collection = { id: id || `new-${nextId++}`, name, spaceId, tabs: [...tabs] };
      data.collections.push(collection);
      return collection;
    },
    async addTabToCollection(collectionId, tab) {
      (await data.getCollection(collectionId)).tabs.push({ url: tab.url, title: tab.title });
    },
  };
  return data;
}

test('only web pages can be saved', () => {
  assert.equal(isWebUrl('https://example.com/a'), true);
  assert.equal(isWebUrl('http://example.com'), true);
  for (const url of ['chrome://extensions', 'file:///etc/hosts', 'javascript:alert(1)', 'about:blank', '', undefined]) {
    assert.equal(isWebUrl(url), false, String(url));
  }
});

test('a page that is not a web page is refused and nothing is created', async () => {
  const data = fakeData({ spaces: [{ id: 's1', name: 'Work' }] });
  assert.deepEqual(await savePage(data, { url: 'chrome://settings', title: 'Settings' }), { status: 'unsupported' });
  assert.deepEqual(await savePage(data, null), { status: 'unsupported' });
  assert.equal(data.collections.length, 0);
});

test('the first quick save creates "Quick saves" in the first workspace', async () => {
  const data = fakeData({ spaces: [{ id: 's1', name: 'Work' }, { id: 's2', name: 'Home' }] });
  const result = await savePage(data, { url: 'https://example.com/', title: 'Example' });
  assert.deepEqual(result, { status: 'saved', collectionName: QUICK_SAVES_NAME });
  assert.equal(data.collections.length, 1);
  assert.equal(data.collections[0].spaceId, 's1');
  assert.deepEqual(data.collections[0].tabs, [{ url: 'https://example.com/', title: 'Example' }]);
});

test('later quick saves reuse the collection, whatever the capitals', async () => {
  const data = fakeData({
    spaces: [{ id: 's1', name: 'Work' }],
    collections: [{ id: 'q', name: 'quick SAVES ', spaceId: 's1' }],
  });
  await savePage(data, { url: 'https://a.example/', title: 'A' });
  await savePage(data, { url: 'https://b.example/', title: 'B' });
  assert.equal(data.collections.length, 1);
  assert.equal(data.collections[0].tabs.length, 2);
});

test('with no workspace at all, a default one is made first', async () => {
  const data = fakeData();
  const collection = await findOrCreateQuickSaves(data);
  assert.equal(data.spaces.length, 1);
  assert.equal(collection.spaceId, data.spaces[0].id);
});

test('an address already in the collection is not added twice', async () => {
  const data = fakeData({
    spaces: [{ id: 's1', name: 'Work' }],
    collections: [{ id: 'c1', name: 'Reading', spaceId: 's1', tabs: [{ url: 'https://example.com/' }] }],
  });
  const result = await savePage(data, { url: 'https://example.com/', title: 'Again' }, 'c1');
  assert.deepEqual(result, { status: 'duplicate', collectionName: 'Reading' });
  assert.equal(data.collections[0].tabs.length, 1);
});

test('saving to a chosen collection adds to that collection only', async () => {
  const data = fakeData({
    spaces: [{ id: 's1', name: 'Work' }],
    collections: [{ id: 'c1', name: 'Reading', spaceId: 's1' }, { id: 'c2', name: 'Later', spaceId: 's1' }],
  });
  const result = await savePage(data, { url: 'https://example.com/x', title: '' }, 'c2');
  assert.deepEqual(result, { status: 'saved', collectionName: 'Later' });
  assert.equal(data.collections[0].tabs.length, 0);
  // A link has no title of its own, so one is made from its address.
  assert.deepEqual(data.collections[1].tabs, [{ url: 'https://example.com/x', title: 'example.com/x' }]);
});

test('a collection deleted since the menu was built falls back to Quick saves', async () => {
  const data = fakeData({ spaces: [{ id: 's1', name: 'Work' }] });
  const result = await savePage(data, { url: 'https://example.com/', title: 'Example' }, 'gone');
  assert.deepEqual(result, { status: 'saved', collectionName: QUICK_SAVES_NAME });
});

test('titleFromUrl drops www and a bare slash', () => {
  assert.equal(titleFromUrl('https://www.example.com/'), 'example.com');
  assert.equal(titleFromUrl('https://example.com/docs/a'), 'example.com/docs/a');
  assert.equal(titleFromUrl('not a url'), 'not a url');
});

test('the menu lists recent collections first, without Quick saves, up to the limit', async () => {
  const data = fakeData({
    spaces: [{ id: 's1', name: 'Work' }],
    collections: [
      { id: 'old', name: 'Old', spaceId: 's1', updatedAt: 1 },
      { id: 'q', name: 'Quick saves', spaceId: 's1', updatedAt: 9 },
      { id: 'new', name: 'New', spaceId: 's1', updatedAt: 5 },
      { id: 'mid', name: 'R&D', spaceId: 's1', createdAt: 3 },
    ],
  });
  assert.deepEqual(await menuEntries(data), {
    quickTitle: 'Quick saves',
    collections: [
      { id: 'new', title: 'New' },
      { id: 'mid', title: 'R&&D' },
      { id: 'old', title: 'Old' },
    ],
  });
  assert.deepEqual((await menuEntries(data, { limit: 1 })).collections.map((c) => c.id), ['new']);
});

test('with several workspaces the menu says which one a collection is in', async () => {
  const data = fakeData({
    spaces: [{ id: 's1', name: 'Work' }, { id: 's2', name: 'Home' }],
    collections: [
      { id: 'a', name: 'Reading', spaceId: 's2', updatedAt: 2 },
      { id: 'b', name: '  ', spaceId: 'missing', updatedAt: 1 },
    ],
  });
  assert.deepEqual((await menuEntries(data)).collections, [
    { id: 'a', title: 'Home / Reading' },
    { id: 'b', title: 'Untitled' },
  ]);
});

test('uuidFromName gives the standard version 5 UUID', async () => {
  // Reference value from RFC 4122 implementations (DNS namespace, "python.org").
  assert.equal(
    await uuidFromName('6ba7b810-9dad-11d1-80b4-00c04fd430c8', 'python.org'),
    '886313e1-3b8a-5372-9b90-0c9aee199e5d'
  );
  await assert.rejects(() => uuidFromName('not-a-uuid', 'x'));
});

test('every device of an account gives "Quick saves" the same id', async () => {
  const laptop = fakeData({ spaces: [{ id: 's1', name: 'Work' }] });
  const desktop = fakeData({ spaces: [{ id: 's9', name: 'Work' }] });
  await savePage(laptop, { url: 'https://a.example/', title: 'A' }, null, USER);
  await savePage(desktop, { url: 'https://b.example/', title: 'B' }, null, USER);

  assert.equal(laptop.collections[0].id, desktop.collections[0].id);
  assert.equal(laptop.collections[0].id, await quickSavesId(USER));
  assert.match(laptop.collections[0].id, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  // Another account gets another id.
  assert.notEqual(await quickSavesId(OTHER_USER), await quickSavesId(USER));
  // Without a usable owner id the collection still gets made, with a random id.
  assert.equal(await quickSavesId(null), null);
  assert.equal(await quickSavesId('not-a-uuid'), null);
});

test('quick saves follow the collection when it is renamed', async () => {
  const data = fakeData({
    spaces: [{ id: 's1', name: 'Work' }],
    collections: [
      { id: 'legacy', name: 'Quick saves', spaceId: 's1', updatedAt: 1 },
      { id: await quickSavesId(USER), name: 'Read later', spaceId: 's1', updatedAt: 2 },
    ],
  });
  const result = await savePage(data, { url: 'https://a.example/', title: 'A' }, null, USER);
  assert.deepEqual(result, { status: 'saved', collectionName: 'Read later' });
  assert.equal(data.collections.length, 2);

  // The menu's own entry carries the new name; the older collection that
  // happens to be called "Quick saves" is listed like any other.
  assert.deepEqual(await menuEntries(data, { ownerId: USER }), {
    quickTitle: 'Read later',
    collections: [{ id: 'legacy', title: 'Quick saves' }],
  });
});

test('a "Quick saves" made before ids were shared keeps being used', async () => {
  const data = fakeData({
    spaces: [{ id: 's1', name: 'Work' }],
    collections: [{ id: 'legacy', name: 'Quick saves', spaceId: 's1' }],
  });
  await savePage(data, { url: 'https://a.example/', title: 'A' }, null, USER);
  assert.equal(data.collections.length, 1);
  assert.equal(data.collections[0].tabs.length, 1);
});
