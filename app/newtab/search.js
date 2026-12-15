// Search functions for the newtab page

import {
  searchResults,
  setIsSearchActive,
  setSearchResults,
} from './state.js';
import searchService from '../services/search.js';
import searchFilters from '../components/search-filters.js';
import { keepSelected } from './tabs.js';

// Search tabs and collections
export async function searchTabsAndCollections(query) {
  if (
    !query.trim() &&
    Object.keys(searchFilters.getActiveFilters().filters).length === 0
  ) {
    // If search is empty and no filters are active, exit search mode
    setIsSearchActive(false);
    // Dispatch event to reload collections
    document.dispatchEvent(new CustomEvent('newtab:workspace-changed'));
    return;
  }

  // First, try to search in our collections and tabs
  try {
    // Use the new search service with current filters
    setIsSearchActive(true);
    const { filters } = searchFilters.getActiveFilters();
    const results = await searchService.searchTabs(query, filters);
    setSearchResults(results);

    // Display search results
    renderSearchResults();
    return;
  } catch (error) {
    console.error('Error searching tabs and collections:', error);
  }

  // If no results found and we have a query (not just filters), search the web
  if (query.trim()) {
    searchWeb(query);
  }
}

// Run the current search again after saved data changed, so the results do
// not keep showing tabs that were removed. Unlike a search the user typed,
// this never falls back to a web search.
export async function refreshSearchResults() {
  const query = document.getElementById('search-input')?.value || '';
  try {
    const { filters } = searchFilters.getActiveFilters();
    setSearchResults(await searchService.searchTabs(query, filters));
  } catch (error) {
    console.error('Error refreshing search results:', error);
  }
  renderSearchResults();
}

// Search the web
export function searchWeb(query) {
  // Open a new tab with the search query
  chrome.tabs.create({
    url: `https://www.google.com/search?q=${encodeURIComponent(query)}`,
  });
}

// Render search results
export function renderSearchResults() {
  const collectionsList = document.getElementById('collections-list');
  const searchInput = document.getElementById('search-input');

  // Clear collections list
  collectionsList.innerHTML = '';
  keepSelected(new Set(searchResults.map((result) => result.tab.id)));

  // Create search results header
  const searchHeader = document.createElement('div');
  searchHeader.className = 'search-results-header';
  const searchH2 = document.createElement('h2');
  searchH2.textContent = 'Search Results';
  const resultCount = document.createElement('span');
  resultCount.className = 'result-count';
  resultCount.textContent = `${searchResults.length} result${searchResults.length !== 1 ? 's' : ''}`;
  const clearSearchBtn = document.createElement('button');
  clearSearchBtn.className = 'clear-search-btn';
  clearSearchBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg> Clear Search`;
  searchHeader.replaceChildren(searchH2, resultCount, clearSearchBtn);

  // Add clear search button event
  clearSearchBtn.addEventListener('click', () => {
    searchInput.value = '';
    searchFilters.clearFilters();
    setIsSearchActive(false);
    // Dispatch event to reload collections
    document.dispatchEvent(new CustomEvent('newtab:workspace-changed'));
  });

  collectionsList.appendChild(searchHeader);

  // Group results by collection
  const resultsByCollection = {};

  searchResults.forEach((result) => {
    const collectionId = result.collection.id;
    if (!resultsByCollection[collectionId]) {
      resultsByCollection[collectionId] = {
        collection: result.collection,
        tabs: [],
      };
    }
    resultsByCollection[collectionId].tabs.push(result.tab);
  });

  // Create a collection card for each group
  // Dynamically import createCollectionGroup to avoid circular dep
  import('./collections.js').then(({ createCollectionGroup }) => {
    Object.values(resultsByCollection).forEach((group) => {
      const collectionCard = createCollectionGroup({
        id: group.collection.id,
        name: group.collection.name,
        tabs: group.tabs,
        spaceId: group.collection.spaceId,
      });

      collectionsList.appendChild(collectionCard);
    });
  });

  // If no results, show empty state
  if (searchResults.length === 0) {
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

    collectionsList.appendChild(emptyState);
  }
}
