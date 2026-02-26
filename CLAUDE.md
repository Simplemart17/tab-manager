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

# Package for Chrome Web Store upload (auto-builds background if missing)
npm run package        # outputs release/simple-tab-plus-v{version}.zip

# Lint
npx eslint app/
npx prettier --write app/
```

There are no automated tests (`npm test` exits with an error).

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
| `app/utils/newtab.js` | `dist/newtab.js` | `app/pages/newtab.html` |
| `app/utils/popup.js` | `dist/popup.js` | `app/pages/popup.html` |

`app/pages/auth.html` is loaded directly (no bundle needed).

### Service layer (`app/services/`)

| File | Responsibility |
|---|---|
| `db.js` | IndexedDB CRUD — `spaces`, `collections`, `settings` object stores |
| `data.js` | `DataService` singleton — wraps `db.js`, generates UUIDs, triggers cloud sync after every mutation via `immediateDualSync()` |
| `sync-service.js` | Supabase sync — `syncAll` (push), `pullAll` (pull), `bidirectionalSync`, `startRealtime`/`stopRealtime` |
| `auth-service.js` | Supabase auth — `signUp`, `signIn`, `signOut`, `getSession`, `validateSession` |
| `supabaseClient.js` | Supabase singleton client; uses `chrome.storage.local` for session persistence |
| `migration-service.js` | One-time migration of local-only data to cloud on first login |
| `smart-grouping.js` | Groups open Chrome tabs into suggested collections by domain/keyword |
| `dragdrop.js` | Drag-and-drop tab/collection reordering |
| `search.js` | Full-text search across tabs and collections |

### Data flow

**Local storage has two layers:**
- **IndexedDB** (`db.js`): `spaces`, `collections`, `settings` — primary local store
- **`chrome.storage.local`**: `userPreferences`, `tabHistory`, Supabase session tokens

**After every mutation** (`createSpace`, `updateCollection`, `deleteCollection`, etc.), `DataService.immediateDualSync()` fires a `chrome.runtime.sendMessage({ action: 'immediateSyncTabs' })` to the background worker, which runs `bidirectionalSync()` (push then pull).

**On login/startup**: `pullAll()` always runs to fetch the user's cloud data regardless of the sync toggle setting.

**Supabase tables**: `profiles`, `workspaces`, `collections`, `tabs`, `user_settings`, `tab_history`

### Message passing

UI pages never call Chrome APIs directly. They communicate via `chrome.runtime.sendMessage` to `background.js`, which handles:
- `getCollections`, `saveCollection`, `getTabs`, `openTabs`, `closeTabs`
- `syncTabs`, `immediateSyncTabs`, `updatePreferences`
- `authRegister`, `authLogin`, `authLogout`, `authGetSession`

### Authentication enforcement

All three pages (newtab, popup, auth) check for a valid Supabase session on load and redirect unauthenticated users to `app/pages/auth.html#signin`. The app is strictly auth-gated — no anonymous/offline mode for data management.

### Configuration

Supabase URL and anon key are hardcoded in `app/config/supabase-config.js`. The anon key is a public client key (safe to commit per Supabase's design).

### Keyboard shortcuts (from manifest)

- `Cmd/Ctrl+Shift+S` — Save current tab to collection
- `Cmd/Ctrl+Shift+M` — Open Tab Manager
