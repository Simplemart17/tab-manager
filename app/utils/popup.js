// Popup script for Simple Tab Manager
import dataService from '../services/data.js';
import { initModalA11y } from '../components/modal-utils.js';
import { confirmDialog, showFieldError, clearFieldErrors, wireConfirm } from '../components/dialogs.js';
import { showNotification, showUndoNotification } from '../components/notifications.js';
import { checkAuthentication } from '../newtab/auth.js';
import { loadViewState, rememberWorkspace } from '../newtab/view-state.js';
import { generateUuid } from './uuid.js';
import { safeFaviconSrc } from './favicon.js';
import { isWebUrl } from './domain.js';
import { withoutNewTabs } from './open-tabs.js';
import { applyTheme } from './theme.js';
import { sortByPosition, sortSpaces, tabCountText, workspaceNameProblem } from './ordering.js';

// DOM Elements
const openTabsList = document.getElementById('open-tabs');
const collectionsList = document.getElementById('collections-list');
const workspacesList = document.getElementById('workspaces-list');
const signOutBtn = document.getElementById('sign-out-btn');
const saveCollectionModal = document.getElementById('save-collection-modal');
const collectionNameInput = document.getElementById('collection-name');
const collectionSpaceSelect = document.getElementById('collection-space');
const selectedTabsList = document.getElementById('selected-tabs');
const settingsModal = document.getElementById('settings-modal');
const themeSelect = document.getElementById('theme-select');

// State
let collections = [];
let selectedTabs = [];
let activeWorkspace = '';
let workspaces = [];

function openAppPage(page) {
  chrome.tabs.create({ url: chrome.runtime.getURL(`app/pages/${page}`) });
  window.close();
}

// Initialize
document.addEventListener('DOMContentLoaded', async () => {
  // Install modal focus trap / Escape / focus-restore for all .modal elements.
  initModalA11y();
  try {
    await loadTheme();

    const { signedOut } = await checkAuthentication();
    if (signedOut) {
      openAppPage('auth.html');
      return;
    }

    await dataService.init();
    activeWorkspace = (await loadViewState()).workspaceId;
    await loadWorkspaces();
    await loadCollections();
    await loadOpenTabs();
    setupEventListeners();
  } catch (error) {
    console.error('Could not start the popup:', error);
    showNotification('Your tabs could not be loaded. Close this window and open it again.', 'error');
  }
});

// A sync changed the stored data, or the user logged out elsewhere
chrome.runtime.onMessage.addListener((request) => {
  if (request.action !== 'refreshDataFromServer') return;
  if (request.signedOut) window.close();
  else loadWorkspaces().then(loadCollections);
});

async function loadTheme() {
  const { userPreferences } = await chrome.storage.local.get(['userPreferences']);
  themeSelect.value = applyTheme(userPreferences || {}).theme;
}

async function loadWorkspaces() {
  try {
    workspaces = sortSpaces(await dataService.getSpaces());
    if (!workspaces.some((w) => w.id === activeWorkspace)) {
      activeWorkspace = workspaces[0]?.id || '';
    }
    renderWorkspaces();
  } catch (e) {
    console.error('Failed to load workspaces', e);
    showNotification('Failed to load workspaces. Please try again.', 'error');
  }
}

async function loadCollections() {
  try {
    collections = sortByPosition(await dataService.getCollections());
    renderCollections();
  } catch (error) {
    console.error('Failed to load collections', error);
    showNotification('Failed to load collections. Please try again.', 'error');
  }
}

async function loadOpenTabs() {
  const tabs = withoutNewTabs(await chrome.tabs.query({}));
  openTabsList.replaceChildren(...tabs.map(createTabElement));
}

function createFavicon(url) {
  const favicon = document.createElement('img');
  favicon.alt = '';
  favicon.src = safeFaviconSrc(url);
  favicon.onerror = () => {
    favicon.onerror = null; // prevent infinite loop
    favicon.src = chrome.runtime.getURL('app/assets/icons/icon16.png');
  };
  return favicon;
}

// --- Workspaces -------------------------------------------------------------

function renderWorkspaces() {
  workspacesList.replaceChildren(
    ...workspaces.map((w) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'space-item';
      item.dataset.spaceId = w.id;

      const color = document.createElement('span');
      color.className = 'space-color';
      color.style.backgroundColor = w.color || '#914CE6';

      const name = document.createElement('span');
      name.className = 'space-name';
      name.textContent = w.name;

      item.append(color, name);
      item.addEventListener('click', () => {
        activeWorkspace = w.id;
        rememberWorkspace(w.id);
        markActiveWorkspace();
        renderCollections();
      });
      return item;
    })
  );
  markActiveWorkspace();
}

function markActiveWorkspace() {
  workspacesList.querySelectorAll('.space-item').forEach((item) => {
    const active = item.dataset.spaceId === activeWorkspace;
    item.classList.toggle('active', active);
    if (active) item.setAttribute('aria-current', 'true');
    else item.removeAttribute('aria-current');
  });
}

// --- Open tabs --------------------------------------------------------------

// Create tab element
function createTabElement(tab) {
  const tabElement = document.createElement('div');
  tabElement.className = 'tab-item';
  tabElement.dataset.tabId = tab.id;

  const favicon = createFavicon(tab.favIconUrl);
  favicon.className = 'tab-favicon';

  const title = document.createElement('div');
  title.className = 'tab-title';
  title.textContent = tab.title;

  const actions = document.createElement('div');
  actions.className = 'tab-actions';

  const saveBtn = document.createElement('button');
  saveBtn.className = 'tab-btn';
  saveBtn.title = 'Save to a new collection';
  saveBtn.setAttribute('aria-label', `Save ${tab.title || 'tab'} to a new collection`);
  saveBtn.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path>
      <polyline points="17 21 17 13 7 13 7 21"></polyline>
      <polyline points="7 3 7 8 15 8"></polyline>
    </svg>
  `;
  saveBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (isWebUrl(tab.url)) showSaveModal([tab]);
    else showNotification('Only web pages can be saved.', 'warning');
  });

  const closeBtn = document.createElement('button');
  closeBtn.className = 'tab-btn';
  closeBtn.title = 'Close tab';
  closeBtn.setAttribute('aria-label', `Close ${tab.title || 'tab'}`);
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

  actions.append(saveBtn, closeBtn);
  tabElement.append(favicon, title, actions);

  tabElement.addEventListener('click', () => {
    chrome.tabs.update(tab.id, { active: true });
    chrome.windows.update(tab.windowId, { focused: true });
  });

  return tabElement;
}

// --- Collections ------------------------------------------------------------

// The collections of the active workspace
function renderCollections() {
  collectionsList.replaceChildren(
    ...collections
      .filter((collection) => !activeWorkspace || collection.spaceId === activeWorkspace)
      .map(createCollectionElement)
  );
}

// Create collection element
function createCollectionElement(collection) {
  const collectionElement = document.createElement('div');
  collectionElement.className = 'collection-item';
  collectionElement.dataset.collectionId = collection.id;

  const workspace = workspaces.find((w) => w.id === collection.spaceId);
  if (workspace?.color) collectionElement.style.borderLeft = `4px solid ${workspace.color}`;

  const header = document.createElement('div');
  header.className = 'collection-header';

  const title = document.createElement('div');
  title.className = 'collection-title';
  title.textContent = collection.name;

  const savedTabs = collection.tabs || [];
  const tabCount = document.createElement('div');
  tabCount.className = 'collection-tab-count';
  tabCount.textContent = tabCountText(savedTabs.length);

  header.append(title, tabCount);

  // Show up to 5 tab favicons
  const tabs = document.createElement('div');
  tabs.className = 'collection-tabs';
  savedTabs.slice(0, 5).forEach((tab) => {
    const tabIcon = document.createElement('div');
    tabIcon.className = 'collection-tab';
    tabIcon.appendChild(createFavicon(tab.favicon));
    tabs.appendChild(tabIcon);
  });

  const actions = document.createElement('div');
  actions.className = 'collection-actions';

  const openBtn = document.createElement('button');
  openBtn.className = 'collection-btn';
  openBtn.textContent = 'Open All';
  openBtn.setAttribute('aria-label', `Open all tabs in ${collection.name}`);
  openBtn.addEventListener('click', () => openCollection(collection.id));

  const deleteBtn = document.createElement('button');
  deleteBtn.className = 'collection-btn';
  deleteBtn.textContent = 'Delete';
  deleteBtn.setAttribute('aria-label', `Delete collection ${collection.name}`);
  deleteBtn.addEventListener('click', () => deleteCollection(collection.id));

  actions.append(openBtn, deleteBtn);
  collectionElement.append(header, tabs, actions);
  return collectionElement;
}

// Set up event listeners
function setupEventListeners() {
  document.getElementById('new-collection-btn').addEventListener('click', () => showSaveModal([]));
  document.getElementById('cancel-save').addEventListener('click', hideSaveModal);
  wireConfirm(document.getElementById('confirm-save'), saveCollection);

  setupWorkspaceModal();
  document.getElementById('new-workspace-btn').addEventListener('click', showWorkspaceModal);

  document.getElementById('settings-btn').addEventListener('click', () => settingsModal.classList.add('show'));
  document.getElementById('cancel-settings').addEventListener('click', () => {
    settingsModal.classList.remove('show');
    loadTheme(); // put the unsaved choice back
  });
  wireConfirm(document.getElementById('save-settings'), saveSettings);

  signOutBtn.addEventListener('click', signOut);
}

async function signOut() {
  // Signing out uploads pending changes first, which can take a few seconds.
  signOutBtn.disabled = true;
  signOutBtn.textContent = 'Signing out…';
  try {
    const response = await chrome.runtime.sendMessage({ action: 'authLogout' });
    if (!response?.success) throw new Error(response?.error || 'No answer');
    openAppPage('auth.html');
  } catch (error) {
    console.error('Sign out failed:', error);
    showNotification('Could not sign out. Please try again.', 'error');
    signOutBtn.disabled = false;
    signOutBtn.textContent = 'Sign Out';
  }
}

// Show save collection modal
function showSaveModal(tabs) {
  selectedTabs = tabs;
  collectionNameInput.value = '';
  collectionSpaceSelect.replaceChildren(...workspaces.map((w) => new Option(w.name, w.id)));
  collectionSpaceSelect.value = activeWorkspace;

  selectedTabsList.replaceChildren(
    ...tabs.map((tab) => {
      const tabElement = document.createElement('div');
      tabElement.className = 'tab-item';
      const favicon = createFavicon(tab.favIconUrl);
      favicon.className = 'tab-favicon';
      const title = document.createElement('div');
      title.className = 'tab-title';
      title.textContent = tab.title;
      tabElement.append(favicon, title);
      return tabElement;
    })
  );

  saveCollectionModal.classList.add('show');
}

// Hide save collection modal
function hideSaveModal() {
  saveCollectionModal.classList.remove('show');
  selectedTabs = [];
}

// Save collection
async function saveCollection() {
  const name = collectionNameInput.value.trim();
  if (!name) {
    showFieldError(collectionNameInput, 'Give the collection a name.');
    return;
  }

  try {
    let spaceId = collectionSpaceSelect.value;
    if (!spaceId) {
      // New users have no workspace yet
      spaceId = (await dataService.ensureDefaultSpace()).id;
      await loadWorkspaces();
    }

    const tabs = selectedTabs.map((tab) => ({
      id: generateUuid(),
      url: tab.url,
      title: tab.title,
      favicon: safeFaviconSrc(tab.favIconUrl),
    }));
    await dataService.createCollection(name, spaceId, tabs);

    hideSaveModal();
    await loadCollections();
    showNotification('Collection saved successfully');
  } catch (error) {
    console.error('Failed to save collection', error);
    showNotification('Could not save the collection. Please try again.', 'error');
  }
}

// Open collection tabs
async function openCollection(collectionId) {
  try {
    const collection = await dataService.getCollection(collectionId);
    // A stored javascript:, data: or file: address must never be opened.
    const pages = (collection?.tabs || []).filter((tab) => isWebUrl(tab.url));
    if (pages.length === 0) {
      showNotification('This collection has no web pages to open.', 'warning');
      return;
    }
    pages.forEach((tab) => chrome.tabs.create({ url: tab.url, active: false }));
  } catch (error) {
    console.error('Failed to open collection', error);
    showNotification('Failed to open collection. Please try again.', 'error');
  }
}

// Delete collection (with undo)
async function deleteCollection(collectionId) {
  try {
    const collection = await dataService.getCollection(collectionId);
    if (!collection) {
      await loadCollections();
      return;
    }
    const tabCount = collection.tabs?.length || 0;
    const confirmed = await confirmDialog({
      title: 'Delete Collection',
      message:
        tabCount === 0
          ? `"${collection.name}" is empty.`
          : `"${collection.name}" contains ${tabCountText(tabCount)}, which will be deleted with it.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!confirmed) return;

    // What undo puts back: the collection as it is now, after the question.
    const snapshot = (await dataService.getCollection(collectionId)) || collection;
    await dataService.deleteCollection(collectionId);
    await loadCollections();
    showUndoNotification(`Collection "${snapshot.name}" deleted`, async () => {
      await dataService.restoreCollection(snapshot);
      await loadCollections();
    });
  } catch (error) {
    console.error('Failed to delete collection', error);
    showNotification('Could not delete the collection. Please try again.', 'error');
  }
}

// Save settings. The worker adds them to the stored preferences (which is how
// open new tab pages hear about it) and syncs them.
async function saveSettings() {
  try {
    const { userPreferences } = await chrome.storage.local.get(['userPreferences']);
    const preferences = { theme: themeSelect.value };
    await dataService.updateSettings(preferences);
    applyTheme({ ...userPreferences, ...preferences });
    chrome.runtime.sendMessage({ action: 'updatePreferences', preferences }, () => {
      void chrome.runtime.lastError;
    });
    settingsModal.classList.remove('show');
  } catch (error) {
    console.error('Failed to save settings', error);
    showNotification('Could not save your settings. Please try again.', 'error');
  }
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

  const problem = workspaceNameProblem(name, workspaces);
  if (problem) {
    showFieldError(nameInput, problem);
    return;
  }

  const color = modal.querySelector('input[name="workspace-color"]:checked')?.value || WORKSPACE_COLORS[0].value;
  submit.disabled = true;
  try {
    const space = await dataService.createSpace(name, color, 'briefcase');
    hideWorkspaceModal();
    activeWorkspace = space.id;
    rememberWorkspace(space.id);
    await loadWorkspaces();
    renderCollections();
    showNotification(`Workspace "${name}" created`, 'success');
  } catch (error) {
    console.error('Failed to create workspace', error);
    showNotification('Could not create the workspace. Please try again.', 'error');
  } finally {
    submit.disabled = false;
  }
}