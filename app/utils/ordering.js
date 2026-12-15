// The order things are listed in, and the rules for workspace names. Shared
// by the new tab page and the popup so both show the same.

export const WORKSPACE_NAME_MAX = 60;

/** Workspaces by name. */
export function sortSpaces(spaces, ascending = true) {
  const sorted = [...spaces].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  return ascending ? sorted : sorted.reverse();
}

/**
 * Collections the user has arranged by hand come first, in that order; the
 * rest follow in the order the store returns them.
 */
export function sortByPosition(collections) {
  const placed = (c) => typeof c.position === 'number';
  return collections
    .map((collection, index) => ({ collection, index }))
    .sort((a, b) => {
      if (placed(a.collection) && placed(b.collection)) return a.collection.position - b.collection.position;
      if (placed(a.collection) !== placed(b.collection)) return placed(a.collection) ? -1 : 1;
      return a.index - b.index;
    })
    .map((entry) => entry.collection);
}

/** What is wrong with a workspace name, or null. `ownId` is the one being renamed. */
export function workspaceNameProblem(name, spaces, ownId = null) {
  if (!name) return 'Give the workspace a name.';
  const same = (other) => (other || '').trim().toLowerCase() === name.toLowerCase();
  return spaces.some((space) => space.id !== ownId && same(space.name))
    ? 'You already have a workspace with that name.'
    : null;
}

/** "3 tabs", or "3 of 20 tabs" when a search shows only some of them. */
export function tabCountText(shown, total = shown) {
  const plural = total !== 1 ? 's' : '';
  return shown === total ? `${total} tab${plural}` : `${shown} of ${total} tab${plural}`;
}
