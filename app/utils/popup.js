// Popup script for Simple Tab Manager
import dataService from '../services/data.js';
import { generateUuid } from '../utils/uuid.js';
import { initModalA11y } from '../components/modal-utils.js';
import { showFieldError, clearFieldErrors } from '../components/dialogs.js';
import { safeFaviconSrc } from './favicon.js';



// DOM Elements
const openTabsList = document.getElementById('open-tabs');
const collectionsList = document.getElementById('collections-list');
const workspacesList = document.getElementById('workspaces-list');
const newCollectionBtn = document.getElementById('new-collection-btn');
const newWorkspaceBtn = document.getElementById('new-workspace-btn');
const syncBtn = document.getElementById('sync-btn');
const settingsBtn = document.getElementById('settings-btn');
const authLoginBtn = document.getElementById('auth-login-btn');
const authRegisterBtn = document.getElementById('auth-register-btn');
const collectionSpaceSelect = document.getElementById('collection-space');

// Modals
const saveCollectionModal = document.getElementById('save-collection-modal');
const settingsModal = document.getElementById('settings-modal');

// Save Collection Modal
const collectionNameInput = document.getElementById('collection-name');
const selectedTabsList = document.getElementById('selected-tabs');
const cancelSaveBtn = document.getElementById('cancel-save');
const confirmSaveBtn = document.getElementById('confirm-save');

// Settings Modal
const themeSelect = document.getElementById('theme-select');
const cancelSettingsBtn = document.getElementById('cancel-settings');
const saveSettingsBtn = document.getElementById('save-settings');



// State
let currentTabs = [];
let collections = [];
let selectedTabs = [];
let activeWorkspace = '';
let workspaces = [];
let userPreferences = {
  theme: 'dark',
  syncEnabled: true,
  autoSaveEnabled: true
};

// Error handling and context validation
const handleChromeError = (error) => {
  console.error('Chrome API error:', error);
  if (error.message.includes('Extension context invalidated')) {
    // Show error message to user
    const errorDiv = document.createElement('div');
    errorDiv.className = 'error-message';
    errorDiv.textContent = 'Extension context has been invalidated. Please refresh the page.';
    document.body.insertBefore(errorDiv, document.body.firstChild);

    // Disable all interactive elements
    document.querySelectorAll('button').forEach(btn => btn.disabled = true);
    document.querySelectorAll('input').forEach(input => input.disabled = true);
  }
};

// Safe Chrome API wrapper
const safeApiCall = async (apiCall) => {
  try {
    return await apiCall();
  } catch (error) {
    handleChromeError(error);
    throw error;
  }
};

function showNotification(message, type = 'success') {
  try {
    const existing = document.querySelector('.notification');
    if (existing) existing.remove();

    const container = document.createElement('div');
    container.className = 'notification ' + type;
    container.setAttribute('role', type === 'error' ? 'alert' : 'status');
    container.setAttribute('aria-live', type === 'error' ? 'assertive' : 'polite');
    container.textContent = message;

    const closeBtn = document.createElement('button');
    closeBtn.className = 'notification-close';
    closeBtn.setAttribute('aria-label', 'Close notification');
    closeBtn.innerHTML = '\u00d7';

    closeBtn.addEventListener('click', () => {
      container.classList.add('hide');
      setTimeout(() => container.remove(), 200);
    });

    container.appendChild(closeBtn);
    document.body.appendChild(container);

    setTimeout(() => {
      if (!container.classList.contains('hide')) {
        container.classList.add('hide');
        setTimeout(() => container.remove(), 200);
      }
    }, 5000);
  } catch (e) {
    console.error('Failed to show notification', e);
  }
}

/**
 * Show a confirmation modal and return a Promise<boolean>.
 * Resolves true if the user confirms, false if they cancel.
 */
function showConfirmModal(title, message) {
  return new Promise((resolve) => {
    const modal = document.getElementById('confirm-modal');
    const titleEl = document.getElementById('confirm-modal-title');
    const msgEl = document.getElementById('confirm-modal-message');
    const okBtn = document.getElementById('confirm-modal-ok');
    const cancelBtn = document.getElementById('confirm-modal-cancel');
    if (!modal) {
      console.error('Confirm dialog markup is missing from the popup');
      resolve(false);
      return;
    }

    titleEl.textContent = title;
    msgEl.textContent = message;
    modal.classList.add('show');

    const cleanup = (result) => {
      modal.classList.remove('show');
      okBtn.removeEventListener('click', onOk);
      cancelBtn.removeEventListener('click', onCancel);
      resolve(result);
    };
    const onOk = () => cleanup(true);
    const onCancel = () => cleanup(false);
    okBtn.addEventListener('click', onOk);
    cancelBtn.addEventListener('click', onCancel);
  });
}

// Initialize
document.addEventListener('DOMContentLoaded', async () => {
  // Install modal focus trap / Escape / focus-restore for all .modal elements.
  initModalA11y();

  // Check auth: if not signed in, open auth page in a new tab and close popup
  chrome.runtime.sendMessage({ action: 'authGetSession' }, async (resp) => {
    const signedIn = !!resp?.data?.session?.user;
    if (!signedIn) {
      chrome.tabs.create({ url: chrome.runtime.getURL('app/pages/newtab.html') });
      window.close();
      return;
    }
    // Hide Sign Up when user is authenticated
    if (authRegisterBtn) authRegisterBtn.style.display = 'none';

    // Initialize data service and UI
    await dataService.init();
    await loadUserPreferences();
    await loadWorkspaces();
    await loadCollections();
    await loadOpenTabs();
    setupEventListeners();
  });
});

// Load user preferences
async function loadUserPreferences() {
  try {
    const result = await safeApiCall(() => chrome.storage.local.get(['userPreferences']));
    if (result.userPreferences) {
      userPreferences = result.userPreferences;

      // Apply theme
      if (userPreferences.theme === 'dark') {
        document.documentElement.setAttribute('data-theme', 'dark');
      } else if (userPreferences.theme === 'system') {
        const prefersDarkScheme = window.matchMedia('(prefers-color-scheme: dark)');
        if (prefersDarkScheme.matches) {
          document.documentElement.setAttribute('data-theme', 'dark');
        }
      }

      // Apply color theme (keep in sync with Supabase value)
      const colorTheme = userPreferences.colorTheme || 'purple';
      document.documentElement.setAttribute('data-color-theme', colorTheme);

      // Update form elements
      themeSelect.value = userPreferences.theme;
    }
  } catch (error) {
    handleChromeError(error);
  }
}

// Load collections from IndexedDB/Supabase (via dataService)
async function loadCollections() {
  try {
    // Load all collections and then filter by active workspace in memory
    collections = await dataService.getCollections();
    filterCollectionsByWorkspace(activeWorkspace);
  } catch (error) {
    console.error('Failed to load collections', error);
    showNotification('Failed to load collections. Please try again.', 'error');
  }
}
// Load workspaces (dynamic)
async function loadWorkspaces() {
  try {
    workspaces = await dataService.getSpaces();

    if (!activeWorkspace || !workspaces.find(w => w.id === activeWorkspace)) {
      activeWorkspace = workspaces[0]?.id || '';
    }
    renderWorkspaces();
    populateWorkspaceSelect();
  } catch (e) {
    console.error('Failed to load workspaces', e);
    showNotification('Failed to load workspaces. Please try again.', 'error');
  }
}

function renderWorkspaces() {
  workspacesList.innerHTML = '';
  workspaces.forEach((w) => {
    const item = document.createElement('div');
    item.className = 'space-item' + ((w.id === activeWorkspace) ? ' active' : '');
    item.dataset.spaceId = w.id;

    const color = document.createElement('div');
    color.className = 'space-color';
    color.style.backgroundColor = w.color || '#914CE6';

    const name = document.createElement('div');
    name.className = 'space-name';
    name.textContent = w.name;

    item.appendChild(color);
    item.appendChild(name);

    item.addEventListener('click', () => {
      activeWorkspace = w.id;
      renderWorkspaces();
      filterCollectionsByWorkspace(activeWorkspace);
    });

    workspacesList.appendChild(item);
  });
}

function populateWorkspaceSelect() {
  if (!collectionSpaceSelect) return;
  collectionSpaceSelect.innerHTML = '';
  workspaces.forEach(w => {
    const opt = document.createElement('option');
    opt.value = w.id;
    opt.textContent = w.name;
    collectionSpaceSelect.appendChild(opt);
  });
  collectionSpaceSelect.value = activeWorkspace;
}


// Load open tabs
async function loadOpenTabs() {
  try {
    const tabs = await safeApiCall(() => chrome.tabs.query({}));
    currentTabs = tabs;
    renderOpenTabs();
  } catch (error) {
    handleChromeError(error);
  }
}

// Render open tabs list
function renderOpenTabs() {
  openTabsList.innerHTML = '';

  currentTabs.forEach(tab => {
    const tabElement = createTabElement(tab);
    openTabsList.appendChild(tabElement);
  });
}

// Create tab element
function createTabElement(tab) {
  const tabElement = document.createElement('div');
  tabElement.className = 'tab-item';
  tabElement.dataset.tabId = tab.id;

  const favicon = document.createElement('img');
  favicon.className = 'tab-favicon';
  const defaultIcon = chrome.runtime.getURL('app/assets/icons/icon16.png');
  favicon.src = safeFaviconSrc(tab.favIconUrl);
  favicon.onerror = () => {
    favicon.onerror = null; // prevent infinite loop
    favicon.src = defaultIcon;
  };

  const title = document.createElement('div');
  title.className = 'tab-title';
  title.textContent = tab.title;

  const actions = document.createElement('div');
  actions.className = 'tab-actions';

  const saveBtn = document.createElement('button');
  saveBtn.className = 'tab-btn';
  saveBtn.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path>
      <polyline points="17 21 17 13 7 13 7 21"></polyline>
      <polyline points="7 3 7 8 15 8"></polyline>
    </svg>
  `;

  saveBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    showSaveModal([tab]);
  });

  const closeBtn = document.createElement('button');
  closeBtn.className = 'tab-btn';
  closeBtn.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <line x1="18" y1="6" x2="6" y2="18"></line>
      <line x1="6" y1="6" x2="18" y2="18"></line>
    </svg>
  `;

  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    chrome.tabs.remove(tab.id);
    tabElement.remove();
  });

  actions.appendChild(saveBtn);
  actions.appendChild(closeBtn);

  tabElement.appendChild(favicon);
  tabElement.appendChild(title);
  tabElement.appendChild(actions);

  tabElement.addEventListener('click', () => {
    chrome.tabs.update(tab.id, { active: true });
    chrome.windows.update(tab.windowId, { focused: true });
  });

  return tabElement;
}

// Render collections
function renderCollections() {
  collectionsList.innerHTML = '';

  collections.forEach(collection => {
    const collectionElement = createCollectionElement(collection);
    collectionsList.appendChild(collectionElement);
  });
}

// Create collection element
function createCollectionElement(collection) {
  const collectionElement = document.createElement('div');
  collectionElement.className = 'collection-item';
  collectionElement.dataset.collectionId = collection.id;

  // Find the workspace color
  const workspace = workspaces.find(w => w.id === collection.spaceId) || workspaces[0];
  if (workspace && workspace.color) {
    collectionElement.style.borderLeft = `4px solid ${workspace.color}`;
  }

  const header = document.createElement('div');
  header.className = 'collection-header';

  const title = document.createElement('div');
  title.className = 'collection-title';
  title.textContent = collection.name;

  const tabCount = document.createElement('div');
  tabCount.className = 'collection-tab-count';
  tabCount.textContent = `${collection.tabs.length} tab${collection.tabs.length !== 1 ? 's' : ''}`;

  header.appendChild(title);
  header.appendChild(tabCount);

  const tabs = document.createElement('div');
  tabs.className = 'collection-tabs';

  // Show up to 5 tab favicons
  collection.tabs.slice(0, 5).forEach(tab => {
    const tabIcon = document.createElement('div');
    tabIcon.className = 'collection-tab';

    const favicon = document.createElement('img');
    const defaultIcon = chrome.runtime.getURL('app/assets/icons/icon16.png');
    favicon.src = safeFaviconSrc(tab.favicon);
    favicon.onerror = () => {
      favicon.onerror = null;
      favicon.src = defaultIcon;
    };

    tabIcon.appendChild(favicon);
    tabs.appendChild(tabIcon);
  });

  const actions = document.createElement('div');
  actions.className = 'collection-actions';

  const openBtn = document.createElement('button');
  openBtn.className = 'collection-btn';
  openBtn.textContent = 'Open All';
  openBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    openCollection(collection.id);
  });



  const deleteBtn = document.createElement('button');
  deleteBtn.className = 'collection-btn';
  deleteBtn.textContent = 'Delete';
  deleteBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    deleteCollection(collection.id);
  });

  actions.appendChild(openBtn);


  actions.appendChild(deleteBtn);

  collectionElement.appendChild(header);
  collectionElement.appendChild(tabs);
  collectionElement.appendChild(actions);

  return collectionElement;
}

// Set up event listeners
function setupEventListeners() {
  // New collection button
  newCollectionBtn.addEventListener('click', () => {
    showSaveModal([]);
  });

  // New workspace button
  setupWorkspaceModal();
  newWorkspaceBtn.addEventListener('click', () => {
    showWorkspaceModal();
  });

  // Sync button (removed from popup UI). Guard in case it's present.
  if (syncBtn) {
    syncBtn.addEventListener('click', () => {
      syncTabs();
    });
  }

  // Settings button
  settingsBtn.addEventListener('click', () => {
    showSettingsModal();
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

  // Auth buttons
  // Auth buttons: bind based on current session state
  const bindAuthButtons = () => {
    chrome.runtime.sendMessage({ action: 'authGetSession' }, (resp) => {
      const signedIn = !!resp?.data?.session?.user;
      if (signedIn) {
        if (authRegisterBtn) authRegisterBtn.style.display = 'none';
        if (authLoginBtn) {
          authLoginBtn.textContent = 'Sign Out';
          authLoginBtn.title = 'Sign out';
          authLoginBtn.onclick = () => {
            chrome.runtime.sendMessage({ action: 'authLogout' }, () => {
              chrome.tabs.create({ url: chrome.runtime.getURL('app/pages/newtab.html') });
              window.close();
            });
          };
        }
      } else {
        if (authLoginBtn) {
          authLoginBtn.textContent = 'Sign In';
          authLoginBtn.title = 'Sign in';
          authLoginBtn.onclick = () => {
            chrome.tabs.create({ url: chrome.runtime.getURL('app/pages/auth.html#signin') });
            window.close();
          };
        }
        if (authRegisterBtn) {
          authRegisterBtn.style.display = '';
          authRegisterBtn.onclick = () => {
            chrome.tabs.create({ url: chrome.runtime.getURL('app/pages/auth.html#signup') });
            window.close();
          };
        }
      }
    });
  };
  bindAuthButtons();


  // Setup workspace items click events
  const spaceItems = workspacesList.querySelectorAll('.space-item');
  spaceItems.forEach(item => {
    item.addEventListener('click', () => {
      // Remove active class from all items
      spaceItems.forEach(i => i.classList.remove('active'));
      // Add active class to clicked item
      item.classList.add('active');
      // Set active workspace
      activeWorkspace = item.dataset.spaceId;
      // Filter collections by workspace
      filterCollectionsByWorkspace(activeWorkspace);
    });
  });
}

// Show save collection modal
function showSaveModal(tabs) {
  selectedTabs = tabs;

  // Clear previous data
  collectionNameInput.value = '';
  selectedTabsList.innerHTML = '';
  collectionSpaceSelect.value = activeWorkspace;

  // Add selected tabs to the list
  selectedTabs.forEach(tab => {
    const tabElement = document.createElement('div');
    tabElement.className = 'tab-item';

    const favicon = document.createElement('img');
    favicon.className = 'tab-favicon';
    const defaultIcon = chrome.runtime.getURL('app/assets/icons/icon16.png');
    favicon.src = safeFaviconSrc(tab.favIconUrl);
    favicon.onerror = () => {
      favicon.onerror = null;
      favicon.src = defaultIcon;
    };

    const title = document.createElement('div');
    title.className = 'tab-title';
    title.textContent = tab.title;

    tabElement.appendChild(favicon);
    tabElement.appendChild(title);

    selectedTabsList.appendChild(tabElement);
  });

  saveCollectionModal.classList.add('show');
}

// Hide save collection modal
function hideSaveModal() {
  saveCollectionModal.classList.remove('show');
  selectedTabs = [];
}

// Show settings modal
function showSettingsModal() {
  settingsModal.classList.add('show');
}

// Hide settings modal
function hideSettingsModal() {
  settingsModal.classList.remove('show');
}





// Save collection
async function saveCollection() {
  const name = collectionNameInput.value.trim();

  if (!name) {
    showNotification('Please enter a collection name', 'error');
    return;
  }

  try {
    // Ensure there is at least one workspace/space; for new users, create a default "Personal" space
    if (!workspaces || workspaces.length === 0) {
      const defaultSpace = await dataService.ensureDefaultSpace();
      workspaces = [defaultSpace];
      activeWorkspace = defaultSpace.id;
      renderWorkspaces();
      populateWorkspaceSelect();
    }

    const spaceId = collectionSpaceSelect.value || activeWorkspace;
    if (!spaceId) {
      showNotification('Please select a workspace', 'error');
      return;
    }

    const tabs = selectedTabs.map(tab => ({
      id: generateUuid(),
      chromeTabId: tab.id,
      url: tab.url,
      title: tab.title,
      favicon: safeFaviconSrc(tab.favIconUrl)
    }));

    // Persist via dataService (IndexedDB + immediate Supabase sync)
    await dataService.createCollection(name, spaceId, tabs);

    hideSaveModal();

    // Refresh local collections list and UI
    collections = await dataService.getCollections();
    filterCollectionsByWorkspace(activeWorkspace);
  } catch (error) {
    console.error('Failed to save collection', error);
    showNotification('Failed to save collection. Please try again.', 'error');
  }
}

// Open collection tabs
async function openCollection(collectionId) {
  try {
    const collection = await dataService.getCollection(collectionId);
    if (!collection || !collection.tabs || collection.tabs.length === 0) return;

    // Only http(s) URLs are opened, same rule as the background worker: a
    // stored javascript:, data: or file: URL must never be navigated to.
    const isSafe = (url) => {
      try {
        const proto = new URL(url).protocol;
        return proto === 'http:' || proto === 'https:';
      } catch (_) {
        return false;
      }
    };
    collection.tabs.filter(tab => isSafe(tab.url)).forEach(tab => {
      chrome.tabs.create({
        url: tab.url,
        active: false
      });
    });
  } catch (error) {
    console.error('Failed to open collection', error);
    showNotification('Failed to open collection. Please try again.', 'error');
  }
}

// Delete collection
async function deleteCollection(collectionId) {
  const confirmed = await showConfirmModal(
    'Delete Collection',
    'This will permanently delete the collection and all its tabs. This cannot be undone.'
  );
  if (!confirmed) return;

  try {
    await dataService.deleteCollection(collectionId);

    // Refresh local collections list and UI
    collections = await dataService.getCollections();
    filterCollectionsByWorkspace(activeWorkspace);
    showNotification('Collection deleted.', 'success');
  } catch (error) {
    console.error('Failed to delete collection', error);
    showNotification('Failed to delete collection. Please try again.', 'error');
  }
}

// Save settings
function saveSettings() {
  // Preserve existing preferences (including colorTheme, syncEnabled, etc.)
  userPreferences = {
    ...userPreferences,
    theme: themeSelect.value
  };

  chrome.storage.local.set({ userPreferences }, () => {
    // Apply theme
    if (userPreferences.theme === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
    } else if (userPreferences.theme === 'light') {
      document.documentElement.removeAttribute('data-theme');
    } else if (userPreferences.theme === 'system') {
      const prefersDarkScheme = window.matchMedia('(prefers-color-scheme: dark)');
      if (prefersDarkScheme.matches) {
        document.documentElement.setAttribute('data-theme', 'dark');
      } else {
        document.documentElement.removeAttribute('data-theme');
      }
    }

    // Send message to background script
    chrome.runtime.sendMessage({
      action: 'updatePreferences',
      preferences: { theme: userPreferences.theme }
    });

    hideSettingsModal();

    // Refresh collections to update UI (if collaboration setting changed)
    renderCollections();
  });
}



// Sync tabs
function syncTabs() {
  if (!userPreferences.syncEnabled) {
    showNotification('Sync is disabled. Enable it in settings first.', 'error');
    return;
  }
  if (!syncBtn) {
    chrome.runtime.sendMessage({ action: 'syncTabs' });
    return;
  }

  // Prevent multiple sync operations
  if (syncBtn.classList.contains('syncing')) return;

  // Add syncing state - this will trigger the CSS animation and disable the button
  syncBtn.classList.add('syncing');
  syncBtn.disabled = true;

  chrome.runtime.sendMessage({ action: 'syncTabs' }, (resp) => {
    // Remove syncing state after a minimum duration to ensure user sees the animation
    setTimeout(() => {
      if (syncBtn) {
        syncBtn.classList.remove('syncing');
        syncBtn.disabled = false;
      }
    }, 1000);
    if (chrome.runtime.lastError) {
      console.error('Sync failed:', chrome.runtime.lastError);
      showNotification('Sync failed. Please try again.', 'error');
    } else if (resp?.error) {
      showNotification(resp.error, 'error');
    }
  });
}


// Filter collections by workspace
function filterCollectionsByWorkspace(workspaceId) {
  collectionsList.innerHTML = '';

  collections
    .filter(collection => !workspaceId || collection.spaceId === workspaceId)
    .forEach(collection => {
      const collectionElement = createCollectionElement(collection);
      collectionsList.appendChild(collectionElement);
    });
}

// --- New workspace ----------------------------------------------------------

const WORKSPACE_COLORS = [
  { value: '#914CE6', name: 'Purple' },
  { value: '#4F5BD5', name: 'Indigo' },
  { value: '#3B82F6', name: 'Blue' },
  { value: '#10B981', name: 'Green' },
  { value: '#F59E0B', name: 'Amber' },
  { value: '#EF4444', name: 'Red' },
  { value: '#EC4899', name: 'Pink' },
  { value: '#64748B', name: 'Slate' },
];

function setupWorkspaceModal() {
  const form = document.getElementById('workspace-form');
  const swatches = document.getElementById('workspace-swatches');
  if (!form || !swatches) return;

  WORKSPACE_COLORS.forEach((color, index) => {
    const label = document.createElement('label');
    label.className = 'swatch';
    label.title = color.name;

    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'workspace-color';
    radio.value = color.value;
    radio.checked = index === 0;
    radio.setAttribute('aria-label', color.name);

    const dot = document.createElement('span');
    dot.className = 'swatch-dot';
    dot.style.backgroundColor = color.value;

    label.appendChild(radio);
    label.appendChild(dot);
    swatches.appendChild(label);
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    createWorkspaceFromModal();
  });
  document.getElementById('cancel-workspace').addEventListener('click', hideWorkspaceModal);
}

function showWorkspaceModal() {
  const modal = document.getElementById('workspace-modal');
  const nameInput = document.getElementById('workspace-name');
  if (!modal || !nameInput) return;
  clearFieldErrors(modal);
  nameInput.value = '';
  const first = modal.querySelector('input[name="workspace-color"]');
  if (first) first.checked = true;
  // The shared modal code focuses the name field and, on close, returns
  // focus to the button that opened the form.
  modal.classList.add('show');
}

function hideWorkspaceModal() {
  document.getElementById('workspace-modal')?.classList.remove('show');
}

async function createWorkspaceFromModal() {
  const modal = document.getElementById('workspace-modal');
  const nameInput = document.getElementById('workspace-name');
  const submit = document.getElementById('confirm-workspace');
  const name = nameInput.value.trim();

  if (!name) {
    showFieldError(nameInput, 'Give the workspace a name.');
    return;
  }
  if (workspaces.some((w) => (w.name || '').trim().toLowerCase() === name.toLowerCase())) {
    showFieldError(nameInput, 'You already have a workspace with that name.');
    return;
  }

  const color = modal.querySelector('input[name="workspace-color"]:checked')?.value || WORKSPACE_COLORS[0].value;
  submit.disabled = true;
  try {
    const space = await dataService.createSpace(name, color, 'briefcase');
    activeWorkspace = space.id;
    hideWorkspaceModal();
    await loadWorkspaces();
    filterCollectionsByWorkspace(activeWorkspace);
    showNotification(`Workspace "${name}" created`, 'success');
  } catch (error) {
    console.error('Failed to create workspace', error);
    showNotification('Could not create the workspace. Please try again.', 'error');
  } finally {
    submit.disabled = false;
  }
}