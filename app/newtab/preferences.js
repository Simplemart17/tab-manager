// User preferences functions for the newtab page

import { showNotification, SPACE_ICONS } from './utils.js';
import {
  selectedColorTheme,
  setUserPreferences,
  setSelectedColorTheme,
} from './state.js';
import dataService from '../services/data.js';

// Load user preferences
export async function loadUserPreferences() {
  try {
    // Prefer preferences synced from Supabase via chrome.storage.local
    const result = await chrome.storage.local.get(['userPreferences']);
    let prefs = result.userPreferences;

    // Fallback to legacy IndexedDB settings if nothing in chrome.storage.local
    if (!prefs) {
      const settings = await dataService.getSettings();
      prefs = {
        theme: settings.theme,
        colorTheme: settings.colorTheme,
        autoSaveEnabled: settings.autoSaveEnabled,
      };
    }

    const newPrefs = {
      theme: prefs.theme || 'light',
      colorTheme: prefs.colorTheme || 'purple',
      autoSaveEnabled: prefs.autoSaveEnabled !== false,
      ...(typeof prefs.syncEnabled === 'boolean'
        ? { syncEnabled: prefs.syncEnabled }
        : {}),
    };
    setUserPreferences(newPrefs);

    // Apply theme mode
    if (newPrefs.theme === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
    } else if (newPrefs.theme === 'light') {
      document.documentElement.setAttribute('data-theme', 'light');
    } else if (newPrefs.theme === 'system') {
      const prefersDarkScheme = window.matchMedia(
        '(prefers-color-scheme: dark)'
      );
      if (prefersDarkScheme.matches) {
        document.documentElement.setAttribute('data-theme', 'dark');
      } else {
        document.documentElement.setAttribute('data-theme', 'light');
      }
    }

    // Apply color theme
    const colorTheme = newPrefs.colorTheme || 'purple';
    setSelectedColorTheme(colorTheme);
    document.documentElement.setAttribute('data-color-theme', colorTheme);

    // Update form elements
    const themeSelect = document.getElementById('theme-select');
    if (themeSelect) {
      themeSelect.value = newPrefs.theme;
    }

    // Update color theme button selection
    const colorThemeButtons = document.querySelectorAll('.color-theme-btn');
    colorThemeButtons.forEach((btn) => {
      btn.classList.remove('active');
      if (btn.dataset.color === colorTheme) {
        btn.classList.add('active');
      }
    });
  } catch (error) {
    console.error('Error loading user preferences:', error);
  }
}

// Save settings
export async function saveSettings() {
  try {
    const themeSelect = document.getElementById('theme-select');
    const updatedPreferences = {
      theme: themeSelect.value,
      colorTheme: selectedColorTheme,
    };

    // Update settings in database
    await dataService.updateSettings(updatedPreferences);

    // Update local state
    setUserPreferences(updatedPreferences);

    // Notify background so preferences (including theme & color) can be synced
    chrome.runtime.sendMessage({
      action: 'updatePreferences',
      preferences: updatedPreferences,
    });

    // Apply theme mode
    if (updatedPreferences.theme === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
    } else if (updatedPreferences.theme === 'light') {
      document.documentElement.setAttribute('data-theme', 'light');
    } else if (updatedPreferences.theme === 'system') {
      const prefersDarkScheme = window.matchMedia(
        '(prefers-color-scheme: dark)'
      );
      if (prefersDarkScheme.matches) {
        document.documentElement.setAttribute('data-theme', 'dark');
      } else {
        document.documentElement.setAttribute('data-theme', 'light');
      }
    }

    // Apply color theme
    document.documentElement.setAttribute('data-color-theme', selectedColorTheme);

    hideSettingsModal();

    // Show success notification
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

// Show settings modal
export function showSettingsModal() {
  const settingsModal = document.getElementById('settings-modal');
  settingsModal.classList.add('show');
}

// Hide settings modal
export function hideSettingsModal() {
  const settingsModal = document.getElementById('settings-modal');
  settingsModal.classList.remove('show');
}
