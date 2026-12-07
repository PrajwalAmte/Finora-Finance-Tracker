# Finora PWA plan

A Progressive Web App built from the same `app/` code: installed from Safari/Chrome to the home screen, works offline, and needs no App Store account. It is the free way to get Finora onto iPhones while the native app is being tested, and it also gives a desktop version.

**Status: built.** `npm run build:pwa` produces `app/dist-pwa/`; prices come from two small Vercel Functions in `app/api/` on the same domain. Deployment steps are at the end of this page. Not built yet: Tesseract screenshot scanning and passkey unlock (both optional).

---

## What works in the PWA

| Feature | Native app | PWA | Notes |
|---|---|---|---|
| Vault, encryption, autosave | Yes | Yes | WebCrypto is identical; files go to IndexedDB (the Filesystem plugin's web fallback, already used by `npm run dev`) |
| Unlock | Passphrase, Face ID / fingerprint, recovery code | Passphrase, recovery code, Face ID / fingerprint via passkey | Passkey needs iOS 18+, Android Chrome with Google Password Manager, or current desktop Chrome/Safari |
| Statement import (PDF/Excel/CSV) | Yes | Yes | Same parsers; file input instead of the native picker |
| Bank statement import | Yes | Yes | |
| Quick add, categories, undo | Yes | Yes | |
| Tax, XIRR, loans, simulator, goals, calendar, insights | Yes | Yes | Pure TypeScript |
| Export / import backup | Share sheet | Web Share (iOS/Android) or download (desktop) | |
| Cloud vault (Google Drive / Dropbox) | No | Yes, optional | Encrypted copy in the user's own cloud; keeps devices in sync. See *Cloud vault* below |
| Excel report, emergency PDF, 112A CSV | Yes | Yes | |
| NAV and stock price refresh | Direct | Via the app's own `/api` functions | AMFI and Yahoo send no CORS headers, so a browser cannot fetch them (checked) |
| Payment screenshot → expense | Vision / ML Kit | Optional | Tesseract.js on-device: works, but ~10 MB download and less accurate |
| Bank SMS | Android: reads SMS; iPhone: Shortcuts | No | iOS opens links from Shortcuts in Safari, not in the installed web app, and the two have separate storage |
| EMI/SIP reminders | Local notifications | No | The web has no scheduled local notifications; push would need a server |
| Screenshot blocking, app-switcher blur | Yes | No | Not available to web pages |

## Price refresh in the PWA (decided: Vercel Functions)

`app/api/amfi.ts` and `app/api/yahoo/[symbol].ts` run on Vercel next to the app, so the PWA calls `/api/amfi` and `/api/yahoo/INFY.NS` on its own domain (no CORS setup, no separate service). They relay exactly two public endpoints, forward no headers or cookies, store nothing, and refuse requests that browsers mark as coming from other websites. Vercel's CDN caches the AMFI file for 6 hours and quotes for 5 minutes, so AMFI and Yahoo are hit rarely. The AMFI file is the same for everyone; Yahoo requests reveal only which symbols are priced. The native apps keep calling AMFI and Yahoo directly.

Vercel's Hobby plan is free for non-commercial use, which fits a free PWA. If the PWA ever becomes part of a paid product, move to Vercel Pro or to a host whose free tier allows commercial use; the functions are plain `Request → Response` code and port easily.

## The iPhone storage caveat

Safari can delete a website's data after 7 days without a visit, but **web apps added to the Home Screen are exempt** and have their own storage. Data can still be lost if the user deletes the web app or iOS clears storage under heavy pressure. So the PWA will:

- refuse to create a vault in a normal Safari tab on iOS, and instead show "Add to Home Screen" instructions;
- call `navigator.storage.persist()` and show the result in Settings;
- nag for an encrypted export weekly instead of monthly;
- show a one-line warning that deleting the web app deletes its data.

## Passkey unlock (built)

Settings → Security → **Unlock with Face ID or fingerprint** saves a passkey named "Finora" in iCloud Keychain or Google Password Manager. The passkey's WebAuthn **PRF** extension returns the same 32 secret bytes after every Face ID or fingerprint check; Finora uses them (through HKDF) to unwrap a copy of the vault's data key kept in `passkey.json` on that device only. No server is involved and nothing about it is synced or exported.

- The passphrase and recovery code keep working, so a passkey problem can never lock anyone out.
- It is per device: turn it on separately on each phone or computer. Erasing the vault or setting up another vault removes the copy.
- On opening, the lock screen asks for Face ID straight away; if the browser refuses an automatic prompt, the button under the logo does it with one tap.
- Code: `src/platform/passkey.ts` (WebAuthn calls), `VaultSession.enablePasskey / unlockWithPasskey` in `src/vault/session.ts`.
- Checked in Chrome with a virtual PRF authenticator (enable, cold start opens with no passphrase, deleted passkey falls back to passphrase, turn off). Still to check on a real iPhone.

---

## Work items

| # | Task | Files | Days |
|---|---|---|---|
| 1 | `vite-plugin-pwa`: web manifest (name, colours, `display: standalone`), service worker that precaches the bundle, "new version available" prompt | `vite.config.ts`, `src/ui/pwa.ts` | 0.5 |
| 2 | Icons (192/512/maskable/Apple touch) and splash colours; reuse for native via `@capacitor/assets` | `public/`, `assets/` | 0.5 |
| 3 | Separate build target: `npm run build:pwa` with absolute base `/` and the PWA plugin enabled; native build unchanged | `package.json`, `vite.config.ts` | 0.25 |
| 4 | Install gate on iOS Safari (not standalone) and install hints for Android/desktop | `src/ui/pages/Install.tsx` | 0.5 |
| 5 | `navigator.storage.persist()` + usage display; weekly export reminder when `platform() === 'web'` | `platform/device.ts`, `domain/insights.ts` | 0.5 |
| 6 | Export via `navigator.share({ files })` when available, download otherwise | `platform/device.ts` | 0.25 |
| 7 | Hide native-only features on web (scan, SMS, reminders, biometrics, screen protection) behind one `capabilities()` helper | `platform/device.ts`, Spend/Settings | 0.5 |
| 8 | Price functions on Vercel (`/api/amfi`, `/api/yahoo/:symbol`), also served by the Vite dev/preview server | `api/`, `market/prices.ts`, `vite.config.ts` | 0.5 |
| 9 | Hosting on Vercel (Git integration, `vercel.json`); custom domain optional | `app/vercel.json` | 0.25 |
| 10 | Optional: Tesseract.js screenshot scanning, lazy-loaded only when used | `platform/capture.ts` | 1 |
| 11 | Test on iPhone Safari (installed), Android Chrome, desktop Chrome/Safari: sections A (passphrase parts), B, D, G, H, I of [TESTING.md](TESTING.md) | — | 1 |

## Same data on PWA and native

Both use the same vault format, so moving between them is the normal backup flow: export from one, import in the other. Someone can start on the PWA during the beta and move to the App Store app later without losing anything.

---

## Deploying to Vercel (one-time setup, about 10 minutes, ₹0)

1. Push the branch to GitHub (Vercel deploys from there).
2. Sign in at vercel.com with GitHub (Hobby plan, free) → **Add New → Project** → import the Finora repository.
3. In the import screen set **Root Directory** to `app`. Leave the framework as **Other**; `app/vercel.json` already sets the install command, `npm run build:pwa`, the `dist-pwa` output and security headers.
4. Click **Deploy**. You get an address like `https://finora-<something>.vercel.app`; rename the project to get `https://finora.vercel.app` if the name is free.
5. **Production branch:** Vercel uses the repository's default branch (`main`). Until `mobile-local-first` is merged, every push to it gets its own *preview* URL, which works the same for testing.
6. **Check on your iPhone:** open the address in Safari → "Add Finora to your Home Screen" → install → create a vault → add a fund → refresh prices.

After that, every push deploys automatically; there are no tokens or secrets to manage. A custom domain can be added in Project → Settings → Domains.

## Local development

```bash
cd app && npm run dev                                   # http://localhost:5173, /api served by Vite
cd app && npm run build:pwa && npm run preview:pwa      # production build with the service worker, http://localhost:4173
```

The Vite dev and preview servers run the same `/api` code that Vercel runs, so prices work locally without the Vercel CLI.

---

## Cloud vault (Google Drive and Dropbox)

Optional, PWA only. After linking an account in Settings → Cloud vault, Finora keeps **one encrypted file** (`Finora vault.finora-sync`) in that account:

- The file holds the keyring and the vault encrypted with the data key. Google or Dropbox only ever see ciphertext; opening it needs the vault passphrase (or recovery code).
- Sync runs on unlock, 15 seconds after edits stop, when the app goes to the background and when the network returns. It downloads the cloud copy, merges it record by record (newer edit wins, deletions travel, same as file import) and uploads only if the cloud is missing something. Writes are conditional on the revision that was read, so two devices saving at once never overwrite each other.
- A new device can start with **"Open my vault from Google Drive/Dropbox"** on the welcome screen, then the passphrase.
- If the account already holds a *different* vault (made with another passphrase), Finora asks before replacing it.
- Sign-in tokens stay on the device, encrypted with the vault key, and are never synced or exported. "Unlink" removes them; the cloud file stays until you delete it there.
- **Access is narrow:** Google uses the `drive.file` scope, so Finora sees only the file it created. On Dropbox, the app uses an App folder (`Apps/Finora/`).

Why not iCloud or a shared link: a shared Drive/iCloud link is read-only, and iCloud Drive has no API a web app can write to. Saving needs a one-time sign-in with the provider.

### Setting up Google Drive (free, about 15 minutes)

1. Go to **console.cloud.google.com**, create a project (e.g. *Finora*).
2. **APIs & Services → Library →** enable **Google Drive API**.
3. **Branding** (Google Auth Platform → Branding): home page `https://finora-finance-tracker-sable.vercel.app`, privacy policy `https://finora-finance-tracker-sable.vercel.app/privacy.html`, authorised domain `finora-finance-tracker-sable.vercel.app` (no `https://`, no slash). Leave the logo empty: uploading one triggers a brand review. Branding must be complete before **Publish app** is enabled.
   **OAuth consent screen:** User type *External*; app name *Finora*; your email as support and developer contact; scopes: `.../auth/drive.file`, `openid`, `email` (all non-sensitive, so no Google verification review is needed). While the app is in *Testing*, only accounts listed under *Test users* can sign in, and Google expires their sign-in after 7 days (Finora will ask to sign in again). Click **Publish app** once it works; with only non-sensitive scopes this needs no review and removes the 7-day limit.
4. **Credentials → Create credentials → OAuth client ID →** type *Web application*.
   - Authorised JavaScript origins: `https://finora-finance-tracker-sable.vercel.app` (your production address; see Vercel → Project → Domains)
   - Authorised redirect URIs: `https://finora-finance-tracker-sable.vercel.app/` (with the trailing slash)
   - Add `http://localhost:5173` and `http://localhost:5173/` too for local testing.
5. Copy the **Client ID** and **Client secret**.
6. In Vercel → Project → Settings → **Environment Variables** add:
   - `VITE_GOOGLE_CLIENT_ID` = the client ID (used by the page)
   - `GOOGLE_CLIENT_ID` = the same client ID (used by `/api/google/token`)
   - `GOOGLE_CLIENT_SECRET` = the client secret (server only; never put it in a `VITE_` variable)
7. Redeploy.

The secret is needed because Google only gives long-lived refresh tokens to apps that hold one, so the one token exchange step runs in the `/api/google/token` function. It forwards codes and refresh tokens to Google and stores nothing.

### Setting up Dropbox (free, about 5 minutes)

1. Go to **dropbox.com/developers/apps → Create app**: *Scoped access*, *App folder*, name *Finora* (or any free name).
2. **Settings:** under *OAuth 2*, add the redirect URI `https://finora-finance-tracker-sable.vercel.app/` (and `http://localhost:5173/` for local testing), and make sure *Allow public clients (Implicit Grant & PKCE)* is **Allowed**.
3. **Permissions:** tick `files.content.read`, `files.content.write` and `account_info.read`, then *Submit*.
4. Copy the **App key** and add it in Vercel as `VITE_DROPBOX_APP_KEY`. No secret is needed (PKCE). Redeploy.
5. New Dropbox apps start in *development* status, which allows a limited number of linked users (shown in the app console); that is enough for personal and family use. Apply for production status if you need more.

Leave a variable empty to hide that provider. For local testing put the same `VITE_*` values in `app/.env.local` (git-ignored) and `GOOGLE_CLIENT_SECRET` in your shell when running `npm run dev`.

## Browser requirements

- The app itself needs iOS 15.4+ / a current Chrome, Edge or Firefox.
- **PDF import needs iOS 17.4+** (the PDF reader uses `Promise.withResolvers`). Older iPhones get a clear message; they can import on another device and move data with a backup file. Excel/CSV imports work on all supported versions.
- Settings shows the build time at the bottom. A home-screen web app keeps its old build until you tap **Update** in the "new version" banner or fully close it from the app switcher.

