// app/services/search.js
import dataService from './data.js';

// Start of the period each "Date Added" choice covers
function periodStart(period, now) {
  const start = new Date(now);
  switch (period) {
    case 'today':
      start.setHours(0, 0, 0, 0);
      break;
    case 'week':
      start.setDate(start.getDate() - 7);
      break;
    case 'month':
      start.setMonth(start.getMonth() - 1);
      break;
    case 'year':
      start.setFullYear(start.getFullYear() - 1);
      break;
    default:
      return null;
  }
  return start.getTime();
}

// Tabs that came from another device, or were saved by an older version,
// carry no date of their own. They are at least as new as their collection.
function addedAt(tab, collection) {
  const time = new Date(tab.addedAt ?? collection.createdAt ?? NaN).getTime();
  return Number.isNaN(time) ? null : time;
}

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch (_) {
    return null;
  }
}

/**
 * Tabs matching a search, as `[{ tab, collection }]`.
 * @param {Array} collections
 * @param {string} query - looked for in titles and addresses; empty matches all
 * @param {Object} filters
 * @param {string} filters.collectionName - exact collection name
 * @param {string} filters.spaceId
 * @param {string} filters.dateAdded - 'today', 'week', 'month' or 'year'
 * @param {string} filters.urlDomain - exact host name
 */
export function findTabs(collections, query, filters = {}, now = Date.now()) {
  const text = query.trim().toLowerCase();
  const since = filters.dateAdded ? periodStart(filters.dateAdded, now) : null;
  const results = [];

  for (const collection of collections) {
    if (filters.collectionName && collection.name !== filters.collectionName) continue;
    if (filters.spaceId && collection.spaceId !== filters.spaceId) continue;
    const tabs = collection.tabs || [];

    for (const tab of tabs) {
      if (text && !`${tab.title || ''}\n${tab.url || ''}`.toLowerCase().includes(text)) continue;
      if (filters.urlDomain && hostOf(tab.url) !== filters.urlDomain) continue;
      if (since !== null) {
        const added = addedAt(tab, collection);
        if (added === null || added < since) continue;
      }
      results.push({
        tab,
        collection: {
          id: collection.id,
          name: collection.name,
          spaceId: collection.spaceId,
          note: collection.note,
          totalTabs: tabs.length,
        },
      });
    }
  }
  return results;
}

class SearchService {
  async searchTabs(query, filters = {}) {
    return findTabs(await dataService.getCollections(), query, filters);
  }

  /** What the filters can be set to, based on the saved data. */
  async getFilterOptions() {
    const collections = await dataService.getCollections();
    const spaces = await dataService.getSpaces();
    const byName = (a, b) => a.localeCompare(b);

    const domains = new Set();
    collections.forEach((collection) => {
      (collection.tabs || []).forEach((tab) => {
        const host = hostOf(tab.url);
        if (host) domains.add(host);
      });
    });

    return {
      collections: [...new Set(collections.map((c) => c.name))].sort(byName),
      spaces: [...spaces].sort((a, b) => byName(a.name, b.name)),
      domains: [...domains].sort(byName),
    };
  }
}

// Create and export a singleton instance
const searchService = new SearchService();
export default searchService;
