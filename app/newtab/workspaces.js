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
import { sortSpaces, workspaceNameProblem } from '../utils/ordering.js';
import { rememberWorkspace } from './view-state.js';
import { exitSearch } from './search.js';

// Load spaces
export async function loadSpaces() {
  try {
    const spaces = sortSpaces(await dataService.getSpaces(), spacesSortAscending);

    // Default to the first space when none is active, or when the active one
    // no longer exists (deleted, or replaced by a sync).
    if (!spaces.some((space) => space.id === activeWorkspace)) {
      setActiveWorkspace(spaces.length > 0 ? spaces[0].id : '');
    }

    renderWorkspaces(spaces);
  } catch (error) {
    console.error('Error loading spaces:', error);
  }
}

// Render workspaces, in the order given
export function renderWorkspaces(spaces) {
  const workspacesList = document.getElementById('workspaces-list');
  workspacesList.innerHTML = '';

  spaces.forEach((space) => {
    const workspaceItem = document.createElement('div');
    workspaceItem.className = 'sidebar-item';
    workspaceItem.dataset.spaceId = space.id;
    if (space.id === activeWorkspace) {
      workspaceItem.classList.add('active');
    }

    // Its click reaches the listener on the whole item below.
    const iconTextContainer = document.createElement('button');
    iconTextContainer.type = 'button';
    iconTextContainer.className = 'icon-text-container';
    iconTextContainer.title = space.name;
    iconTextContainer.setAttribute('aria-label', `Open workspace ${space.name}`);
    if (space.id === activeWorkspace) iconTextContainer.setAttribute('aria-current', 'true');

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

// Create workspace
export async function createWorkspace() {
  const workspaceNameInput = document.getElementById('workspace-name');
  const name = workspaceNameInput.value.trim();
  const color = document.getElementById('workspace-color').value;
  const icon = document.getElementById('workspace-icon').value || 'briefcase';

  try {
    const problem = workspaceNameProblem(name, await dataService.getSpaces());
    if (problem) {
      showFieldError(workspaceNameInput, problem);
      return;
    }

    const space = await dataService.createSpace(name, color, icon);
    hideWorkspaceModal();
    setActiveWorkspaceAndLoad(space.id);
    await loadSpaces();
    showNotification(`Workspace "${name}" created`);
  } catch (error) {
    console.error('Error creating workspace:', error);
    showNotification('Could not create the workspace. Please try again.', 'error');
  }
}

// Open a workspace. Search results come from all workspaces, so picking one
// ends a search.
export function setActiveWorkspaceAndLoad(workspaceId) {
  setActiveWorkspace(workspaceId);
  rememberWorkspace(workspaceId);
  exitSearch();

  document.querySelectorAll('#workspaces-list .sidebar-item').forEach((item) => {
    const active = item.dataset.spaceId === workspaceId;
    item.classList.toggle('active', active);
    const button = item.querySelector('.icon-text-container');
    if (active) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  });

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

  const { id } = currentWorkspaceForAction;

  try {
    const problem = workspaceNameProblem(name, await dataService.getSpaces(), id);
    if (problem) {
      showFieldError(renameWorkspaceNameInput, problem);
      return;
    }

    await dataService.updateSpace(id, { name, color, icon });
    await loadSpaces();
    hideRenameWorkspaceModal();
    showNotification('Workspace saved');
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

  const { id } = currentWorkspaceForAction;

  try {
    await dataService.deleteSpaceWithMigration(id, targetSpaceId);
    hideDeleteWorkspaceModal();

    // Its collections were moved there: show them. Otherwise loadSpaces
    // picks another workspace when the deleted one was open.
    if (activeWorkspace === id && targetSpaceId) {
      setActiveWorkspace(targetSpaceId);
      rememberWorkspace(targetSpaceId);
    }
    await loadSpaces();
    // Dispatch event to reload collections
    document.dispatchEvent(new CustomEvent('newtab:workspace-changed'));

    if (targetSpaceId) {
      showNotification(
        'Workspace deleted. Its collections were moved.'
      );
    } else {
      showNotification('Workspace deleted');
    }
  } catch (error) {
    console.error('Error deleting workspace:', error);
    showNotification('Could not delete the workspace. Please try again.', 'error');
  }
}
