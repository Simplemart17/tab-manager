// Mutable state for the newtab page

export let currentTabs = [];
export let selectedTabs = [];
export let activeWorkspace = '';
export let isSearchActive = false;
export let searchResults = [];
export let currentWorkspaceForAction = null;
export let currentCollectionForAction = null;
export const bulkSelectedTabs = new Set();
export let isBulkSelectMode = false;
export let spacesSortAscending = true;
export let tabToMove = null;
export let collectionOfTabToMove = null;
export let selectedColorTheme = 'purple';
export let suggestedGroups = [];
export let currentCollectionForNote = null;

// Setter functions so other modules can update let-bound state
export function setCurrentTabs(v) { currentTabs = v; }
export function setSelectedTabs(v) { selectedTabs = v; }
export function setActiveWorkspace(v) { activeWorkspace = v; }
export function setIsSearchActive(v) { isSearchActive = v; }
export function setSearchResults(v) { searchResults = v; }
export function setCurrentWorkspaceForAction(v) { currentWorkspaceForAction = v; }
export function setCurrentCollectionForAction(v) { currentCollectionForAction = v; }
export function setIsBulkSelectMode(v) { isBulkSelectMode = v; }
export function setSpacesSortAscending(v) { spacesSortAscending = v; }
export function setTabToMove(v) { tabToMove = v; }
export function setCollectionOfTabToMove(v) { collectionOfTabToMove = v; }
export function setSelectedColorTheme(v) { selectedColorTheme = v; }
export function setSuggestedGroups(v) { suggestedGroups = v; }
export function setCurrentCollectionForNote(v) { currentCollectionForNote = v; }
