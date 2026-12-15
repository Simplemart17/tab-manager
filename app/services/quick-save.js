/**
 * Saving a page without opening the extension: the keyboard shortcut and
 * the "Add to Collection" right-click menu both end up here.
 *
 * Every function takes the data service as an argument so the rules can be
 * tested without a browser.
 */
import { uuidFromName } from '../utils/uuid.js';

export const QUICK_SAVES_NAME = 'Quick saves';

// The right-click menu lists this many collections; the rest are reachable
// from the new tab page.
export const MENU_COLLECTION_LIMIT = 20;

/** Only web pages can be saved (not chrome://, file:, javascript: …). */
export function isSaveableUrl(url) {
  try {
    const { protocol } = new URL(url);
    return protocol === 'http:' || protocol === 'https:';
  } catch (_) {
    return false;
  }
}

function sameName(a, b) {
  return (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase();
}

/** A readable title for a link we only know the address of. */
export function titleFromUrl(url) {
  try {
    const { hostname, pathname } = new URL(url);
    const path = pathname === '/' ? '' : pathname;
    return `${hostname.replace(/^www\./, '')}${path}`;
  } catch (_) {
    return url;
  }
}

/**
 * The id every device of one account gives its "Quick saves" collection.
 * Two devices that each make their first quick save before they have synced
 * then create the same collection, and the sync merges their tabs, instead
 * of leaving the account with two collections of that name.
 */
export async function quickSavesId(ownerId) {
  if (!ownerId) return null;
  try {
    return await uuidFromName(ownerId, 'quick-saves');
  } catch (_) {
    return null; // not a UUID: fall back to a random id
  }
}

async function locateQuickSaves(data, ownerId) {
  const id = await quickSavesId(ownerId);
  const collections = await data.getCollections();
  const existing =
    (id && collections.find((c) => c.id === id)) ||
    collections.find((c) => sameName(c.name, QUICK_SAVES_NAME)) ||
    null;
  return { id, existing };
}

/**
 * The collection shortcut saves go to, or null when there is none yet: the
 * one with the account's quick-saves id (whatever it has been renamed to),
 * otherwise one named "Quick saves".
 */
export async function findQuickSaves(data, ownerId = null) {
  return (await locateQuickSaves(data, ownerId)).existing;
}

/** As `findQuickSaves`, creating it in the first workspace when needed. */
export async function findOrCreateQuickSaves(data, ownerId = null) {
  const { id, existing } = await locateQuickSaves(data, ownerId);
  if (existing) return existing;

  const space = await data.ensureDefaultSpace();
  return data.createCollection(QUICK_SAVES_NAME, space.id, [], '', id);
}

/**
 * Save one page to a collection (`collectionId`), or to "Quick saves" when
 * none is given or the one given no longer exists. `ownerId` is the
 * signed-in user's id (see `quickSavesId`).
 *
 * Returns `{ status, collectionName }` where status is
 *   'saved'       the page was added
 *   'duplicate'   the collection already has this address; nothing changed
 *   'unsupported' not a web page
 */
export async function savePage(data, page, collectionId = null, ownerId = null) {
  if (!page || !isSaveableUrl(page.url)) return { status: 'unsupported' };

  let collection = collectionId ? await data.getCollection(collectionId) : null;
  if (!collection) collection = await findOrCreateQuickSaves(data, ownerId);

  if ((collection.tabs || []).some((tab) => tab.url === page.url)) {
    return { status: 'duplicate', collectionName: collection.name };
  }

  await data.addTabToCollection(collection.id, {
    url: page.url,
    title: page.title || titleFromUrl(page.url),
    favIconUrl: page.favIconUrl || '',
  });
  return { status: 'saved', collectionName: collection.name };
}

// "&" marks a keyboard accelerator in Chrome menus; "&&" shows one.
const menuText = (text) => text.replace(/&/g, '&&');

/**
 * What the right-click menu shows: `{ quickTitle, collections }`.
 * `quickTitle` labels the entry that saves to "Quick saves" (its current
 * name, if the user renamed it). `collections` are the other collections,
 * most recently changed first, as `[{ id, title }]`, labelled with their
 * workspace when there is more than one workspace.
 */
export async function menuEntries(data, { limit = MENU_COLLECTION_LIMIT, ownerId = null } = {}) {
  const [spaces, collections, quick] = await Promise.all([
    data.getSpaces(),
    data.getCollections(),
    findQuickSaves(data, ownerId),
  ]);
  const spaceNames = new Map(spaces.map((space) => [space.id, space.name]));
  const showSpace = spaces.length > 1;

  const others = collections
    .filter((c) => !quick || c.id !== quick.id) // has its own entry
    .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0))
    .slice(0, limit)
    .map((c) => {
      const name = (c.name || 'Untitled').trim() || 'Untitled';
      const space = spaceNames.get(c.spaceId);
      const title = showSpace && space ? `${space} / ${name}` : name;
      return { id: c.id, title: menuText(title) };
    });

  const quickName = (quick?.name || '').trim() || QUICK_SAVES_NAME;
  return { quickTitle: menuText(quickName), collections: others };
}
