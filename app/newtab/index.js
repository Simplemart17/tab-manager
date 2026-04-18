// New Tab main entry point for Simple Tab Manager

import dataService from '../services/data.js';
import dragDropService from '../services/dragdrop.js';
import searchService from '../services/search.js';
import searchFilters from '../components/search-filters.js';
import smartGroupingService from '../services/smart-grouping.js';

import { showNotification } from './utils.js';
import {
  isSearchActive,
  spacesSortAscending,
  selectedColorTheme,
  setSpacesSortAscending,
  setSelectedColorTheme,
} from './state.js';

import { checkAuthenticationWithRetry, startSessionMonitoring } from './auth.js';
import { loadUserPreferences, saveSettings, showSettingsModal, hideSettingsModal } from './preferences.js';
import {
  loadSpaces,
  renderWorkspaces,
  updateCollectionSpaceSelect,
  createWorkspace,
  setActiveWorkspaceAndLoad,
  showWorkspaceModal,
  hideWorkspaceModal,
  showRenameWorkspaceModal,
  hideRenameWorkspaceModal,
  renameWorkspace,
  showDeleteWorkspaceModal,
  hideDeleteWorkspaceModal,
  deleteWorkspace,
} from './workspaces.js';
import {
  loadCollections,
  renderCollections,
  createCollectionGroup,
  createCollectionTabCard,
  saveCollection,
  openTabFromCollection,
  removeTabFromCollection,
  toggleCollectionCollapse,
  showSaveModal,
  hideSaveModal,
  showMoveTabModal,
  hideMoveTabModal,
  moveTab,
  showRenameCollectionModal,
  hideRenameCollectionModal,
  renameCollection,
  showDeleteCollectionModal,
  hideDeleteCollectionModal,
  deleteCollection,
  deduplicateTabs,
  saveBulkSelectedTabs,
  deleteBulkSelectedTabs,
  showCollectionNoteModal,
  hideCollectionNoteModal,
  saveCollectionNote,
} from './collections.js';
import {
  loadOpenTabs,
  renderOpenTabs,
  createTabCard,
  toggleTabsPane,
  openTabsPane,
  closeTabsPane,
  toggleTabSelection,
  updateBulkOperationsBar,
  deselectAllTabs,
} from './tabs.js';
import { searchTabsAndCollections, searchWeb, renderSearchResults } from './search.js';
import { showSmartGroupModal, hideSmartGroupModal, renderSmartGroups, saveSmartGroups } from './smart-group.js';
import { exportData, importData } from './import-export.js';
import { initModalA11y } from '../components/modal-utils.js';

// DOM Elements
const collectionsList = document.getElementById('collections-list');
const tabsContainer = document.getElementById('tabs-container');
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
const workspacesList = document.getElementById('workspaces-list');
const collectionSpaceSelect = document.getElementById('collection-space');
const exportDataBtn = document.getElementById('export-data-btn');
const importDataBtn = document.getElementById('import-data-btn');
const importDataFile = document.getElementById('import-data-file');

// Save Collection Modal Elements
const newCollectionOption = document.getElementById('new-collection-option');
const existingCollectionOption = document.getElementById('existing-collection-option');
const newCollectionForm = document.getElementById('new-collection-form');
const existingCollectionForm = document.getElementById('existing-collection-form');
const existingCollectionSelect = document.getElementById('existing-collection-select');

// Tabs Pane Elements
const tabsPane = document.getElementById('tabs-pane');
const tabsToggleBtn = document.getElementById('tabs-toggle-btn');
const closeTabsPaneBtn = document.getElementById('close-tabs-pane');
const tabsCount = document.querySelector('.tabs-count');
const tabsToggleIcon = document.querySelector('.tabs-toggle-icon');

// Sidebar elements
const sidebar = document.querySelector('.sidebar');
const sidebarToggle = document.getElementById('sidebar-toggle');
const sortSpacesBtn = document.getElementById('sort-spaces-btn');

// Modals
const saveCollectionModal = document.getElementById('save-collection-modal');
const settingsModal = document.getElementById('settings-modal');
const workspaceModal = document.getElementById('workspace-modal');
const renameWorkspaceModal = document.getElementById('rename-workspace-modal');
const deleteWorkspaceModal = document.getElementById('delete-workspace-modal');
const renameCollectionModal = document.getElementById('rename-collection-modal');
const deleteCollectionModal = document.getElementById('delete-collection-modal');
const moveTabModal = document.getElementById('move-tab-modal');

// Save Collection Modal
const collectionNameInput = document.getElementById('collection-name');
const selectedTabsList = document.getElementById('selected-tabs');
const cancelSaveBtn = document.getElementById('cancel-save');
const confirmSaveBtn = document.getElementById('confirm-save');

// Settings Modal
const themeSelect = document.getElementById('theme-select');
const cancelSettingsBtn = document.getElementById('cancel-settings');
const saveSettingsBtn = document.getElementById('save-settings');
const colorThemeButtons = document.querySelectorAll('.color-theme-btn');

// Workspace Modal
const workspaceNameInput = document.getElementById('workspace-name');
const workspaceColorInput = document.getElementById('workspace-color');
const workspaceIconInput = document.getElementById('workspace-icon');
const workspaceIconGrid = document.getElementById('workspace-icon-grid');
const cancelWorkspaceBtn = document.getElementById('cancel-workspace');
const confirmWorkspaceBtn = document.getElementById('confirm-workspace');

// Rename Workspace Modal
const renameWorkspaceNameInput = document.getElementById('rename-workspace-name');
const renameWorkspaceColorInput = document.getElementById('rename-workspace-color');
const renameWorkspaceIconInput = document.getElementById('rename-workspace-icon');
const renameWorkspaceIconGrid = document.getElementById('rename-workspace-icon-grid');
const cancelRenameWorkspaceBtn = document.getElementById('cancel-rename-workspace');
const confirmRenameWorkspaceBtn = document.getElementById('confirm-rename-workspace');

// Delete Workspace Modal
const migrateToWorkspaceSelect = document.getElementById('migrate-to-workspace');
const workspaceCollectionsInfo = document.getElementById('workspace-collections-info');
const cancelDeleteWorkspaceBtn = document.getElementById('cancel-delete-workspace');
const confirmDeleteWorkspaceBtn = document.getElementById('confirm-delete-workspace');

// Rename Collection Modal
const renameCollectionNameInput = document.getElementById('rename-collection-name');
const cancelRenameCollectionBtn = document.getElementById('cancel-rename-collection');
const confirmRenameCollectionBtn = document.getElementById('confirm-rename-collection');

// Delete Collection Modal
const collectionTabsInfo = document.getElementById('collection-tabs-info');
const cancelDeleteCollectionBtn = document.getElementById('cancel-delete-collection');
const confirmDeleteCollectionBtn = document.getElementById('confirm-delete-collection');

// Move Tab Modal
const moveTabSpaceSelect = document.getElementById('move-tab-space');
const moveTabCollectionSelect = document.getElementById('move-tab-collection');
const cancelMoveTabBtn = document.getElementById('cancel-move-tab');
const confirmMoveTabBtn = document.getElementById('confirm-move-tab');

// Bulk Operations
const bulkOperationsBar = document.getElementById('bulk-operations-bar');
const bulkSelectedCount = document.getElementById('bulk-selected-count');
const bulkDeselectAllBtn = document.getElementById('bulk-deselect-all');
const bulkSaveTabsBtn = document.getElementById('bulk-save-tabs');
const bulkDeleteTabsBtn = document.getElementById('bulk-delete-tabs');

// Smart Group Modal
const smartGroupModal = document.getElementById('smart-group-modal');
const smartGroupList = document.getElementById('smart-group-list');
const cancelSmartGroupBtn = document.getElementById('cancel-smart-group');
const confirmSmartGroupBtn = document.getElementById('confirm-smart-group');

// Collection Note Modal
const collectionNoteModal = document.getElementById('collection-note-modal');
const collectionNoteInput = document.getElementById('collection-note-input');
const cancelCollectionNoteBtn = document.getElementById('cancel-collection-note');
const saveCollectionNoteBtn = document.getElementById('save-collection-note');

// Set up event listeners for collection note modal if present
if (collectionNoteModal) {
  cancelCollectionNoteBtn.addEventListener('click', hideCollectionNoteModal);
  saveCollectionNoteBtn.addEventListener('click', saveCollectionNote);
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
    chrome.tabs.query({}, (tabs) => {
      showSaveModal(tabs);
    });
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
  confirmSaveBtn.addEventListener('click', () => {
    saveCollection();
  });

  // Cancel settings button
  cancelSettingsBtn.addEventListener('click', () => {
    hideSettingsModal();
  });

  // Save settings button
  saveSettingsBtn.addEventListener('click', () => {
    saveSettings();
  });

  // Color theme buttons
  colorThemeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const colorTheme = btn.dataset.color;
      setSelectedColorTheme(colorTheme);

      // Update active state
      colorThemeButtons.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');

      // Apply color theme immediately
      document.documentElement.setAttribute('data-color-theme', colorTheme);
    });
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
  importDataFile.addEventListener('change', (e) => {
    if (e.target.files.length > 0) {
      const file = e.target.files[0];
      const reader = new FileReader();

      reader.onload = (event) => {
        try {
          const jsonData = event.target.result;
          importData(jsonData);
        } catch (error) {
          console.error('Error reading file:', error);
          alert('Error reading file. Please try again.');
        }
      };

      reader.readAsText(file);
    }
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
  confirmWorkspaceBtn.addEventListener('click', () => {
    createWorkspace();
  });

  // Rename workspace modal buttons
  cancelRenameWorkspaceBtn.addEventListener('click', () => {
    hideRenameWorkspaceModal();
  });

  confirmRenameWorkspaceBtn.addEventListener('click', () => {
    renameWorkspace();
  });

  // Delete workspace modal buttons
  cancelDeleteWorkspaceBtn.addEventListener('click', () => {
    hideDeleteWorkspaceModal();
  });

  confirmDeleteWorkspaceBtn.addEventListener('click', () => {
    deleteWorkspace();
  });

  // Rename collection modal buttons
  cancelRenameCollectionBtn.addEventListener('click', () => {
    hideRenameCollectionModal();
  });

  confirmRenameCollectionBtn.addEventListener('click', () => {
    renameCollection();
  });

  // Delete collection modal buttons
  cancelDeleteCollectionBtn.addEventListener('click', () => {
    hideDeleteCollectionModal();
  });

  confirmDeleteCollectionBtn.addEventListener('click', () => {
    deleteCollection();
  });

  // Move tab modal buttons
  cancelMoveTabBtn.addEventListener('click', () => {
    hideMoveTabModal();
  });

  confirmMoveTabBtn.addEventListener('click', () => {
    moveTab();
  });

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

  if (confirmSmartGroupBtn) {
    confirmSmartGroupBtn.addEventListener('click', () => {
      saveSmartGroups();
    });
  }

  // Setup workspace items click events
  const workspaceItems = workspacesList.querySelectorAll('.sidebar-item');
  workspaceItems.forEach((item) => {
    item.addEventListener('click', () => {
      // Remove active class from all items
      workspaceItems.forEach((i) => i.classList.remove('active'));
      // Add active class to clicked item
      item.classList.add('active');
      // Set active workspace and load collections
      setActiveWorkspaceAndLoad(item.dataset.spaceId);
    });
  });

  // Setup drag and drop for collections list
  collectionsList.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  });

  collectionsList.addEventListener('drop', (e) => {
    e.preventDefault();
    // Handle collection drop (could reorder or move to different workspace)
    // Collection dropped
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

  chrome.runtime.sendMessage({ action: 'syncTabs' }, (response) => {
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

// Listen for messages from background script
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'refreshDataFromServer') {
    // Refresh data from server (Supabase is now source of truth)
    console.log('Refreshing data from server...');
    loadSpaces();
    loadCollections();
    loadOpenTabs();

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

// Initialize
document.addEventListener('DOMContentLoaded', async () => {
  try {
    // Install modal focus trap / Escape / focus-restore for all .modal elements.
    initModalA11y();

    // Check authentication with retry logic
    const sessionResult = await checkAuthenticationWithRetry();

    if (!sessionResult.authenticated) {
      console.log('User not authenticated, redirecting to login');
      window.location.href = chrome.runtime.getURL(
        'app/pages/auth.html'
      );
      return;
    }

    if (sessionResult.offline) {
      // Show offline indicator
      const headerRight = document.querySelector('.header-right');
      if (headerRight && !document.getElementById('offline-indicator')) {
        const offlineBadge = document.createElement('div');
        offlineBadge.id = 'offline-indicator';
        offlineBadge.className = 'offline-indicator';
        offlineBadge.innerHTML = `
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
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
        // Insert before user profile
        const userProfile = document.getElementById('user-profile');
        headerRight.insertBefore(offlineBadge, userProfile);
      }
    } else {
      // Remove offline indicator if online
      const offlineBadge = document.getElementById('offline-indicator');
      if (offlineBadge) offlineBadge.remove();
    }

    // console.log("User authenticated successfully:", sessionResult.user?.email);
    // Update header user UI
    const userNameEl = document.getElementById('user-name');
    const userAvatarEl = document.getElementById('user-avatar');
    const userBtn = document.getElementById('user-btn');
    const userMenu = document.getElementById('user-menu');
    const userProfile = document.getElementById('user-profile');
    const logoutLink = document.getElementById('logout-link');
    const user = sessionResult.user;
    const displayName =
      (user?.user_metadata &&
        (user.user_metadata.full_name || user.user_metadata.name)) ||
      user?.email ||
      'User';
    if (userNameEl) userNameEl.textContent = displayName;
    if (userAvatarEl)
      userAvatarEl.textContent = (displayName || '?')
        .trim()
        .charAt(0)
        .toUpperCase();

    const closeUserMenu = () => {
      if (!userProfile || !userBtn || !userMenu) return;
      // Determine whether focus is currently inside the menu before we disable it
      const activeEl = document.activeElement;
      const focusInsideMenu = !!(activeEl && userMenu.contains(activeEl));

      // Close menu UI
      userProfile.classList.remove('open');
      userBtn.setAttribute('aria-expanded', 'false');

      // If focus is inside the menu, move it back to the trigger button first
      if (focusInsideMenu) {
        userBtn.focus();
      }

      // Prevent interaction/focus via inert instead of aria-hidden
      userMenu.inert = true;
    };

    if (userBtn && userProfile) {
      // Initialize in closed state
      if (userMenu) userMenu.inert = true;

      userBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = userProfile.classList.contains('open');
        if (isOpen) {
          closeUserMenu();
        } else {
          userProfile.classList.add('open');
          userBtn.setAttribute('aria-expanded', 'true');
          if (userMenu) userMenu.inert = false;
        }
      });

      document.addEventListener('click', (e) => {
        if (!userProfile.contains(e.target) && e.target !== userBtn) {
          closeUserMenu();
        }
      });
    }
    if (logoutLink) {
      logoutLink.addEventListener('click', (e) => {
        e.preventDefault();
        chrome.runtime.sendMessage({ action: 'authLogout' }, () => {
          window.location.href = chrome.runtime.getURL(
            'app/pages/auth.html'
          );
        });
      });
    }

    // Add click event listener to document to close tabs pane when clicking outside
    document.addEventListener('click', (e) => {
      if (tabsPane.classList.contains('open')) {
        if (!tabsPane.contains(e.target) && !tabsToggleBtn.contains(e.target)) {
          closeTabsPane();
        }
      }
    });

    // Initialize data service
    await dataService.init();

    // Load user preferences
    await loadUserPreferences();

    // Load spaces
    await loadSpaces();

    // Load collections
    await loadCollections();

    // Load open tabs
    loadOpenTabs();

    // Setup event listeners
    setupEventListeners();

    // Dismiss page loading overlay now that core data is ready
    const pageLoadingEl = document.getElementById('page-loading');
    if (pageLoadingEl) {
      pageLoadingEl.classList.add('hidden');
      setTimeout(() => pageLoadingEl.remove(), 300);
    }

    // Initialize search filters
    await searchFilters.init(
      searchFiltersContainer,
      searchInput,
      (searchData) => {
        searchTabsAndCollections(searchData.query);
      }
    );

    // Listen for data changes from drag and drop operations
    document.addEventListener('sim-data-change', async () => {
      await loadCollections();
    });

    // Listen for tab moved events
    document.addEventListener('sim-tab-moved', (e) => {
      const { sourceCollection, targetCollection } = e.detail;
      showNotification(
        `Tab moved from "${sourceCollection}" to "${targetCollection}"`
      );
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
    const pageLoadingEl = document.getElementById('page-loading');
    if (pageLoadingEl) pageLoadingEl.remove();
  }
});
