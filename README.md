# SimpleTab Plus

A Chrome extension that saves your browser tabs into collections, groups the collections into workspaces, and keeps them in sync between your computers.

It replaces Chrome's new tab page with a dashboard of your saved tabs and adds a small popup to the toolbar.

## Features

- **Collections**: save any set of open tabs under a name, reopen them all at once, add a note
- **Workspaces**: group collections (for example Work, Personal) with a colour and an icon
- **Cloud sync**: sign in and your collections follow you to every Chrome profile you use; while the new tab page is open, changes from your other computers show up within a couple of seconds
- **Search**: find a saved tab by title or address
- **Drag and drop**: move tabs between collections, reorder tabs and collections, move a collection to another workspace
- **Select several tabs**: use "Select" on the new tab page to add many tabs to a collection or delete them in one go
- **Save without opening the extension**: right-click a page or a link and choose "Add to Collection", or press the save shortcut
- **Smart grouping**: suggests collections from your open tabs by site and topic
- **Duplicate clean-up**, **export and import** (JSON backup), **light and dark themes**

### Keyboard shortcuts

| Shortcut | What it does |
|---|---|
| `Ctrl+Shift+S` (`Cmd+Shift+S` on Mac) | Saves the current tab to the "Quick saves" collection |
| `Ctrl+Shift+M` (`Cmd+Shift+M` on Mac) | Opens the tab manager |

The toolbar icon shows a check mark when a page was saved, `=` when it was already there, and `!` when the page cannot be saved (only web pages can).

Chrome keeps some key combinations for itself, and another extension may already use these. You can see and change the shortcuts at `chrome://extensions/shortcuts`.

## Install for development

You need Node.js 22.3 or newer (the tests use the built-in test runner and its module mocks).

```bash
git clone https://github.com/Simplemart17/tab-manager.git
cd tab-manager
npm install
npm run build
```

Then load it in Chrome:

1. Open `chrome://extensions/` and turn on "Developer mode"
2. Click "Load unpacked" and choose the repository folder
3. Open a new tab and create an account or sign in

After changing any JavaScript, run `npm run build` again and press the reload button for the extension on `chrome://extensions/`.

## Commands

| Command | What it does |
|---|---|
| `npm run build` | Bundles the background worker, the new tab page and the popup into `dist/` |
| `npm test` | Runs the tests in `test/` |
| `npm run lint` | Checks `app/` and `test/` with ESLint |
| `npm run bump -- patch` | Raises the version everywhere it is written (`patch`, `minor`, `major` or a number such as `1.2.3`) |
| `npm run package` | Builds everything and makes a zip for the Chrome Web Store in `release/` |

## How it is built

- Chrome extension, Manifest V3, plain JavaScript and CSS, bundled with esbuild
- Saved data lives in IndexedDB in the browser; the background worker syncs it with [Supabase](https://supabase.com) (authentication and a Postgres database)
- An account is required: the pages send signed-out users to the sign-in page
- Logging out removes the saved collections from that browser once all of them are known to be in the cloud; otherwise they stay until the same user signs in again

`CLAUDE.md` describes the code layout and the rules the sync engine follows.

### Using your own Supabase project

The project URL and public (anon) key are in `app/config/supabase-config.js`. To point the extension at another project, change them there and in the `connect-src` entry of `manifest.json`, create the tables listed in `CLAUDE.md`, and run the SQL in `supabase/migrations/` in order of file name. The first one turns on row level security, without which users could read each other's tabs.

"Forgot password?" sends a code by email, so the "Reset password" email template in Supabase must contain `{{ .Token }}`.

### "Continue with Google"

The sign-in page shows the Google button when `manifest.json` has the `identity` permission and an `oauth2.client_id`. For the button to work, the extension's ID must be the one registered with that Google client, and Google must be enabled in the Supabase project with the same client ID. [store_assets/google-verification.md](store_assets/google-verification.md) has the steps, including Google's brand verification.

`docs/` is the public website (home page, privacy policy, terms) that Google and the Chrome Web Store ask for. If you change what the extension stores or sends, update `docs/privacy.html` too.

## Limits worth knowing

- The order you drag collections into is remembered per browser; it is not synced
- Signing in with Google needs the setup described above; email and password always work
- Deleting a collection on one computer removes it from the others only after the `deleted_items` migration in `supabase/migrations/` has been applied
- Changes from other computers arrive live only after the `realtime_publication` migration has been applied; without it they arrive with the regular sync (when a new tab opens and every five minutes)
- Removing a saved tab or deleting a collection or workspace always asks first; closing an open browser tab from the extension does not

## License

MIT
