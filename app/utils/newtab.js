// New Tab script for Simple Tab Manager
import dataService from "../services/data.js";

function generateUuid() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const hex = () => Math.floor((1 + Math.random()) * 0x10000).toString(16).slice(1);
  return (
    hex() + hex() + "-" +
    hex() + "-" +
    hex() + "-" +
    hex() + "-" +
    hex() + hex() + hex()
  );
}

import dragDropService from "../services/dragdrop.js";
import searchService from "../services/search.js";
import searchFilters from "../components/search-filters.js";
import smartGroupingService from "../services/smart-grouping.js";

// Icon definitions for spaces
const SPACE_ICONS = {
  briefcase: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="14" rx="2" ry="2"></rect><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"></path></svg>',
  folder: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>',
  bookmark: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path></svg>',
  star: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 10.26 24 10.27 17.18 16.70 20.27 25 12 19.54 3.73 25 6.82 16.70 0 10.27 8.91 10.26 12 2"></polygon></svg>',
  zap: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon></svg>',
  heart: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path></svg>',
  archive: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><polyline points="21 8 21 21 3 21 3 8"></polyline><rect x="1" y="3" width="22" height="5"></rect><path d="M10 12v4"></path><path d="M14 12v4"></path></svg>',
  layers: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 2 17 12 22 22 17 22 7 12 2"></polygon><polyline points="2 7 12 12 22 7"></polyline><polyline points="2 17 12 12 22 17"></polyline></svg>',
  grid: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"></rect><rect x="14" y="3" width="7" height="7"></rect><rect x="14" y="14" width="7" height="7"></rect><rect x="3" y="14" width="7" height="7"></rect></svg>',
  compass: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><polygon points="12 8 15 12 12 16 9 12 12 8"></polygon></svg>',
  globe: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="2" y1="12" x2="22" y2="12"></line><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path></svg>',
  music: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg>',
  camera: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path><circle cx="12" cy="13" r="4"></circle></svg>',
  code: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"></polyline><polyline points="8 6 2 12 8 18"></polyline></svg>',
  clock: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>',
  flag: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"></path><line x1="4" y1="22" x2="4" y2="15"></line></svg>',
  tag: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path><line x1="7" y1="7" x2="7.01" y2="7"></line></svg>',
  users: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path></svg>',
  award: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="7"></circle><polyline points="8 14 12 17 16 14"></polyline><line x1="12" y1="17" x2="12" y2="23"></line><line x1="9" y1="23" x2="15" y2="23"></line></svg>',
  home: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><polyline points="9 22 9 12 15 12 15 22"></polyline></svg>',
  link: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path></svg>',
  list: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"></line><line x1="8" y1="12" x2="21" y2="12"></line><line x1="8" y1="18" x2="21" y2="18"></line><line x1="3" y1="6" x2="3.01" y2="6"></line><line x1="3" y1="12" x2="3.01" y2="12"></line><line x1="3" y1="18" x2="3.01" y2="18"></line></svg>',
  lock: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>',
  mail: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"></rect><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"></path></svg>',
  map: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21 3 6"></polygon><line x1="9" y1="3" x2="9" y2="18"></line><line x1="15" y1="6" x2="15" y2="21"></line></svg>',
  message: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>',
  package: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><line x1="16.5" y1="9.4" x2="7.5" y2="4.21"></line><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path><polyline points="3.27 6.96 12 12.01 20.73 6.96"></polyline><line x1="12" y1="22.08" x2="12" y2="12"></line></svg>',
  phone: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"></path></svg>',
  play: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>',
  plus: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>',
  power: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M18.36 6.64a9 9 0 1 1-12.73 0"></path><line x1="12" y1="2" x2="12" y2="12"></line></svg>',
  refresh: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"></polyline><polyline points="1 20 1 14 7 14"></polyline><path d="M3.51 9a9 9 0 0 1 14.85-3.36M20.49 15a9 9 0 0 1-14.85 3.36"></path></svg>',
  search: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><path d="m21 21-4.35-4.35"></path></svg>',
  share: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"></circle><circle cx="6" cy="12" r="3"></circle><circle cx="18" cy="19" r="3"></circle><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line></svg>',
  shield: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>',
  shopping: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="21" r="1"></circle><circle cx="20" cy="21" r="1"></circle><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"></path></svg>',
  smile: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><path d="M8 14s1.5 2 4 2 4-2 4-2"></path><line x1="9" y1="9" x2="9.01" y2="9"></line><line x1="15" y1="9" x2="15.01" y2="9"></line></svg>',
  sun: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line></svg>',
  trash: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>',
  unlock: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 9.9-1"></path></svg>',
  upload: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 16 12 12 8 16"></polyline><line x1="12" y1="12" x2="12" y2="21"></line><path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3"></path></svg>',
  watch: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="7"></circle><polyline points="12 9 12 12 13.5 13.5"></polyline><path d="M16.51 17.35l-.35 3.83a2 2 0 0 1-2 1.82h-2.32a2 2 0 0 1-2-1.82l-.35-3.83m.01-10.7l.35-3.83A2 2 0 0 1 9.89 1h2.32a2 2 0 0 1 2 1.82l.35 3.83"></path></svg>',
  wifi: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.55a11 11 0 0 1 14.08 0"></path><path d="M1.42 9a16 16 0 0 1 21.16 0"></path><path d="M9.13 16.55a6 6 0 0 1 5.74 0"></path><line x1="12" y1="20" x2="12.01" y2="20"></line></svg>',
  activity: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline></svg>',
  alert: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3.05h16.94a2 2 0 0 0 1.71-3.05L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>',
  anchor: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5" r="3"></circle><line x1="12" y1="8" x2="12" y2="17"></line><path d="M9 17H5a2 2 0 0 0-2 2v2h16v-2a2 2 0 0 0-2-2h-4"></path></svg>',
  arrow: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline></svg>',
  bell: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg>',
  book: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path></svg>',
  box: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path><polyline points="3.27 6.96 12 12.01 20.73 6.96"></polyline><line x1="12" y1="22.08" x2="12" y2="12"></line></svg>',
  calendar: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>',
  cast: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M2 16.1A5 5 0 0 1 5.9 20M2 12.05A9 9 0 0 1 9.95 20M2 8V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6"></path></svg>',
  check: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>',
  chevron: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg>',
  circle: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle></svg>',
  clipboard: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path><rect x="8" y="2" width="8" height="4" rx="1" ry="1"></rect></svg>',
  coffee: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8h1a4 4 0 0 1 0 8h-1"></path><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"></path><line x1="6" y1="1" x2="6" y2="4"></line><line x1="10" y1="1" x2="10" y2="4"></line><line x1="14" y1="1" x2="14" y2="4"></line></svg>',
  command: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M18 3a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3 3 3 0 0 0 3-3 3 3 0 0 0-3-3H6a3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3V6a3 3 0 0 0-3-3 3 3 0 0 0-3 3 3 3 0 0 0 3 3h12a3 3 0 0 0 3-3 3 3 0 0 0-3-3z"></path></svg>',
  copy: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>',
  corner: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><polyline points="21 15 21 19 17 19"></polyline><line x1="21" y1="4" x2="3" y2="4"></line><line x1="21" y1="4" x2="21" y2="14"></line><line x1="3" y1="4" x2="3" y2="20"></line><line x1="3" y1="20" x2="7" y2="20"></line></svg>',
  cpu: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"></rect><rect x="9" y="9" width="6" height="6"></rect><line x1="9" y1="1" x2="9" y2="4"></line><line x1="15" y1="1" x2="15" y2="4"></line><line x1="9" y1="20" x2="9" y2="23"></line><line x1="15" y1="20" x2="15" y2="23"></line><line x1="20" y1="9" x2="23" y2="9"></line><line x1="20" y1="14" x2="23" y2="14"></line><line x1="1" y1="9" x2="4" y2="9"></line><line x1="1" y1="14" x2="4" y2="14"></line></svg>',
  database: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"></ellipse><path d="M3 5v14a9 3 0 0 0 18 0V5"></path><ellipse cx="12" cy="19" rx="9" ry="3"></ellipse></svg>',
  disc: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="1"></circle><circle cx="12" cy="12" r="8"></circle><circle cx="12" cy="12" r="11"></circle></svg>',
  download: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>',
  edit: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>',
  eye: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>',
  file: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path><polyline points="13 2 13 9 20 9"></polyline></svg>',
  filter: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"></polygon></svg>',
};

// DOM Elements
const collectionsList = document.getElementById("collections-list");
const tabsContainer = document.getElementById("tabs-container");
const searchInput = document.getElementById("search-input");
const searchBtn = document.getElementById("search-btn");
const searchFiltersContainer = document.createElement("div");
searchFiltersContainer.className = "search-filters-container";
const searchContainer = document.querySelector(".search-container");
searchContainer.appendChild(searchFiltersContainer);
const syncBtn = document.getElementById("sync-btn");
const settingsBtn = document.getElementById("settings-btn");
const saveAllTabsBtn = document.getElementById("save-all-tabs-btn");
const newCollectionBtn = document.getElementById("new-collection-btn");
const newWorkspaceBtn = document.getElementById("new-workspace-btn");
const workspacesList = document.getElementById("workspaces-list");
const collectionSpaceSelect = document.getElementById("collection-space");
const exportDataBtn = document.getElementById("export-data-btn");
const importDataBtn = document.getElementById("import-data-btn");
const importDataFile = document.getElementById("import-data-file");

// Save Collection Modal Elements
const newCollectionOption = document.getElementById("new-collection-option");
const existingCollectionOption = document.getElementById(
  "existing-collection-option"
);
const newCollectionForm = document.getElementById("new-collection-form");
const existingCollectionForm = document.getElementById(
  "existing-collection-form"
);
const existingCollectionSelect = document.getElementById(
  "existing-collection-select"
);

// Tabs Pane Elements
const tabsPane = document.getElementById("tabs-pane");
const tabsToggleBtn = document.getElementById("tabs-toggle-btn");
const closeTabsPaneBtn = document.getElementById("close-tabs-pane");
const tabsCount = document.querySelector(".tabs-count");
const tabsToggleIcon = document.querySelector(".tabs-toggle-icon");

// Sidebar elements
const sidebar = document.querySelector(".sidebar");
const sidebarToggle = document.getElementById("sidebar-toggle");
const sortSpacesBtn = document.getElementById("sort-spaces-btn");

// Modals
const saveCollectionModal = document.getElementById("save-collection-modal");
const settingsModal = document.getElementById("settings-modal");
const workspaceModal = document.getElementById("workspace-modal");
const renameWorkspaceModal = document.getElementById("rename-workspace-modal");
const deleteWorkspaceModal = document.getElementById("delete-workspace-modal");
const renameCollectionModal = document.getElementById(
  "rename-collection-modal"
);
const deleteCollectionModal = document.getElementById(
  "delete-collection-modal"
);
const moveTabModal = document.getElementById("move-tab-modal");

// Save Collection Modal
const collectionNameInput = document.getElementById("collection-name");
const selectedTabsList = document.getElementById("selected-tabs");
const cancelSaveBtn = document.getElementById("cancel-save");
const confirmSaveBtn = document.getElementById("confirm-save");

// Settings Modal
const themeSelect = document.getElementById("theme-select");
const cancelSettingsBtn = document.getElementById("cancel-settings");
const saveSettingsBtn = document.getElementById("save-settings");
const colorThemeButtons = document.querySelectorAll(".color-theme-btn");

// Workspace Modal
const workspaceNameInput = document.getElementById("workspace-name");
const workspaceColorInput = document.getElementById("workspace-color");
const workspaceIconInput = document.getElementById("workspace-icon");
const workspaceIconGrid = document.getElementById("workspace-icon-grid");
const cancelWorkspaceBtn = document.getElementById("cancel-workspace");
const confirmWorkspaceBtn = document.getElementById("confirm-workspace");

// Rename Workspace Modal
const renameWorkspaceNameInput = document.getElementById(
  "rename-workspace-name"
);
const renameWorkspaceColorInput = document.getElementById(
  "rename-workspace-color"
);
const renameWorkspaceIconInput = document.getElementById(
  "rename-workspace-icon"
);
const renameWorkspaceIconGrid = document.getElementById(
  "rename-workspace-icon-grid"
);
const cancelRenameWorkspaceBtn = document.getElementById(
  "cancel-rename-workspace"
);
const confirmRenameWorkspaceBtn = document.getElementById(
  "confirm-rename-workspace"
);

// Delete Workspace Modal
const migrateToWorkspaceSelect = document.getElementById(
  "migrate-to-workspace"
);
const workspaceCollectionsInfo = document.getElementById(
  "workspace-collections-info"
);
const cancelDeleteWorkspaceBtn = document.getElementById(
  "cancel-delete-workspace"
);
const confirmDeleteWorkspaceBtn = document.getElementById(
  "confirm-delete-workspace"
);

// Rename Collection Modal
const renameCollectionNameInput = document.getElementById(
  "rename-collection-name"
);
const cancelRenameCollectionBtn = document.getElementById(
  "cancel-rename-collection"
);
const confirmRenameCollectionBtn = document.getElementById(
  "confirm-rename-collection"
);

// Delete Collection Modal
const collectionTabsInfo = document.getElementById("collection-tabs-info");
const cancelDeleteCollectionBtn = document.getElementById(
  "cancel-delete-collection"
);
const confirmDeleteCollectionBtn = document.getElementById(
  "confirm-delete-collection"
);

// Move Tab Modal
const moveTabSpaceSelect = document.getElementById("move-tab-space");
const moveTabCollectionSelect = document.getElementById("move-tab-collection");
const cancelMoveTabBtn = document.getElementById("cancel-move-tab");
const confirmMoveTabBtn = document.getElementById("confirm-move-tab");

// Bulk Operations
const bulkOperationsBar = document.getElementById("bulk-operations-bar");
const bulkSelectedCount = document.getElementById("bulk-selected-count");
const bulkDeselectAllBtn = document.getElementById("bulk-deselect-all");
const bulkSaveTabsBtn = document.getElementById("bulk-save-tabs");
const bulkDeleteTabsBtn = document.getElementById("bulk-delete-tabs");

// Smart Group Modal
const smartGroupModal = document.getElementById("smart-group-modal");
const smartGroupList = document.getElementById("smart-group-list");
const cancelSmartGroupBtn = document.getElementById("cancel-smart-group");
const confirmSmartGroupBtn = document.getElementById("confirm-smart-group");
let suggestedGroups = [];

// State
let currentTabs = [];
let selectedTabs = [];
let activeWorkspace = "";
let userPreferences = {
  theme: "light",
  colorTheme: "purple",
  syncEnabled: true,
  autoSaveEnabled: true,
};
let isSearchActive = false;
let searchResults = [];
let currentWorkspaceForAction = null;
let currentCollectionForAction = null;
let bulkSelectedTabs = new Set();
let isBulkSelectMode = false;
let spacesSortAscending = true; // Track sort order for spaces
let tabToMove = null; // Track the tab being moved
let collectionOfTabToMove = null; // Track the collection of the tab being moved
let selectedColorTheme = "purple"; // Track selected color theme

/**
 * Authentication helper function with retry logic
 *
 * NOTE: This app requires authentication. All users must be logged in.
 * If authentication fails, the user is redirected to the login page.
 */
async function checkAuthenticationWithRetry(maxRetries = 3, delayMs = 1000) {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    if (!navigator.onLine) {
      // console.log("Offline mode: skipping authentication check");
      // Use offline logic immediately
      const result = await new Promise(resolve => {
        chrome.storage.local.get(['cachedUser'], resolve);
      });

      if (result.cachedUser) {
        return { 
          authenticated: true, 
          user: result.cachedUser, 
          session: { user: result.cachedUser }, 
          offline: true 
        };
      }
      // If offline and no cached user, we can't do anything
      return { authenticated: false, user: null, session: null };
    }

    try {
      // console.log(`Authentication check attempt ${attempt}/${maxRetries}`);

      const sessionResp = await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
          reject(new Error("Session check timeout"));
        }, 5000); // 5 second timeout

        chrome.runtime.sendMessage({ action: "authGetSession" }, (response) => {
          clearTimeout(timeout);
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else {
            resolve(response);
          }
        });
      });

      if (sessionResp?.success && sessionResp?.data?.session?.user) {
        return {
          authenticated: true,
          user: sessionResp.data.session.user,
          session: sessionResp.data.session,
        };
      }

      // If we get a successful response but no session, user is not authenticated
      if (sessionResp?.success && !sessionResp?.data?.session) {
        console.log("No active session found");
        return { authenticated: false, user: null, session: null };
      }

      // If we get an error response, log it and potentially retry
      if (sessionResp?.error) {
        console.warn(
          `Session check failed (attempt ${attempt}):`,
          sessionResp.error
        );
        if (attempt < maxRetries) {
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          continue;
        }
      }
    } catch (error) {
      console.error(`Authentication check error (attempt ${attempt}):`, error);
      if (attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }
    }
  }

  // All retries failed
  console.error("All authentication attempts failed");

  // OFFLINE FALLBACK: If offline, try to use cached user
  if (!navigator.onLine) {
    console.log("Offline mode: checking for cached user");
    const result = await new Promise(resolve => {
      chrome.storage.local.get(['cachedUser'], resolve);
    });

    if (result.cachedUser) {
      console.log("Using cached user for offline mode");
      // Don't show notification here as it might be annoying on every check
      // We'll let the UI indicate offline status if needed
      return { 
        authenticated: true, 
        user: result.cachedUser, 
        session: { user: result.cachedUser }, // Mock session 
        offline: true 
      };
    }
  }

  return { authenticated: false, user: null, session: null };
}

// Session monitoring function to handle session expiration gracefully
function startSessionMonitoring() {
  // Check session every 5 minutes
  setInterval(async () => {
    // Don't check if offline to avoid unnecessary errors
    if (!navigator.onLine) return;

    try {
      const sessionResult = await checkAuthenticationWithRetry(1, 0); // Single attempt, no delay
      if (!sessionResult.authenticated) {
        console.log("Session expired, redirecting to login");
        showNotification(
          "Your session has expired. Please log in again.",
          "warning"
        );
        setTimeout(() => {
          window.location.href = chrome.runtime.getURL(
            "app/pages/auth.html"
          );
        }, 2000);
      }
    } catch (error) {
      console.warn("Session monitoring check failed:", error);
    }
  }, 5 * 60 * 1000); // 5 minutes
}

// Listen for messages from background script
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'refreshDataFromServer') {
    // Refresh data from server (Supabase is now source of truth)
    console.log('Refreshing data from server...');
    loadSpaces();
    loadCollections();
    loadOpenTabs();

    // Show notification if requested
    if (request.showNotification && request.message) {
      const notificationType = request.notificationType || 'success';
      showNotification(request.message, notificationType);
    }

    sendResponse({ success: true });
  }
});

// Initialize
document.addEventListener("DOMContentLoaded", async () => {
  try {
    // Check authentication with retry logic
    const sessionResult = await checkAuthenticationWithRetry();

    if (!sessionResult.authenticated) {
      console.log("User not authenticated, redirecting to login");
      window.location.href = chrome.runtime.getURL(
        "app/pages/auth.html"
      );
      return;
    }

    if (sessionResult.offline) {
      // Show offline indicator
      const headerRight = document.querySelector(".header-right");
      if (headerRight && !document.getElementById("offline-indicator")) {
        const offlineBadge = document.createElement("div");
        offlineBadge.id = "offline-indicator";
        offlineBadge.className = "offline-indicator";
        offlineBadge.innerHTML = `
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="1" y1="1" x2="23" y2="23"></line>
            <path d="M16.72 11.06A10.94 10.94 0 0 1 19 12.55"></path>
            <path d="M5 12.55a10.94 10.94 0 0 1 5.17-2.39"></path>
            <path d="M10.71 5.05A16 16 0 0 1 22.58 9"></path>
            <path d="M1.42 9a15.91 15.91 0 0 1 4.7-2.88"></path>
            <path d="M8.53 16.11a6 6 0 0 1 6.95 0"></path>
            <line x1="12" y1="20" x2="12.01" y2="20"></line>
          </svg>
          <span>Offline</span>
        `;
        // Insert before user profile
        const userProfile = document.getElementById("user-profile");
        headerRight.insertBefore(offlineBadge, userProfile);
      }
    } else {
      // Remove offline indicator if online
      const offlineBadge = document.getElementById("offline-indicator");
      if (offlineBadge) offlineBadge.remove();
    }

    // console.log("User authenticated successfully:", sessionResult.user?.email);
    // Update header user UI
    const userNameEl = document.getElementById("user-name");
    const userAvatarEl = document.getElementById("user-avatar");
    const userBtn = document.getElementById("user-btn");
    const userMenu = document.getElementById("user-menu");
    const userProfile = document.getElementById("user-profile");
    const logoutLink = document.getElementById("logout-link");
    const user = sessionResult.user;
    const displayName =
      (user?.user_metadata &&
        (user.user_metadata.full_name || user.user_metadata.name)) ||
      user?.email ||
      "User";
    if (userNameEl) userNameEl.textContent = displayName;
    if (userAvatarEl)
      userAvatarEl.textContent = (displayName || "?")
        .trim()
        .charAt(0)
        .toUpperCase();

    const closeUserMenu = () => {
      if (!userProfile || !userBtn || !userMenu) return;
      // Determine whether focus is currently inside the menu before we disable it
      const activeEl = document.activeElement;
      const focusInsideMenu = !!(activeEl && userMenu.contains(activeEl));

      // Close menu UI
      userProfile.classList.remove("open");
      userBtn.setAttribute("aria-expanded", "false");

      // If focus is inside the menu, move it back to the trigger button first
      if (focusInsideMenu) {
        userBtn.focus();
      }

      // Prevent interaction/focus via inert instead of aria-hidden
      userMenu.inert = true;
    };

    if (userBtn && userProfile) {
      // Initialize in closed state
      if (userMenu) userMenu.inert = true;

      userBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const isOpen = userProfile.classList.contains("open");
        if (isOpen) {
          closeUserMenu();
        } else {
          userProfile.classList.add("open");
          userBtn.setAttribute("aria-expanded", "true");
          if (userMenu) userMenu.inert = false;
        }
      });

      document.addEventListener("click", (e) => {
        if (!userProfile.contains(e.target) && e.target !== userBtn) {
          closeUserMenu();
        }
      });
    }
    if (logoutLink) {
      logoutLink.addEventListener("click", (e) => {
        e.preventDefault();
        chrome.runtime.sendMessage({ action: "authLogout" }, () => {
          window.location.href = chrome.runtime.getURL(
            "app/pages/auth.html"
          );
        });
      });
    }

    // Add click event listener to document to close tabs pane when clicking outside
    document.addEventListener("click", (e) => {
      if (tabsPane.classList.contains("open")) {
        if (!tabsPane.contains(e.target) && !tabsToggleBtn.contains(e.target)) {
          closeTabsPane();
        }
      }
    });
    // Initialize data service
    await dataService.init();

    // Load user preferences
    await loadUserPreferences();

    // Load spaces
    await loadSpaces();

    // Load collections
    await loadCollections();

    // Load open tabs
    loadOpenTabs();

    // Setup event listeners
    setupEventListeners();

    // Initialize search filters
    await searchFilters.init(
      searchFiltersContainer,
      searchInput,
      (searchData) => {
        searchTabsAndCollections(searchData.query);
      }
    );

    // Listen for data changes from drag and drop operations
    document.addEventListener("sim-data-change", async () => {
      await loadCollections();
    });

    // Listen for tab moved events
    document.addEventListener("sim-tab-moved", (e) => {
      const { sourceCollection, targetCollection } = e.detail;
      showNotification(
        `Tab moved from "${sourceCollection}" to "${targetCollection}"`
      );
    });

    // Listen for tab updates
    chrome.tabs.onCreated.addListener(() => {
      loadOpenTabs();
    });

    chrome.tabs.onRemoved.addListener(() => {
      loadOpenTabs();
    });

    // Only listen for completed tab updates to avoid excessive calls
    chrome.tabs.onUpdated.addListener((_, changeInfo) => {
      // Only reload tabs when the tab has completed loading or the URL has changed
      if (changeInfo.status === "complete" || changeInfo.url) {
        loadOpenTabs();
      }
    });

    // Start session monitoring for authenticated users
    startSessionMonitoring();
  } catch (error) {
    console.error("Error initializing app:", error);
  }
});

// Load user preferences
async function loadUserPreferences() {
  try {
    // Prefer preferences synced from Supabase via chrome.storage.local
    const result = await chrome.storage.local.get(["userPreferences"]);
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

    userPreferences = {
      theme: prefs.theme || "light",
      colorTheme: prefs.colorTheme || "purple",
      autoSaveEnabled: prefs.autoSaveEnabled !== false,
      ...(typeof prefs.syncEnabled === "boolean"
        ? { syncEnabled: prefs.syncEnabled }
        : {}),
    };

    // Apply theme mode
    if (userPreferences.theme === "dark") {
      document.documentElement.setAttribute("data-theme", "dark");
    } else if (userPreferences.theme === "light") {
      document.documentElement.setAttribute("data-theme", "light");
    } else if (userPreferences.theme === "system") {
      const prefersDarkScheme = window.matchMedia(
        "(prefers-color-scheme: dark)"
      );
      if (prefersDarkScheme.matches) {
        document.documentElement.setAttribute("data-theme", "dark");
      } else {
        document.documentElement.setAttribute("data-theme", "light");
      }
    }

    // Apply color theme
    const colorTheme = userPreferences.colorTheme || "purple";
    selectedColorTheme = colorTheme;
    document.documentElement.setAttribute("data-color-theme", colorTheme);

    // Update form elements
    if (themeSelect) {
      themeSelect.value = userPreferences.theme;
    }

    // Update color theme button selection
    colorThemeButtons.forEach((btn) => {
      btn.classList.remove("active");
      if (btn.dataset.color === colorTheme) {
        btn.classList.add("active");
      }
    });
  } catch (error) {
    console.error("Error loading user preferences:", error);
  }
}

// Load spaces
async function loadSpaces() {
  try {
    const spaces = await dataService.getSpaces();

    // Set first space as default active workspace if not already set
    if (!activeWorkspace && spaces && spaces.length > 0) {
      activeWorkspace = spaces[0].id;
    }

    // Update workspaces list
    renderWorkspaces(spaces);

    // Update collection space select
    updateCollectionSpaceSelect(spaces);
  } catch (error) {
    console.error("Error loading spaces:", error);
  }
}

// Render workspaces
function renderWorkspaces(spaces) {
  workspacesList.innerHTML = "";

  // Sort spaces based on current sort order
  const sortedSpaces = [...spaces].sort((a, b) => {
    const comparison = a.name.localeCompare(b.name);
    return spacesSortAscending ? comparison : -comparison;
  });

  sortedSpaces.forEach((space) => {
    const workspaceItem = document.createElement("div");
    workspaceItem.className = "sidebar-item";
    workspaceItem.dataset.spaceId = space.id;
    if (space.id === activeWorkspace) {
      workspaceItem.classList.add("active");
    }

    const iconTextContainer = document.createElement("div");
    iconTextContainer.className = "icon-text-container";

    // Add icon if available
    if (space.icon && SPACE_ICONS[space.icon]) {
      const iconSpan = document.createElement("span");
      iconSpan.className = "sidebar-item-icon";
      iconSpan.innerHTML = SPACE_ICONS[space.icon];
      iconTextContainer.appendChild(iconSpan);
    }

    const nameSpan = document.createElement("span");
    nameSpan.textContent = space.name;
    iconTextContainer.appendChild(nameSpan);

    // Always append the container to the workspace item
    workspaceItem.appendChild(iconTextContainer);

    // Add action buttons
    const actionsDiv = document.createElement("div");
    actionsDiv.className = "workspace-actions";

    // Rename button
    const renameBtn = document.createElement("button");
    renameBtn.className = "workspace-action-btn";
    renameBtn.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
        <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
      </svg>
    `;

    renameBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      showRenameWorkspaceModal(space);
    });

    // Delete button
    const deleteBtn = document.createElement("button");
    deleteBtn.className = "workspace-action-btn delete";
    deleteBtn.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <polyline points="3 6 5 6 21 6"></polyline>
        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
      </svg>
    `;

    deleteBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      showDeleteWorkspaceModal(space);
    });

    actionsDiv.appendChild(renameBtn);
    actionsDiv.appendChild(deleteBtn);
    workspaceItem.appendChild(actionsDiv);

    workspaceItem.addEventListener("click", (e) => {
      // Only set active workspace if not clicking on action buttons
      if (!e.target.closest(".workspace-actions")) {
        setActiveWorkspace(space.id);
      }
    });

    // Set up as drop target for collections
    dragDropService.setupSpaceDropTarget(workspaceItem, space.id);

    workspacesList.appendChild(workspaceItem);
  });
}

// Update collection space select
function updateCollectionSpaceSelect(spaces) {
  collectionSpaceSelect.innerHTML = "";

  spaces.forEach((space) => {
    const option = document.createElement("option");
    option.value = space.id;
    option.textContent = space.name;
    collectionSpaceSelect.appendChild(option);
  });

  collectionSpaceSelect.value = activeWorkspace;
}

// Load collections
async function loadCollections() {
  try {
    // If search is active, show search results instead
    if (isSearchActive) {
      renderSearchResults();
      return;
    }

    // Filter collections by active workspace
    const collections = await dataService.getCollectionsBySpace(
      activeWorkspace
    );
    renderCollections(collections);
  } catch (error) {
    console.error("Error loading collections:", error);
  }
}

// Load open tabs
function loadOpenTabs() {
  chrome.tabs.query({}, (tabs) => {
    // Filter out the current tab (new tab page)
    currentTabs = tabs.filter((tab) => !tab.url.includes("chrome://newtab"));
    renderOpenTabs();

    // If there are tabs, show the tabs pane toggle button
    if (currentTabs.length > 0) {
      tabsToggleBtn.style.display = "flex";
    } else {
      tabsToggleBtn.style.display = "none";
    }
  });
}

// Render collections
function renderCollections(collections) {
  collectionsList.innerHTML = "";

  collections.forEach((collection) => {
    const collectionGroup = createCollectionGroup(collection);
    collectionsList.appendChild(collectionGroup);
  });
}

// Create collection group element
function createCollectionGroup(collection) {
  const group = document.createElement("div");
  group.className = "collection-group";
  group.dataset.collectionId = collection.id;

  // Find the workspace color
  const spaceId = collection.spaceId || collection.workspace;
  let spaceColor = "#ff5c8d"; // Default color

  // Create header
  const header = document.createElement("div");
  header.className = "collection-header";

  // Left side of header
  const headerLeft = document.createElement("div");
  headerLeft.className = "collection-header-left";

  const title = document.createElement("div");
  title.className = "collection-title";
  title.textContent = collection.name;

  headerLeft.appendChild(title);

  // Right side of header
  const headerRight = document.createElement("div");
  headerRight.className = "collection-header-right";

  const count = document.createElement("div");
  count.className = "collection-count";
  count.textContent = `${collection.tabs ? collection.tabs.length : 0} tab${
    collection.tabs && collection.tabs.length !== 1 ? "s" : ""
  }`;

  // Add action buttons
  const actionsDiv = document.createElement("div");
  actionsDiv.className = "collection-actions";

  // Rename button
  const renameBtn = document.createElement("button");
  renameBtn.className = "collection-action-btn";
  renameBtn.title = "Rename collection";
  renameBtn.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
      <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
    </svg>
  `;

  renameBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    showRenameCollectionModal(collection);
  });

  // Note button
  const noteBtn = document.createElement("button");
  noteBtn.className = "collection-action-btn note";
  noteBtn.title = "Edit note";
  if (collection.note) noteBtn.classList.add("active");
  noteBtn.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
      <polyline points="14 2 14 8 20 8"></polyline>
      <line x1="16" y1="13" x2="8" y2="13"></line>
      <line x1="16" y1="17" x2="8" y2="17"></line>
      <polyline points="10 9 9 9 8 9"></polyline>
    </svg>
  `;

  noteBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    showCollectionNoteModal(collection);
  });

  // Deduplicate button
  const dedupeBtn = document.createElement("button");
  dedupeBtn.className = "collection-action-btn dedupe";
  dedupeBtn.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path>
      <rect x="8" y="2" width="8" height="4" rx="1" ry="1"></rect>
      <line x1="9" y1="12" x2="15" y2="12"></line>
    </svg>
  `;

  dedupeBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    deduplicateTabs(collection.id);
  });

  // Delete button
  const deleteBtn = document.createElement("button");
  deleteBtn.className = "collection-action-btn delete";
  deleteBtn.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="3 6 5 6 21 6"></polyline>
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
    </svg>
  `;

  deleteBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    showDeleteCollectionModal(collection);
  });

  actionsDiv.appendChild(renameBtn);
  actionsDiv.appendChild(noteBtn);
  actionsDiv.appendChild(dedupeBtn);
  actionsDiv.appendChild(deleteBtn);

  const toggleIcon = document.createElement("div");
  toggleIcon.className = "collection-toggle-icon";
  toggleIcon.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="6 9 12 15 18 9"></polyline>
    </svg>
  `;

  headerRight.appendChild(count);
  headerRight.appendChild(actionsDiv);
  headerRight.appendChild(toggleIcon);

  header.appendChild(headerLeft);
  header.appendChild(headerRight);

  // Create content container
  const content = document.createElement("div");
  content.className = "collection-content";

  // Add tabs to content
  if (collection.tabs && collection.tabs.length > 0) {
    collection.tabs.forEach((tab) => {
      const tabCard = createCollectionTabCard(tab, collection.id);
      content.appendChild(tabCard);
    });
  } else {
    const emptyMessage = document.createElement("div");
    emptyMessage.className = "empty-message";
    emptyMessage.textContent = "No tabs in this collection";
    content.appendChild(emptyMessage);
  }

  group.appendChild(header);

  // Create note container
  const noteContainer = document.createElement("div");
  noteContainer.className = "collection-note";
  if (collection.note) {
    noteContainer.textContent = collection.note;
    // Basic formatting: preserve newlines
    noteContainer.style.whiteSpace = "pre-wrap"; 
  } else {
    noteContainer.style.display = "none";
  }
  group.appendChild(noteContainer);

  group.appendChild(content);

  // Set the border color based on workspace
  if (spaceId) {
    dataService.getSpace(spaceId).then((space) => {
      if (space) {
        spaceColor = space.color;
        header.style.borderLeftColor = spaceColor;
      }
    });
  }

  // Toggle collection collapse when header is clicked
  header.addEventListener("click", (e) => {
    // Don't toggle if clicking on action buttons
    if (!e.target.closest(".collection-actions")) {
      toggleCollectionCollapse(group);
    }
  });

  // Set up drag and drop - pass header separately
  dragDropService.setupCollectionDragDrop(header, group, collection.id);

  return group;
}

// Create tab card for collection
function createCollectionTabCard(tab, collectionId) {
  const card = document.createElement("div");
  card.className = "collection-tab-card";
  card.dataset.tabId = tab.id;
  card.dataset.collectionId = collectionId;

  // Create icon section
  const iconSection = document.createElement("div");
  iconSection.className = "collection-tab-icon";

  const favicon = document.createElement("img");
  favicon.className = "collection-tab-favicon";

  // Set a default icon first to ensure we always have something
  favicon.src = getDefaultIconPath();

  // Then try to load the actual favicon if available
  if (tab.favicon && navigator.onLine) {
    const tempImg = new Image();
    tempImg.onload = () => {
      favicon.src = tab.favicon;
    };
    tempImg.onerror = () => {
      // Keep the default icon if favicon fails to load
      favicon.src = getDefaultIconPath();
    };
    tempImg.src = tab.favicon;
  }

  // Fallback in case the above logic fails
  favicon.onerror = () => {
    favicon.src = getDefaultIconPath();
  };

  iconSection.appendChild(favicon);

  // Create info section
  const infoSection = document.createElement("div");
  infoSection.className = "collection-tab-info";

  const title = document.createElement("div");
  title.className = "collection-tab-title";
  title.textContent = tab.title;

  // Extract domain for subtitle
  let subtitle = "";
  try {
    const url = new URL(tab.url);
    subtitle = url.hostname.replace("www.", "");
  } catch (e) {
    subtitle = "Unknown domain";
  }

  const subtitleElement = document.createElement("div");
  subtitleElement.className = "collection-tab-subtitle";
  subtitleElement.textContent = subtitle;

  infoSection.appendChild(title);
  infoSection.appendChild(subtitleElement);

  // Create move button (left side)
  const moveBtn = document.createElement("button");
  moveBtn.className = "collection-tab-btn move";
  moveBtn.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14"
      viewBox="0 0 24 24" fill="none" stroke="currentColor"
      stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <line x1="12" y1="3" x2="12" y2="21"></line>
      <line x1="3" y1="12" x2="21" y2="12"></line>
      <polyline points="9 6 12 3 15 6"></polyline>
      <polyline points="18 9 21 12 18 15"></polyline>
      <polyline points="9 18 12 21 15 18"></polyline>
      <polyline points="6 9 3 12 6 15"></polyline>
    </svg>
  `;
  moveBtn.title = "Move to another collection";
  moveBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    showMoveTabModal(tab, collectionId);
  });

  // Create left actions container
  const leftActions = document.createElement("div");
  leftActions.className = "collection-tab-actions-left";
  leftActions.appendChild(moveBtn);

  // Create right actions (open and delete)
  const actions = document.createElement("div");
  actions.className = "collection-tab-actions";

  const openBtn = document.createElement("button");
  openBtn.className = "collection-tab-btn";
  openBtn.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
      <polyline points="15 3 21 3 21 9"></polyline>
      <line x1="10" y1="14" x2="21" y2="3"></line>
    </svg>
  `;
  openBtn.title = "Open tab";
  openBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    openTabFromCollection(tab);
  });

  const deleteBtn = document.createElement("button");
  deleteBtn.className = "collection-tab-btn delete";
  deleteBtn.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="3 6 5 6 21 6"></polyline>
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
    </svg>
  `;
  deleteBtn.title = "Remove from collection";
  deleteBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    removeTabFromCollection(tab.id, collectionId);
    card.remove();
  });

  actions.appendChild(openBtn);
  actions.appendChild(deleteBtn);

  // Assemble the card
  card.appendChild(leftActions);
  card.appendChild(iconSection);
  card.appendChild(infoSection);
  card.appendChild(actions);

  // Open tab when card is clicked
  card.addEventListener("click", () => {
    openTabFromCollection(tab);
  });

  // Set up drag and drop for tabs
  dragDropService.setupTabDragDrop(card, tab.id, collectionId);

  return card;
}

// Render open tabs
function renderOpenTabs() {
  tabsContainer.innerHTML = "";

  currentTabs.forEach((tab) => {
    const tabCard = createTabCard(tab);
    tabsContainer.appendChild(tabCard);
  });

  // Update tabs count
  tabsCount.textContent = currentTabs.length;
}

// Create tab card element
function createTabCard(tab) {
  const card = document.createElement("div");
  card.className = "tab-card";
  card.dataset.tabId = tab.id;

  const favicon = document.createElement("img");
  favicon.className = "tab-card-favicon";

  // Set a default icon first to ensure we always have something
  favicon.src = getDefaultIconPath();

  // Then try to load the actual favicon if available
    if (tab.favIconUrl && navigator.onLine) {
      const tempImg = new Image();
      tempImg.onload = () => {
        favicon.src = tab.favIconUrl;
      };
      tempImg.onerror = () => {
        // Keep the default icon if favicon fails to load
        favicon.src = getDefaultIconPath();
      };
      tempImg.src = tab.favIconUrl;
    }

  // Fallback in case the above logic fails
  favicon.onerror = () => {
    favicon.src = getDefaultIconPath();
  };

  const title = document.createElement("div");
  title.className = "tab-card-title";
  title.textContent = tab.title;

  const actions = document.createElement("div");
  actions.className = "tab-card-actions";

  const saveBtn = document.createElement("button");
  saveBtn.className = "tab-card-btn";
  saveBtn.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path>
      <polyline points="17 21 17 13 7 13 7 21"></polyline>
      <polyline points="7 3 7 8 15 8"></polyline>
    </svg>
  `;

  saveBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    showSaveModal([tab]);
  });

  const suspendBtn = document.createElement("button");
  suspendBtn.className = "tab-card-btn suspend";
  suspendBtn.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon>
    </svg>
  `;
  suspendBtn.title = "Suspend tab (free memory)";
  
  if (tab.discarded) {
    suspendBtn.style.color = "var(--warning-color)";
    suspendBtn.style.opacity = "1";
    card.classList.add("discarded");
  }

  suspendBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    chrome.tabs.discard(tab.id, (discardedTab) => {
       if (chrome.runtime.lastError) {
         console.error(chrome.runtime.lastError);
         return;
       }
       // Update UI
       card.classList.add("discarded");
       suspendBtn.style.color = "var(--warning-color)";
       suspendBtn.style.opacity = "1";
       showNotification("Tab suspended to save memory", "success");
    });
  });

  const closeBtn = document.createElement("button");
  closeBtn.className = "tab-card-btn close";
  closeBtn.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <line x1="18" y1="6" x2="6" y2="18"></line>
      <line x1="6" y1="6" x2="18" y2="18"></line>
    </svg>
  `;

  closeBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    chrome.tabs.remove(tab.id);
    card.remove();
  });

  actions.appendChild(saveBtn);
  actions.appendChild(suspendBtn);
  actions.appendChild(closeBtn);

  card.appendChild(favicon);
  card.appendChild(title);
  card.appendChild(actions);

  card.addEventListener("click", () => {
    chrome.tabs.update(tab.id, { active: true });
    chrome.windows.update(tab.windowId, { focused: true });
  });

  // Do not enable drag for open tabs to collections
  return card;
}

// Initialize icon picker
function initializeIconPicker(gridElement, inputElement, selectedIcon = 'briefcase') {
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

// Set up event listeners
function setupEventListeners() {
  // Keyboard Shortcuts
  document.addEventListener("keydown", (e) => {
    // Search: Cmd+K or Ctrl+K
    if ((e.metaKey || e.ctrlKey) && e.key === "k") {
      e.preventDefault();
      searchInput.focus();
    }
    
    // Smart Group: Cmd+Shift+A (Auto-group)
    if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "a") {
      e.preventDefault();
      showSmartGroupModal();
    }
  });

  // Search
  searchInput.addEventListener("keyup", (e) => {
    if (e.key === "Enter") {
      searchTabsAndCollections(searchInput.value);
    }
  });

  searchBtn.addEventListener("click", () => {
    searchTabsAndCollections(searchInput.value);
  });

  // Handle search input changes (debounced)
  let searchTimeout;
  searchInput.addEventListener("input", () => {
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => {
      if (isSearchActive || searchInput.value.trim()) {
        searchTabsAndCollections(searchInput.value);
      }
    }, 300);
  });

  // Sync button
  syncBtn.addEventListener("click", () => {
    syncTabs();
  });

  // Settings button
  settingsBtn.addEventListener("click", () => {
    showSettingsModal();
  });

  // New collection button
  newCollectionBtn.addEventListener("click", () => {
    showSaveModal([]);
  });

  // Save all tabs button
  saveAllTabsBtn.addEventListener("click", () => {
    chrome.tabs.query({}, (tabs) => {
      showSaveModal(tabs);
    });
  });

  // New workspace button
  newWorkspaceBtn.addEventListener("click", () => {
    showWorkspaceModal();
  });

  // Cancel save button
  cancelSaveBtn.addEventListener("click", () => {
    hideSaveModal();
  });

  // Confirm save button
  confirmSaveBtn.addEventListener("click", () => {
    saveCollection();
  });

  // Cancel settings button
  cancelSettingsBtn.addEventListener("click", () => {
    hideSettingsModal();
  });

  // Save settings button
  saveSettingsBtn.addEventListener("click", () => {
    saveSettings();
  });

  // Color theme buttons
  colorThemeButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const colorTheme = btn.dataset.color;
      selectedColorTheme = colorTheme;

      // Update active state
      colorThemeButtons.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");

      // Apply color theme immediately
      document.documentElement.setAttribute("data-color-theme", colorTheme);
    });
  });

  // Export data button
  exportDataBtn.addEventListener("click", () => {
    exportData();
  });

  // Import data button
  importDataBtn.addEventListener("click", () => {
    importDataFile.click();
  });

  // Import data file change
  importDataFile.addEventListener("change", (e) => {
    if (e.target.files.length > 0) {
      const file = e.target.files[0];
      const reader = new FileReader();

      reader.onload = (event) => {
        try {
          const jsonData = event.target.result;
          importData(jsonData);
        } catch (error) {
          console.error("Error reading file:", error);
          alert("Error reading file. Please try again.");
        }
      };

      reader.readAsText(file);
    }
  });

  // Sidebar collapse/expand
  if (sidebarToggle && sidebar) {
    sidebarToggle.addEventListener("click", () => {
      sidebar.classList.toggle("collapsed");
    });
  }

  // Sort spaces button
  if (sortSpacesBtn) {
    sortSpacesBtn.addEventListener("click", async () => {
      spacesSortAscending = !spacesSortAscending;
      // Reload and re-render spaces with new sort order
      await loadSpaces();
    });
  }

  // Tabs pane toggle button
  tabsToggleBtn.addEventListener("click", () => {
    toggleTabsPane();
  });

  // Close tabs pane button
  closeTabsPaneBtn.addEventListener("click", () => {
    closeTabsPane();
  });

  // Cancel workspace button
  cancelWorkspaceBtn.addEventListener("click", () => {
    hideWorkspaceModal();
  });

  // Confirm workspace button
  confirmWorkspaceBtn.addEventListener("click", () => {
    createWorkspace();
  });

  // Rename workspace modal buttons
  cancelRenameWorkspaceBtn.addEventListener("click", () => {
    hideRenameWorkspaceModal();
  });

  confirmRenameWorkspaceBtn.addEventListener("click", () => {
    renameWorkspace();
  });

  // Delete workspace modal buttons
  cancelDeleteWorkspaceBtn.addEventListener("click", () => {
    hideDeleteWorkspaceModal();
  });

  confirmDeleteWorkspaceBtn.addEventListener("click", () => {
    deleteWorkspace();
  });

  // Rename collection modal buttons
  cancelRenameCollectionBtn.addEventListener("click", () => {
    hideRenameCollectionModal();
  });

  confirmRenameCollectionBtn.addEventListener("click", () => {
    renameCollection();
  });

  // Delete collection modal buttons
  cancelDeleteCollectionBtn.addEventListener("click", () => {
    hideDeleteCollectionModal();
  });

  confirmDeleteCollectionBtn.addEventListener("click", () => {
    deleteCollection();
  });

  // Move tab modal buttons
  cancelMoveTabBtn.addEventListener("click", () => {
    hideMoveTabModal();
  });

  confirmMoveTabBtn.addEventListener("click", () => {
    moveTab();
  });

  // Update collections when space is selected in move tab modal
  moveTabSpaceSelect.addEventListener("change", async () => {
    const spaceId = moveTabSpaceSelect.value;
    moveTabCollectionSelect.innerHTML =
      '<option value="">Choose a collection...</option>';

    if (spaceId) {
      const collections = await dataService.getCollectionsBySpace(spaceId);
      collections.forEach((collection) => {
        const option = document.createElement("option");
        option.value = collection.id;
        option.textContent = collection.name;
        moveTabCollectionSelect.appendChild(option);
      });
    }
  });

  // Bulk operations buttons
  bulkDeselectAllBtn.addEventListener("click", () => {
    deselectAllTabs();
  });

  bulkSaveTabsBtn.addEventListener("click", () => {
    saveBulkSelectedTabs();
  });

  bulkDeleteTabsBtn.addEventListener("click", () => {
    deleteBulkSelectedTabs();
  });

  // Smart Group button
  const smartGroupBtn = document.getElementById("smart-group-btn");
  if (smartGroupBtn) {
    smartGroupBtn.addEventListener("click", () => {
      showSmartGroupModal();
    });
  }

  // Smart Group Modal buttons
  if (cancelSmartGroupBtn) {
    cancelSmartGroupBtn.addEventListener("click", () => {
      hideSmartGroupModal();
    });
  }

  if (confirmSmartGroupBtn) {
    confirmSmartGroupBtn.addEventListener("click", () => {
      saveSmartGroups();
    });
  }

  // Setup workspace items click events
  const workspaceItems = workspacesList.querySelectorAll(".sidebar-item");
  workspaceItems.forEach((item) => {
    item.addEventListener("click", () => {
      // Remove active class from all items
      workspaceItems.forEach((i) => i.classList.remove("active"));
      // Add active class to clicked item
      item.classList.add("active");
      // Set active workspace
      activeWorkspace = item.dataset.spaceId;
      // Load collections for this workspace
      loadCollections();
    });
  });

  // Setup drag and drop for collections list
  collectionsList.addEventListener("dragover", (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  });

  collectionsList.addEventListener("drop", (e) => {
    e.preventDefault();
    // Handle collection drop (could reorder or move to different workspace)
    // Collection dropped
  });
}

// Search tabs and collections
async function searchTabsAndCollections(query) {
  if (
    !query.trim() &&
    Object.keys(searchFilters.getActiveFilters().filters).length === 0
  ) {
    // If search is empty and no filters are active, exit search mode
    isSearchActive = false;
    loadCollections();
    return;
  }

  // First, try to search in our collections and tabs
  try {
    // Use the new search service with current filters
    isSearchActive = true;
    const { filters } = searchFilters.getActiveFilters();
    searchResults = await searchService.searchTabs(query, filters);

    // Display search results
    renderSearchResults();
    return;
  } catch (error) {
    console.error("Error searching tabs and collections:", error);
  }

  // If no results found and we have a query (not just filters), search the web
  if (query.trim()) {
    searchWeb(query);
  }
}

// Search the web
function searchWeb(query) {
  // Open a new tab with the search query
  chrome.tabs.create({
    url: `https://www.google.com/search?q=${encodeURIComponent(query)}`,
  });
}

// Render search results
function renderSearchResults() {
  // Clear collections list
  collectionsList.innerHTML = "";

  // Create search results header
  const searchHeader = document.createElement("div");
  searchHeader.className = "search-results-header";
  searchHeader.innerHTML = `
    <h2>Search Results</h2>
    <span class="result-count">${searchResults.length} results</span>
    <button class="clear-search-btn">
      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <line x1="18" y1="6" x2="6" y2="18"></line>
        <line x1="6" y1="6" x2="18" y2="18"></line>
      </svg>
      Clear Search
    </button>
  `;

  // Add clear search button event
  searchHeader
    .querySelector(".clear-search-btn")
    .addEventListener("click", () => {
      searchInput.value = "";
      searchFilters.clearFilters();
      isSearchActive = false;
      loadCollections();
    });

  collectionsList.appendChild(searchHeader);

  // Group results by collection
  const resultsByCollection = {};

  searchResults.forEach((result) => {
    const collectionId = result.collection.id;
    if (!resultsByCollection[collectionId]) {
      resultsByCollection[collectionId] = {
        collection: result.collection,
        tabs: [],
      };
    }
    resultsByCollection[collectionId].tabs.push(result.tab);
  });

  // Create a collection card for each group
  Object.values(resultsByCollection).forEach((group) => {
    const collectionCard = createCollectionGroup({
      id: group.collection.id,
      name: group.collection.name,
      tabs: group.tabs,
      spaceId: group.collection.spaceId,
    });

    collectionsList.appendChild(collectionCard);
  });

  // If no results, show empty state
  if (searchResults.length === 0) {
    const emptyState = document.createElement("div");
    emptyState.className = "empty-search-results";
    emptyState.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="11" cy="11" r="8"></circle>
        <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
        <line x1="8" y1="11" x2="14" y2="11"></line>
      </svg>
      <h3>No results found</h3>
      <p>Try adjusting your search or filters</p>
    `;

    collectionsList.appendChild(emptyState);
  }
}

// Show save collection modal
async function showSaveModal(tabs) {
  selectedTabs = tabs;

  // Clear previous data
  collectionNameInput.value = "";
  selectedTabsList.innerHTML = "";
  collectionSpaceSelect.value = activeWorkspace;

  // Reset save options
  newCollectionOption.checked = true;
  existingCollectionOption.checked = false;
  newCollectionForm.style.display = "block";
  existingCollectionForm.style.display = "none";

  // Set up event listeners for the radio buttons
  newCollectionOption.addEventListener("change", () => {
    if (newCollectionOption.checked) {
      newCollectionForm.style.display = "block";
      existingCollectionForm.style.display = "none";
    }
  });

  existingCollectionOption.addEventListener("change", () => {
    if (existingCollectionOption.checked) {
      newCollectionForm.style.display = "none";
      existingCollectionForm.style.display = "block";
    }
  });

  // Populate existing collections dropdown
  existingCollectionSelect.innerHTML =
    '<option value="">Select a collection...</option>';
  try {
    const collections = await dataService.getCollections();
    collections.forEach((collection) => {
      const option = document.createElement("option");
      option.value = collection.id;
      option.textContent = collection.name;
      existingCollectionSelect.appendChild(option);
    });
  } catch (error) {
    console.error("Error loading collections for dropdown:", error);
  }

  // Add selected tabs to the list
  selectedTabs.forEach((tab) => {
    const tabElement = document.createElement("div");
    tabElement.className = "tab-item";

    const favicon = document.createElement("img");
    favicon.className = "tab-favicon";

    // Set a default icon first to ensure we always have something
    favicon.src = getDefaultIconPath();

    // Then try to load the actual favicon if available
    if (tab.favIconUrl && navigator.onLine) {
      const tempImg = new Image();
      tempImg.onload = () => {
        favicon.src = tab.favIconUrl;
      };
      tempImg.onerror = () => {
        // Keep the default icon if favicon fails to load
        favicon.src = getDefaultIconPath();
      };
      tempImg.src = tab.favIconUrl;
    }

    // Fallback in case the above logic fails
    favicon.onerror = () => {
      favicon.src = getDefaultIconPath();
    };

    const title = document.createElement("div");
    title.className = "tab-title";
    title.textContent = tab.title;

    tabElement.appendChild(favicon);
    tabElement.appendChild(title);

    selectedTabsList.appendChild(tabElement);
  });

  saveCollectionModal.classList.add("show");
}

// Hide save collection modal
function hideSaveModal() {
  saveCollectionModal.classList.remove("show");
  selectedTabs = [];
}

// Show settings modal
function showSettingsModal() {
  settingsModal.classList.add("show");
}

// Hide settings modal
function hideSettingsModal() {
  settingsModal.classList.remove("show");
}

// Show workspace modal
function showWorkspaceModal() {
  workspaceModal.classList.add("show");
  workspaceNameInput.value = "";
  workspaceColorInput.value = "#ff5c8d";
  workspaceIconInput.value = "briefcase";
  initializeIconPicker(workspaceIconGrid, workspaceIconInput, "briefcase");
}

// Hide workspace modal
function hideWorkspaceModal() {
  workspaceModal.classList.remove("show");
}

// Show move tab modal
async function showMoveTabModal(tab, collectionId) {
  tabToMove = tab;
  collectionOfTabToMove = collectionId;

  // Clear previous selections
  moveTabSpaceSelect.value = "";
  moveTabCollectionSelect.innerHTML =
    '<option value="">Choose a collection...</option>';

  // Load spaces
  const spaces = await dataService.getSpaces();
  moveTabSpaceSelect.innerHTML = '<option value="">Choose a space...</option>';
  spaces.forEach((space) => {
    const option = document.createElement("option");
    option.value = space.id;
    option.textContent = space.name;
    moveTabSpaceSelect.appendChild(option);
  });

  // Show modal
  moveTabModal.classList.add("show");
}

// Hide move tab modal
function hideMoveTabModal() {
  moveTabModal.classList.remove("show");
  tabToMove = null;
  collectionOfTabToMove = null;
}

// Move tab to another collection
async function moveTab() {
  if (!tabToMove || !collectionOfTabToMove) {
    alert("Error: Tab information missing");
    return;
  }

  const targetCollectionId = moveTabCollectionSelect.value;

  if (!targetCollectionId) {
    alert("Please select a collection");
    return;
  }

  try {
    // Use the dataService method to move the tab (handles sync automatically)
    await dataService.moveTabBetweenCollections(
      collectionOfTabToMove,
      targetCollectionId,
      tabToMove.id
    );

    // Reload collections
    await loadCollections();

    // Hide modal
    hideMoveTabModal();

    // Show success message
    showNotification("Tab moved successfully");
  } catch (error) {
    console.error("Error moving tab:", error);
    alert("Error moving tab. Please try again.");
  }
}

// Save collection
async function saveCollection() {
  // Check if we're saving to a new or existing collection
  const saveToExisting = existingCollectionOption.checked;

  if (saveToExisting) {
    // Save to existing collection
    const collectionId = existingCollectionSelect.value;

    if (!collectionId) {
      alert("Please select a collection");
      return;
    }

    if (selectedTabs.length === 0) {
      alert("No tabs selected");
      return;
    }

    try {
      // Get the existing collection
      const existingCollection = await dataService.getCollection(collectionId);

      if (!existingCollection) {
        throw new Error("Collection not found");
      }

      // Format tabs for storage
      const newTabs = selectedTabs.map((tab) => {
        // Check if favicon is valid
        let favicon = getDefaultIconPath(); // Default fallback

        if (tab.favIconUrl) {
          // We'll store the original favicon URL, but we've already handled
          // displaying the default icon if it fails to load
          favicon = tab.favIconUrl;
        }

        return {
          id: generateUuid(),
          url: tab.url,
          title: tab.title,
          favicon: favicon,
        };
      });

      // Add new tabs to existing collection
      const updatedTabs = [...(existingCollection.tabs || []), ...newTabs];

      // Update the collection in the database
      await dataService.updateCollection(collectionId, { tabs: updatedTabs });

      // Reload collections
      await loadCollections();

      // Hide modal
      hideSaveModal();

      // Show success message
      showNotification("Tabs added to collection successfully");
    } catch (error) {
      console.error("Error adding tabs to collection:", error);
      alert("Error adding tabs to collection. Please try again.");
    }
  } else {
    // Save as new collection
    const name = collectionNameInput.value.trim();

    if (!name) {
      alert("Please enter a collection name");
      return;
    }

    if (selectedTabs.length === 0) {
      alert("No tabs selected");
      return;
    }

    try {
      // Ensure there is at least one workspace/space; for new users, create a default "Personal" space
      const existingSpaces = await dataService.getSpaces();
      if (!existingSpaces || existingSpaces.length === 0) {
        await dataService.ensureDefaultSpace();
        // Reload spaces UI so the new default space appears and activeWorkspace/selector update
        await loadSpaces();
      }

      const spaceId = collectionSpaceSelect.value || activeWorkspace;
      if (!spaceId) {
        alert("Please select a workspace");
        return;
      }

      // Format tabs for storage
      const tabs = selectedTabs.map((tab) => {
        // Check if favicon is valid
        let favicon = getDefaultIconPath(); // Default fallback

        if (tab.favIconUrl) {
          // We'll store the original favicon URL, but we've already handled
          // displaying the default icon if it fails to load
          favicon = tab.favIconUrl;
        }

        return {
          id: generateUuid(),
          url: tab.url,
          title: tab.title,
          favicon: favicon,
        };
      });

      // Create collection
      await dataService.createCollection(name, spaceId, tabs);

      // Reload collections
      await loadCollections();

      // Hide modal
      hideSaveModal();

      // Show success message
      showNotification("Collection saved successfully");
    } catch (error) {
      console.error("Error saving collection:", error);
      alert("Error saving collection. Please try again.");
    }
  }
}

// Save settings
async function saveSettings() {
  try {
    const updatedPreferences = {
      theme: themeSelect.value,
      colorTheme: selectedColorTheme,
    };

    // Update settings in database
    await dataService.updateSettings(updatedPreferences);

    // Update local state
    userPreferences = updatedPreferences;

    // Notify background so preferences (including theme & color) can be synced
    chrome.runtime.sendMessage({
      action: "updatePreferences",
      preferences: updatedPreferences,
    });

    // Apply theme mode
    if (userPreferences.theme === "dark") {
      document.documentElement.setAttribute("data-theme", "dark");
    } else if (userPreferences.theme === "light") {
      document.documentElement.setAttribute("data-theme", "light");
    } else if (userPreferences.theme === "system") {
      const prefersDarkScheme = window.matchMedia(
        "(prefers-color-scheme: dark)"
      );
      if (prefersDarkScheme.matches) {
        document.documentElement.setAttribute("data-theme", "dark");
      } else {
        document.documentElement.setAttribute("data-theme", "light");
      }
    }

    // Apply color theme
    document.documentElement.setAttribute("data-color-theme", selectedColorTheme);

    hideSettingsModal();

    // Show success notification
    showNotification("Settings saved successfully");
  } catch (error) {
    console.error("Error saving settings:", error);
    alert("Error saving settings. Please try again.");
  }
}

// Create workspace
async function createWorkspace() {
  const name = workspaceNameInput.value.trim();
  const color = workspaceColorInput.value;
  const icon = workspaceIconInput.value || "briefcase";

  if (!name) {
    alert("Please enter a workspace name");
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
    console.error("Error creating workspace:", error);
    alert("Error creating workspace. Please try again.");
  }
}

// Set active workspace
function setActiveWorkspace(workspaceId) {
  activeWorkspace = workspaceId;

  // Update UI
  const items = workspacesList.querySelectorAll(".sidebar-item");
  items.forEach((item) => {
    item.classList.remove("active");
  });

  const activeItem = Array.from(items).find(
    (item) => item.dataset.spaceId === workspaceId
  );
  if (activeItem) {
    activeItem.classList.add("active");
  }

  // Update collection space select
  collectionSpaceSelect.value = workspaceId;

  // Load collections for this workspace
  loadCollections();
}

// Sync tabs
function syncTabs() {
  if (!syncBtn) return;

  // Prevent multiple sync operations
  if (syncBtn.classList.contains("syncing")) {
    console.debug("Sync already in progress, ignoring click");
    return;
  }

  console.debug("Starting sync animation");
  // Add syncing state - this will trigger the CSS animation and disable the button
  syncBtn.classList.add("syncing");
  syncBtn.disabled = true;

  chrome.runtime.sendMessage({ action: "syncTabs" }, (response) => {
    // Refresh visible tabs after background sync completes
    loadOpenTabs();

    // Remove syncing state after a minimum duration to ensure user sees the animation
    setTimeout(() => {
      if (syncBtn) {
        syncBtn.classList.remove("syncing");
        syncBtn.disabled = false;
      }
    }, 1000);
  });
}

// Helper function to get default icon path
function getDefaultIconPath() {
  return chrome.runtime.getURL("app/assets/icons/icon16.png");
}

// Toggle tabs pane
function toggleTabsPane() {
  if (tabsPane.classList.contains("open")) {
    closeTabsPane();
  } else {
    openTabsPane();
  }
}

// Open tabs pane
function openTabsPane() {
  tabsPane.classList.add("open");
  tabsToggleIcon.style.transform = "rotate(180deg)";
}

// Close tabs pane
function closeTabsPane() {
  tabsPane.classList.remove("open");
  tabsToggleIcon.style.transform = "rotate(0deg)";
}

// Toggle collection collapse
function toggleCollectionCollapse(collectionGroup) {
  collectionGroup.classList.toggle("collapsed");
}

// Open tab from collection
async function openTabFromCollection(tab) {
  try {
    // Check if tab is already open
    const openTabs = await new Promise((resolve) => {
      chrome.tabs.query({}, (tabs) => resolve(tabs));
    });

    const openTab = openTabs.find((t) => t.url === tab.url);

    if (openTab) {
      // If tab is already open, switch to it
      chrome.tabs.update(openTab.id, { active: true });
      chrome.windows.update(openTab.windowId, { focused: true });
    } else {
      // Otherwise, open a new tab
      chrome.tabs.create({ url: tab.url });
    }
  } catch (error) {
    console.error("Error opening tab:", error);
    // Fallback to just opening the URL
    chrome.tabs.create({ url: tab.url });
  }
}

// Remove tab from collection
async function removeTabFromCollection(tabId, collectionId) {
  try {
    await dataService.removeTabFromCollection(tabId, collectionId);
    // Update the tab count in the collection header
    const collection = await dataService.getCollection(collectionId);
    const collectionGroup = document.querySelector(
      `.collection-group[data-collection-id="${collectionId}"]`
    );
    if (collectionGroup) {
      const countElement = collectionGroup.querySelector(".collection-count");
      if (countElement) {
        const tabCount = collection.tabs ? collection.tabs.length : 0;
        countElement.textContent = `${tabCount} tab${
          tabCount !== 1 ? "s" : ""
        }`;
      }

      // If no tabs left, show empty message
      const content = collectionGroup.querySelector(".collection-content");
      if (content && (!collection.tabs || collection.tabs.length === 0)) {
        content.innerHTML = "";
        const emptyMessage = document.createElement("div");
        emptyMessage.className = "empty-message";
        emptyMessage.textContent = "No tabs in this collection";
        content.appendChild(emptyMessage);
      }
    }
  } catch (error) {
    console.error("Error removing tab from collection:", error);
  }
}

// Add export/import functions
async function exportData() {
  try {
    const data = await dataService.exportData();
    const dataStr = JSON.stringify(data, null, 2);
    const dataUri =
      "data:application/json;charset=utf-8," + encodeURIComponent(dataStr);

    const exportFileDefaultName = `tab-export-${new Date()
      .toISOString()
      .slice(0, 10)}.json`;

    const linkElement = document.createElement("a");
    linkElement.setAttribute("href", dataUri);
    linkElement.setAttribute("download", exportFileDefaultName);
    linkElement.click();
  } catch (error) {
    console.error("Error exporting data:", error);
    alert("Error exporting data. Please try again.");
  }
}

async function importData(jsonData) {
  try {
    const data = JSON.parse(jsonData);

    // Use the importData method which handles both formats and merges data
    const result = await dataService.importData(data);

    // Reload everything
    await loadSpaces();
    await loadCollections();

    // Show appropriate success message
    if (result.message) {
      showNotification(result.message);
    } else if (result.spaces !== undefined) {
      showNotification(
        `Import successful! Added ${result.spaces} spaces, ${result.collections} collections, and ${result.tabs} tabs.`
      );
    } else {
      showNotification("Data imported successfully!");
    }
  } catch (error) {
    console.error("Error importing data:", error);
    alert(
      `Error importing data: ${error.message}. Please check the file format and try again.`
    );
  }
}

// Show notification
function showNotification(message, type = "success") {
  // Create notification element
  const notification = document.createElement("div");
  notification.className = `notification ${type}`;
  notification.textContent = message;

  // Add close button
  const closeBtn = document.createElement("button");
  closeBtn.className = "notification-close";
  closeBtn.innerHTML = "&times;";
  closeBtn.addEventListener("click", () => {
    notification.remove();
  });

  notification.appendChild(closeBtn);

  // Add to document
  document.body.appendChild(notification);

  // Auto-remove after 3 seconds
  setTimeout(() => {
    notification.classList.add("fade-out");
    setTimeout(() => {
      notification.remove();
    }, 300);
  }, 3000);
}

// Workspace rename functions
function showRenameWorkspaceModal(space) {
  currentWorkspaceForAction = space;
  renameWorkspaceNameInput.value = space.name;
  renameWorkspaceColorInput.value = space.color || "#4f5bd5";
  renameWorkspaceIconInput.value = space.icon || "briefcase";
  initializeIconPicker(renameWorkspaceIconGrid, renameWorkspaceIconInput, space.icon || "briefcase");
  renameWorkspaceModal.classList.add("show");
}

function hideRenameWorkspaceModal() {
  renameWorkspaceModal.classList.remove("show");
  currentWorkspaceForAction = null;
}

async function renameWorkspace() {
  const name = renameWorkspaceNameInput.value.trim();
  const color = renameWorkspaceColorInput.value;
  const icon = renameWorkspaceIconInput.value || "briefcase";

  if (!name) {
    alert("Please enter a workspace name");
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
    showNotification("Workspace renamed successfully");
  } catch (error) {
    console.error("Error renaming workspace:", error);
    alert("Error renaming workspace. Please try again.");
  }
}

// Workspace delete functions
async function showDeleteWorkspaceModal(space) {
  currentWorkspaceForAction = space;

  // Get collections in this workspace
  const collections = await dataService.getCollectionsBySpace(space.id);

  // Update info box
  if (collections.length > 0) {
    const totalTabs = collections.reduce(
      (sum, col) => sum + (col.tabs ? col.tabs.length : 0),
      0
    );
    workspaceCollectionsInfo.innerHTML = `
      <strong>This workspace contains:</strong><br>
      ${collections.length} collection${
      collections.length !== 1 ? "s" : ""
    } with ${totalTabs} tab${totalTabs !== 1 ? "s" : ""}
    `;
  } else {
    workspaceCollectionsInfo.innerHTML =
      "<strong>This workspace is empty.</strong>";
  }

  // Populate migration dropdown
  const spaces = await dataService.getSpaces();
  migrateToWorkspaceSelect.innerHTML =
    '<option value="">Delete all collections</option>';

  spaces.forEach((s) => {
    if (s.id !== space.id) {
      const option = document.createElement("option");
      option.value = s.id;
      option.textContent = s.name;
      migrateToWorkspaceSelect.appendChild(option);
    }
  });

  deleteWorkspaceModal.classList.add("show");
}

function hideDeleteWorkspaceModal() {
  deleteWorkspaceModal.classList.remove("show");
  currentWorkspaceForAction = null;
}

async function deleteWorkspace() {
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
        activeWorkspace = spaces[0].id;
      }
    }

    await loadSpaces();
    await loadCollections();
    hideDeleteWorkspaceModal();

    if (targetSpaceId) {
      showNotification(
        "Workspace deleted and collections migrated successfully"
      );
    } else {
      showNotification("Workspace and all collections deleted successfully");
    }
  } catch (error) {
    console.error("Error deleting workspace:", error);
    alert("Error deleting workspace. Please try again.");
  }
}

// Collection rename functions
function showRenameCollectionModal(collection) {
  currentCollectionForAction = collection;
  renameCollectionNameInput.value = collection.name;
  renameCollectionModal.classList.add("show");
}

function hideRenameCollectionModal() {
  renameCollectionModal.classList.remove("show");
  currentCollectionForAction = null;
}

async function renameCollection() {
  const name = renameCollectionNameInput.value.trim();

  if (!name) {
    alert("Please enter a collection name");
    return;
  }

  try {
    await dataService.updateCollection(currentCollectionForAction.id, { name });
    await loadCollections();
    hideRenameCollectionModal();
    showNotification("Collection renamed successfully");
  } catch (error) {
    console.error("Error renaming collection:", error);
    alert("Error renaming collection. Please try again.");
  }
}

// Collection delete functions
async function showDeleteCollectionModal(collection) {
  currentCollectionForAction = collection;

  // Update info box
  const tabCount = collection.tabs ? collection.tabs.length : 0;
  collectionTabsInfo.innerHTML = `
    <strong>This collection contains ${tabCount} tab${
    tabCount !== 1 ? "s" : ""
  }.</strong><br>
    All tabs will be permanently deleted.
  `;

  deleteCollectionModal.classList.add("show");
}

function hideDeleteCollectionModal() {
  deleteCollectionModal.classList.remove("show");
  currentCollectionForAction = null;
}

async function deleteCollection() {
  try {
    await dataService.deleteCollection(currentCollectionForAction.id);
    await loadCollections();
    hideDeleteCollectionModal();
    showNotification("Collection deleted successfully");
  } catch (error) {
    console.error("Error deleting collection:", error);
    alert("Error deleting collection. Please try again.");
  }
}

// Deduplication function
async function deduplicateTabs(collectionId) {
  try {
    const collection = await dataService.getCollection(collectionId);
    if (!collection || !collection.tabs || collection.tabs.length === 0) {
      showNotification("No tabs to deduplicate", "warning");
      return;
    }

    // Find duplicates based on URL
    const uniqueTabs = [];
    const seenUrls = new Set();
    let duplicateCount = 0;

    collection.tabs.forEach((tab) => {
      if (!seenUrls.has(tab.url)) {
        seenUrls.add(tab.url);
        uniqueTabs.push(tab);
      } else {
        duplicateCount++;
      }
    });

    if (duplicateCount === 0) {
      showNotification("No duplicate tabs found", "warning");
      return;
    }

    // Confirm before removing
    if (
      confirm(
        `Found ${duplicateCount} duplicate tab${
          duplicateCount !== 1 ? "s" : ""
        }. Remove them?`
      )
    ) {
      await dataService.updateCollection(collectionId, { tabs: uniqueTabs });
      await loadCollections();
      showNotification(
        `Removed ${duplicateCount} duplicate tab${
          duplicateCount !== 1 ? "s" : ""
        }`
      );
    }
  } catch (error) {
    console.error("Error deduplicating tabs:", error);
    alert("Error removing duplicates. Please try again.");
  }
}

// Bulk selection functions
function toggleTabSelection(tabId, tabElement) {
  if (bulkSelectedTabs.has(tabId)) {
    bulkSelectedTabs.delete(tabId);
    tabElement.classList.remove("selected");
  } else {
    bulkSelectedTabs.add(tabId);
    tabElement.classList.add("selected");
  }

  updateBulkOperationsBar();
}

function updateBulkOperationsBar() {
  const count = bulkSelectedTabs.size;

  if (count > 0) {
    bulkSelectedCount.textContent = `${count} tab${
      count !== 1 ? "s" : ""
    } selected`;
    bulkOperationsBar.style.display = "flex";
  } else {
    bulkOperationsBar.style.display = "none";
  }
}

function deselectAllTabs() {
  bulkSelectedTabs.clear();
  document
    .querySelectorAll(".collection-tab-card.selected, .tab-card.selected")
    .forEach((el) => {
      el.classList.remove("selected");
      const checkbox = el.querySelector(".tab-checkbox");
      if (checkbox) checkbox.checked = false;
    });
  updateBulkOperationsBar();
}

async function saveBulkSelectedTabs() {
  if (bulkSelectedTabs.size === 0) {
    return;
  }

  // Collect all selected tabs
  const tabs = [];
  for (const tabId of bulkSelectedTabs) {
    // Find the tab in collections
    const collections = await dataService.getCollections();
    for (const collection of collections) {
      if (collection.tabs) {
        const tab = collection.tabs.find((t) => t.id === tabId);
        if (tab) {
          tabs.push(tab);
          break;
        }
      }
    }
  }

  if (tabs.length > 0) {
    showSaveModal(tabs);
    deselectAllTabs();
  }
}

async function deleteBulkSelectedTabs() {
  if (bulkSelectedTabs.size === 0) {
    return;
  }

  if (
    !confirm(
      `Delete ${bulkSelectedTabs.size} selected tab${
        bulkSelectedTabs.size !== 1 ? "s" : ""
      }?`
    )
  ) {
    return;
  }

  try {
    // Group tabs by collection
    const collections = await dataService.getCollections();
    const tabsByCollection = new Map();

    for (const tabId of bulkSelectedTabs) {
      for (const collection of collections) {
        if (collection.tabs) {
          const tab = collection.tabs.find((t) => t.id === tabId);
          if (tab) {
            if (!tabsByCollection.has(collection.id)) {
              tabsByCollection.set(collection.id, []);
            }
            tabsByCollection.get(collection.id).push(tabId);
            break;
          }
        }
      }
    }

    // Remove tabs from each collection
    for (const [collectionId, tabIds] of tabsByCollection) {
      for (const tabId of tabIds) {
        await dataService.removeTabFromCollection(tabId, collectionId);
      }
    }

    deselectAllTabs();
    await loadCollections();
    showNotification(
      `Deleted ${bulkSelectedTabs.size} tab${
        bulkSelectedTabs.size !== 1 ? "s" : ""
      }`
    );
  } catch (error) {
    console.error("Error deleting bulk tabs:", error);
    alert("Error deleting tabs. Please try again.");
  }
}

function showSmartGroupModal() {
  chrome.tabs.query({}, async (tabs) => {
    // Filter out the current tab (new tab page)
    const validTabs = tabs.filter((tab) => !tab.url.includes("chrome://newtab"));
    
    suggestedGroups = smartGroupingService.suggestGroups(validTabs);
    
    if (suggestedGroups.length === 0) {
      showNotification("No smart groups found. Try opening more tabs from the same site!", "warning");
      return;
    }

    // Populate workspace selector
    const spaceSelect = document.getElementById("smart-group-space");
    if (spaceSelect) {
      spaceSelect.innerHTML = "";
      const spaces = await dataService.getSpaces();
      spaces.forEach(space => {
        const option = document.createElement("option");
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
    smartGroupModal.classList.add("show");
  });
}

function hideSmartGroupModal() {
  smartGroupModal.classList.remove("show");
  suggestedGroups = [];
}

function renderSmartGroups() {
  smartGroupList.innerHTML = "";
  
  suggestedGroups.forEach((group, index) => {
    const groupEl = document.createElement("div");
    groupEl.className = "smart-group-item";
    
    const header = document.createElement("div");
    header.className = "smart-group-header";
    
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.id = `smart-group-${index}`;
    checkbox.checked = true; // Default to selected
    checkbox.dataset.groupIndex = index;
    checkbox.style.width = "5%"; // Explicitly set width to 5%
    
    const label = document.createElement("label");
    label.htmlFor = `smart-group-${index}`;
    label.className = "smart-group-label";
    
    const typeLabel = group.type === 'domain' ? 'Site' : 'Topic';
    label.innerHTML = `
      <div class="smart-group-info">
        <strong>${group.name}</strong>
        <span class="smart-group-meta">${group.tabs.length} tabs • ${typeLabel}</span>
      </div>
    `;
    
    // Expand/Collapse toggle
    const toggleBtn = document.createElement("button");
    toggleBtn.className = "smart-group-toggle";
    toggleBtn.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <polyline points="6 9 12 15 18 9"></polyline>
      </svg>
    `;
    toggleBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      e.preventDefault(); // Prevent checkbox toggle
      groupEl.classList.toggle("expanded");
    });
    
    header.appendChild(checkbox);
    // Put label (info) in the middle
    header.appendChild(label);
    // Toggle button on the far right
    header.appendChild(toggleBtn);
    
    // Detailed list of tabs (collapsible)
    const details = document.createElement("div");
    details.className = "smart-group-details";
    
    group.tabs.forEach(tab => {
      const tabItem = document.createElement("div");
      tabItem.className = "smart-group-tab";
      
      const img = document.createElement("img");
      img.className = "smart-group-tab-icon";
      // Use fallback logic for favicon
      if (tab.favIconUrl && navigator.onLine) {
        img.src = tab.favIconUrl;
        img.onerror = () => { img.src = getDefaultIconPath(); };
      } else {
        img.src = getDefaultIconPath();
      }
      
      const tabTitle = document.createElement("span");
      tabTitle.className = "smart-group-tab-title";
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

async function saveSmartGroups() {
  const checkboxes = smartGroupList.querySelectorAll("input[type='checkbox']:checked");
  const selectedIndices = Array.from(checkboxes).map(cb => parseInt(cb.dataset.groupIndex));
  
  if (selectedIndices.length === 0) {
    alert("Please select at least one group to save");
    return;
  }
  
  try {
    // Get selected workspace
    const spaceSelect = document.getElementById("smart-group-space");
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
        favicon: tab.favIconUrl || getDefaultIconPath()
      }));
      
      await dataService.createCollection(group.name, spaceId, tabsToSave);
      savedCount++;
      
      // Collect tabs to close
      group.tabs.forEach(tab => tabsToClose.push(tab.id));
    }
    
    // Ask if user wants to close the grouped tabs
    if (confirm(`Saved ${savedCount} groups. Do you want to close these ${tabsToClose.length} tabs now?`)) {
      chrome.tabs.remove(tabsToClose);
    }
    
    await loadCollections();
    hideSmartGroupModal();
    showNotification(`Created ${savedCount} smart collections successfully`);
    
  } catch (error) {
    console.error("Error saving smart groups:", error);
    alert("Error saving smart groups. Please try again.");
  }
}

// Collection Note Functions
const collectionNoteModal = document.getElementById("collection-note-modal");
const collectionNoteInput = document.getElementById("collection-note-input");
const cancelCollectionNoteBtn = document.getElementById("cancel-collection-note");
const saveCollectionNoteBtn = document.getElementById("save-collection-note");
let currentCollectionForNote = null;

if (collectionNoteModal) {
  cancelCollectionNoteBtn.addEventListener("click", hideCollectionNoteModal);
  saveCollectionNoteBtn.addEventListener("click", saveCollectionNote);
}

function showCollectionNoteModal(collection) {
  currentCollectionForNote = collection;
  collectionNoteInput.value = collection.note || "";
  collectionNoteModal.classList.add("show");
  // Auto-focus
  setTimeout(() => collectionNoteInput.focus(), 100);
}

function hideCollectionNoteModal() {
  collectionNoteModal.classList.remove("show");
  currentCollectionForNote = null;
}

async function saveCollectionNote() {
  if (!currentCollectionForNote) return;
  
  const note = collectionNoteInput.value.trim();
  
  try {
    await dataService.updateCollection(currentCollectionForNote.id, { note });
    await loadCollections();
    hideCollectionNoteModal();
    showNotification("Note saved successfully");
  } catch (error) {
    console.error("Error saving note:", error);
    showNotification("Error saving note", "error");
  }
}
