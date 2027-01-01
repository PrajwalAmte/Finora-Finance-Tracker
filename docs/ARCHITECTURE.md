# Finora architecture

Finora is a web app (PWA). All the code runs in the browser except three small functions that relay prices and Google's sign-in step.

## Where each feature lives

Forms are in `ui/components/*Sheet.tsx`, screens in `ui/pages/`, and the rules behind them in plain TypeScript with no React. Paths are inside `app/src/`.

| Feature | Screen | Code |
|---|---|---|
| Import investments | `pages/ImportStatement` | `importers/` (`cas` for PDFs, `sheets` for Excel and CSV, `apply` to add to the vault) |
| Returns | `pages/Invest`, `pages/Holding` | `domain/portfolio`, `domain/xirr` |
| Prices | `pages/Invest` | `market/` |
| SIPs | `components/SipSheet` | `domain/sips` |
| FD, RD, EPF and PPF | `components/DepositSheet`, `components/DepositView` | `domain/deposits` |
| Compare two months | `components/MonthChange` on `pages/Home` | `domain/changes`, from the daily net worth in `domain/networth` |
| Capital gains tax, tax-free limit | `pages/Tax` | `domain/tax/` (`rules` holds the rates) |
| One-line expenses | `components/QuickAdd` | `capture/quickAdd`, `capture/categorize` |
| Bank statement import | `pages/ImportBank` | `importers/sheets`, `importers/apply` |
| Credit cards | `components/CreditCards` on `pages/Spend`, `pages/Card` | `domain/cards` |
| Loans | `pages/Loans`, `pages/Loan` | `domain/loans` |
| Prepay or invest? | `pages/Simulator` | `domain/loans` |
| Safe to spend, money calendar | `pages/Plan`, `pages/Home` | `domain/planner/calendar` |
| Goals | `pages/Plan`, `components/GoalSheet` | `domain/planner/goals` |
| Family | `pages/Settings`, `components/OwnerSheet` | `ui/owner` |
| Family emergency file, Excel | `pages/Settings` | `reports/` |
| Backup file | `pages/Backup` | `vault/session`, `vault/merge` |
| Cloud sync | `components/CloudSync` | `cloud/`, `ui/cloud` |
| Tips on Home | `pages/Home` | `domain/insights` |
| Where your data is | `pages/Privacy` | `platform/net` |

`ui/features.ts` is the one list behind the welcome screen, “Everything Finora can do” and feature results in Search. Add new features there. `tools/features.test.ts` checks that each entry leads to a real screen and stays short.

## Folders

```
app/
  src/domain/      the maths: money, dates, portfolio, tax, loans, planning
  src/vault/       encryption, saving, undo, merging, opening older files
  src/importers/   statement and bank files
  src/capture/     one-line expenses and categories
  src/market/      fund and stock prices
  src/reports/     Excel, Schedule 112A, emergency PDF
  src/cloud/       Google Drive and Dropbox
  src/platform/    the browser: storage, files in and out, passkeys, network
  src/demo/        the made-up vault behind “Look around with sample data”
  src/ui/          screens and components
  api/             Vercel functions: price relay and Google token exchange
  tools/mcp/       read-only MCP server over a backup file (see MCP.md)
  tools/           checks on the feature list and privacy promises, and a statement inspector
  e2e/             functional tests: the built app in a real browser (see DEVELOPMENT.md)
```

## Encryption

```mermaid
flowchart LR
  P["Passphrase"] -->|PBKDF2 310k| KP["Passphrase key"]
  R["Recovery code"] -->|HKDF| KR["Recovery key"]
  B["Passkey: Face ID or fingerprint"] -->|PRF, HKDF| KB["Passkey key"]
  KP -->|wraps| DEK["Data key (random AES-256)"]
  KR -->|wraps| DEK
  KB -->|wraps| DEK
  DEK -->|encrypts| V[("vault.bin + vault.bin.bak")]
  E["Backup passphrase"] -->|PBKDF2| X[(".finora file")]
```

Saving only uses the data key, so it is instant. PBKDF2 runs only on unlock and when the passphrase changes.

**Passkey unlock** is per device. The passkey stays in the person's password manager and returns the same secret after every check, which unwraps a copy of the data key kept in `passkey.json`. No server is involved. The passphrase and recovery code always keep working.

## Storage

The vault is kept in the browser's IndexedDB by `platform/files.ts`. Each save replaces `vault.bin` and keeps the previous version as `vault.bin.bak` in one transaction, so a save that is cut off changes nothing.

**Do not change the database names or record shape in `files.ts`.** Existing vaults are stored that way. `files.test.ts` holds the format in place.

- **iPhone and iPad:** Safari can delete a website's storage after 7 days without a visit, but not a Home Screen app's. Finora therefore creates a vault only once it is installed (`pages/InstallGate`).
- **Everywhere:** Finora asks the browser to protect its storage, shows the answer in Settings, and reminds people weekly to save a backup unless Cloud sync is on.

## Merging and Cloud sync

Opening a backup and syncing use the same rules (`vault/merge.ts`). Records are matched by id, the newer edit wins, and deletions travel as markers. Anything Finora creates by itself (EMIs, SIP installments, imported rows, daily net worth) has an id worked out from its content, so two devices never add it twice.

Cloud sync keeps one file, `Finora vault.finora-sync`, in the person's own Google Drive or Dropbox. It holds the wrapped keys and the encrypted vault. Finora syncs on unlock, 15 seconds after the last edit, when the app is left and when the network returns. It uploads only if the cloud is missing something, and only if the file has not changed since it was read. A new device opens it with the passphrase or the recovery code. After the recovery code, Finora asks for a new passphrase. Changing either one uploads at once, and other devices keep the newest ones when they sync. Backup files open only with the passphrase given to them. Sign-in tokens stay on the device, encrypted with the vault key.

## Catch-up on open

There is no server to run jobs, so `domain/catchUp.ts` runs when the vault opens. It applies EMIs, SIP installments and monthly deposit payments that fell due, turns salary and bills into entries, and records the day's net worth. Running it twice changes nothing.

## Keeping the privacy promises true

- **Every request goes through `platform/net.ts`** with a note saying who it is for and what it carries. “Where your data is” lists those notes.
- **`tools/privacy.test.ts` fails** if another file makes a request, or if the list of allowed connections in `index.html` changes. If you add one on purpose, update that screen, `public/privacy.html` and the test together.
- **The price relay** (`api/`) forwards two public addresses, passes on no headers or cookies, stores nothing, and refuses requests from other websites. It exists because AMFI and Yahoo do not answer browsers directly.
- **Share prices are asked for in fixed groups** (`market/shareGroups.ts`), sent in the request body so they stay out of address logs. Everyone who owns any share in a group sends the same names, so a request does not show the relay or Yahoo which one is owned. Shares in no group are sent as they are, and “Where your data is” names them.
- **The sample vault never touches storage.** While it is open there is no saving, syncing or price lookup.
