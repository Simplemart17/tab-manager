/** Open browser tabs without the new tab pages, which are never worth saving. */
export function withoutNewTabs(tabs) {
  const ownPage = chrome.runtime.getURL('app/pages/newtab.html');
  return tabs.filter(({ url = '' }) => !url.startsWith('chrome://newtab') && !url.startsWith(ownPage));
}
