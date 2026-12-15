// Workspace functions for the newtab page

import { showNotification, SPACE_ICONS } from './utils.js';
import {
  activeWorkspace,
  spacesSortAscending,
  currentWorkspaceForAction,
  setActiveWorkspace,
  setCurrentWorkspaceForAction,
} from './state.js';
import { initializeIconPicker } from './preferences.js';
import dataService from '../services/data.js';
import dragDropService from '../services/dragdrop.js';
import { showFieldError } from '../components/dialogs.js';

// Load spaces
export async function loadSpaces() {
  try {
    const spaces = await dataService.getSpaces();

    // Default to the first space when none is active, or when the active one
    // no longer exists (deleted, or replaced by a sync).
    const activeExists = spaces.some((space) => space.id === activeWorkspace);
    if (!activeExists) {
      setActiveWorkspace(spaces.length > 0 ? spaces[0].id : '');
    }

    // Update workspaces list
    renderWorkspaces(spaces);

    // Update collection space select
    updateCollectionSpaceSelect(spaces);
  } catch (error) {
    console.error('Error loading spaces:', error);
  }
}

// Render workspaces
export function renderWorkspaces(spaces) {
  const workspacesList = document.getElementById('workspaces-list');
  workspacesList.innerHTML = '';

  // Sort spaces based on current sort order
  const sortedSpaces = [...spaces].sort((a, b) => {
    const comparison = a.name.localeCompare(b.name);
    return spacesSortAscending ? comparison : -comparison;
  });

  sortedSpaces.forEach((space) => {
    const workspaceItem = document.createElement('div');
    workspaceItem.className = 'sidebar-item';
    workspaceItem.dataset.spaceId = space.id;
    if (space.id === activeWorkspace) {
      workspaceItem.classList.add('active');
    }

    const iconTextContainer = document.createElement('div');
    iconTextContainer.className = 'icon-text-container';

    // Add icon if available
    if (space.icon && SPACE_ICONS[space.icon]) {
      const iconSpan = document.createElement('span');
      iconSpan.className = 'sidebar-item-icon';
      iconSpan.innerHTML = SPACE_ICONS[space.icon];
      iconTextContainer.appendChild(iconSpan);
    }

    const nameSpan = document.createElement('span');
    nameSpan.textContent = space.name;
    iconTextContainer.appendChild(nameSpan);

    // Always append the container to the workspace item
    workspaceItem.appendChild(iconTextContainer);

    // Add action buttons
    const actionsDiv = document.createElement('div');
    actionsDiv.className = 'workspace-actions';

    // Rename button
    const renameBtn = document.createElement('button');
    renameBtn.className = 'workspace-action-btn';
    renameBtn.type = 'button';
    renameBtn.title = 'Edit workspace';
    renameBtn.setAttribute('aria-label', `Edit workspace ${space.name}`);
    renameBtn.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
        <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
      </svg>
    `;

    renameBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      showRenameWorkspaceModal(space);
    });

    // Delete button
    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'workspace-action-btn delete';
    deleteBtn.type = 'button';
    deleteBtn.title = 'Delete workspace';
    deleteBtn.setAttribute('aria-label', `Delete workspace ${space.name}`);
    deleteBtn.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <polyline points="3 6 5 6 21 6"></polyline>
        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
      </svg>
    `;

    deleteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      showDeleteWorkspaceModal(space);
    });

    actionsDiv.appendChild(renameBtn);
    actionsDiv.appendChild(deleteBtn);
    workspaceItem.appendChild(actionsDiv);

    workspaceItem.addEventListener('click', (e) => {
      // Only set active workspace if not clicking on action buttons
      if (!e.target.closest('.workspace-actions')) {
        setActiveWorkspaceAndLoad(space.id);
      }
    });

    // Set up as drop target for collections
    dragDropService.setupSpaceDropTarget(workspaceItem, space.id);

    workspacesList.appendChild(workspaceItem);
  });
}

// Update collection space select
export function updateCollectionSpaceSelect(spaces) {
  const collectionSpaceSelect = document.getElementById('collection-space');
  collectionSpaceSelect.innerHTML = '';

  spaces.forEach((space) => {
    const option = document.createElement('option');
    option.value = space.id;
    option.textContent = space.name;
    collectionSpaceSelect.appendChild(option);
  });

  collectionSpaceSelect.value = activeWorkspace;
}

// Create workspace
export async function createWorkspace() {
  const workspaceNameInput = document.getElementById('workspace-name');
  const workspaceColorInput = document.getElementById('workspace-color');
  const workspaceIconInput = document.getElementById('workspace-icon');
  const name = workspaceNameInput.value.trim();
  const color = workspaceColorInput.value;
  const icon = workspaceIconInput.value || 'briefcase';

  if (!name) {
    showFieldError(workspaceNameInput, 'Give the workspace a name.');
    return;
  }

  try {
    // Create workspace
    await dataService.createSpace(name, color, icon);

    // Reload spaces
    await loadSpaces();

    // Hide modal
    hideWorkspaceModal();
  } catch (error) {
    console.error('Error creating workspace:', error);
    showNotification('Could not create the workspace. Please try again.', 'error');
  }
}

// Set active workspace and dispatch event to load collections
export function setActiveWorkspaceAndLoad(workspaceId) {
  setActiveWorkspace(workspaceId);

  // Update UI
  const workspacesList = document.getElementById('workspaces-list');
  const items = workspacesList.querySelectorAll('.sidebar-item');
  items.forEach((item) => {
    item.classList.remove('active');
  });

  const activeItem = Array.from(items).find(
    (item) => item.dataset.spaceId === workspaceId
  );
  if (activeItem) {
    activeItem.classList.add('active');
  }

  // Update collection space select
  const collectionSpaceSelect = document.getElementById('collection-space');
  collectionSpaceSelect.value = workspaceId;

  // Dispatch event instead of calling loadCollections() directly to avoid circular dep
  document.dispatchEvent(new CustomEvent('newtab:workspace-changed'));
}

// Show workspace modal
export function showWorkspaceModal() {
  const workspaceModal = document.getElementById('workspace-modal');
  const workspaceNameInput = document.getElementById('workspace-name');
  const workspaceColorInput = document.getElementById('workspace-color');
  const workspaceIconInput = document.getElementById('workspace-icon');
  const workspaceIconGrid = document.getElementById('workspace-icon-grid');
  workspaceModal.classList.add('show');
  workspaceNameInput.value = '';
  workspaceColorInput.value = '#ff5c8d';
  workspaceIconInput.value = 'briefcase';
  initializeIconPicker(workspaceIconGrid, workspaceIconInput, 'briefcase');
}

// Hide workspace modal
export function hideWorkspaceModal() {
  const workspaceModal = document.getElementById('workspace-modal');
  workspaceModal.classList.remove('show');
}

// Show rename workspace modal
export function showRenameWorkspaceModal(space) {
  const renameWorkspaceNameInput = document.getElementById('rename-workspace-name');
  const renameWorkspaceColorInput = document.getElementById('rename-workspace-color');
  const renameWorkspaceIconInput = document.getElementById('rename-workspace-icon');
  const renameWorkspaceIconGrid = document.getElementById('rename-workspace-icon-grid');
  const renameWorkspaceModal = document.getElementById('rename-workspace-modal');
  setCurrentWorkspaceForAction(space);
  renameWorkspaceNameInput.value = space.name;
  renameWorkspaceColorInput.value = space.color || '#4f5bd5';
  renameWorkspaceIconInput.value = space.icon || 'briefcase';
  initializeIconPicker(renameWorkspaceIconGrid, renameWorkspaceIconInput, space.icon || 'briefcase');
  renameWorkspaceModal.classList.add('show');
}

// Hide rename workspace modal
export function hideRenameWorkspaceModal() {
  const renameWorkspaceModal = document.getElementById('rename-workspace-modal');
  renameWorkspaceModal.classList.remove('show');
  setCurrentWorkspaceForAction(null);
}

// Rename workspace
export async function renameWorkspace() {
  const renameWorkspaceNameInput = document.getElementById('rename-workspace-name');
  const renameWorkspaceColorInput = document.getElementById('rename-workspace-color');
  const renameWorkspaceIconInput = document.getElementById('rename-workspace-icon');
  const name = renameWorkspaceNameInput.value.trim();
  const color = renameWorkspaceColorInput.value;
  const icon = renameWorkspaceIconInput.value || 'briefcase';

  if (!name) {
    showFieldError(renameWorkspaceNameInput, 'Give the workspace a name.');
    return;
  }

  try {
    await dataService.updateSpace(currentWorkspaceForAction.id, {
      name,
      color,
      icon,
    });
    await loadSpaces();
    hideRenameWorkspaceModal();
    showNotification('Workspace renamed successfully');
  } catch (error) {
    console.error('Error renaming workspace:', error);
    showNotification('Could not save the workspace. Please try again.', 'error');
  }
}

// Show delete workspace modal
export async function showDeleteWorkspaceModal(space) {
  const workspaceCollectionsInfo = document.getElementById('workspace-collections-info');
  const migrateToWorkspaceSelect = document.getElementById('migrate-to-workspace');
  const deleteWorkspaceModal = document.getElementById('delete-workspace-modal');
  setCurrentWorkspaceForAction(space);

  // Get collections in this workspace
  const collections = await dataService.getCollectionsBySpace(space.id);

  // Update info box
  if (collections.length > 0) {
    const totalTabs = collections.reduce(
      (sum, col) => sum + (col.tabs ? col.tabs.length : 0),
      0
    );
    const strong = document.createElement('strong');
    strong.textContent = 'This workspace contains:';
    const text = document.createTextNode(
      ` ${collections.length} collection${collections.length !== 1 ? 's' : ''} with ${totalTabs} tab${totalTabs !== 1 ? 's' : ''}`
    );
    workspaceCollectionsInfo.replaceChildren(strong, text);
  } else {
    const strong = document.createElement('strong');
    strong.textContent = 'This workspace is empty.';
    workspaceCollectionsInfo.replaceChildren(strong);
  }

  // Populate migration dropdown
  const spaces = await dataService.getSpaces();
  migrateToWorkspaceSelect.innerHTML =
    '<option value="">Delete all collections</option>';

  spaces.forEach((s) => {
    if (s.id !== space.id) {
      const option = document.createElement('option');
      option.value = s.id;
      option.textContent = s.name;
      migrateToWorkspaceSelect.appendChild(option);
    }
  });

  deleteWorkspaceModal.classList.add('show');
}

// Hide delete workspace modal
export function hideDeleteWorkspaceModal() {
  const deleteWorkspaceModal = document.getElementById('delete-workspace-modal');
  deleteWorkspaceModal.classList.remove('show');
  setCurrentWorkspaceForAction(null);
}

// Delete workspace
export async function deleteWorkspace() {
  const migrateToWorkspaceSelect = document.getElementById('migrate-to-workspace');
  const targetSpaceId = migrateToWorkspaceSelect.value || null;

  try {
    await dataService.deleteSpaceWithMigration(
      currentWorkspaceForAction.id,
      targetSpaceId
    );

    // If we deleted the active workspace, switch to another one
    if (activeWorkspace === currentWorkspaceForAction.id) {
      const spaces = await dataService.getSpaces();
      if (spaces.length > 0) {
        setActiveWorkspace(spaces[0].id);
      }
    }

    await loadSpaces();
    // Dispatch event to reload collections
    document.dispatchEvent(new CustomEvent('newtab:workspace-changed'));
    hideDeleteWorkspaceModal();

    if (targetSpaceId) {
      showNotification(
        'Workspace deleted and collections migrated successfully'
      );
    } else {
      showNotification('Workspace and all collections deleted successfully');
    }
  } catch (error) {
    console.error('Error deleting workspace:', error);
    showNotification('Could not delete the workspace. Please try again.', 'error');
  }
}
