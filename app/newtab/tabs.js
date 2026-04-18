// Open tabs pane functions for the newtab page

import { showNotification, getDefaultIconPath } from './utils.js';
import {
  currentTabs,
  bulkSelectedTabs,
  setCurrentTabs,
} from './state.js';

// Load open tabs
export function loadOpenTabs() {
  chrome.tabs.query({}, (tabs) => {
    // Filter out the current tab (new tab page)
    setCurrentTabs(tabs.filter((tab) => !tab.url.includes('chrome://newtab')));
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

  // Set a default icon first to ensure we always have something
  favicon.src = getDefaultIconPath();

  // Then try to load the actual favicon if available
  if (tab.favIconUrl && navigator.onLine) {
    const tempImg = new Image();
    tempImg.onload = () => {
      favicon.src = tab.favIconUrl;
    };
    tempImg.onerror = () => {
      // Keep the default icon if favicon fails to load
      favicon.src = getDefaultIconPath();
    };
    tempImg.src = tab.favIconUrl;
  }

  // Fallback in case the above logic fails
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
    chrome.tabs.discard(tab.id, (discardedTab) => {
      if (chrome.runtime.lastError) {
        console.error(chrome.runtime.lastError);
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
  tabsToggleIcon.style.transform = 'rotate(180deg)';
}

// Close tabs pane
export function closeTabsPane() {
  const tabsPane = document.getElementById('tabs-pane');
  const tabsToggleIcon = document.querySelector('.tabs-toggle-icon');
  tabsPane.classList.remove('open');
  tabsToggleIcon.style.transform = 'rotate(0deg)';
}

// Toggle tab selection
export function toggleTabSelection(tabId, tabElement) {
  if (bulkSelectedTabs.has(tabId)) {
    bulkSelectedTabs.delete(tabId);
    tabElement.classList.remove('selected');
  } else {
    bulkSelectedTabs.add(tabId);
    tabElement.classList.add('selected');
  }

  updateBulkOperationsBar();
}

// Update bulk operations bar
export function updateBulkOperationsBar() {
  const bulkOperationsBar = document.getElementById('bulk-operations-bar');
  const bulkSelectedCount = document.getElementById('bulk-selected-count');
  const count = bulkSelectedTabs.size;

  if (count > 0) {
    bulkSelectedCount.textContent = `${count} tab${
      count !== 1 ? 's' : ''
    } selected`;
    bulkOperationsBar.style.display = 'flex';
  } else {
    bulkOperationsBar.style.display = 'none';
  }
}

// Deselect all tabs
export function deselectAllTabs() {
  bulkSelectedTabs.clear();
  document
    .querySelectorAll('.collection-tab-card.selected, .tab-card.selected')
    .forEach((el) => {
      el.classList.remove('selected');
      const checkbox = el.querySelector('.tab-checkbox');
      if (checkbox) checkbox.checked = false;
    });
  updateBulkOperationsBar();
}
