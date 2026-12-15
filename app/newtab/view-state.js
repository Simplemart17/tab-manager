// How the page was left: which workspace was open, how workspaces were
// sorted, which collections were collapsed. Kept on this device only, so a
// new tab opens looking like the last one.

const WORKSPACE = 'viewWorkspace';
const SORT = 'viewSpacesAscending';
const COLLAPSED = 'viewCollapsed';
// Ids of deleted collections are never looked up again; this bounds them.
const COLLAPSED_MAX = 500;

let collapsed = new Set();

function store(values) {
  chrome.storage.local.set(values).catch((error) => {
    console.warn('Could not remember the view:', error?.message || error);
  });
}

/** Resolves with `{ workspaceId, spacesAscending }`. */
export async function loadViewState() {
  const saved = await chrome.storage.local.get([WORKSPACE, SORT, COLLAPSED]);
  collapsed = new Set(Array.isArray(saved[COLLAPSED]) ? saved[COLLAPSED] : []);
  return {
    workspaceId: saved[WORKSPACE] || '',
    spacesAscending: saved[SORT] !== false,
  };
}

export const rememberWorkspace = (id) => store({ [WORKSPACE]: id });
export const rememberSort = (ascending) => store({ [SORT]: ascending });

export const isCollapsed = (collectionId) => collapsed.has(collectionId);

export function rememberCollapsed(collectionId, isNowCollapsed) {
  collapsed.delete(collectionId);
  if (isNowCollapsed) collapsed.add(collectionId);
  store({ [COLLAPSED]: [...collapsed].slice(-COLLAPSED_MAX) });
}
