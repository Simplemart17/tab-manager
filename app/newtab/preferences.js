// User preferences functions for the newtab page

import { showNotification, SPACE_ICONS } from './utils.js';
import { selectedColorTheme, setSelectedColorTheme } from './state.js';
import { applyTheme, previewColorTheme } from '../utils/theme.js';
import dataService from '../services/data.js';

function showColorChoice(colorTheme) {
  setSelectedColorTheme(colorTheme);
  document.querySelectorAll('.color-theme-btn').forEach((btn) => {
    const chosen = btn.dataset.color === colorTheme;
    btn.classList.toggle('active', chosen);
    btn.setAttribute('aria-pressed', String(chosen));
  });
}

// Try out a colour while Settings is open
export function tryColorTheme(colorTheme) {
  showColorChoice(colorTheme);
  previewColorTheme(colorTheme);
}

// Apply the stored preferences to the page and to the Settings form
export async function loadUserPreferences() {
  // Not while the user is choosing: it would undo what they picked so far.
  if (isSettingsOpen()) return;
  try {
    // Prefer preferences synced from Supabase via chrome.storage.local,
    // with the settings kept in IndexedDB by older versions as a fallback.
    const { userPreferences } = await chrome.storage.local.get(['userPreferences']);
    const { theme, colorTheme } = applyTheme(userPreferences || (await dataService.getSettings()) || {});
    document.getElementById('theme-select').value = theme;
    showColorChoice(colorTheme);
  } catch (error) {
    console.error('Error loading user preferences:', error);
  }
}

// Save settings
export async function saveSettings() {
  try {
    const preferences = {
      theme: document.getElementById('theme-select').value,
      colorTheme: selectedColorTheme,
    };
    await dataService.updateSettings(preferences);
    applyTheme(preferences);

    // The worker stores the preferences and syncs them. Its answer comes
    // after the sync, so do not wait for it.
    chrome.runtime.sendMessage({ action: 'updatePreferences', preferences }, () => {
      void chrome.runtime.lastError;
    });

    settingsModal().classList.remove('show');
    showNotification('Settings saved successfully');
  } catch (error) {
    console.error('Error saving settings:', error);
    showNotification('Could not save your settings. Please try again.', 'error');
  }
}

// Initialize icon picker
export function initializeIconPicker(gridElement, inputElement, selectedIcon = 'briefcase') {
  gridElement.innerHTML = '';

  Object.entries(SPACE_ICONS).forEach(([iconName, iconSvg]) => {
    const btn = document.createElement('button');
    btn.className = 'icon-btn';
    if (iconName === selectedIcon) {
      btn.classList.add('selected');
    }
    btn.type = 'button';
    btn.innerHTML = iconSvg;
    btn.title = iconName;

    btn.addEventListener('click', (e) => {
      e.preventDefault();
      // Remove selected class from all buttons
      gridElement.querySelectorAll('.icon-btn').forEach(b => {
        b.classList.remove('selected');
      });
      // Add selected class to clicked button
      btn.classList.add('selected');
      // Update hidden input
      inputElement.value = iconName;
    });

    gridElement.appendChild(btn);
  });
}

const settingsModal = () => document.getElementById('settings-modal');

export const isSettingsOpen = () => settingsModal().classList.contains('show');

// Show settings modal
export function showSettingsModal() {
  settingsModal().classList.add('show');
}

// Close without saving: undo the colour that was being tried out.
export async function cancelSettings() {
  settingsModal().classList.remove('show');
  await loadUserPreferences();
}
