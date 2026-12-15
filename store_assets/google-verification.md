# Getting Google sign-in verified and working

SimpleTab Plus asks Google only for `openid`, `email` and `profile`. Google counts these as non-sensitive, so you need **brand verification** only: no demo video, no written justification for the scopes, no security assessment. Until the brand is verified, sign-in can work, but Google's screen shows a web address in place of the app's name and logo.

## What is ready

| Google asks for | File |
|---|---|
| Home page that explains the app | `docs/index.html` |
| Privacy policy, with a section on Google user data | `docs/privacy.html` |
| Terms of service | `docs/terms.html` |
| Square logo, 120 x 120 | `docs/logo-120.png` |
| Sign-in button that follows Google's branding rules | `app/pages/auth.html` |

## 1. Put the website online

You need a domain you own. The home page, privacy policy and terms must all be on it, and open without signing in. A Chrome Web Store listing does not count as a home page. Google's pages do not say whether a free address such as `github.io` is accepted, so a domain of your own is the safe choice.

1. Choose a contact email and put it in the pages (it appears as `CONTACT_EMAIL` until you do):

   ```bash
   sed -i '' 's/CONTACT_EMAIL/you@yourdomain.com/g' docs/*.html
   ```

2. Read the privacy policy and terms. They promise to delete an account within 30 days of a request, and to ask users before using their data in a new way. Change anything you cannot keep to.
3. Upload the contents of `docs/` to your host. It is plain HTML with no build step. GitHub Pages can serve the `docs` folder directly and lets you attach your own domain.
4. In [Google Search Console](https://search.google.com/search-console), add the domain and verify it, using a Google account that is an owner or editor of the Google Cloud project.

## 2. Make the extension ID match the Google client

Google accepts a sign-in only from the extension ID registered with the client. A copy loaded from this folder currently has the ID `dinffebclocfibgmjdfdhoelalphieen`, and Google refuses it with `redirect_uri_mismatch`. Giving the folder the same ID as the store version fixes that:

1. In the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole), open SimpleTab Plus and copy its Item ID. If it is not there yet, upload a zip without publishing it.
2. On the Package tab, choose "View public key". Copy the text between the BEGIN and END lines and join it into one line.
3. Add it to `manifest.json` at the top level: `"key": "<that line>"`.
4. Reload the extension on `chrome://extensions` and check that its ID is now the Item ID. This copy starts with empty local storage, because Chrome treats a new ID as a new extension. Sync or export first.
5. In Google Cloud, open Google Auth Platform > Clients. The client used in `manifest.json` must have the type "Chrome Extension" and that Item ID. If not, create a new one and put its client ID in `manifest.json`.

## 3. Turn on Google in Supabase

1. Open Authentication > Providers > Google and enable it.
2. Add the client ID from `manifest.json` under "Client IDs". Leave "Skip nonce checks" off: the extension sends a nonce.
3. Check that email confirmation is on for email sign-ups. Otherwise someone could register another person's address before that person signs in with Google.
4. Under Authentication > URL Configuration, set the Site URL to a page on your website. The link in the confirmation email leads there; it cannot lead back into the extension.
5. Under Authentication > Email Templates, open "Reset password" and make sure the text contains `{{ .Token }}`, for example: "Your code is {{ .Token }}". The extension asks for this code under "Forgot password?". The standard template only has a link, which does not work for an extension.
6. In the SQL editor, run `supabase/migrations/20261215110000_row_level_security.sql` and read the list it prints. Every table must have row security on, and every policy must compare the owner with `auth.uid()`. This is what keeps users from reading each other's tabs.

Now test it: sign out, choose "Continue with Google", and check that your collections load. Do this before you ask Google to verify anything.

## 4. Fill in Google's Branding page

In Google Cloud, open Google Auth Platform > Branding. Replace `yourdomain.com` with your domain.

| Field | Value |
|---|---|
| App name | `SimpleTab Plus` |
| User support email | Your Google account, or a Google Group you manage |
| App logo | `docs/logo-120.png` |
| Application home page | `https://yourdomain.com/` |
| Application privacy policy link | `https://yourdomain.com/privacy.html` |
| Application terms of service link | `https://yourdomain.com/terms.html` |
| Authorised domains | `yourdomain.com` |
| Developer contact information | An email you read: Google writes here about the review |

Under Data Access, list only `openid`, `.../auth/userinfo.email` and `.../auth/userinfo.profile`. Any other scope can trigger a longer review.

## 5. Publish and verify

1. Under Audience, choose "External" and publish the app, so its status is "In production".
2. Under Branding, choose "Verify Branding". The automatic check usually takes a few minutes. If Google reviews it by hand, it usually takes 2 to 3 business days.
3. When it passes, choose "Publish branding" within 7 days.

The usual reasons for a refusal are a domain that is not verified in Search Console, a home page that does not link to the privacy policy, a privacy link that differs from the one on the Branding page, or an app name that differs from the one on the home page.

## 6. Chrome Web Store

1. `version` in `manifest.json` is 1.1.0. Raise it for every later upload.
2. Run `npm run package`, which also builds, and upload the zip. The text for the listing is in `store_assets/description.md`. If the upload complains about `key`, remove that line from the uploaded copy only.
3. Enter the privacy policy address on the Privacy tab.
4. Explain the permissions:

   | Permission | Reason |
   |---|---|
   | `tabs` | Lists the user's open tabs so they can save, open and close them |
   | `storage` | Keeps settings and the sign-in session in the browser |
   | `contextMenus` | Adds "Add to Collection" to the right-click menu |
   | `alarms` | Runs the regular sync |
   | `identity` | Opens Google's window for "Continue with Google" |

5. Under data usage, tick personally identifiable information and authentication information. Tick web history too: users save page addresses and titles, and it is safer to declare that than to have the listing questioned.

Chrome may ask existing users to accept the new `identity` permission when they update.

## 7. Delete the browsing records from older versions

Versions up to 1.0.7 uploaded every page the user opened to the `tab_history` table. Nothing uses it. The new version no longer does this, but the old rows are still there. Delete them in the Supabase SQL editor (this cannot be undone):

```sql
delete from public.tab_history;
```

Run it again once users have updated. Keep the table itself until then, because syncing in 1.0.7 fails without it.

## Where these rules come from

- [Brand verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification)
- [Home page requirements](https://support.google.com/cloud/answer/13463073) and the [Branding page](https://support.google.com/cloud/answer/15549049)
- [Sign-in button branding](https://developers.google.com/identity/branding-guidelines)
- [Keeping an extension ID fixed](https://developer.chrome.com/docs/extensions/reference/manifest/key)
- [Chrome Web Store Limited Use policy](https://developer.chrome.com/docs/webstore/program-policies/limited-use)
- [Supabase: Google sign-in](https://supabase.com/docs/guides/auth/social-login/auth-google)
