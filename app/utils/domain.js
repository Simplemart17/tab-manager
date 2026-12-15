// Second-level names that are registries of their own in many countries
// ("bbc.co.uk" belongs to "bbc", not to "co"). Not the full public suffix
// list: a miss only makes two sites of one country look related.
const SHARED_SECOND_LEVEL = new Set(['co', 'com', 'net', 'org', 'gov', 'ac', 'edu', 'or', 'ne', 'go']);

// Hosts where every subdomain belongs to somebody else.
const SHARED_HOSTS = new Set([
  'github.io', 'gitlab.io', 'pages.dev', 'workers.dev', 'vercel.app', 'netlify.app',
  'web.app', 'firebaseapp.com', 'herokuapp.com', 'blogspot.com', 'substack.com',
]);

const isIpAddress = (host) => /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':');

/**
 * The part of a host name that identifies who runs the site:
 * "docs.google.com" -> "google.com", "www.bbc.co.uk" -> "bbc.co.uk".
 */
export function siteOf(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host || isIpAddress(host)) return host;
  const labels = host.split('.');
  if (labels.length <= 2) return host;
  const lastTwo = labels.slice(-2).join('.');
  const country = labels[labels.length - 1].length === 2;
  const takeThree = SHARED_HOSTS.has(lastTwo) || (country && SHARED_SECOND_LEVEL.has(labels[labels.length - 2]));
  return takeThree ? labels.slice(-3).join('.') : lastTwo;
}

/** True for hosts only reachable from a private network. */
export function isPrivateHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!host.includes('.')) return true; // localhost, intranet names, IPv6
  if (/\.(local|localhost|internal|intranet|lan|home|corp|test)$/.test(host)) return true;
  return /^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) && isIpAddress(host);
}

/** Only web pages are saved and opened (not chrome://, file:, data: ...). */
export function isWebUrl(url) {
  try {
    const { protocol } = new URL(url);
    return protocol === 'http:' || protocol === 'https:';
  } catch (_) {
    return false;
  }
}
