import { NOW, expect, test } from './app';

test('a loan: EMIs come off by themselves, and a prepayment can be undone', async ({ app, page }) => {
  await app.createVault();
  await app.tab('Loans');
  await app.button('Add loan').last().click();
  await app.field('Name').fill('Car loan');
  await app.field('Loan amount').fill('100000');
  await app.field('Interest rate (% a year)').fill('12');
  await app.field('Tenure (months)').fill('12');
  await app.field('Disbursed on').fill(NOW.slice(0, 10));
  // 1,00,000 at 1% a month over 12 months.
  await expect(app.sheet).toContainText('Calculated ₹8,885');
  await app.field('EMI day').fill('15');
  await app.save();

  const main = page.getByRole('main');
  await app.button(/Car loan/).click();
  await app.button('Record prepayment').click();
  await app.field('Amount paid').fill('50000');
  await app.save();
  await expect(main).toContainText('₹50,000');
  await app.undo();
  await expect(main).toContainText('₹1,00,000');
  await expect(main).not.toContainText('Prepayment');

  await page.clock.setFixedTime('2027-01-15T10:00:00+05:30');
  await app.reopen();
  await app.told('1 EMI applied');
  await app.tab('Loans');
  await app.button(/Car loan/).click();
  await expect(main).toContainText('EMI paid');
  await expect(main).toContainText('₹92,115');
});
