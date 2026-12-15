// Import/export functions for the newtab page

import { showNotification } from './utils.js';
import dataService, { ImportFormatError } from '../services/data.js';

// Export data
export async function exportData() {
  try {
    const data = await dataService.exportData();
    const file = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(file);

    const link = document.createElement('a');
    link.href = url;
    link.download = `tab-export-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    // The download reads the address after this function has returned.
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (error) {
    console.error('Error exporting data:', error);
    showNotification('Could not export your data. Please try again.', 'error');
  }
}

function refreshPage() {
  document.dispatchEvent(new CustomEvent('newtab:spaces-refresh-needed'));
  document.dispatchEvent(new CustomEvent('newtab:workspace-changed'));
}

// Import data from a file the user picked
export async function importData(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch (error) {
    const reason = error instanceof SyntaxError ? 'the file is not valid JSON' : 'the file could not be read';
    showNotification(`Import failed: ${reason}. Nothing was changed.`, 'error');
    return;
  }

  try {
    const result = await dataService.importData(data);
    refreshPage();
    showNotification(
      result.message ||
        `Import successful! Added ${result.spaces} spaces, ${result.collections} collections, and ${result.tabs} tabs.`
    );
  } catch (error) {
    console.error('Error importing data:', error);
    if (error instanceof ImportFormatError) {
      // Found by the check that runs before anything is stored.
      showNotification(`${error.message} Nothing was changed.`, 'error');
      return;
    }
    refreshPage();
    showNotification(
      'The import stopped halfway, so only part of the file may have been added. You can import it again: what is already there is skipped.',
      'error'
    );
  }
}
