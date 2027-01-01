# Finora test checklist

`npm test` covers the maths, tax rules, encryption, storage format, merging and importers. `npm run e2e` uses the app the way a person does, in Chrome at phone sizes. This list is for what needs a real phone, a real statement or a person's eye. Try it on an **iPhone** (installed from Safari), an **Android phone** (installed from Chrome) and a **computer**. Every bug found here should come back as a unit or functional test.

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
| Type a fund in by hand, then import its statement | It is listed under "You typed these in". Units match the statement, not double |
| Import statements for different periods of the same fund, in any order | Units match the newest one |
| Compare last year's gains with the CAMS capital gains statement | Within ₹10 per scheme, with the same short and long term split |
| Import a broker file, then a CDSL or NSDL statement (and the other way round) | Each share appears once, and units match the statement |
| Import files from two brokers that both have the same share | One row for each broker, and together they add up. Importing one again never changes the other |
| Sell all of one share, then import a new broker file | It is listed under "Not in this file". Tick it and it moves to Sold; leave it and nothing changes |
| Add an FD from its receipt | The value on the maturity date is within ₹50 a lakh of the bank's |
| Add your EPF with the passbook balance and the monthly amount | A payment appears on its day each month. After Update balance, the value is exactly what you typed |
| Close an FD with the amount the bank paid | It moves to "Sold or closed" and shows the interest you got |
| Open an FD you added before deposits had a rate, and add the rate | The value catches up, and "Last month vs this month" does not count the old interest as this month's |
| Compare one holding's XIRR with Excel's `=XIRR()` | Within 0.1% |
| Buy 50 at ₹1,400, sell 20 at ₹1,800 | 30 units left, ₹8,000 gain |
| Export Schedule 112A | Columns match the income-tax utility's template |

## Spending, loans and planning

| Do this | Expect |
|---|---|
| Quick add `uber 450 3 oct`, `+50k salary`, `₹99 netflix cc 01/10` | The right amount, date, method and category |
| Change a Swiggy entry to another category, then add `swiggy 300` | The new entry uses your category |
| Import a bank statement as Excel and as CSV | The same dates and amounts both times, matching the bank's |
| Import a real month from your bank where you paid a card bill, an EMI and an SIP | The card bill says "Card payment", the SIP is unticked, and Safe to spend goes down only by the rest |
| Import a credit card's own statement (Excel or CSV) | "Paid with" is already your card, and "Payment received" is not income |
| Add a card, use it for a month, then compare with the bank's next bill | The same total, or Pay bill offers to add the difference |
| Enter a loan from its sanction letter | The EMI matches within ₹1 |
| Record a prepayment | Months left drops, the EMI stays |
| Use Finora in two months in a row, then open Home | "Last month vs this month" shows both, with the days it compares. Net worth is investments + deposits + loans |
| Import an old statement or add an old loan | "Last month vs this month" does not call it a gain or a loss |
| Add a family member, use Finora on two different days, then tap each name on Home | The change and the chart are that person's own, not the family's |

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
