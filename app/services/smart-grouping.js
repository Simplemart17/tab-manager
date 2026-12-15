import { isWebUrl, siteOf } from '../utils/domain.js';

class SmartGroupingService {
  constructor() {
    this.stopWords = new Set([
      'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by',
      'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did',
      'will', 'would', 'shall', 'should', 'can', 'could', 'may', 'might', 'must',
      'my', 'your', 'his', 'her', 'its', 'our', 'their',
      'what', 'which', 'who', 'whom', 'whose', 'where', 'when', 'why', 'how',
      'new', 'tab', 'page', 'home', 'index', 'welcome', 'login', 'sign', 'up', 'dashboard'
    ]);
  }

  /**
   * Group tabs into suggested collections
   * @param {Array} tabs - Array of chrome.tabs.Tab objects
   * @returns {Array} - Array of suggested groups { name: string, tabs: Array }
   */
  suggestGroups(tabs) {
    // Only web pages can be saved
    const webTabs = (tabs || []).filter((tab) => isWebUrl(tab.url));

    // 1. Group by site: docs.google.com and mail.google.com belong together
    const sites = new Map();
    webTabs.forEach((tab) => {
      const site = siteOf(new URL(tab.url).hostname);
      if (!sites.has(site)) sites.set(site, []);
      sites.get(site).push(tab);
    });

    const processedTabIds = new Set();
    const validGroups = [...sites]
      .filter(([, siteTabs]) => siteTabs.length >= 2)
      .map(([site, siteTabs]) => {
        siteTabs.forEach((tab) => processedTabIds.add(tab.id));
        return { name: this.siteName(site), site, tabs: siteTabs, type: 'domain' };
      });
    // amazon.com and amazon.de would both be called "Amazon"
    const timesUsed = new Map();
    validGroups.forEach(({ name }) => timesUsed.set(name, (timesUsed.get(name) || 0) + 1));
    validGroups.forEach((group) => {
      if (timesUsed.get(group.name) > 1) group.name = group.site;
    });

    // 2. Group remaining tabs by Title Keywords
    const remainingTabs = webTabs.filter(t => !processedTabIds.has(t.id));
    const titleGroups = this.groupByTitleKeywords(remainingTabs);

    // Merge groups
    const allGroups = [...validGroups, ...titleGroups];

    // Sort by number of tabs (descending)
    return allGroups.sort((a, b) => b.tabs.length - a.tabs.length);
  }

  groupByTitleKeywords(tabs) {
    if (tabs.length < 2) return [];

    const keywordMap = new Map();

    tabs.forEach(tab => {
      const title = (tab.title || '').toLowerCase();
      // Remove special characters and split
      const words = title.replace(/[^\p{L}\p{N}_\s]/gu, ' ').split(/\s+/);
      
      const uniqueWords = new Set(words);
      uniqueWords.forEach(word => {
        if (word.length > 3 && !this.stopWords.has(word)) {
          if (!keywordMap.has(word)) keywordMap.set(word, []);
          keywordMap.get(word).push(tab);
        }
      });
    });

    // Find keywords with 2+ tabs
    const candidateGroups = [];
    const usedTabIds = new Set();

    // Sort keywords by frequency (descending)
    const sortedKeywords = [...keywordMap]
      .filter(([, t]) => t.length >= 2)
      .sort((a, b) => b[1].length - a[1].length);

    for (const [keyword, groupTabs] of sortedKeywords) {
      // Filter out tabs that are already grouped
      const availableTabs = groupTabs.filter(t => !usedTabIds.has(t.id));
      
      if (availableTabs.length >= 2) {
        candidateGroups.push({
          name: this.capitalize(keyword),
          tabs: availableTabs,
          type: 'topic'
        });
        availableTabs.forEach(t => usedTabIds.add(t.id));
      }
    }

    return candidateGroups;
  }

  // "google.com" -> "Google"; an IP address stays as it is
  siteName(site) {
    const isAddress = /^[\d.]+$/.test(site) || site.includes(':');
    return isAddress ? site : this.capitalize(site.split('.')[0]);
  }

  capitalize(str) {
    return str.charAt(0).toUpperCase() + str.slice(1);
  }
}

const smartGroupingService = new SmartGroupingService();
export default smartGroupingService;
