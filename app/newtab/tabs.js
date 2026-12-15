// Open tabs pane functions for the newtab page

import { showNotification, getDefaultIconPath } from './utils.js';
import { safeFaviconSrc } from '../utils/favicon.js';
import { withoutNewTabs } from '../utils/open-tabs.js';
import {
  currentTabs,
  bulkSelectedTabs,
  isBulkSelectMode,
  setCurrentTabs,
  setIsBulkSelectMode,
} from './state.js';

// Load open tabs
export function loadOpenTabs() {
  chrome.tabs.query({}, (tabs) => {
    setCurrentTabs(withoutNewTabs(tabs));
    renderOpenTabs();

    // If there are tabs, show the tabs pane toggle button
    const tabsToggleBtn = document.getElementById('tabs-toggle-btn');
    if (currentTabs.length > 0) {
      tabsToggleBtn.style.display = 'flex';
    } else {
      tabsToggleBtn.style.display = 'none';
    }
  });
}

// Render open tabs
export function renderOpenTabs() {
  const tabsContainer = document.getElementById('tabs-container');
  const tabsCount = document.querySelector('.tabs-count');
  tabsContainer.innerHTML = '';

  currentTabs.forEach((tab) => {
    const tabCard = createTabCard(tab);
    tabsContainer.appendChild(tabCard);
  });

  // Update tabs count
  tabsCount.textContent = currentTabs.length;
}

// Create tab card element
export function createTabCard(tab) {
  const card = document.createElement('div');
  card.className = 'tab-card';
  card.dataset.tabId = tab.id;
  card.setAttribute('role', 'button');
  card.setAttribute('tabindex', '0');
  card.setAttribute('aria-label', `Switch to tab: ${tab.title || tab.url}`);

  const favicon = document.createElement('img');
  favicon.className = 'tab-card-favicon';
  favicon.src = navigator.onLine ? safeFaviconSrc(tab.favIconUrl) : getDefaultIconPath();
  favicon.onerror = () => {
    favicon.src = getDefaultIconPath();
  };

  const title = document.createElement('div');
  title.className = 'tab-card-title';
  title.textContent = tab.title;

  const actions = document.createElement('div');
  actions.className = 'tab-card-actions';

  const saveBtn = document.createElement('button');
  saveBtn.className = 'tab-card-btn';
  saveBtn.setAttribute('aria-label', 'Save tab to collection');
  saveBtn.title = 'Save to collection';
  saveBtn.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path>
      <polyline points="17 21 17 13 7 13 7 21"></polyline>
      <polyline points="7 3 7 8 15 8"></polyline>
    </svg>
  `;

  saveBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    // Dynamically import to avoid circular dependency
    import('./collections.js').then(({ showSaveModal }) => {
      showSaveModal([tab]);
    });
  });

  const suspendBtn = document.createElement('button');
  suspendBtn.className = 'tab-card-btn suspend';
  suspendBtn.setAttribute('aria-label', 'Suspend tab to free memory');
  suspendBtn.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon>
    </svg>
  `;
  suspendBtn.title = 'Suspend tab (free memory)';

  if (tab.discarded) {
    suspendBtn.style.color = 'var(--warning-color)';
    suspendBtn.style.opacity = '1';
    card.classList.add('discarded');
  }

  suspendBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    chrome.tabs.discard(tab.id, () => {
      if (chrome.runtime.lastError) {
        console.error(chrome.runtime.lastError);
        showNotification('That tab could not be suspended.', 'error');
        return;
      }
      // Update UI
      card.classList.add('discarded');
      suspendBtn.style.color = 'var(--warning-color)';
      suspendBtn.style.opacity = '1';
      showNotification('Tab suspended to save memory', 'success');
    });
  });

  const closeBtn = document.createElement('button');
  closeBtn.className = 'tab-card-btn close';
  closeBtn.setAttribute('aria-label', 'Close tab');
  closeBtn.title = 'Close tab';
  closeBtn.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <line x1="18" y1="6" x2="6" y2="18"></line>
      <line x1="6" y1="6" x2="18" y2="18"></line>
    </svg>
  `;

  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    chrome.tabs.remove(tab.id);
    card.remove();
  });

  actions.appendChild(saveBtn);
  actions.appendChild(suspendBtn);
  actions.appendChild(closeBtn);

  card.appendChild(favicon);
  card.appendChild(title);
  card.appendChild(actions);

  const activate = () => {
    chrome.tabs.update(tab.id, { active: true });
    chrome.windows.update(tab.windowId, { focused: true });
  };

  card.addEventListener('click', activate);
  card.addEventListener('keydown', (e) => {
    if (e.target.closest('button')) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      activate();
    }
  });

  // Do not enable drag for open tabs to collections
  return card;
}

// Toggle tabs pane
export function toggleTabsPane() {
  const tabsPane = document.getElementById('tabs-pane');
  if (tabsPane.classList.contains('open')) {
    closeTabsPane();
  } else {
    openTabsPane();
  }
}

// Open tabs pane
export function openTabsPane() {
  const tabsPane = document.getElementById('tabs-pane');
  const tabsToggleIcon = document.querySelector('.tabs-toggle-icon');
  tabsPane.classList.add('open');
  if (tabsToggleIcon) tabsToggleIcon.style.transform = 'rotate(180deg)';
  document.getElementById('tabs-toggle-btn')?.setAttribute('aria-expanded', 'true');
}

// Close tabs pane
export function closeTabsPane() {
  const tabsPane = document.getElementById('tabs-pane');
  const tabsToggleIcon = document.querySelector('.tabs-toggle-icon');
  tabsPane.classList.remove('open');
  if (tabsToggleIcon) tabsToggleIcon.style.transform = 'rotate(0deg)';
  document.getElementById('tabs-toggle-btn')?.setAttribute('aria-expanded', 'false');
}

// --- Selecting several saved tabs at once ----------------------------------
//
// "Select" in the toolbar turns selection mode on: clicking a saved tab then
// selects it instead of opening it, and the bar at the bottom of the page
// acts on everything selected.

export function setSelectionMode(on) {
  setIsBulkSelectMode(Boolean(on));
  document.body.classList.toggle('selection-mode', isBulkSelectMode);
  const toggle = document.getElementById('bulk-select-toggle');
  if (toggle) {
    toggle.setAttribute('aria-pressed', String(isBulkSelectMode));
    toggle.classList.toggle('active', isBulkSelectMode);
  }
  // Focus must not be left on a control in the bar that is about to hide.
  const bar = document.getElementById('bulk-operations-bar');
  const focused = document.activeElement;
  const focusLost = !focused || focused === document.body || (bar && bar.contains(focused));

  if (!isBulkSelectMode) {
    deselectAllTabs();
    if (focusLost && toggle) toggle.focus();
  } else {
    updateBulkOperationsBar();
  }
  document.querySelectorAll('.collection-tab-card').forEach(describeTabCard);
}

/**
 * Say what activating a saved-tab card does: it opens the tab, or, while
 * selecting, it is a toggle that selects it.
 */
export function describeTabCard(card) {
  const name = card.title || 'tab';
  if (isBulkSelectMode) {
    card.setAttribute('aria-label', `Select tab: ${name}`);
    card.setAttribute('aria-pressed', String(card.classList.contains('selected')));
  } else {
    card.setAttribute('aria-label', `Open tab: ${name}`);
    card.removeAttribute('aria-pressed');
  }
}

/**
 * Drop selected tabs that are no longer on the page (another workspace was
 * opened, their collection was deleted, a search narrowed the list): the
 * bar must never act on tabs the user cannot see.
 */
export function keepSelected(visibleTabIds) {
  let dropped = false;
  for (const id of Array.from(bulkSelectedTabs)) {
    if (!visibleTabIds.has(id)) {
      bulkSelectedTabs.delete(id);
      dropped = true;
    }
  }
  if (dropped) updateBulkOperationsBar();
}

export function toggleSelectionMode() {
  setSelectionMode(!isBulkSelectMode);
}

// Toggle tab selection
export function toggleTabSelection(tabId, tabElement) {
  if (bulkSelectedTabs.has(tabId)) {
    bulkSelectedTabs.delete(tabId);
    tabElement.classList.remove('selected');
    tabElement.setAttribute('aria-pressed', 'false');
  } else {
    bulkSelectedTabs.add(tabId);
    tabElement.classList.add('selected');
    tabElement.setAttribute('aria-pressed', 'true');
  }

  updateBulkOperationsBar();
}

// Update bulk operations bar
export function updateBulkOperationsBar() {
  const bulkOperationsBar = document.getElementById('bulk-operations-bar');
  const bulkSelectedCount = document.getElementById('bulk-selected-count');
  if (!bulkOperationsBar || !bulkSelectedCount) return;
  const count = bulkSelectedTabs.size;

  bulkSelectedCount.textContent =
    count > 0 ? `${count} tab${count !== 1 ? 's' : ''} selected` : 'Click tabs to select them';
  ['bulk-deselect-all', 'bulk-save-tabs', 'bulk-delete-tabs'].forEach((id) => {
    const button = document.getElementById(id);
    if (button) button.disabled = count === 0;
  });
  // The bar is the way out of selection mode, so it stays while the mode is on.
  bulkOperationsBar.style.display = isBulkSelectMode || count > 0 ? 'flex' : 'none';
}

// Deselect all tabs
export function deselectAllTabs() {
  bulkSelectedTabs.clear();
  document
    .querySelectorAll('.collection-tab-card.selected')
    .forEach((el) => {
      el.classList.remove('selected');
      el.setAttribute('aria-pressed', 'false');
    });
  updateBulkOperationsBar();
}
