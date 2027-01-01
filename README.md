# Finora

A private money tracker for India that runs in your browser and installs like an app. Investments, tax, loans and spending in one place, with **no sign-up and no server holding your data**. Everything you add is encrypted and stays on your own device.

<p align="center">
  <img src="docs/screenshots/home.png" width="23%" alt="Home: net worth and safe to spend" />
  <img src="docs/screenshots/invest.png" width="23%" alt="Invest: portfolio value, XIRR and allocation" />
  <img src="docs/screenshots/spend.png" width="23%" alt="Spend: monthly spending by category" />
  <img src="docs/screenshots/plan.png" width="23%" alt="Plan: safe to spend and the money calendar" />
</p>

## Start using it

1. Open your Finora web address and install it:
   - **iPhone or iPad:** in Safari, Share → **Add to Home Screen**, then open it from there. Safari can clear what websites store, but it leaves Home Screen apps alone.
   - **Android:** in Chrome, menu (⋮) → **Install app**.
   - **Computer:** the install icon in the address bar of Chrome or Edge. It also works in a normal tab.
2. Tap **Look around with sample data** to try every screen. Nothing in the sample is saved.
3. Tap **Create my vault**, choose a passphrase and write down the **recovery code**. Without one of them nobody can open your vault, including us.
4. Import a statement in **Invest → Import**, or type `200 chai upi yesterday` on Home.

## What it does

| Feature | In short |
|---|---|
| **Import investments** | Adds your funds and shares from a CAMS, KFintech, CDSL, NSDL or broker file. Importing the same file again adds nothing twice. |
| **Returns** | Yearly return (XIRR) for each investment and for all of them together. Prices come from AMFI and Yahoo Finance. |
| **SIPs** | Each installment is added to its fund on its date. A later statement replaces the estimate with the exact units. |
| **FD, RD, EPF and PPF** | Add the amount and rate. Finora works out the value every day. |
| **Compare two months** | What moved your net worth this month and last month: investments, deposits and loans. |
| **Capital gains tax** | Estimates short and long term gains for any of the last four years, with a Schedule 112A file. |
| **Tax-free limit** | Which units to sell and buy back to book long-term gains without tax. |
| **One-line expenses** | Type `200 chai upi yesterday`. Finora fills in the date, method and category, and learns from your corrections. |
| **Bank statement import** | Excel or CSV from net banking, sorted into categories, with duplicates left out. |
| **Credit cards** | What you owe on each card and when it is due. Paying the bill is not counted as spending again. Bank statement import recognises most bill payments, also through CRED, and you can change any it gets wrong. |
| **Loans** | The balance updates itself on every EMI date. Record prepayments to cut the tenure or the EMI. |
| **Prepay or invest?** | Which one leaves you with more money, and the return at which they break even. |
| **Safe to spend** | What is left this month after EMIs, SIPs, bills and savings. |
| **Money calendar** | EMIs, SIPs, deposits, bills, card dues and income for the next 90 days. |
| **Goals** | Link funds and SIPs to a goal to see if you are on track after inflation. |
| **Family** | Each person’s investments, or everyone’s together. |
| **Family emergency file** | One PDF of every investment, loan and nominee, with an optional password. |
| **Cloud sync** (optional) | An encrypted copy in your own Google Drive or Dropbox keeps your devices in step. |
| **Backup file** | One encrypted `.finora` file to keep anywhere or open on another device. |
| **Export to Excel** | Holdings, transactions, spending and loans in one spreadsheet. |

It also locks itself, opens with Face ID or a fingerprint, hides amounts with one tap, and works offline.

## Your data

- **Stays with you:** the vault is encrypted with AES-256-GCM and stored in your browser.
- **Goes online:** price lookups, and the encrypted copy if you turn on Cloud sync. Share prices are asked for in fixed groups of ten or more, so a request does not show which ones are yours. The list covers about 3,000 NSE shares and ETFs; anything else cannot be hidden this way, and Finora says so.
- **Check it yourself:** Settings → **Where your data is** shows the stored bytes and lists every request Finora has made since you opened it.
- **Keep a backup:** Settings → **Backup file**. We have no copy to give you.

## Ask an AI about your money (optional)

A small, **read-only** MCP server lets an assistant such as Claude Desktop answer questions like “How much did I spend on food in November?”. It runs on your own computer and opens a backup file in memory. Whatever it answers becomes part of your chat, so it reaches the AI provider you use. Setup is in [docs/MCP.md](docs/MCP.md).

## Run it from source

```bash
cd app
npm install
npm run dev
```

## More

- [Architecture](docs/ARCHITECTURE.md): where each feature lives, encryption and sync
- [Development](docs/DEVELOPMENT.md): commands, testing, yearly upkeep
- [Hosting](docs/HOSTING.md): Vercel, Google Drive and Dropbox setup
- [Test checklist](docs/TESTING.md): what to try by hand before a release
- [LEARNING.md](LEARNING.md): notes from building it

Personal project.
