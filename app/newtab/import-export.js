// Import/export functions for the newtab page

import { showNotification } from './utils.js';
import dataService from '../services/data.js';

// Export data
export async function exportData() {
  try {
    const data = await dataService.exportData();
    const dataStr = JSON.stringify(data, null, 2);
    const dataUri =
      'data:application/json;charset=utf-8,' + encodeURIComponent(dataStr);

    const exportFileDefaultName = `tab-export-${new Date()
      .toISOString()
      .slice(0, 10)}.json`;

    const linkElement = document.createElement('a');
    linkElement.setAttribute('href', dataUri);
    linkElement.setAttribute('download', exportFileDefaultName);
    linkElement.click();
  } catch (error) {
    console.error('Error exporting data:', error);
    showNotification('Could not export your data. Please try again.', 'error');
  }
}

// Import data
export async function importData(jsonData) {
  try {
    const data = JSON.parse(jsonData);

    // Use the importData method which handles both formats and merges data
    const result = await dataService.importData(data);

    // Reload everything by dispatching events
    document.dispatchEvent(new CustomEvent('newtab:spaces-refresh-needed'));
    document.dispatchEvent(new CustomEvent('newtab:workspace-changed'));

    // Show appropriate success message
    if (result.message) {
      showNotification(result.message);
    } else if (result.spaces !== undefined) {
      showNotification(
        `Import successful! Added ${result.spaces} spaces, ${result.collections} collections, and ${result.tabs} tabs.`
      );
    } else {
      showNotification('Data imported successfully!');
    }
  } catch (error) {
    console.error('Error importing data:', error);
    const reason = error instanceof SyntaxError ? 'the file is not valid JSON' : error.message;
    showNotification(`Import failed: ${reason}. Nothing was changed.`, 'error');
  }
}
