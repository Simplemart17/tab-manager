// New Tab main entry point for Simple Tab Manager

import dataService from '../services/data.js';
import dragDropService from '../services/dragdrop.js';
import searchFilters from '../components/search-filters.js';

import { showNotification } from './utils.js';
import {
  currentTabs,
  isSearchActive,
  spacesSortAscending,
  setActiveWorkspace,
  setSpacesSortAscending,
} from './state.js';

import { checkAuthentication, goToSignIn, startSessionMonitoring } from './auth.js';
import { loadUserPreferences, saveSettings, showSettingsModal, cancelSettings, tryColorTheme } from './preferences.js';
import { loadViewState, rememberSort } from './view-state.js';
import { isWebUrl } from '../utils/domain.js';
import { wireConfirm } from '../components/dialogs.js';
import {
  loadSpaces,
  createWorkspace,
  showWorkspaceModal,
  hideWorkspaceModal,
  hideRenameWorkspaceModal,
  renameWorkspace,
  hideDeleteWorkspaceModal,
  deleteWorkspace,
} from './workspaces.js';
import {
  loadCollections,
  saveCollection,
  showSaveModal,
  hideSaveModal,
  hideMoveTabModal,
  moveTab,
  hideRenameCollectionModal,
  renameCollection,
  hideDeleteCollectionModal,
  deleteCollection,
  saveBulkSelectedTabs,
  deleteBulkSelectedTabs,
  hideCollectionNoteModal,
  saveCollectionNote,
} from './collections.js';
import {
  loadOpenTabs,
  toggleTabsPane,
  closeTabsPane,
  deselectAllTabs,
  setSelectionMode,
  toggleSelectionMode,
} from './tabs.js';
import { searchTabsAndCollections } from './search.js';
import { showSmartGroupModal, hideSmartGroupModal, saveSmartGroups } from './smart-group.js';
import { exportData, importData } from './import-export.js';
import { initModalA11y } from '../components/modal-utils.js';
import { initUserMenu } from './user-menu.js';
import { startLiveUpdates } from './live-updates.js';

// DOM Elements
const collectionsList = document.getElementById('collections-list');
const searchInput = document.getElementById('search-input');
const searchBtn = document.getElementById('search-btn');
const searchFiltersContainer = document.createElement('div');
searchFiltersContainer.className = 'search-filters-container';
const searchContainer = document.querySelector('.search-container');
searchContainer.appendChild(searchFiltersContainer);
const syncBtn = document.getElementById('sync-btn');
const settingsBtn = document.getElementById('settings-btn');
const saveAllTabsBtn = document.getElementById('save-all-tabs-btn');
const newCollectionBtn = document.getElementById('new-collection-btn');
const newWorkspaceBtn = document.getElementById('new-workspace-btn');
const exportDataBtn = document.getElementById('export-data-btn');
const importDataBtn = document.getElementById('import-data-btn');
const importDataFile = document.getElementById('import-data-file');

// Save Collection Modal Elements

// Tabs Pane Elements
const tabsPane = document.getElementById('tabs-pane');
const tabsToggleBtn = document.getElementById('tabs-toggle-btn');
const closeTabsPaneBtn = document.getElementById('close-tabs-pane');

// Sidebar elements
const sidebar = document.querySelector('.sidebar');
const sidebarToggle = document.getElementById('sidebar-toggle');
const sortSpacesBtn = document.getElementById('sort-spaces-btn');

// Modals

// Save Collection Modal
const cancelSaveBtn = document.getElementById('cancel-save');
const confirmSaveBtn = document.getElementById('confirm-save');

// Settings Modal
const cancelSettingsBtn = document.getElementById('cancel-settings');
const saveSettingsBtn = document.getElementById('save-settings');
const colorThemeButtons = document.querySelectorAll('.color-theme-btn');

// Workspace Modal
const cancelWorkspaceBtn = document.getElementById('cancel-workspace');
const confirmWorkspaceBtn = document.getElementById('confirm-workspace');

// Rename Workspace Modal
const cancelRenameWorkspaceBtn = document.getElementById('cancel-rename-workspace');
const confirmRenameWorkspaceBtn = document.getElementById('confirm-rename-workspace');

// Delete Workspace Modal
const cancelDeleteWorkspaceBtn = document.getElementById('cancel-delete-workspace');
const confirmDeleteWorkspaceBtn = document.getElementById('confirm-delete-workspace');

// Rename Collection Modal
const cancelRenameCollectionBtn = document.getElementById('cancel-rename-collection');
const confirmRenameCollectionBtn = document.getElementById('confirm-rename-collection');

// Delete Collection Modal
const cancelDeleteCollectionBtn = document.getElementById('cancel-delete-collection');
const confirmDeleteCollectionBtn = document.getElementById('confirm-delete-collection');

// Move Tab Modal
const moveTabSpaceSelect = document.getElementById('move-tab-space');
const moveTabCollectionSelect = document.getElementById('move-tab-collection');
const cancelMoveTabBtn = document.getElementById('cancel-move-tab');
const confirmMoveTabBtn = document.getElementById('confirm-move-tab');

// Bulk Operations
const bulkDeselectAllBtn = document.getElementById('bulk-deselect-all');
const bulkSaveTabsBtn = document.getElementById('bulk-save-tabs');
const bulkDeleteTabsBtn = document.getElementById('bulk-delete-tabs');

// Smart Group Modal
const cancelSmartGroupBtn = document.getElementById('cancel-smart-group');
const confirmSmartGroupBtn = document.getElementById('confirm-smart-group');

// Collection Note Modal
const collectionNoteModal = document.getElementById('collection-note-modal');
const cancelCollectionNoteBtn = document.getElementById('cancel-collection-note');
const saveCollectionNoteBtn = document.getElementById('save-collection-note');

// Set up event listeners for collection note modal if present
if (collectionNoteModal) {
  cancelCollectionNoteBtn.addEventListener('click', hideCollectionNoteModal);
  wireConfirm(saveCollectionNoteBtn, saveCollectionNote);
}

// Set up event listeners
function setupEventListeners() {
  // Keyboard Shortcuts
  document.addEventListener('keydown', (e) => {
    // Search: Cmd+K or Ctrl+K
    if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
      e.preventDefault();
      searchInput.focus();
    }

    // Smart Group: Cmd+Shift+A (Auto-group)
    if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      showSmartGroupModal();
    }
  });

  // Search
  searchInput.addEventListener('keyup', (e) => {
    if (e.key === 'Enter') {
      searchTabsAndCollections(searchInput.value);
    }
  });

  searchBtn.addEventListener('click', () => {
    searchTabsAndCollections(searchInput.value);
  });

  // Handle search input changes (debounced)
  let searchTimeout;
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => {
      if (isSearchActive || searchInput.value.trim()) {
        searchTabsAndCollections(searchInput.value);
      }
    }, 300);
  });

  // Sync button
  syncBtn.addEventListener('click', () => {
    syncTabs();
  });

  // Settings button
  settingsBtn.addEventListener('click', () => {
    showSettingsModal();
  });

  // New collection button
  newCollectionBtn.addEventListener('click', () => {
    showSaveModal([]);
  });

  // Save all tabs button
  saveAllTabsBtn.addEventListener('click', () => {
    const pages = currentTabs.filter((tab) => isWebUrl(tab.url));
    if (pages.length === 0) showNotification('No web pages are open to save.', 'warning');
    else showSaveModal(pages);
  });

  // New workspace button
  newWorkspaceBtn.addEventListener('click', () => {
    showWorkspaceModal();
  });

  // Cancel save button
  cancelSaveBtn.addEventListener('click', () => {
    hideSaveModal();
  });

  // Confirm save button
  wireConfirm(confirmSaveBtn, saveCollection);

  // Cancel settings button
  cancelSettingsBtn.addEventListener('click', () => {
    cancelSettings();
  });

  // Save settings button
  wireConfirm(saveSettingsBtn, saveSettings);

  // Color theme buttons
  colorThemeButtons.forEach((btn) => {
    btn.addEventListener('click', () => tryColorTheme(btn.dataset.color));
  });

  // Export data button
  exportDataBtn.addEventListener('click', () => {
    exportData();
  });

  // Import data button
  importDataBtn.addEventListener('click', () => {
    importDataFile.click();
  });

  // Import data file change
  importDataFile.addEventListener('change', async () => {
    const [file] = importDataFile.files;
    if (!file) return;
    await importData(file);
    // Otherwise picking the same file again would not count as a change.
    importDataFile.value = '';
  });

  // Sidebar collapse/expand
  if (sidebarToggle && sidebar) {
    sidebarToggle.addEventListener('click', () => {
      sidebar.classList.toggle('collapsed');
    });
  }

  // Sort spaces button
  if (sortSpacesBtn) {
    sortSpacesBtn.addEventListener('click', async () => {
      setSpacesSortAscending(!spacesSortAscending);
      rememberSort(spacesSortAscending);
      // Reload and re-render spaces with new sort order
      await loadSpaces();
    });
  }

  // Tabs pane toggle button
  tabsToggleBtn.addEventListener('click', () => {
    toggleTabsPane();
  });

  // Close tabs pane button
  closeTabsPaneBtn.addEventListener('click', () => {
    closeTabsPane();
  });

  // Cancel workspace button
  cancelWorkspaceBtn.addEventListener('click', () => {
    hideWorkspaceModal();
  });

  // Confirm workspace button
  wireConfirm(confirmWorkspaceBtn, createWorkspace);

  // Rename workspace modal buttons
  cancelRenameWorkspaceBtn.addEventListener('click', () => {
    hideRenameWorkspaceModal();
  });

  wireConfirm(confirmRenameWorkspaceBtn, renameWorkspace);

  // Delete workspace modal buttons
  cancelDeleteWorkspaceBtn.addEventListener('click', () => {
    hideDeleteWorkspaceModal();
  });

  wireConfirm(confirmDeleteWorkspaceBtn, deleteWorkspace);

  // Rename collection modal buttons
  cancelRenameCollectionBtn.addEventListener('click', () => {
    hideRenameCollectionModal();
  });

  wireConfirm(confirmRenameCollectionBtn, renameCollection);

  // Delete collection modal buttons
  cancelDeleteCollectionBtn.addEventListener('click', () => {
    hideDeleteCollectionModal();
  });

  wireConfirm(confirmDeleteCollectionBtn, deleteCollection);

  // Move tab modal buttons
  cancelMoveTabBtn.addEventListener('click', () => {
    hideMoveTabModal();
  });

  wireConfirm(confirmMoveTabBtn, moveTab);

  // Update collections when space is selected in move tab modal
  moveTabSpaceSelect.addEventListener('change', async () => {
    const spaceId = moveTabSpaceSelect.value;
    moveTabCollectionSelect.innerHTML =
      '<option value="">Choose a collection...</option>';

    if (spaceId) {
      const collections = await dataService.getCollectionsBySpace(spaceId);
      collections.forEach((collection) => {
        const option = document.createElement('option');
        option.value = collection.id;
        option.textContent = collection.name;
        moveTabCollectionSelect.appendChild(option);
      });
    }
  });

  // Selecting several tabs: the toolbar button turns the mode on and off,
  // "Done" in the bar and Escape turn it off.
  document.getElementById('bulk-select-toggle')?.addEventListener('click', () => {
    toggleSelectionMode();
  });
  document.getElementById('bulk-done')?.addEventListener('click', () => {
    setSelectionMode(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !document.body.classList.contains('selection-mode')) return;
    // A dialog handles its own Escape, whichever of the two listeners runs first.
    if (e.defaultPrevented || document.querySelector('.modal.show')) return;
    setSelectionMode(false);
  });

  // Bulk operations buttons
  bulkDeselectAllBtn.addEventListener('click', () => {
    deselectAllTabs();
  });

  bulkSaveTabsBtn.addEventListener('click', () => {
    saveBulkSelectedTabs();
  });

  bulkDeleteTabsBtn.addEventListener('click', () => {
    deleteBulkSelectedTabs();
  });

  // Smart Group button
  const smartGroupBtn = document.getElementById('smart-group-btn');
  if (smartGroupBtn) {
    smartGroupBtn.addEventListener('click', () => {
      showSmartGroupModal();
    });
  }

  // Smart Group Modal buttons
  if (cancelSmartGroupBtn) {
    cancelSmartGroupBtn.addEventListener('click', () => {
      hideSmartGroupModal();
    });
  }

  wireConfirm(confirmSmartGroupBtn, saveSmartGroups);

  // Setup drag and drop for collections list
  collectionsList.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  });

  collectionsList.addEventListener('drop', (e) => {
    e.preventDefault();
    // A collection dragged up or down the list has already been moved in
    // the page; store that order. (Search results are not a real list.)
    if (!isSearchActive) dragDropService.commitCollectionOrder(collectionsList);
  });
}

// Sync tabs
function syncTabs() {
  if (!syncBtn) return;

  // Prevent multiple sync operations
  if (syncBtn.classList.contains('syncing')) {
    console.debug('Sync already in progress, ignoring click');
    return;
  }

  console.debug('Starting sync animation');
  // Add syncing state - this will trigger the CSS animation and disable the button
  syncBtn.classList.add('syncing');
  syncBtn.disabled = true;

  chrome.runtime.sendMessage({ action: 'syncTabs' }, () => {
    // Refresh visible tabs after background sync completes
    loadOpenTabs();

    // Remove syncing state after a minimum duration to ensure user sees the animation
    setTimeout(() => {
      if (syncBtn) {
        syncBtn.classList.remove('syncing');
        syncBtn.disabled = false;
      }
    }, 1000);
  });
}

// Re-read local data after a sync changed it. A re-render in the middle of a
// drag would drop the card being dragged, so wait for the drag to finish.
let refreshPending = false;

async function refreshCollections() {
  if (dragDropService.draggedItem) {
    refreshPending = true;
    return;
  }
  await loadCollections();
}

async function refreshFromStore() {
  if (dragDropService.draggedItem) {
    refreshPending = true;
    return;
  }
  refreshPending = false;
  await loadUserPreferences();
  await loadSpaces();
  await loadCollections();
  loadOpenTabs();
}

document.addEventListener('dragend', () => {
  // Let the drop handler commit its change before re-rendering.
  if (refreshPending) setTimeout(refreshFromStore, 300);
});

// Listen for messages from background script
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'refreshDataFromServer') {
    if (request.signedOut) {
      // Logged out in another tab or in the popup.
      goToSignIn();
      return;
    }
    refreshFromStore();

    // Show notification if requested
    if (request.showNotification && request.message) {
      const notificationType = request.notificationType || 'success';
      showNotification(request.message, notificationType);
    }

    sendResponse({ success: true });
  }
});

// Listen for custom events from other modules
document.addEventListener('newtab:workspace-changed', () => {
  loadCollections();
});

document.addEventListener('newtab:spaces-refresh-needed', () => {
  loadSpaces();
});

// The badge next to the account menu. `checked` is false when the page opened
// without being able to reach the server.
function showConnection(checked = true) {
  const offline = !checked || !navigator.onLine;
  const existing = document.getElementById('offline-indicator');
  if (!offline) {
    existing?.remove();
    return;
  }
  if (existing) return;
  const badge = document.createElement('div');
  badge.id = 'offline-indicator';
  badge.className = 'offline-indicator';
  badge.setAttribute('role', 'status');
  badge.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <line x1="1" y1="1" x2="23" y2="23"></line>
      <path d="M16.72 11.06A10.94 10.94 0 0 1 19 12.55"></path>
      <path d="M5 12.55a10.94 10.94 0 0 1 5.17-2.39"></path>
      <path d="M10.71 5.05A16 16 0 0 1 22.58 9"></path>
      <path d="M1.42 9a15.91 15.91 0 0 1 4.7-2.88"></path>
      <path d="M8.53 16.11a6 6 0 0 1 6.95 0"></path>
      <line x1="12" y1="20" x2="12.01" y2="20"></line>
    </svg>
    <span>Offline</span>
  `;
  document.querySelector('.header-right').insertBefore(badge, document.getElementById('user-profile'));
}

// Ask the worker to sync. A sync that worked proves the server is reachable.
function syncQuietly() {
  chrome.runtime.sendMessage({ action: 'immediateSyncTabs' }, (response) => {
    void chrome.runtime.lastError;
    if (response?.success) showConnection();
  });
}

// The page could not start: say so instead of showing one that does nothing.
function showStartFailure() {
  const overlay = document.getElementById('page-loading') || document.createElement('div');
  overlay.id = 'page-loading';
  overlay.className = 'page-loading failed';
  overlay.setAttribute('role', 'alert');
  const text = document.createElement('p');
  text.textContent = 'Your tabs could not be loaded. They are still saved; reloading the page usually helps.';
  const reload = document.createElement('button');
  reload.type = 'button';
  reload.className = 'button primary';
  reload.textContent = 'Reload';
  reload.addEventListener('click', () => window.location.reload());
  overlay.replaceChildren(text, reload);
  if (!overlay.isConnected) document.body.appendChild(overlay);
}

// Initialize
document.addEventListener('DOMContentLoaded', async () => {
  try {
    // Install modal focus trap / Escape / focus-restore for all .modal elements.
    initModalA11y();

    // Reads only this browser's storage, so the right theme shows while the
    // session is being checked.
    await loadUserPreferences();

    const { signedOut, user, offline } = await checkAuthentication();
    if (signedOut) {
      goToSignIn();
      return;
    }
    showConnection(!offline);

    // Header account menu
    initUserMenu(user);

    // Add click event listener to document to close tabs pane when clicking outside
    document.addEventListener('click', (e) => {
      if (tabsPane.classList.contains('open')) {
        if (!tabsPane.contains(e.target) && !tabsToggleBtn.contains(e.target)) {
          closeTabsPane();
        }
      }
    });

    await dataService.init();

    // Open the way the last new tab was left
    const view = await loadViewState();
    setActiveWorkspace(view.workspaceId);
    setSpacesSortAscending(view.spacesAscending);

    searchFilters.init(searchFiltersContainer, () => searchTabsAndCollections(searchInput.value));
    dragDropService.canReorderTabs = () => !isSearchActive;

    await loadSpaces();
    await loadCollections();
    loadOpenTabs();
    setupEventListeners();

    // Dismiss page loading overlay now that core data is ready
    const pageLoadingEl = document.getElementById('page-loading');
    if (pageLoadingEl) {
      pageLoadingEl.classList.add('hidden');
      setTimeout(() => pageLoadingEl.remove(), 300);
    }

    // Pick up changes made on other devices. The page shows local data
    // straight away and refreshes itself if the sync brings anything in.
    syncQuietly();
    window.addEventListener('online', syncQuietly);
    window.addEventListener('offline', () => showConnection());

    // From here on, changes made on other devices arrive as they happen.
    startLiveUpdates();

    // Listen for data changes from drag and drop operations
    document.addEventListener('sim-data-change', refreshCollections);

    // Listen for tab moved events
    document.addEventListener('sim-tab-moved', (e) => {
      const { sourceCollection, targetCollection } = e.detail;
      showNotification(
        `Tab moved from "${sourceCollection}" to "${targetCollection}"`
      );
    });

    // The theme was changed in the popup or in another new tab
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.userPreferences) loadUserPreferences();
    });

    // Listen for tab updates
    chrome.tabs.onCreated.addListener(() => {
      loadOpenTabs();
    });

    chrome.tabs.onRemoved.addListener(() => {
      loadOpenTabs();
    });

    // Only listen for completed tab updates to avoid excessive calls
    chrome.tabs.onUpdated.addListener((_, changeInfo) => {
      // Only reload tabs when the tab has completed loading or the URL has changed
      if (changeInfo.status === 'complete' || changeInfo.url) {
        loadOpenTabs();
      }
    });

    // Start session monitoring for authenticated users
    startSessionMonitoring();
  } catch (error) {
    console.error('Error initializing app:', error);
    showStartFailure();
  }
});
