# Hosting Finora

Finora is a static site plus three small functions, hosted free on Vercel.

## Vercel (about 10 minutes, ₹0)

1. Sign in at vercel.com with GitHub → **Add New → Project** → import the Finora repository.
2. Set **Root Directory** to `app` and leave the framework as **Other**. `app/vercel.json` sets the rest: `npm run build`, the `dist` folder and the security headers.
3. Click **Deploy**.

Every push to `main` then updates the live site, and other branches get their own preview address. Add a custom domain in Project → Settings → Domains.

**Make releases wait for CI.** Otherwise a push goes live even when a test fails. After CI has run once with both jobs, open Project → Settings → **Build and Deployment → Deployment Checks → Add Checks**, choose **GitHub**, and add *Lint, types, tests, build* and *Functional tests*. People then keep the previous version until both pass.

Vercel's Hobby plan is free for **non-commercial** use. If Finora ever becomes paid, move to Vercel Pro or to a host that allows it. The functions are plain `Request → Response` code and move easily.

**Changing the web address moves everyone to an empty Finora.** Browsers keep data per address, so ask people to save a backup file first and open it at the new one.

## Cloud sync (optional)

People see Cloud sync only when at least one of these is set up. How it works is in [ARCHITECTURE.md](ARCHITECTURE.md#merging-and-cloud-sync).

### Google Drive (free, about 15 minutes)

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

### Dropbox (free, about 5 minutes)

1. Go to **dropbox.com/developers/apps → Create app**: *Scoped access*, *App folder*, name *Finora* (or any free name).
2. **Settings:** under *OAuth 2*, add the redirect URI `https://finora-finance-tracker-sable.vercel.app/` (and `http://localhost:5173/` for local testing), and make sure *Allow public clients (Implicit Grant & PKCE)* is **Allowed**.
3. **Permissions:** tick `files.content.read`, `files.content.write` and `account_info.read`, then *Submit*.
4. Copy the **App key** and add it in Vercel as `VITE_DROPBOX_APP_KEY`. No secret is needed (PKCE). Redeploy.
5. New Dropbox apps start in *development* status, which allows a limited number of linked users (shown in the app console); that is enough for personal and family use. Apply for production status if you need more.

Leave a variable empty to hide that provider. For local testing put the same `VITE_*` values in `app/.env.local` (git-ignored) and `GOOGLE_CLIENT_SECRET` in your shell when running `npm run dev`.

## Browsers

- iOS 15.4 or later, or a current Chrome, Edge, Firefox or Safari.
- PDF import needs iOS 17.4 or later. Older iPhones get a clear message. Excel and CSV work everywhere.
- Face ID and fingerprint unlock need iOS 18, Chrome on Android with Google Password Manager, or a current Chrome or Safari on a computer.
