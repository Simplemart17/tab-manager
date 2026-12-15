// Pure helpers for reconciling a collection's tabs between this device and
// the cloud. No Chrome, IndexedDB or Supabase access here, so the rules that
// decide whether a tab survives a sync can be unit-tested (see test/).
//
// Vocabulary:
//   local  - the tabs stored on this device
//   remote - the tabs currently stored in Supabase
//   base   - the ids of the tabs this device last knew to be in Supabase
//
// With those three, a difference between local and remote can be attributed
// to the side that made it instead of guessing from timestamps.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value);
}

export function tabIds(tabs) {
  return (tabs || []).map((t) => t.id);
}

/** True when both lists hold the same tab ids in the same order. */
export function sameTabOrder(a, b) {
  const x = a || [];
  const y = b || [];
  if (x.length !== y.length) return false;
  for (let i = 0; i < x.length; i++) {
    if (x[i].id !== y[i].id) return false;
  }
  return true;
}

/** True when both lists would render identically. */
export function sameTabContent(a, b) {
  const x = a || [];
  const y = b || [];
  if (!sameTabOrder(x, y)) return false;
  for (let i = 0; i < x.length; i++) {
    if (x[i].url !== y[i].url) return false;
    if ((x[i].title || '') !== (y[i].title || '')) return false;
    if ((x[i].favicon || '') !== (y[i].favicon || '')) return false;
  }
  return true;
}

/**
 * Three-way merge for a collection that has unsynced local edits.
 *
 * - a tab the cloud removed since `base` (in base, gone from remote) is dropped
 * - a tab the cloud gained since `base` (not in base, not local) is appended
 * - everything else stays exactly as it is locally, in local order
 *
 * A tab that is local-only is never dropped: it is either new here or was
 * never uploaded, and in both cases this device holds the only copy.
 */
export function mergeTabs(localTabs, remoteTabs, baseIds) {
  const local = localTabs || [];
  const remote = remoteTabs || [];
  const base = new Set(baseIds || []);
  const remoteIds = new Set(remote.map((t) => t.id));
  const localIds = new Set(local.map((t) => t.id));

  const merged = local.filter((t) => !(base.has(t.id) && !remoteIds.has(t.id)));
  for (const t of remote) {
    if (!base.has(t.id) && !localIds.has(t.id)) merged.push(t);
  }
  return merged;
}

/**
 * First reconciliation for a collection saved by an older version of the
 * extension. Those versions regenerated tab ids on every pull, so local and
 * remote ids do not line up and `base` is unknown. Tabs are paired by URL
 * instead (one-to-one, so real duplicates stay duplicated) and the result is
 * the union: nothing held by either side is dropped.
 *
 * Paired tabs take the remote id so the two sides agree from here on.
 */
export function reconcileLegacyTabs(localTabs, remoteTabs) {
  const local = localTabs || [];
  const remote = remoteTabs || [];

  const byUrl = new Map();
  for (const r of remote) {
    const queue = byUrl.get(r.url);
    if (queue) queue.push(r);
    else byUrl.set(r.url, [r]);
  }

  const paired = new Set();
  const merged = local.map((l) => {
    const queue = byUrl.get(l.url);
    const match = queue && queue.shift();
    if (!match) return l;
    paired.add(match.id);
    return {
      ...l,
      id: match.id,
      title: l.title || match.title,
      favicon: l.favicon || match.favicon,
    };
  });

  for (const r of remote) {
    if (!paired.has(r.id)) merged.push(r);
  }
  return merged;
}

/**
 * Supabase keys tabs by UUID, and one upsert cannot touch the same row
 * twice. Give every tab a UUID that is unique within the list, keeping ids
 * that are already fine. `taken` lets the caller also exclude ids used by
 * other collections.
 */
export function normalizeTabIds(tabs, makeId, taken = new Set()) {
  const seen = new Set();
  let changed = false;
  const out = (tabs || []).map((t) => {
    if (isUuid(t.id) && !seen.has(t.id) && !taken.has(t.id)) {
      seen.add(t.id);
      return t;
    }
    changed = true;
    let id = makeId();
    while (seen.has(id) || taken.has(id)) id = makeId();
    seen.add(id);
    return { ...t, id };
  });
  return { tabs: out, changed };
}
