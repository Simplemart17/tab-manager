// Collection functions for the newtab page

import { showNotification, showUndoNotification, generateUuid, getDefaultIconPath } from './utils.js';
import { safeFaviconSrc } from '../utils/favicon.js';
import {
  activeWorkspace,
  isSearchActive,
  selectedTabs,
  currentCollectionForAction,
  currentCollectionForNote,
  tabToMove,
  collectionOfTabToMove,
  bulkSelectedTabs,
  isBulkSelectMode,
  setSelectedTabs,
  setCurrentCollectionForAction,
  setCurrentCollectionForNote,
  setTabToMove,
  setCollectionOfTabToMove,
} from './state.js';
import { loadSpaces } from './workspaces.js';
import dataService from '../services/data.js';
import dragDropService from '../services/dragdrop.js';
import { confirmDialog, showFieldError } from '../components/dialogs.js';
import { toggleTabSelection, setSelectionMode, describeTabCard, keepSelected } from './tabs.js';

// Load collections
export async function loadCollections() {
  try {
    // If search is active, show search results instead
    if (isSearchActive) {
      // Search again: the saved results may list tabs that were just
      // removed or changed. (Imported lazily; search.js imports this file.)
      const { refreshSearchResults } = await import('./search.js');
      await refreshSearchResults();
      return;
    }

    // Filter collections by active workspace
    const collections = await dataService.getCollectionsBySpace(
      activeWorkspace
    );
    renderCollections(sortByPosition(collections));
  } catch (error) {
    console.error('Error loading collections:', error);
    showNotification('Failed to load collections. Please try again.', 'error');
  }
}

// Collections the user has arranged by hand come first, in that order; the
// rest follow in the order the store returns them.
function sortByPosition(collections) {
  const placed = (c) => typeof c.position === 'number';
  return collections
    .map((collection, index) => ({ collection, index }))
    .sort((a, b) => {
      if (placed(a.collection) && placed(b.collection)) return a.collection.position - b.collection.position;
      if (placed(a.collection) !== placed(b.collection)) return placed(a.collection) ? -1 : 1;
      return a.index - b.index;
    })
    .map((entry) => entry.collection);
}

// Render collections
export function renderCollections(collections) {
  const collectionsList = document.getElementById('collections-list');

  // Keep collapsed collections collapsed across re-renders.
  const collapsedIds = new Set(
    Array.from(collectionsList.querySelectorAll('.collection-group.collapsed')).map(
      (el) => el.dataset.collectionId
    )
  );
  collectionsList.innerHTML = '';

  collections.forEach((collection) => {
    const collectionGroup = createCollectionGroup(collection);
    if (collapsedIds.has(collection.id)) {
      collectionGroup.classList.add('collapsed');
      collectionGroup.querySelector('.collection-header')?.setAttribute('aria-expanded', 'false');
    }
    collectionsList.appendChild(collectionGroup);
  });

  keepSelected(new Set(collections.flatMap((c) => (c.tabs || []).map((tab) => tab.id))));
}

// Create collection group element
export function createCollectionGroup(collection) {
  const group = document.createElement('div');
  group.className = 'collection-group';
  group.dataset.collectionId = collection.id;

  // Find the workspace color
  const spaceId = collection.spaceId || collection.workspace;
  let spaceColor = '#ff5c8d'; // Default color

  // Create header (acts as the expand/collapse control)
  const header = document.createElement('div');
  header.className = 'collection-header';
  header.setAttribute('role', 'button');
  header.setAttribute('tabindex', '0');
  header.setAttribute('aria-expanded', 'true');
  header.setAttribute('aria-label', `Collection: ${collection.name}. Press Enter to collapse or expand.`);

  // Left side of header
  const headerLeft = document.createElement('div');
  headerLeft.className = 'collection-header-left';

  const title = document.createElement('div');
  title.className = 'collection-title';
  title.textContent = collection.name;

  headerLeft.appendChild(title);

  // Right side of header
  const headerRight = document.createElement('div');
  headerRight.className = 'collection-header-right';

  const count = document.createElement('div');
  count.className = 'collection-count';
  count.textContent = `${collection.tabs ? collection.tabs.length : 0} tab${
    collection.tabs && collection.tabs.length !== 1 ? 's' : ''
  }`;

  // Add action buttons
  const actionsDiv = document.createElement('div');
  actionsDiv.className = 'collection-actions';

  // Rename button
  const renameBtn = document.createElement('button');
  renameBtn.className = 'collection-action-btn';
  renameBtn.type = 'button';
  renameBtn.setAttribute('aria-label', `Rename collection ${collection.name}`);
  renameBtn.title = 'Rename collection';
  renameBtn.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
      <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
    </svg>
  `;

  renameBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    showRenameCollectionModal(collection);
  });

  // Note button
  const noteBtn = document.createElement('button');
  noteBtn.className = 'collection-action-btn note';
  noteBtn.type = 'button';
  noteBtn.setAttribute('aria-label', `${collection.note ? 'Edit' : 'Add'} note for collection ${collection.name}`);
  noteBtn.title = collection.note ? 'Edit note' : 'Add note';
  if (collection.note) noteBtn.classList.add('active');
  noteBtn.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
      <polyline points="14 2 14 8 20 8"></polyline>
      <line x1="16" y1="13" x2="8" y2="13"></line>
      <line x1="16" y1="17" x2="8" y2="17"></line>
      <polyline points="10 9 9 9 8 9"></polyline>
    </svg>
  `;

  noteBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    showCollectionNoteModal(collection);
  });

  // Deduplicate button
  const dedupeBtn = document.createElement('button');
  dedupeBtn.className = 'collection-action-btn dedupe';
  dedupeBtn.setAttribute('aria-label', 'Remove duplicate tabs in this collection');
  dedupeBtn.title = 'Remove duplicates';
  dedupeBtn.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path>
      <rect x="8" y="2" width="8" height="4" rx="1" ry="1"></rect>
      <line x1="9" y1="12" x2="15" y2="12"></line>
    </svg>
  `;

  dedupeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    deduplicateTabs(collection.id);
  });

  // Delete button
  const deleteBtn = document.createElement('button');
  deleteBtn.className = 'collection-action-btn delete';
  deleteBtn.setAttribute('aria-label', `Delete collection ${collection.name}`);
  deleteBtn.title = 'Delete collection';
  deleteBtn.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="3 6 5 6 21 6"></polyline>
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
    </svg>
  `;

  deleteBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    showDeleteCollectionModal(collection);
  });

  actionsDiv.appendChild(renameBtn);
  actionsDiv.appendChild(noteBtn);
  actionsDiv.appendChild(dedupeBtn);
  actionsDiv.appendChild(deleteBtn);

  const toggleIcon = document.createElement('div');
  toggleIcon.className = 'collection-toggle-icon';
  toggleIcon.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="6 9 12 15 18 9"></polyline>
    </svg>
  `;

  headerRight.appendChild(count);
  headerRight.appendChild(actionsDiv);
  headerRight.appendChild(toggleIcon);

  header.appendChild(headerLeft);
  header.appendChild(headerRight);

  // Create content container
  const content = document.createElement('div');
  content.className = 'collection-content';

  // Add tabs to content
  if (collection.tabs && collection.tabs.length > 0) {
    collection.tabs.forEach((tab) => {
      const tabCard = createCollectionTabCard(tab, collection.id);
      content.appendChild(tabCard);
    });
  } else {
    const emptyMessage = document.createElement('div');
    emptyMessage.className = 'empty-message';
    emptyMessage.textContent = 'No tabs in this collection';
    content.appendChild(emptyMessage);
  }

  group.appendChild(header);

  // Create note container
  const noteContainer = document.createElement('div');
  noteContainer.className = 'collection-note';
  if (collection.note) {
    noteContainer.textContent = collection.note;
    // Basic formatting: preserve newlines
    noteContainer.style.whiteSpace = 'pre-wrap';
  } else {
    noteContainer.style.display = 'none';
  }
  group.appendChild(noteContainer);

  group.appendChild(content);

  // Set the border color based on workspace
  if (spaceId) {
    dataService.getSpace(spaceId).then((space) => {
      if (space) {
        spaceColor = space.color;
        header.style.borderLeftColor = spaceColor;
      }
    });
  }

  // Toggle collection collapse when header is clicked or activated via keyboard.
  const toggle = () => {
    toggleCollectionCollapse(group);
    header.setAttribute('aria-expanded', String(!group.classList.contains('collapsed')));
  };
  header.addEventListener('click', (e) => {
    // Don't toggle if clicking on action buttons
    if (!e.target.closest('.collection-actions')) {
      toggle();
    }
  });
  header.addEventListener('keydown', (e) => {
    if (e.target.closest('.collection-actions') || e.target.closest('button')) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggle();
    }
  });

  // Set up drag and drop - pass header separately
  dragDropService.setupCollectionDragDrop(header, group, collection.id);

  return group;
}

// Create tab card for collection
export function createCollectionTabCard(tab, collectionId) {
  const card = document.createElement('div');
  card.className = 'collection-tab-card';
  card.dataset.tabId = tab.id;
  card.dataset.collectionId = collectionId;
  card.setAttribute('role', 'button');
  card.setAttribute('tabindex', '0');
  card.setAttribute('aria-label', `Open tab: ${tab.title || tab.url}`);

  if (bulkSelectedTabs.has(tab.id)) card.classList.add('selected');

  // Check box shown in the corner of the card while selecting several tabs
  const check = document.createElement('span');
  check.className = 'collection-tab-check';
  check.setAttribute('aria-hidden', 'true');
  check.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="20 6 9 17 4 12"></polyline>
    </svg>
  `;

  // Create icon section
  const iconSection = document.createElement('div');
  iconSection.className = 'collection-tab-icon';

  const favicon = document.createElement('img');
  favicon.className = 'collection-tab-favicon';
  favicon.src = navigator.onLine ? safeFaviconSrc(tab.favicon) : getDefaultIconPath();
  favicon.onerror = () => {
    favicon.src = getDefaultIconPath();
  };

  iconSection.appendChild(favicon);

  // Create info section
  const infoSection = document.createElement('div');
  infoSection.className = 'collection-tab-info';

  const title = document.createElement('div');
  title.className = 'collection-tab-title';
  title.textContent = tab.title || tab.url;
  // The card truncates long titles; the full one is a hover away.
  card.title = tab.title || tab.url;

  // Extract domain for subtitle
  let subtitle = '';
  try {
    const url = new URL(tab.url);
    subtitle = url.hostname.replace('www.', '');
  } catch (e) {
    subtitle = 'Unknown domain';
  }

  const subtitleElement = document.createElement('div');
  subtitleElement.className = 'collection-tab-subtitle';
  subtitleElement.textContent = subtitle;

  infoSection.appendChild(title);
  infoSection.appendChild(subtitleElement);

  // Move button
  const moveBtn = document.createElement('button');
  moveBtn.className = 'collection-tab-btn move';
  moveBtn.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14"
      viewBox="0 0 24 24" fill="none" stroke="currentColor"
      stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <line x1="12" y1="3" x2="12" y2="21"></line>
      <line x1="3" y1="12" x2="21" y2="12"></line>
      <polyline points="9 6 12 3 15 6"></polyline>
      <polyline points="18 9 21 12 18 15"></polyline>
      <polyline points="9 18 12 21 15 18"></polyline>
      <polyline points="6 9 3 12 6 15"></polyline>
    </svg>
  `;
  moveBtn.title = 'Move to another collection';
  moveBtn.setAttribute('aria-label', 'Move tab to another collection');
  moveBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    showMoveTabModal(tab, collectionId);
  });

  // Move sits in the top-left corner, open and remove in the top-right
  const leftActions = document.createElement('div');
  leftActions.className = 'collection-tab-actions-left';
  leftActions.appendChild(moveBtn);

  const actions = document.createElement('div');
  actions.className = 'collection-tab-actions';

  const openBtn = document.createElement('button');
  openBtn.className = 'collection-tab-btn';
  openBtn.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
      <polyline points="15 3 21 3 21 9"></polyline>
      <line x1="10" y1="14" x2="21" y2="3"></line>
    </svg>
  `;
  openBtn.title = 'Open tab';
  openBtn.setAttribute('aria-label', 'Open tab in browser');
  openBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    openTabFromCollection(tab);
  });

  const deleteBtn = document.createElement('button');
  deleteBtn.className = 'collection-tab-btn delete';
  deleteBtn.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="3 6 5 6 21 6"></polyline>
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
    </svg>
  `;
  deleteBtn.title = 'Remove from collection';
  deleteBtn.setAttribute('aria-label', 'Remove tab from collection');
  deleteBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    const fullName = tab.title || tab.url || 'This tab';
    const name = fullName.length > 80 ? `${fullName.slice(0, 77)}…` : fullName;
    const confirmed = await confirmDialog({
      title: 'Remove this tab?',
      message: `"${name}" will be removed from its collection. This cannot be undone.`,
      confirmLabel: 'Remove tab',
      danger: true,
    });
    if (!confirmed) return;

    const removed = await removeTabFromCollection(tab.id, collectionId);
    if (!removed) return;

    // The page may have been redrawn while the dialog was open (a sync
    // brought changes in), so find the card as it is on screen now.
    const shown = [...document.querySelectorAll('.collection-tab-card')].find(
      (el) => el.dataset.tabId === tab.id && el.dataset.collectionId === collectionId
    );
    const isCard = (el) => Boolean(el) && el.classList.contains('collection-tab-card');
    const neighbour = shown && [shown.nextElementSibling, shown.previousElementSibling].find(isCard);
    if (shown) shown.remove();

    // The dialog handed focus back to the remove button, which is gone now.
    const group = [...document.querySelectorAll('.collection-group')].find(
      (el) => el.dataset.collectionId === collectionId
    );
    const target = neighbour || (group && group.querySelector('.collection-header'));
    if (target) target.focus();
  });

  actions.appendChild(openBtn);
  actions.appendChild(deleteBtn);

  describeTabCard(card);

  // Assemble the card
  card.appendChild(check);
  card.appendChild(leftActions);
  card.appendChild(iconSection);
  card.appendChild(infoSection);
  card.appendChild(actions);

  // Clicking (or Enter/Space) opens the tab; while selecting, it selects it.
  const activate = () => {
    if (isBulkSelectMode) toggleTabSelection(tab.id, card);
    else openTabFromCollection(tab);
  };
  card.addEventListener('click', activate);
  card.addEventListener('keydown', (e) => {
    if (e.target.closest('button')) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      activate();
    }
  });

  // Set up drag and drop for tabs
  dragDropService.setupTabDragDrop(card, tab.id, collectionId);

  return card;
}

// Save collection
export async function saveCollection() {
  const existingCollectionOption = document.getElementById('existing-collection-option');
  const existingCollectionSelect = document.getElementById('existing-collection-select');
  const collectionNameInput = document.getElementById('collection-name');
  const collectionSpaceSelect = document.getElementById('collection-space');

  // Check if we're saving to a new or existing collection
  const saveToExisting = existingCollectionOption.checked;

  if (saveToExisting) {
    // Save to existing collection
    const collectionId = existingCollectionSelect.value;

    if (!collectionId) {
      showFieldError(existingCollectionSelect, 'Choose a collection to add the tabs to.');
      return;
    }

    if (selectedTabs.length === 0) {
      showNotification('Select at least one tab to save.', 'warning');
      return;
    }

    try {
      // Format tabs for storage
      const newTabs = selectedTabs.map((tab) => {
        // Store a CSP-safe favicon URL so the image loads everywhere later.
        // Open tabs carry `favIconUrl`; tabs picked from a collection carry `favicon`.
        const favicon = safeFaviconSrc(tab.favIconUrl || tab.favicon);

        return {
          id: generateUuid(),
          url: tab.url,
          title: tab.title,
          favicon: favicon,
        };
      });

      // Append to whatever the collection holds at write time
      await dataService.addTabsToCollection(collectionId, newTabs);

      // Reload collections
      await loadCollections();

      // Hide modal
      hideSaveModal();

      // Show success message
      showNotification('Tabs added to collection successfully');
    } catch (error) {
      console.error('Error adding tabs to collection:', error);
      showNotification('Could not add the tabs to that collection. Please try again.', 'error');
    }
  } else {
    // Save as new collection (empty is allowed — tabs can be added later)
    const name = collectionNameInput.value.trim();

    if (!name) {
      showFieldError(collectionNameInput, 'Give the collection a name.');
      return;
    }

    try {
      // Ensure there is at least one workspace/space; for new users, create a default "Personal" space
      const existingSpaces = await dataService.getSpaces();
      if (!existingSpaces || existingSpaces.length === 0) {
        await dataService.ensureDefaultSpace();
        // Reload spaces UI so the new default space appears and activeWorkspace/selector update
        await loadSpaces();
      }

      const spaceId = collectionSpaceSelect.value || activeWorkspace;
      if (!spaceId) {
        showFieldError(collectionSpaceSelect, 'Choose a workspace for the collection.');
        return;
      }

      // Format tabs for storage
      const tabs = selectedTabs.map((tab) => {
        // Store a CSP-safe favicon URL so the image loads everywhere later.
        const favicon = safeFaviconSrc(tab.favIconUrl || tab.favicon);

        return {
          id: generateUuid(),
          url: tab.url,
          title: tab.title,
          favicon: favicon,
        };
      });

      // Create collection
      await dataService.createCollection(name, spaceId, tabs);

      // Reload collections
      await loadCollections();

      // Hide modal
      hideSaveModal();

      // Show success message
      showNotification('Collection saved successfully');
    } catch (error) {
      console.error('Error saving collection:', error);
      showNotification('Could not save the collection. Please try again.', 'error');
    }
  }
}

// Open tab from collection
export async function openTabFromCollection(tab) {
  try {
    // Check if tab is already open
    const openTabs = await new Promise((resolve) => {
      chrome.tabs.query({}, (tabs) => resolve(tabs));
    });

    const openTab = openTabs.find((t) => t.url === tab.url);

    if (openTab) {
      // If tab is already open, switch to it
      chrome.tabs.update(openTab.id, { active: true });
      chrome.windows.update(openTab.windowId, { focused: true });
    } else {
      // Otherwise, open a new tab
      chrome.tabs.create({ url: tab.url });
    }
  } catch (error) {
    console.error('Error opening tab:', error);
    // Fallback to just opening the URL
    chrome.tabs.create({ url: tab.url });
  }
}

// Remove tab from collection. Resolves to true when the tab was removed.
// Callers ask the user to confirm first.
export async function removeTabFromCollection(tabId, collectionId) {
  try {
    await dataService.removeTabFromCollection(tabId, collectionId);
    // Update the tab count in the collection header
    const collection = await dataService.getCollection(collectionId);
    const collectionGroup = document.querySelector(
      `.collection-group[data-collection-id="${collectionId}"]`
    );
    if (collectionGroup) {
      const countElement = collectionGroup.querySelector('.collection-count');
      if (countElement) {
        const tabCount = collection?.tabs ? collection.tabs.length : 0;
        countElement.textContent = `${tabCount} tab${
          tabCount !== 1 ? 's' : ''
        }`;
      }

      // If no tabs left, show empty message
      const content = collectionGroup.querySelector('.collection-content');
      if (content && (!collection?.tabs || collection.tabs.length === 0)) {
        content.innerHTML = '';
        const emptyMessage = document.createElement('div');
        emptyMessage.className = 'empty-message';
        emptyMessage.textContent = 'No tabs in this collection';
        content.appendChild(emptyMessage);
      }
    }
    return true;
  } catch (error) {
    console.error('Error removing tab from collection:', error);
    showNotification('Could not remove the tab. Please try again.', 'error');
    return false;
  }
}

// Toggle collection collapse
export function toggleCollectionCollapse(collectionGroup) {
  collectionGroup.classList.toggle('collapsed');
}

// Show save collection modal. When `tabs` is empty, the modal switches into
// "create empty collection" mode — the "Existing Collection" option and the
// selected-tabs preview are hidden, since there's nothing to save into one.
export async function showSaveModal(tabs) {
  const collectionNameInput = document.getElementById('collection-name');
  const selectedTabsList = document.getElementById('selected-tabs');
  const collectionSpaceSelect = document.getElementById('collection-space');
  const newCollectionOption = document.getElementById('new-collection-option');
  const existingCollectionOption = document.getElementById('existing-collection-option');
  const newCollectionForm = document.getElementById('new-collection-form');
  const existingCollectionForm = document.getElementById('existing-collection-form');
  const existingCollectionSpaceSelect = document.getElementById('existing-collection-space');
  const existingCollectionSelect = document.getElementById('existing-collection-select');
  const saveOptions = document.querySelector('.save-options');
  const saveCollectionModal = document.getElementById('save-collection-modal');

  setSelectedTabs(tabs);
  const isEmptyFlow = !Array.isArray(tabs) || tabs.length === 0;

  // Clear previous data
  collectionNameInput.value = '';
  selectedTabsList.innerHTML = '';
  collectionSpaceSelect.value = activeWorkspace;

  // Reset save options
  newCollectionOption.checked = true;
  existingCollectionOption.checked = false;
  newCollectionForm.style.display = 'block';
  existingCollectionForm.style.display = 'none';

  // When there are no tabs to save, only "New Collection" makes sense.
  // Hide the option toggle + tabs preview so the modal is single-purpose.
  if (saveOptions) saveOptions.style.display = isEmptyFlow ? 'none' : '';
  selectedTabsList.style.display = isEmptyFlow ? 'none' : '';

  // Replace nodes to wipe any listeners accumulated from previous opens.
  const freshNew = newCollectionOption.cloneNode(true);
  newCollectionOption.parentNode.replaceChild(freshNew, newCollectionOption);
  const freshExisting = existingCollectionOption.cloneNode(true);
  existingCollectionOption.parentNode.replaceChild(freshExisting, existingCollectionOption);
  const freshSpaceSelect = existingCollectionSpaceSelect.cloneNode(true);
  existingCollectionSpaceSelect.parentNode.replaceChild(freshSpaceSelect, existingCollectionSpaceSelect);

  // Rebind after node replacement
  freshNew.addEventListener('change', () => {
    if (freshNew.checked) {
      newCollectionForm.style.display = 'block';
      existingCollectionForm.style.display = 'none';
    }
  });
  freshExisting.addEventListener('change', () => {
    if (freshExisting.checked) {
      newCollectionForm.style.display = 'none';
      existingCollectionForm.style.display = 'block';
    }
  });

  // --- Populate the "new collection" space dropdown ---
  const spaces = await dataService.getSpaces();
  collectionSpaceSelect.innerHTML = '';
  spaces.forEach((space) => {
    const opt = document.createElement('option');
    opt.value = space.id;
    opt.textContent = space.name;
    collectionSpaceSelect.appendChild(opt);
  });
  collectionSpaceSelect.value = activeWorkspace || (spaces[0] && spaces[0].id) || '';

  // --- Populate the "existing collection" space-first filter ---
  freshSpaceSelect.innerHTML = '<option value="">Choose a space...</option>';
  spaces.forEach((space) => {
    const opt = document.createElement('option');
    opt.value = space.id;
    opt.textContent = space.name;
    freshSpaceSelect.appendChild(opt);
  });
  const initialSpaceId = activeWorkspace || '';
  freshSpaceSelect.value = spaces.some((s) => s.id === initialSpaceId) ? initialSpaceId : '';

  const refreshCollectionsForSpace = async (spaceId) => {
    existingCollectionSelect.innerHTML = '<option value="">Select a collection...</option>';
    if (!spaceId) {
      existingCollectionSelect.disabled = true;
      return;
    }
    existingCollectionSelect.disabled = false;
    try {
      const collections = await dataService.getCollectionsBySpace(spaceId);
      collections.forEach((collection) => {
        const option = document.createElement('option');
        option.value = collection.id;
        option.textContent = collection.name;
        existingCollectionSelect.appendChild(option);
      });
    } catch (error) {
      console.error('Error loading collections for space:', error);
    }
  };
  freshSpaceSelect.addEventListener('change', () => refreshCollectionsForSpace(freshSpaceSelect.value));
  await refreshCollectionsForSpace(freshSpaceSelect.value);

  // Add selected tabs to the list
  tabs.forEach((tab) => {
    const tabElement = document.createElement('div');
    tabElement.className = 'tab-item';

    const favicon = document.createElement('img');
    favicon.className = 'tab-favicon';
    favicon.src = navigator.onLine ? safeFaviconSrc(tab.favIconUrl) : getDefaultIconPath();
    favicon.onerror = () => {
      favicon.src = getDefaultIconPath();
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
export function hideSaveModal() {
  const saveCollectionModal = document.getElementById('save-collection-modal');
  saveCollectionModal.classList.remove('show');
  setSelectedTabs([]);
}

// Show move tab modal
export async function showMoveTabModal(tab, collectionId) {
  const moveTabSpaceSelect = document.getElementById('move-tab-space');
  const moveTabCollectionSelect = document.getElementById('move-tab-collection');
  const moveTabModal = document.getElementById('move-tab-modal');

  setTabToMove(tab);
  setCollectionOfTabToMove(collectionId);

  // Clear previous selections
  moveTabSpaceSelect.value = '';
  moveTabCollectionSelect.innerHTML =
    '<option value="">Choose a collection...</option>';

  // Load spaces
  const spaces = await dataService.getSpaces();
  moveTabSpaceSelect.innerHTML = '<option value="">Choose a space...</option>';
  spaces.forEach((space) => {
    const option = document.createElement('option');
    option.value = space.id;
    option.textContent = space.name;
    moveTabSpaceSelect.appendChild(option);
  });

  // Show modal
  moveTabModal.classList.add('show');
}

// Hide move tab modal
export function hideMoveTabModal() {
  const moveTabModal = document.getElementById('move-tab-modal');
  moveTabModal.classList.remove('show');
  setTabToMove(null);
  setCollectionOfTabToMove(null);
}

// Move tab to another collection
export async function moveTab() {
  const moveTabCollectionSelect = document.getElementById('move-tab-collection');

  if (!tabToMove || !collectionOfTabToMove) {
    showNotification('That tab is no longer available. Close this dialog and try again.', 'error');
    return;
  }

  const targetCollectionId = moveTabCollectionSelect.value;

  if (!targetCollectionId) {
    showFieldError(moveTabCollectionSelect, 'Choose the collection to move the tab to.');
    return;
  }

  try {
    // Use the dataService method to move the tab (handles sync automatically)
    await dataService.moveTabBetweenCollections(
      collectionOfTabToMove,
      targetCollectionId,
      tabToMove.id
    );

    // Reload collections
    await loadCollections();

    // Hide modal
    hideMoveTabModal();

    // Show success message
    showNotification('Tab moved successfully');
  } catch (error) {
    console.error('Error moving tab:', error);
    showNotification('Could not move the tab. Please try again.', 'error');
  }
}

// Show rename collection modal
export function showRenameCollectionModal(collection) {
  const renameCollectionNameInput = document.getElementById('rename-collection-name');
  const renameCollectionModal = document.getElementById('rename-collection-modal');
  setCurrentCollectionForAction(collection);
  renameCollectionNameInput.value = collection.name;
  renameCollectionModal.classList.add('show');
}

// Hide rename collection modal
export function hideRenameCollectionModal() {
  const renameCollectionModal = document.getElementById('rename-collection-modal');
  renameCollectionModal.classList.remove('show');
  setCurrentCollectionForAction(null);
}

// Rename collection
export async function renameCollection() {
  const renameCollectionNameInput = document.getElementById('rename-collection-name');
  const name = renameCollectionNameInput.value.trim();

  if (!name) {
    showFieldError(renameCollectionNameInput, 'Give the collection a name.');
    return;
  }

  try {
    await dataService.updateCollection(currentCollectionForAction.id, { name });
    await loadCollections();
    hideRenameCollectionModal();
    showNotification('Collection renamed successfully');
  } catch (error) {
    console.error('Error renaming collection:', error);
    showNotification('Could not rename the collection. Please try again.', 'error');
  }
}

// Show delete collection modal
export async function showDeleteCollectionModal(collection) {
  const collectionTabsInfo = document.getElementById('collection-tabs-info');
  const deleteCollectionModal = document.getElementById('delete-collection-modal');
  setCurrentCollectionForAction(collection);

  // Update info box
  const tabCount = collection.tabs ? collection.tabs.length : 0;
  const infoStrong = document.createElement('strong');
  infoStrong.textContent = `This collection contains ${tabCount} tab${tabCount !== 1 ? 's' : ''}.`;
  const infoText = document.createTextNode(' All tabs will be permanently deleted.');
  collectionTabsInfo.replaceChildren(infoStrong, infoText);

  deleteCollectionModal.classList.add('show');
}

// Hide delete collection modal
export function hideDeleteCollectionModal() {
  const deleteCollectionModal = document.getElementById('delete-collection-modal');
  deleteCollectionModal.classList.remove('show');
  setCurrentCollectionForAction(null);
}

// Delete collection (with undo)
export async function deleteCollection() {
  if (!currentCollectionForAction) return;
  // Snapshot the collection (including tabs/note) so the user can undo.
  const snapshot = {
    ...currentCollectionForAction,
    tabs: Array.isArray(currentCollectionForAction.tabs)
      ? currentCollectionForAction.tabs.map((t) => ({ ...t }))
      : [],
  };
  try {
    await dataService.deleteCollection(snapshot.id);
    await loadCollections();
    hideDeleteCollectionModal();
    showUndoNotification(
      `Collection "${snapshot.name}" deleted`,
      async () => {
        await dataService.restoreCollection(snapshot);
        await loadCollections();
      }
    );
  } catch (error) {
    console.error('Error deleting collection:', error);
    showNotification('Error deleting collection. Please try again.', 'error');
  }
}

// Deduplication function
export async function deduplicateTabs(collectionId) {
  try {
    const collection = await dataService.getCollection(collectionId);
    if (!collection || !collection.tabs || collection.tabs.length === 0) {
      showNotification('No tabs to deduplicate', 'warning');
      return;
    }

    // Find duplicates based on URL
    const uniqueTabs = [];
    const seenUrls = new Set();
    let duplicateCount = 0;

    collection.tabs.forEach((tab) => {
      if (!seenUrls.has(tab.url)) {
        seenUrls.add(tab.url);
        uniqueTabs.push(tab);
      } else {
        duplicateCount++;
      }
    });

    if (duplicateCount === 0) {
      showNotification('No duplicate tabs found', 'warning');
      return;
    }

    // Confirm before removing
    const plural = duplicateCount !== 1 ? 's' : '';
    const confirmed = await confirmDialog({
      title: 'Remove duplicate tabs?',
      message: `"${collection.name}" has ${duplicateCount} duplicate tab${plural}. The first copy of each link is kept.`,
      confirmLabel: `Remove ${duplicateCount} duplicate${plural}`,
    });
    if (confirmed) {
      // Recompute from the stored list at write time rather than writing
      // back the copy read before the confirmation prompt.
      await dataService.updateCollection(collectionId, (current) => {
        const seen = new Set();
        return {
          tabs: (current.tabs || []).filter((tab) => {
            if (seen.has(tab.url)) return false;
            seen.add(tab.url);
            return true;
          }),
        };
      });
      await loadCollections();
      showNotification(
        `Removed ${duplicateCount} duplicate tab${
          duplicateCount !== 1 ? 's' : ''
        }`
      );
    }
  } catch (error) {
    console.error('Error deduplicating tabs:', error);
    showNotification('Could not remove the duplicates. Please try again.', 'error');
  }
}

// Save bulk selected tabs
export async function saveBulkSelectedTabs() {
  if (bulkSelectedTabs.size === 0) {
    return;
  }

  // Collect all selected tabs
  const tabs = [];
  for (const tabId of bulkSelectedTabs) {
    // Find the tab in collections
    const collections = await dataService.getCollections();
    for (const collection of collections) {
      if (collection.tabs) {
        const tab = collection.tabs.find((t) => t.id === tabId);
        if (tab) {
          tabs.push(tab);
          break;
        }
      }
    }
  }

  if (tabs.length > 0) {
    showSaveModal(tabs);
    setSelectionMode(false);
  }
}

// Delete bulk selected tabs
export async function deleteBulkSelectedTabs() {
  if (bulkSelectedTabs.size === 0) {
    return;
  }

  // Counted now: the selection is cleared before the result is announced.
  const selectedCount = bulkSelectedTabs.size;
  const selectedPlural = selectedCount !== 1 ? 's' : '';
  const confirmed = await confirmDialog({
    title: `Delete ${selectedCount} tab${selectedPlural}?`,
    message: `The selected tab${selectedPlural} will be removed from ${
      selectedCount !== 1 ? 'their collections' : 'its collection'
    }. This cannot be undone.`,
    confirmLabel: `Delete ${selectedCount} tab${selectedPlural}`,
    danger: true,
  });
  if (!confirmed) return;

  try {
    // Group tabs by collection
    const collections = await dataService.getCollections();
    const tabsByCollection = new Map();

    for (const tabId of bulkSelectedTabs) {
      for (const collection of collections) {
        if (collection.tabs) {
          const tab = collection.tabs.find((t) => t.id === tabId);
          if (tab) {
            if (!tabsByCollection.has(collection.id)) {
              tabsByCollection.set(collection.id, []);
            }
            tabsByCollection.get(collection.id).push(tabId);
            break;
          }
        }
      }
    }

    // Remove tabs from each collection
    let removed = 0;
    for (const [collectionId, tabIds] of tabsByCollection) {
      for (const tabId of tabIds) {
        await dataService.removeTabFromCollection(tabId, collectionId);
        removed += 1;
      }
    }

    setSelectionMode(false);
    await loadCollections();
    if (removed === 0) {
      showNotification('Those tabs were already gone.', 'warning');
    } else {
      showNotification(`Deleted ${removed} tab${removed !== 1 ? 's' : ''}`);
    }
  } catch (error) {
    console.error('Error deleting bulk tabs:', error);
    showNotification('Could not delete the selected tabs. Please try again.', 'error');
  }
}

// Show collection note modal
export function showCollectionNoteModal(collection) {
  const collectionNoteInput = document.getElementById('collection-note-input');
  const collectionNoteModal = document.getElementById('collection-note-modal');
  setCurrentCollectionForNote(collection);
  collectionNoteInput.value = collection.note || '';
  collectionNoteModal.classList.add('show');
  // Auto-focus
  setTimeout(() => collectionNoteInput.focus(), 100);
}

// Hide collection note modal
export function hideCollectionNoteModal() {
  const collectionNoteModal = document.getElementById('collection-note-modal');
  collectionNoteModal.classList.remove('show');
  setCurrentCollectionForNote(null);
}

// Save collection note
export async function saveCollectionNote() {
  if (!currentCollectionForNote) return;

  const collectionNoteInput = document.getElementById('collection-note-input');
  const note = collectionNoteInput.value.trim();

  try {
    await dataService.updateCollection(currentCollectionForNote.id, { note });
    await loadCollections();
    hideCollectionNoteModal();
    showNotification('Note saved successfully');
  } catch (error) {
    console.error('Error saving note:', error);
    showNotification('Error saving note', 'error');
  }
}

