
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
    if (!tabs || tabs.length === 0) return [];

    // 1. Group by Domain
    const domainGroups = {};
    const processedTabIds = new Set();

    tabs.forEach(tab => {
      try {
        const url = new URL(tab.url);
        // Skip special pages
        if (url.protocol === 'chrome:' || url.protocol === 'edge:' || url.protocol === 'about:') {
          return;
        }

        const domain = url.hostname.replace(/^www\./, '');
        // Get the main domain name (e.g., 'google' from 'google.com', 'github' from 'github.io')
        const mainDomain = domain.split('.')[0];
        
        if (!domainGroups[mainDomain]) {
          domainGroups[mainDomain] = {
            name: this.capitalize(mainDomain),
            tabs: [],
            score: 0
          };
        }

        domainGroups[mainDomain].tabs.push(tab);
        // Boost score for exact domain matches
        domainGroups[mainDomain].score += 1;
      } catch (e) {
        // Ignore invalid URLs
      }
    });

    // Filter out groups with only 1 tab (unless it's a very specific app-like domain?)
    // For now, only suggest groups with 2+ tabs
    const validGroups = Object.values(domainGroups)
      .filter(group => group.tabs.length >= 2)
      .map(group => {
        group.tabs.forEach(t => processedTabIds.add(t.id));
        return {
          name: group.name,
          tabs: group.tabs,
          type: 'domain'
        };
      });

    // 2. Group remaining tabs by Title Keywords
    const remainingTabs = tabs.filter(t => !processedTabIds.has(t.id));
    const titleGroups = this.groupByTitleKeywords(remainingTabs);

    // Merge groups
    const allGroups = [...validGroups, ...titleGroups];

    // Sort by number of tabs (descending)
    return allGroups.sort((a, b) => b.tabs.length - a.tabs.length);
  }

  groupByTitleKeywords(tabs) {
    if (tabs.length < 2) return [];

    const keywordMap = {};

    tabs.forEach(tab => {
      const title = (tab.title || '').toLowerCase();
      // Remove special characters and split
      const words = title.replace(/[^\w\s]/g, ' ').split(/\s+/);
      
      const uniqueWords = new Set(words);
      uniqueWords.forEach(word => {
        if (word.length > 3 && !this.stopWords.has(word)) {
          if (!keywordMap[word]) {
            keywordMap[word] = [];
          }
          keywordMap[word].push(tab);
        }
      });
    });

    // Find keywords with 2+ tabs
    const candidateGroups = [];
    const usedTabIds = new Set();

    // Sort keywords by frequency (descending)
    const sortedKeywords = Object.entries(keywordMap)
      .filter(([_, t]) => t.length >= 2)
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

  capitalize(str) {
    return str.charAt(0).toUpperCase() + str.slice(1);
  }
}

const smartGroupingService = new SmartGroupingService();
export default smartGroupingService;
