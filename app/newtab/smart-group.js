// Smart group functions for the newtab page

import { showNotification, generateUuid, getDefaultIconPath } from './utils.js';
import { safeFaviconSrc } from '../utils/favicon.js';
import {
  activeWorkspace,
  suggestedGroups,
  setSuggestedGroups,
} from './state.js';
import smartGroupingService from '../services/smart-grouping.js';
import dataService from '../services/data.js';
import { confirmDialog } from '../components/dialogs.js';
import { sortSpaces } from '../utils/ordering.js';

// Show smart group modal
export function showSmartGroupModal() {
  chrome.tabs.query({}, async (tabs) => {
    setSuggestedGroups(smartGroupingService.suggestGroups(tabs));

    if (suggestedGroups.length === 0) {
      showNotification('No smart groups found. Try opening more tabs from the same site!', 'warning');
      return;
    }

    // Populate workspace selector
    const spaceSelect = document.getElementById('smart-group-space');
    if (spaceSelect) {
      spaceSelect.innerHTML = '';
      const spaces = sortSpaces(await dataService.getSpaces());
      spaces.forEach(space => {
        const option = document.createElement('option');
        option.value = space.id;
        option.textContent = space.name;
        spaceSelect.appendChild(option);
      });
      // Default to active workspace
      if (activeWorkspace) {
        spaceSelect.value = activeWorkspace;
      }
    }

    renderSmartGroups();
    const smartGroupModal = document.getElementById('smart-group-modal');
    smartGroupModal.classList.add('show');
  });
}

// Hide smart group modal
export function hideSmartGroupModal() {
  const smartGroupModal = document.getElementById('smart-group-modal');
  smartGroupModal.classList.remove('show');
  setSuggestedGroups([]);
}

// Render smart groups
export function renderSmartGroups() {
  const smartGroupList = document.getElementById('smart-group-list');
  smartGroupList.innerHTML = '';

  suggestedGroups.forEach((group, index) => {
    const groupEl = document.createElement('div');
    groupEl.className = 'smart-group-item';

    const header = document.createElement('div');
    header.className = 'smart-group-header';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.id = `smart-group-${index}`;
    checkbox.checked = true; // Default to selected
    checkbox.dataset.groupIndex = index;
    checkbox.style.width = '5%'; // Explicitly set width to 5%

    const label = document.createElement('label');
    label.htmlFor = `smart-group-${index}`;
    label.className = 'smart-group-label';

    const typeLabel = group.type === 'domain' ? 'Site' : 'Topic';
    const groupInfo = document.createElement('div');
    groupInfo.className = 'smart-group-info';
    const groupStrong = document.createElement('strong');
    groupStrong.textContent = group.name;
    const groupMeta = document.createElement('span');
    groupMeta.className = 'smart-group-meta';
    groupMeta.textContent = `${group.tabs.length} tab${group.tabs.length !== 1 ? 's' : ''} \u2022 ${typeLabel}`;
    groupInfo.appendChild(groupStrong);
    groupInfo.appendChild(groupMeta);
    label.appendChild(groupInfo);

    // Expand/Collapse toggle
    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'smart-group-toggle';
    toggleBtn.setAttribute('aria-label', `Show the tabs in ${group.name}`);
    toggleBtn.setAttribute('aria-expanded', 'false');
    toggleBtn.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <polyline points="6 9 12 15 18 9"></polyline>
      </svg>
    `;
    toggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault(); // Prevent checkbox toggle
      toggleBtn.setAttribute('aria-expanded', String(groupEl.classList.toggle('expanded')));
    });

    header.appendChild(checkbox);
    // Put label (info) in the middle
    header.appendChild(label);
    // Toggle button on the far right
    header.appendChild(toggleBtn);

    // Detailed list of tabs (collapsible)
    const details = document.createElement('div');
    details.className = 'smart-group-details';

    group.tabs.forEach(tab => {
      const tabItem = document.createElement('div');
      tabItem.className = 'smart-group-tab';

      const img = document.createElement('img');
      img.className = 'smart-group-tab-icon';
      img.src = navigator.onLine ? safeFaviconSrc(tab.favIconUrl) : getDefaultIconPath();
      img.onerror = () => { img.src = getDefaultIconPath(); };

      const tabTitle = document.createElement('span');
      tabTitle.className = 'smart-group-tab-title';
      tabTitle.textContent = tab.title;
      tabTitle.title = tab.title; // Tooltip

      tabItem.appendChild(img);
      tabItem.appendChild(tabTitle);
      details.appendChild(tabItem);
    });

    groupEl.appendChild(header);
    groupEl.appendChild(details);
    smartGroupList.appendChild(groupEl);
  });
}

// Save smart groups
export async function saveSmartGroups() {
  const smartGroupList = document.getElementById('smart-group-list');
  const checkboxes = smartGroupList.querySelectorAll("input[type='checkbox']:checked");
  const selectedIndices = Array.from(checkboxes).map(cb => parseInt(cb.dataset.groupIndex));

  if (selectedIndices.length === 0) {
    showNotification('Select at least one group to save.', 'warning');
    return;
  }

  try {
    // Get selected workspace
    const spaceSelect = document.getElementById('smart-group-space');
    let spaceId = spaceSelect ? spaceSelect.value : activeWorkspace;

    // Ensure default space if none selected
    if (!spaceId) {
      const spaces = await dataService.getSpaces();
      if (spaces.length > 0) {
        spaceId = spaces[0].id;
      } else {
        await dataService.ensureDefaultSpace();
        const newSpaces = await dataService.getSpaces();
        spaceId = newSpaces[0].id;
      }
    }

    let savedCount = 0;
    let tabsToClose = [];

    for (const index of selectedIndices) {
      const group = suggestedGroups[index];

      const tabsToSave = group.tabs.map(tab => ({
        id: generateUuid(),
        url: tab.url,
        title: tab.title,
        favicon: safeFaviconSrc(tab.favIconUrl)
      }));

      await dataService.createCollection(group.name, spaceId, tabsToSave);
      savedCount++;

      // Collect tabs to close
      group.tabs.forEach(tab => tabsToClose.push(tab.id));
    }

    // Dispatch event to reload collections
    document.dispatchEvent(new CustomEvent('newtab:workspace-changed'));
    hideSmartGroupModal();
    showNotification(`Created ${savedCount} smart collection${savedCount !== 1 ? 's' : ''}`);

    // The tabs are saved now; offer to close them. Not awaited: the saving is
    // done, and the Save button must not wait for this answer.
    offerToClose(tabsToClose, savedCount);
  } catch (error) {
    console.error('Error saving smart groups:', error);
    showNotification('Could not save the groups. Please try again.', 'error');
  }
}

async function offerToClose(tabIds, savedCount) {
  const tabCount = tabIds.length;
  const closeThem = await confirmDialog({
    title: 'Close the saved tabs?',
    message: `${tabCount} open tab${tabCount !== 1 ? 's are' : ' is'} now saved in ${savedCount} collection${savedCount !== 1 ? 's' : ''}. You can reopen ${tabCount !== 1 ? 'them' : 'it'} from there at any time.`,
    confirmLabel: `Close ${tabCount} tab${tabCount !== 1 ? 's' : ''}`,
    cancelLabel: 'Keep them open',
  });
  if (!closeThem) return;
  // One by one: some may have been closed by hand in the meantime, and one
  // missing tab makes Chrome refuse the whole list.
  const results = await Promise.allSettled(tabIds.map((id) => chrome.tabs.remove(id)));
  const failed = results.filter((result) => result.status === 'rejected').length;
  if (failed > 0) console.warn(`${failed} tabs could not be closed; they were probably closed already.`);
}
