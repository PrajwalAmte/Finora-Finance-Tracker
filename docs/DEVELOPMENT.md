# Developing Finora

Prerequisites: Node 22, plus Android Studio (JDK 21) for Android and Xcode 16+ for iOS.

```bash
cd app
npm install
npm run dev          # browser preview at http://localhost:5173 (no biometrics/OCR/SMS; NAV fetch blocked by CORS)
npm test             # unit tests: domain, vault crypto, importers, capture, cloud, MCP
npm run lint && npm run typecheck
npm run android      # build, sync and open Android Studio
npm run ios          # build, sync and open Xcode
npm run build:pwa    # installable web app in dist-pwa/, deployed on Vercel (see docs/PWA.md)
```

### Before publishing

- **App id**: `app.finora.mobile` in `app/capacitor.config.ts`; change it before the first store upload.
- **SMS**: `READ_SMS` needs Google Play's Permissions Declaration. To ship without SMS capture, remove that line from `AndroidManifest.xml` (the From SMS button then reports that permission is unavailable; hide it in `Spend.tsx` too).
- **Icons and splash**: still the Capacitor defaults.
- **Tax rules** live in `app/src/domain/tax/rules.ts`; append a rule when a Budget changes rates.
- **Backups**: Android OS backup is disabled for the vault. On iOS, the encrypted vault is part of the normal device backup.

See also: [ARCHITECTURE.md](ARCHITECTURE.md), [MCP.md](MCP.md), [PWA.md](PWA.md), [TESTING.md](TESTING.md), [RELEASE.md](RELEASE.md).
