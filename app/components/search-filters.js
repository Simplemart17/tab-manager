// app/components/search-filters.js
import searchService from '../services/search.js';

const DATE_OPTIONS = [
  ['today', 'Today'],
  ['week', 'Past Week'],
  ['month', 'Past Month'],
  ['year', 'Past Year'],
];

// Each filter: its key in `activeFilters`, how it is labelled, and its
// choices as [value, label] pairs taken from the saved data.
const FILTERS = [
  { key: 'collectionName', id: 'filter-collection', label: 'Collection', all: 'All Collections', options: (data) => data.collections.map((name) => [name, name]) },
  { key: 'spaceId', id: 'filter-space', label: 'Space', all: 'All Spaces', options: (data) => data.spaces.map((space) => [space.id, space.name]) },
  { key: 'dateAdded', id: 'filter-date', label: 'Date Added', all: 'Any Time', options: () => DATE_OPTIONS },
  { key: 'urlDomain', id: 'filter-domain', label: 'Website', all: 'All Websites', options: (data) => data.domains.map((host) => [host, host]) },
];

class SearchFilters {
  constructor() {
    this.container = null;
    this.panel = null;
    this.toggleBtn = null;
    this.selects = new Map();
    this.activeFilters = {};
    this.onFilterChange = null;
  }

  /**
   * Draw the filters.
   * @param {HTMLElement} container - The container to render filters in
   * @param {Function} onFilterChange - Called when a filter is set or cleared
   */
  init(container, onFilterChange) {
    this.container = container;
    this.onFilterChange = onFilterChange;

    this.toggleBtn = document.createElement('button');
    this.toggleBtn.type = 'button';
    this.toggleBtn.className = 'filter-toggle-btn';
    this.toggleBtn.setAttribute('aria-expanded', 'false');
    this.toggleBtn.setAttribute('aria-controls', 'filters-panel');
    this.toggleBtn.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"></polygon>
      </svg>
      <span>Filters</span>
      <span class="filter-count"></span>
    `;
    this.toggleBtn.addEventListener('click', () => (this.isOpen() ? this.close() : this.open()));

    this.panel = document.createElement('div');
    this.panel.id = 'filters-panel';
    this.panel.className = 'filters-panel';
    this.panel.style.display = 'none';
    FILTERS.forEach((filter) => this.panel.appendChild(this.createFilter(filter)));

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'clear-filters-btn';
    clearBtn.textContent = 'Clear Filters';
    clearBtn.addEventListener('click', () => {
      this.reset();
      this.onFilterChange();
    });
    this.panel.appendChild(clearBtn);

    container.append(this.toggleBtn, this.panel);
    this.updateFilterCount();

    document.addEventListener('click', (e) => {
      if (!container.contains(e.target)) this.close();
    });
    // Capturing, so that this runs before the page's other Escape handlers;
    // they leave an Escape alone that was already used.
    document.addEventListener(
      'keydown',
      (e) => {
        if (e.key !== 'Escape' || !this.isOpen() || document.querySelector('.modal.show')) return;
        e.preventDefault();
        this.close();
        this.toggleBtn.focus();
      },
      true
    );
  }

  isOpen() {
    return this.panel.style.display !== 'none';
  }

  // The choices are read each time the panel opens: collections may have
  // been added, renamed or synced since the last time.
  async open() {
    try {
      await this.refreshOptions();
    } catch (error) {
      console.error('Could not load the filter choices:', error);
    }
    this.panel.style.display = 'block';
    this.toggleBtn.classList.add('active');
    this.toggleBtn.setAttribute('aria-expanded', 'true');
  }

  close() {
    this.panel.style.display = 'none';
    this.toggleBtn.classList.remove('active');
    this.toggleBtn.setAttribute('aria-expanded', 'false');
  }

  createFilter({ key, id, label: text, all }) {
    const group = document.createElement('div');
    group.className = 'filter-group';

    const label = document.createElement('label');
    label.textContent = text;
    label.htmlFor = id;

    const select = document.createElement('select');
    select.id = id;
    select.add(new Option(all, ''));
    select.addEventListener('change', () => {
      if (select.value) this.activeFilters[key] = select.value;
      else delete this.activeFilters[key];
      this.updateFilterCount();
      this.onFilterChange();
    });
    this.selects.set(key, select);

    group.append(label, select);
    return group;
  }

  async refreshOptions() {
    const data = await searchService.getFilterOptions();
    let dropped = false;
    FILTERS.forEach(({ key, all, options }) => {
      const select = this.selects.get(key);
      select.replaceChildren(
        new Option(all, ''),
        ...options(data).map(([value, text]) => new Option(text, value))
      );
      select.value = this.activeFilters[key] || '';
      if (this.activeFilters[key] && !select.value) {
        // What it was set to no longer exists.
        select.value = '';
        delete this.activeFilters[key];
        dropped = true;
      }
    });
    this.updateFilterCount();
    if (dropped) this.onFilterChange();
  }

  /**
   * Update the filter count badge
   */
  updateFilterCount() {
    const count = Object.keys(this.activeFilters).length;
    const badge = this.toggleBtn.querySelector('.filter-count');
    badge.textContent = count || '';
    badge.style.display = count > 0 ? 'inline-flex' : 'none';
    this.toggleBtn.classList.toggle('has-filters', count > 0);
  }

  /** Set every filter back to "all", without running a search. */
  reset() {
    this.activeFilters = {};
    if (!this.container) return;
    this.selects.forEach((select) => {
      select.value = '';
    });
    this.updateFilterCount();
  }

  /**
   * Get the current active filters
   */
  getActiveFilters() {
    return { filters: this.activeFilters };
  }
}

// Create and export a singleton instance
const searchFilters = new SearchFilters();
export default searchFilters;
