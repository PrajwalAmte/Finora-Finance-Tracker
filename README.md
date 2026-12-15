# Finora

A local-first personal finance app for Android and iOS. Investments, SIPs, loans, spending and capital-gains tax in one place, with **no account, no server and no database**. Everything is encrypted on your device. Move between devices with an encrypted backup file, or keep an encrypted copy in your own Google Drive or Dropbox.

<p align="center">
  <img src="docs/screenshots/home.png" width="23%" alt="Home: net worth and safe to spend" />
  <img src="docs/screenshots/invest.png" width="23%" alt="Invest: portfolio value, XIRR and allocation" />
  <img src="docs/screenshots/spend.png" width="23%" alt="Spend: monthly spending by category" />
  <img src="docs/screenshots/plan.png" width="23%" alt="Plan: safe to spend and the money calendar" />
</p>

## Get started

**Today Finora runs as a free web app (PWA) on iPhone, Android and desktop.** The native Android and iOS apps are built from the same code but not published yet.

1. Open your Finora web address.
   - **iPhone:** in Safari, Share → **Add to Home Screen**, then open Finora from the Home Screen. This matters: the Home Screen app keeps your data safe from Safari's clean-up.
   - **Android:** in Chrome, menu (⋮) → **Install app** (or **Add to Home screen**), then open it from your launcher.
   - **Desktop:** Chrome or Edge, click the install icon in the address bar (optional; it also works in a normal tab).
2. Choose a passphrase and **save the recovery code** it shows you. Without the passphrase or the code, nobody (including us) can open your vault.
3. Add your first data: **Invest → Import** a CAMS/KFintech or demat statement, or type "200 chai upi yesterday" in the quick-add bar.

**What the web app can't do yet:** read bank SMS (Android app only), scan payment screenshots, and scheduled reminders. **Face ID / fingerprint unlock** works through a passkey: turn it on in Settings → Security (iOS 18+, Android Chrome, current desktop browsers). Everything else works, including import, tax, loans, planning and the cloud vault. Building the native apps from source is described in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

**Keep your data safe**
- Settings → **Backup and sync** exports an encrypted `.finora` file. Do it regularly; Finora reminds you.
- Optional: link **Google Drive** or **Dropbox** (web app only) to keep an encrypted copy in your own account and sync devices. On a new device choose "Open my vault from Google Drive/Dropbox".
- Forgotten passphrase? Use the recovery code.

## Ask an AI about your money (optional)

Finora includes a small **MCP server** so an assistant such as Claude Desktop or Claude Code can answer questions like "How much did I spend on food in November?", "Which funds are below what I paid?" or "What is my estimated capital-gains tax this year?".

- It is **read-only** and runs **on your own computer**. It opens an encrypted Finora backup in memory and never changes it.
- **Privacy note:** whatever it returns becomes part of your chat, so it reaches the AI provider you use. It is off unless you set it up.

Quick start:
1. Export a backup from the app (Settings → Backup and sync) and save the `.finora` file on your computer.
2. In `app/`, run `npm install`.
3. Add this to Claude Desktop's config (`claude_desktop_config.json`), with your own paths and passphrase:

```json
{
  "mcpServers": {
    "finora": {
      "command": "npx",
      "args": ["tsx", "tools/mcp/server.ts"],
      "cwd": "/path/to/Finora/app",
      "env": {
        "FINORA_FILE": "/path/to/backup.finora",
        "FINORA_PASSPHRASE": "your vault passphrase"
      }
    }
  }
}
```

4. Restart Claude and ask a question. Setup for Claude Code, the tool list and privacy details are in [docs/MCP.md](docs/MCP.md).

---

## What it does

**Portfolio**
- Mutual funds, stocks, ETFs, bonds, gold and FDs, held per family member (self, spouse, parents…) with a combined Family view
- Holdings are built from individual transactions, so returns are exact **XIRR** (per holding and overall) and sales are matched **first-in, first-out**
- NAVs from AMFI's daily file and stock prices from Yahoo Finance, fetched directly by the phone; works offline with the last known prices

**Statement import (parsed on the phone)**
- **CAMS / KFintech** consolidated statement PDF: every folio with full transaction history; recognises SIP installments and creates SIP records
- **CDSL / NSDL** CAS PDF: demat stocks, ETFs, bonds and MFs
- Broker holdings **Excel/CSV** (Zerodha, Groww, Upstox, ICICI Direct, HDFC Sec, Angel One, 5paisa, Kotak…)
- Password-protected PDFs supported; re-importing the same statement never duplicates

**Tax**
- Capital gains for any financial year: equity/debt/other, short vs long term, grandfathering (31 Jan 2018), the 23 Jul 2024 rate change, loss set-off, ₹1.25L 112A exemption, carry-forward
- **Tax-gain harvesting**: which long-term units to sell and buy back to use this year's exemption, walked in FIFO order
- Loss candidates, and **Schedule 112A** CSV export for the ITR

**Loans**
- EMI schedule, balances that move forward on every EMI date by themselves, prepayments (reduce tenure or EMI)
- **Prepay or invest?** simulator with the break-even return

**Spending**
- One-line **quick add** ("200 chai upi yesterday") parsed on the phone
- **Payment screenshot → expense** with on-device text recognition: Apple Vision on iOS (Finora's own Swift plugin), ML Kit on Android
- **Bank SMS capture**: on Android the app reads bank messages (opt-in, reviewed before adding); on iPhone a Shortcuts automation forwards each bank SMS to `finora://capture`, and you confirm it with one tap
- Bank statement Excel/CSV import with duplicate detection
- Categories learned from your own corrections, per merchant

**Planning**
- **Money calendar** of EMIs, SIP debits, bills and income for the next 30/90 days
- **Safe to spend** this month after commitments and a savings target
- **Goals** linked to real holdings and SIPs, inflation-adjusted, with the extra monthly amount needed
- On-device **insights** (spending spikes, missed SIPs, expensive loans, concentration, harvesting window, stale prices, overdue backup)
- Daily net-worth snapshots and chart
- **Family emergency file**: a (password-protected) PDF of every folio, loan, SIP and nominee

**Cloud vault (PWA, optional)**
- Keep one encrypted copy in your own Google Drive or Dropbox; devices sync through it with record-level merging
- Set up a new device with "Open my vault from Google Drive/Dropbox"

**Privacy and UX**
- AES-256-GCM vault; unlock with passphrase, biometrics or a 52-character recovery code
- Auto-lock, screenshot blocking, app-switcher blur, one-tap **hide amounts**
- Undo instead of confirmation dialogs; bottom-sheet forms; dark mode; Indian number formatting

---

## More documents

- [Architecture](docs/ARCHITECTURE.md): layers, encryption, sync, project layout
- [Development](docs/DEVELOPMENT.md): running, testing, building, publishing
- [MCP server](docs/MCP.md): ask an AI about your finances, read-only
- [Web app (PWA)](docs/PWA.md): free iPhone and desktop version, cloud vault setup
- [Test plan](docs/TESTING.md) · [Release plan](docs/RELEASE.md)
- [LEARNING.md](LEARNING.md): lessons from building it

## License

Personal project.
