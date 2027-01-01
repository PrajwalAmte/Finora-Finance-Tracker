import { expect, test } from './app';

test('a credit card: what you buy is spending, paying the bill is not', async ({ app, page }) => {
  await app.createVault();
  const main = page.getByRole('main');
  await app.field('Quick add an expense').fill('12000 shoes cc');
  await app.button('Add').click();
  await app.tab('Spend');
  await app.button(/Add your credit card/).click();
  await app.field('Name').fill('HDFC Millennia');
  await app.field('Bill day').fill('18');
  await app.field('Due day').fill('5');
  await app.field('Still to pay on the last bill').fill('3000');
  await expect(app.sheet).toContainText('Include 1 card spend');
  await app.save();
  await expect(app.button(/^HDFC Millennia/)).toContainText('₹3,000 due 05 Jan');
  await expect(app.button(/^HDFC Millennia/)).toContainText('₹15,000');

  await app.tab('Plan');
  await app.button(/^HDFC Millennia .*Card bill/).click();
  await expect(main).toContainText('To pay by 05 Jan');

  await app.button('Pay bill').click();
  await expect(app.field('Amount paid')).toHaveValue('3000');
  await app.field('Amount paid').fill('3350');
  await expect(app.sheet).toContainText('Add ₹350 as an expense');
  await app.save();
  await expect(main).toContainText('Nothing to pay now');
  await expect(main).toContainText('fees and missed spends');
  await app.undo();
  await expect(main).toContainText('To pay by 05 Jan');

  await app.button('Pay bill').click();
  await app.field('Amount paid').fill('2900');
  await app.button('The whole bill').click();
  await app.save();
  await expect(main).toContainText('Nothing to pay now');

  await app.tab('Spend');
  await expect(main).toContainText(/Spent\s*₹12K/i);
  await app.field('Quick add an expense').fill('500 card bill');
  await expect(app.button(/^Card payment .*HDFC Millennia/)).toBeVisible();
  await app.button('Add').click();
  await app.told('₹500 · Card payment');
  await expect(main).toContainText(/Spent\s*₹12K/i);
  await expect(app.button(/^HDFC Millennia Next bill/)).toContainText('₹11,500');

  // The bank's record of the same two payments changes nothing.
  await page.goto('/#/spend/import');
  await app.chooseFile('Choose statement', 'december.csv', 'Date,Narration,Debit,Credit,Balance\n29/12/2026,UPI-CRED-CREDITCARD,2900,,50000\n29/12/2026,BILLDESK HDFC CREDIT CARD BILL,500,,49500\n');
  await expect(app.button('Import 0')).toBeDisabled();

  await app.reopen();
  await app.tab('Spend');
  await expect(app.button(/^HDFC Millennia Next bill/)).toContainText('₹11,500');
});

test('a card bill in a bank statement is not counted again, and can be changed', async ({ app, page }) => {
  await app.createVault();
  const main = page.getByRole('main');
  await app.field('Quick add an expense').fill('8000 shoes cc 5 dec');
  await app.button('Add').click();
  await page.goto('/#/spend/import');
  const csv = 'Date,Narration,Debit,Credit,Balance\n20/12/2026,UPI-CRED-CREDITCARD,8000,,50000\n21/12/2026,UPI-CRED-GIFT STORE,500,,49500\n';
  await app.chooseFile('Choose statement', 'december.csv', csv);
  await expect(main).toContainText('2 credit card bill payments are not counted as spending');
  await app.field('Category of UPI-CRED-GIFT STORE').selectOption('Gifts');
  await expect(main).toContainText('A credit card bill payment is not counted as spending');
  await app.button('Import 2').click();
  await app.told('2 entries imported');
  await expect(main).toContainText(/Spent\s*₹8,500/i);
  await app.button(/UPI-CRED-CREDITCARD/).click();
  await expect(app.sheet).toContainText('Paying a credit card bill is not new spending');
  await app.button('Expense', app.sheet).click();
  await app.save();
  await expect(main).toContainText(/Spent\s*₹16.5K/i);

  // The same file again leaves that choice alone.
  await page.goto('/#/spend/import');
  await app.chooseFile('Choose statement', 'december.csv', csv);
  await expect(app.button('Import 0')).toBeDisabled();
});
