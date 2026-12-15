# Finora architecture

How Finora is put together. For using the app, see the [README](../README.md); for building and releasing it, see [DEVELOPMENT.md](DEVELOPMENT.md).

## Layers

```mermaid
flowchart TB
  subgraph UI["ui/ — React + Tailwind screens"]
    Tabs["Home · Invest · Spend · Loans · Plan"]
    Sheets["Bottom-sheet forms · quick add · undo"]
  end
  subgraph Core["domain/ — pure TypeScript, unit-tested"]
    Port["portfolio: FIFO lots, XIRR"]
    Tax["tax: gains, set-off, harvesting, rules table"]
    Loans["loans: amortization, prepay vs invest"]
    Plan["planner: calendar, safe-to-spend, goals"]
    Ins["insights · net-worth snapshots"]
    Catch["catch-up: EMIs and SIPs due since last open"]
  end
  subgraph Capture["capture/"]
    QA["quick-add parser"]
    TP["screenshot and SMS text parsers"]
    Cat["merchant categoriser"]
  end
  subgraph Importers["importers/"]
    CAS["CAMS/KFintech · CDSL/NSDL (pdf.js)"]
    Sheets2["broker and bank sheets (SheetJS)"]
    Apply["apply: idempotent import, estimate replacement"]
  end
  subgraph Vault["vault/"]
    Store["in-memory store + undo"]
    Keys["key hierarchy · vault.bin · .finora export"]
    Merge["schema v2 · v1 migration · merge"]
  end
  Market["market/ — AMFI NAVs, Yahoo prices"]
  subgraph Platform["platform/ — Capacitor adapters"]
    FS["Filesystem"] --- Sec["Keychain/Keystore + biometrics"] --- Dev["share · picker · HTTP · notifications · OCR · SMS"]
  end
  UI --> Core
  UI --> Capture
  UI --> Importers
  Capture --> Core
  Importers --> Core
  Market --> Core
  Core --> Vault --> Platform
  Market --> Platform
```

### Encryption

```mermaid
flowchart LR
  P["Passphrase"] -->|PBKDF2 310k| KP["Passphrase key"]
  R["Recovery code"] -->|HKDF| KR["Recovery key"]
  B["Biometrics"] --> KS["Keychain / Keystore"]
  KP -->|wraps| DEK["Data key (random AES-256)"]
  KR -->|wraps| DEK
  KS -->|holds a copy of| DEK
  DEK -->|encrypts| V[("vault.bin + vault.bin.bak")]
  E["Export passphrase"] -->|PBKDF2| X[(".finora file")]
```

Autosave only uses the data key, so saves are instant. Writes are crash-safe (temp file, then rename, keeping the previous copy). Old `.enc` files from the web app open directly and are upgraded.

### Sync

Export a `.finora` file through the share sheet and import it on the other phone. Records are matched by id; the newer edit wins, deletions travel as markers, and automatically generated records (EMIs, SIP installments, snapshots, imported transactions) have deterministic ids so they never double up.

---

## Project layout

```
app/
  src/domain/      money, dates, portfolio, xirr, loans, sips, tax/, planner/, insights, catch-up
  src/vault/       schema, crypto, store, session, migrate, merge
  src/importers/   pdf text, CAS parsers, sheets, apply
  src/capture/     quick add, categoriser, screenshot/SMS parsers
  src/market/      AMFI and Yahoo
  src/reports/     Excel, Schedule 112A, emergency PDF
  src/platform/    Capacitor plugin adapters
  src/cloud/       Google Drive / Dropbox sign-in (PKCE), sync and merge (PWA only)
  src/ui/          screens and components
  android/         native Android project (includes SmsReaderPlugin.java)
  ios/             native iOS project (includes TextRecognizerPlugin.swift, Swift Package Manager)
  api/             Vercel Functions: AMFI/Yahoo price relay and the Google token exchange (PWA only)
  tools/mcp/       read-only MCP server over an encrypted backup (see MCP.md)
  tools/demo/      builds the fictional vault used for README screenshots
```

## Cloud vault

The PWA can keep one encrypted file (`Finora vault.finora-sync`: the keyring plus the vault ciphertext) in the user's Google Drive or Dropbox. Sync downloads it, merges record by record with the same rules as file import, and uploads only if the cloud lacks something; writes are conditional on the revision read. Google needs a server step for the token exchange (`api/google/token`, holds the client secret). Details and setup: [PWA.md](PWA.md).

## MCP server

`tools/mcp/` is a separate Node process, not part of the app. It decrypts a `.finora` backup or the synced cloud file in memory and exposes read-only tools by reusing the same `domain/` code, so numbers match the app. See [MCP.md](MCP.md).

## Catch-up on open

Because there is no server job, `domain/catchUp.ts` runs when the vault opens: it applies EMIs that fell due (respecting a loan's first-EMI date), records SIP instalments, turns salary and bills that came due into entries, and takes the day's net-worth snapshot. Everything it creates has a deterministic id, so running it twice, or on two devices, changes nothing.
