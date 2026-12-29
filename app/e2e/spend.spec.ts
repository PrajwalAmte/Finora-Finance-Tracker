import { expect, test } from './app';

const BANK_CSV = [
  'HDFC BANK',
  'Date,Narration,Withdrawal Amt.,Deposit Amt.,Closing Balance',
  '03/12/26,UPI-SWIGGY-swiggy@icici,450.00,,10000.00',
  '05/12/26,NEFT CR-ACME LTD-SALARY,,90000.00,100000.00',
].join('\n');

test('an expense: type it in one line, change it, delete it, undo', async ({ app, page }) => {
  await app.createVault();
  await app.field('Quick add an expense').fill('450 swiggy upi yesterday');
  await expect(page.getByText('28 Dec').first()).toBeVisible();
  await app.button('Add').click();
  await app.told('₹450');

  await app.tab('Spend');
  await app.button(/Swiggy/).click();
  await expect(app.field('Date')).toHaveValue('2026-12-28');
  await app.field('Amount').fill('500');
  await app.save();
  await expect(app.button(/Swiggy/)).toContainText('₹500');

  await app.button(/Swiggy/).click();
  await app.button('Delete', app.sheet).click();
  await expect(app.button(/Swiggy/)).toHaveCount(0);
  await app.undo();
  await expect(app.button(/Swiggy/)).toContainText('₹500');
});

test('a bank statement imported twice does not count anything twice', async ({ app, page }) => {
  await app.createVault();
  const main = page.getByRole('main');
  await page.goto('/#/spend/import');
  await app.chooseFile('Choose statement', 'december.csv', BANK_CSV);
  await expect(main).toContainText('2 transactions');
  await app.button('Import 2').click();
  await app.told('2 entries imported');
  await expect(page.getByRole('heading', { name: 'Spend', level: 1 })).toBeVisible();
  await expect(main).toContainText('03 Dec');
  await expect(main).toContainText('05 Dec');

  await page.goto('/#/spend/import');
  await app.chooseFile('Choose statement', 'december.csv', BANK_CSV);
  await expect(main).toContainText('2 look like entries you already have');
  await expect(app.button('Import 0')).toBeDisabled();
});

test('importing an old CSV again corrects the dates the released version got wrong', async ({ app, page }) => {
  const november = [
    'HDFC BANK',
    'Date,Narration,Withdrawal Amt.,Deposit Amt.,Closing Balance',
    '03/11/26,UPI-SWIGGY-swiggy@icici,450.00,,10000.00',
    '05/11/26,NEFT CR-ACME LTD-SALARY,,90000.00,100000.00',
    '15/11/26,UPI-UBER-uber@axis,300.00,,99700.00',
  ].join('\n');
  await app.startWithReleasedVault();
  await app.unlock();
  const main = page.getByRole('main');
  await app.button('Search').click();
  await page.getByPlaceholder('Funds, loans, expenses').fill('swiggy');
  await expect(main).toContainText('11 Mar 2026');

  await page.goto('/#/spend/import');
  await app.chooseFile('Choose statement', 'november.csv', november);
  await expect(main).toContainText('An earlier import saved 2 of these with a wrong date.');
  await expect(main).toContainText('was 11 Mar');
  await app.button('Correct 2').click();
  await app.told('2 dates corrected');
  await expect(page.getByRole('heading', { name: 'Spend', level: 1 })).toBeVisible();

  await page.goto('/#/search');
  await page.getByPlaceholder('Funds, loans, expenses').fill('swiggy');
  await expect(main).toContainText('03 Nov 2026');
  await expect(main).not.toContainText('11 Mar 2026');
  await page.goto('/#/spend/import');
  await app.chooseFile('Choose statement', 'november.csv', november);
  await expect(app.button('Import 0')).toBeDisabled();
});

test('safe to spend is income minus bills, savings and what is spent', async ({ app, page }) => {
  await app.createVault();
  await app.field('Quick add an expense').fill('200 chai upi');
  await app.button('Add').click();
  await app.tab('Plan');
  for (const [kind, name, amount, day] of [['Income', 'Salary', '100000', '30'], ['Bill', 'Rent', '20000', '31']]) {
    await app.button('Add').click();
    await app.button(kind, app.sheet).click();
    await app.field('Name').fill(name);
    await app.field('Amount').fill(amount);
    await app.field('Day of month').fill(day);
    await app.save();
  }
  await app.field('Monthly savings target').fill('10000');
  await expect(page.getByRole('main')).toContainText('₹69,800');
});
