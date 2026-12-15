// Search functions for the newtab page

import { isSearchActive, searchResults, setIsSearchActive, setSearchResults } from './state.js';
import searchService from '../services/search.js';
import searchFilters from '../components/search-filters.js';
import { keepSelected } from './tabs.js';
import { showNotification } from './utils.js';

// Counts searches, so that the answer to one that has been overtaken (more
// was typed, the search was closed) is not drawn.
let latestSearch = 0;

const searchInput = () => document.getElementById('search-input');

// Search tabs and collections
export async function searchTabsAndCollections(query) {
  const { filters } = searchFilters.getActiveFilters();
  if (!query.trim() && Object.keys(filters).length === 0) {
    if (!isSearchActive) return;
    exitSearch();
    document.dispatchEvent(new CustomEvent('newtab:workspace-changed'));
    return;
  }

  setIsSearchActive(true);
  const search = ++latestSearch;
  try {
    const results = await searchService.searchTabs(query, filters);
    if (search !== latestSearch) return;
    setSearchResults(results);
    await renderSearchResults();
  } catch (error) {
    console.error('Error searching tabs and collections:', error);
    if (search === latestSearch) {
      showNotification('Could not search your tabs. Please try again.', 'error');
    }
  }
}

// Run the current search again after saved data changed, so the results do
// not keep showing tabs that were removed.
export function refreshSearchResults() {
  return searchTabsAndCollections(searchInput().value);
}

/** Leave search mode. The caller draws what comes instead. */
export function exitSearch() {
  latestSearch += 1;
  searchInput().value = '';
  searchFilters.reset();
  setIsSearchActive(false);
}

function searchWeb(query) {
  chrome.tabs.create({
    url: `https://www.google.com/search?q=${encodeURIComponent(query)}`,
  });
}

// Render search results
async function renderSearchResults() {
  const search = latestSearch;
  // Imported here because collections.js imports this file (via workspaces.js).
  const { createCollectionGroup } = await import('./collections.js');
  if (search !== latestSearch) return;

  const collectionsList = document.getElementById('collections-list');
  collectionsList.innerHTML = '';
  keepSelected(new Set(searchResults.map((result) => result.tab.id)));

  // Create search results header
  const searchHeader = document.createElement('div');
  searchHeader.className = 'search-results-header';
  const searchH2 = document.createElement('h2');
  searchH2.textContent = 'Search Results';
  const resultCount = document.createElement('span');
  resultCount.className = 'result-count';
  resultCount.setAttribute('role', 'status');
  resultCount.textContent = `${searchResults.length} result${searchResults.length !== 1 ? 's' : ''}`;
  const clearSearchBtn = document.createElement('button');
  clearSearchBtn.className = 'clear-search-btn';
  clearSearchBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg> Clear Search`;
  clearSearchBtn.addEventListener('click', () => {
    exitSearch();
    document.dispatchEvent(new CustomEvent('newtab:workspace-changed'));
  });
  searchHeader.replaceChildren(searchH2, resultCount, clearSearchBtn);
  collectionsList.appendChild(searchHeader);

  // One card per collection, holding only the tabs that match
  const byCollection = new Map();
  searchResults.forEach(({ tab, collection }) => {
    if (!byCollection.has(collection.id)) byCollection.set(collection.id, { ...collection, tabs: [] });
    byCollection.get(collection.id).tabs.push(tab);
  });
  byCollection.forEach((collection) => {
    collectionsList.appendChild(createCollectionGroup(collection));
  });

  if (searchResults.length === 0) collectionsList.appendChild(createEmptyState());
}

function createEmptyState() {
  const emptyState = document.createElement('div');
  emptyState.className = 'empty-search-results';
  emptyState.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="11" cy="11" r="8"></circle>
      <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
      <line x1="8" y1="11" x2="14" y2="11"></line>
    </svg>
    <h3>No results found</h3>
    <p>Try adjusting your search or filters</p>
  `;

  // Sends what was typed to Google, so only when the user asks for it.
  const query = searchInput().value.trim();
  if (query) {
    const webBtn = document.createElement('button');
    webBtn.type = 'button';
    webBtn.className = 'button secondary';
    webBtn.textContent = `Search Google for "${query.length > 40 ? `${query.slice(0, 39)}…` : query}"`;
    webBtn.addEventListener('click', () => searchWeb(query));
    emptyState.appendChild(webBtn);
  }
  return emptyState;
}
