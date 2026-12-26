# Finora test checklist

`npm test` covers the maths, tax rules, encryption, storage format, merging and importers. This list is what a person has to check. Try it on an **iPhone** (installed from Safari), an **Android phone** (installed from Chrome) and a **computer**. Every bug found here should come back as a unit test.

## Vault

| Do this | Expect |
|---|---|
| Open Finora in Safari on an iPhone and tap Create my vault | It asks you to add it to the Home Screen first |
| Create a vault | The recovery code is shown once, and you must type its last group |
| Turn on Face ID or fingerprint, close Finora, open it | It asks by itself and unlocks. Cancelling leaves the passphrase |
| Enter a wrong passphrase 5 times | A clear message each time. “Erase this vault” appears after the fifth |
| Forgot passphrase → type the recovery code in lower case | Unlocks, then asks for a new passphrase. The new one works at the next unlock |
| Change the passphrase | The old one fails, the new one works, and so does the recovery code |
| Lock after 1 minute, leave for 2 minutes, return | Lock screen |
| Add an expense and close the app at once | The expense is there when you return |
| Turn on airplane mode and use every tab | Only price updates and sync stop, with a clear message |

## Investments and tax

| Do this | Expect |
|---|---|
| Import a real CAMS or KFintech statement | Folios and units match the statement exactly, and value is within ₹1 each |
| Import it again | Nothing is added |
| Compare last year's gains with the CAMS capital gains statement | Within ₹10 per scheme, with the same short and long term split |
| Import a CDSL or NSDL statement and a broker file | Holdings and units match |
| Compare one holding's XIRR with Excel's `=XIRR()` | Within 0.1% |
| Buy 50 at ₹1,400, sell 20 at ₹1,800 | 30 units left, ₹8,000 gain |
| Delete a holding, then Undo | The holding and its transactions return |
| Export Schedule 112A | Columns match the income-tax utility's template |

## Spending, loans and planning

| Do this | Expect |
|---|---|
| Quick add `uber 450 3 oct`, `+50k salary`, `₹99 netflix cc 01/10` | The right amount, date, method and category |
| Change a Swiggy entry to another category, then add `swiggy 300` | The new entry uses your category |
| Import a bank statement twice | The second time every row is marked as a duplicate |
| Enter a loan from its sanction letter | The EMI matches within ₹1 |
| Record a prepayment | Months left drops, the EMI stays |
| Add salary and rent in Plan | The calendar and Safe to spend include them |

## Backup and sync

| Do this | Expect |
|---|---|
| Save a backup, then open it on another device | Everything is there |
| Edit on both devices, then open one's backup on the other | Both edits are kept, and the preview counts are right |
| Open a file with the wrong passphrase | A clear message, and nothing changes |
| Turn on Cloud sync on two devices and edit both | Both end up the same |
| On a new device, restore from Google Drive with the recovery code | It asks for a new passphrase, then everything is there |
| Make a new recovery code, then restore from Google Drive with it | The new code works and the old one does not |
| Open the emergency file with a password set | The PDF asks for it |

## Look and feel

- Light and dark themes, the largest text size and the smallest phone you can find.
- Every form with the keyboard open: the button stays visible.
- Hide amounts covers every rupee figure, including charts.
- After publishing a new build, the installed app offers **Update** and keeps its data.
