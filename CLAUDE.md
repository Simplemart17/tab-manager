# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
# Install dependencies
npm install

# Build all bundles (required before loading the extension)
npm run build

# Build individual bundles
npm run build:bg       # background service worker → dist/background.js
npm run build:newtab   # new tab page JS → dist/newtab.js
npm run build:popup    # popup JS → dist/popup.js

# Raise the version in manifest.json, package.json and package-lock.json
npm run bump -- patch  # or minor, major, or a number such as 1.2.3

# Package for Chrome Web Store upload (always builds first)
npm run package        # builds, then outputs release/simple-tab-plus-v{version}.zip

# Lint (config in .eslintrc.json)
npm run lint
npx prettier --write app/

# Tests (node:test, no extra dependencies)
npm test
```

`npm test` runs the tests in `test/`: unit tests for the merge rules, scenario tests that drive the real sync engine against an in-memory Supabase/IndexedDB (`test/helpers/fakes.mjs`), the quick-save rules (`test/quick-save.test.mjs`), sign-in and sign-out in the worker (`test/background.test.mjs`), and search, grouping and address rules (`test/rules.test.mjs`). Add a scenario there for any change to sync behaviour.

**Loading in Chrome for development:**
1. Run `npm run build` to populate `dist/`
2. Open `chrome://extensions/`, enable Developer Mode
3. Click "Load unpacked" and select the repo root

After any JS change, re-run the relevant build command and reload the extension in Chrome.

## Architecture

This is a **Chrome Extension (Manifest V3)** named "SimpleTab Plus" with cloud sync via Supabase.

### Entry points and bundling

esbuild bundles three separate entry points into `dist/` — all HTML pages load from the bundled files:

| Source | Bundle | Loaded by |
|---|---|---|
| `app/background.js` | `dist/background.js` | manifest `service_worker` |
| `app/newtab/index.js` | `dist/newtab.js` | `app/pages/newtab.html` |
| `app/utils/popup.js` | `dist/popup.js` | `app/pages/popup.html` |

`app/pages/auth.html` is loaded directly (no bundle needed), as is `app/utils/theme-boot.js`, which sets the theme before the first paint.

### Service layer (`app/services/`)

| File | Responsibility |
|---|---|
| `db.js` | IndexedDB CRUD — `spaces`, `collections`, `settings` object stores; `mutate()` does an atomic read-modify-write in one transaction; `replace()` stores a record under a new id in one transaction |
| `data.js` | `DataService` singleton — wraps `db.js`, generates UUIDs, marks changed records `syncDirty`, and asks the background worker to sync (debounced `immediateDualSync()`). Never talks to Supabase |
| `sync-service.js` | Supabase sync engine — `requestSync()` is the only entry point (single-flight; pull, then push); `startRealtime`/`stopRealtime` listen for other devices' changes |
| `sync-merge.js` | Pure tab-merge rules used by the engine (three-way merge, legacy reconciliation by URL) |
| `pending-deletes.js` | Tombstones for collections/workspaces deleted locally, kept until the cloud delete succeeds |
| `retry-gate.js` | Small back-off helper used for live-triggered syncs |
| `auth-service.js` | Supabase auth — sign-up, sign-in, sign-out, password reset with an emailed code, `validateSession` (`signed-in`, `signed-out` or `unknown`) |
| `supabaseClient.js` | Supabase singleton client; uses `chrome.storage.local` for session persistence |
| `quick-save.js` | Rules for saving a page from the keyboard shortcut or the right-click menu ("Quick saves" collection, duplicates, which collections the menu lists); takes the data service as an argument. "Quick saves" gets an id derived from the user id (`quickSavesId`), so two devices that create it before syncing create the same collection |
| `smart-grouping.js` | Groups open Chrome tabs into suggested collections by domain/keyword |
| `dragdrop.js` | Drag-and-drop tab/collection reordering |
| `search.js` | Search across saved tabs, with filters (`findTabs` is the pure part). The Filters button is hidden on purpose in `newtab.css` (`.filter-toggle-btn`) |

Shared helpers in `app/utils/`: `domain.js` (which site a host belongs to, private hosts, what counts as a web page), `ordering.js` (order of workspaces and collections, workspace name rules), `theme.js`, `open-tabs.js`. Use them in both the new tab page and the popup, so the two keep following the same rules.

### Data flow

**Local storage has two layers:**
- **IndexedDB** (`db.js`): `spaces`, `collections`, `settings` — primary local store
- **`chrome.storage.local`**: `userPreferences`, Supabase session tokens

**After every mutation** (`createSpace`, `updateCollection`, `deleteCollection`, etc.), the record is marked `syncDirty` and `DataService.immediateDualSync()` sends `{ action: 'immediateSyncTabs' }` to the background worker, which calls `requestSync()`. Only the background worker talks to Supabase for data.

**Sync also runs** on login, browser startup, new-tab page open, and a 5-minute alarm.

**Live updates**: while a new tab page is visible it holds a port named `live-updates` to the worker (`app/newtab/live-updates.js`). As long as one such port is open, the worker subscribes to Supabase realtime (`startRealtime`, one channel per table, `INSERT`/`UPDATE` of the user's own rows) and runs a normal sync shortly after a change arrives. With no page open the subscription is closed so the worker can sleep. The tables must be in the `supabase_realtime` publication (`supabase/migrations/20261215130000_realtime_publication.sql`); without it nothing arrives live and the regular sync carries on. A live-triggered sync that fails pauses further ones (`retry-gate.js`), because its own partial writes come back as change events. Removals can arrive one sync late: `DELETE` events are not subscribed, since the server sends those to every user.

**Sync rules** (see the header comment in `sync-service.js`; these exist because breaking them lost users' tabs):
- One sync at a time; requests made during a sync collapse into one rerun.
- Pull first, then push only records marked `syncDirty`.
- Every Supabase read is paged (the server returns at most 1,000 rows per request) and error-checked. A failed or partial read never changes local data.
- Uploads upsert rows, then delete only tabs this device knows it removed (`syncBase` − current ids). A collection's cloud tabs are never emptied first.
- Nothing is deleted locally just because it is missing from the cloud. Local deletions are queued as tombstones (`pending-deletes.js`); the deleting device writes a marker row to `deleted_items`, then removes the cloud rows. Other devices remove their copy only when they see that marker, and only if the copy has no unsynced changes (those win: the collection is uploaded again and the marker cleared).
- `deleted_items` is optional. Its migration is `supabase/migrations/20261215120000_deleted_items.sql`; without it the read fails with "no such table", the engine carries on, and a delete stays on the device that made it. Any other failure of that read aborts the sync: going on would undo deletes or, worse, a restore.
- `cancelSync()` is called before sign-out. Without a session Supabase answers reads with "no rows" and deletes with "nothing removed", neither as an error, so the engine re-checks the session (`ctx.confirmSession()`) before it merges what it read or records a delete as done.
- Tab ids are stable across devices; `syncBase` on a collection is the list of tab ids last known to be in the cloud and drives the three-way merge.

**Supabase tables**: `profiles`, `workspaces`, `collections`, `tabs`, `user_settings`, `deleted_items` (optional, see sync rules). Row level security is what separates users, since the anon key is public; `supabase/migrations/20261215110000_row_level_security.sql` sets it up and lists the policies. `tab_history` is left over from versions up to 1.0.7, which uploaded visited pages; nothing writes to it now. Do not bring that back: Chrome Web Store policy forbids collecting browsing activity without a visible feature that needs it, and `docs/privacy.html` promises it is not collected

### Message passing

Pages read and write IndexedDB through `DataService` and use `chrome.tabs` and `chrome.windows` themselves. Everything that touches Supabase goes through `chrome.runtime.sendMessage` to `background.js`, which handles:
- `syncTabs` (asked for by the user; reports the result), `immediateSyncTabs`, `updatePreferences`
- `authRegister`, `authLogin`, `authGoogle`, `authLogout`, `authGetSession`
- `authRequestReset`, `authResetPassword`, `authSetPassword` (password reset)

Replies never contain session tokens, only the user. The worker sends `refreshDataFromServer` to open pages after a sync brought something in, and with `signedOut: true` after a logout.

Only web pages (`isWebUrl`) are saved to or opened from a collection, everywhere. Google is never asked for the icon of a private host (`isPrivateHost`).

The worker also owns the right-click menu ("Add to Collection" with a submenu of collections, rebuilt after every sync and on sign-in/out) and the `chrome.commands` handler. Both save through `quick-save.js` and report on the toolbar badge (`✓` saved, `=` already there, `!` cannot be saved).

### Authentication enforcement

All three pages (newtab, popup, auth) check for a valid Supabase session on load and redirect unauthenticated users to `app/pages/auth.html#signin`. The app is strictly auth-gated — no anonymous mode. A check that could not be made (`unknown`: offline, server trouble) is not a sign-out: the page then keeps working for the last known user (`cachedUser`) and shows "Offline". Only `signed-out` redirects.

**Logging out** (`logOut` in `background.js`) ends the session on this device only. It syncs, and clears the local collections only when `isLocalDataBackedUp()` found every tab in the cloud; otherwise they stay until the same user signs in again. If the server cannot be reached, the stored session is removed directly (`forgetStoredSession`), because the Supabase client would keep it. `savedOrder` keeps the hand-made order of collections for the next sign-in.

### Dialogs

Pages never call `alert()` or `confirm()`. Every action that deletes saved data (a tab, several tabs, a collection, a workspace, duplicates) asks first, through `confirmDialog()` in `app/components/dialogs.js` or the page's own delete modal. Form problems are shown under the field with `showFieldError()`. Confirm buttons are wired with `wireConfirm()`, which makes Enter work and prevents double submits. Messages go through `app/components/notifications.js`, where they stack so that Undo stays reachable.

Collection cards are drawn from a copy that may be stale, and in search results it holds only the matching tabs. An action that counts, edits or restores a collection's contents must read the stored record by id first.

### Local-only fields

`position` on a collection record is the order the user dragged it into on this device (`DataService.setCollectionOrder`). It is not uploaded and writing it must not mark the record `syncDirty`.

`neverUploaded` marks a collection created on this device that the sync engine has not yet tried to upload or found in the cloud. Deleting such a collection queues no cloud delete (there is nothing to delete, and the id may by then belong to a collection another device created, as with "Quick saves"). The engine removes the mark; nothing else should, except `restoreCollection`.

`uploadUnconfirmed` takes its place while the first upload is under way, and stays if no answer came back: the cloud may or may not have the collection. Deleting such a collection queues a delete that names the tabs this device had; if the cloud holds others, another device made that collection and the delete is dropped.

`addedAt` on a tab is when it was saved. It is not uploaded; the date filter falls back to the collection's `createdAt`.

How the new tab page was left (open workspace, sort order, collapsed collections) is kept in `chrome.storage.local` by `app/newtab/view-state.js`.

### Google sign-in

The auth page shows "Continue with Google" only when `manifest.json` has the `identity` permission and an `oauth2.client_id`. The client must be of type Web application with `https://<extension id>.chromiumapp.org` as a redirect URI (Google refused the Chrome Extension type), and `key` in the manifest keeps the ID the same as in the store. The button follows Google's branding rules (logo, colours, text), so restyle it only within those. `docs/` is the public website Google and the Web Store require (home, privacy, terms); `store_assets/google-verification.md` lists the console steps. The page gets an ID token with `chrome.identity.launchWebAuthFlow` and the worker finishes with `signInWithIdToken` (`authGoogle`).

### Configuration

Supabase URL and anon key are hardcoded in `app/config/supabase-config.js`. The anon key is a public client key (safe to commit per Supabase's design).

### Keyboard shortcuts (from manifest)

- `Cmd/Ctrl+Shift+S` — Save current tab to the "Quick saves" collection
- `Cmd/Ctrl+Shift+M` — Open Tab Manager
