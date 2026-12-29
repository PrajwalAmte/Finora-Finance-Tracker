import { expect, test } from './app';

test('a fund: find it, buy, sell, and undo a delete', async ({ app, page }) => {
  await app.createVault();
  await app.tab('Invest');
  await app.button('Add one').click();
  await app.field('Find the fund').fill('parag parikh');
  await app.button(/Parag Parikh Flexi Cap Fund/, app.sheet).click();
  await app.field('Date').fill('2025-06-10');
  await app.field('NAV paid').fill('80');
  await app.field('Units').fill('100');
  await app.save();

  await app.button(/Parag Parikh/).click();
  const main = page.getByRole('main');
  await expect(main).toContainText('₹9,000');
  await expect(main).toContainText('12.5%');

  await app.button('Sell').click();
  await app.field('Price / NAV').fill('90');
  await app.field('Units').fill('101');
  await expect(app.sheet).toContainText('That is more than the units you hold.');
  await expect(app.button('Save', app.sheet)).toBeDisabled();
  await app.field('Units').fill('40');
  await app.save();
  await expect(main).toContainText('₹5,400');
  await expect(main).toContainText('+₹400');

  await app.button('Delete').click();
  await expect(page.getByText('No investments yet')).toBeVisible();
  await app.undo();
  await app.button(/Parag Parikh/).click();
  await expect(main).toContainText('₹5,400');
  await expect(main).toContainText('Transactions (2)');
});

test('a share: its price refreshes without saying which share is yours, and a sale is taxed', async ({ app, page }) => {
  await app.createVault();
  await app.tab('Invest');
  await app.button('Add one').click();
  await app.field('Type').selectOption('STOCK');
  await app.field('Name').fill('Infosys');
  await app.field('NSE/BSE symbol').fill('infy');
  await app.field('Date').fill('2026-10-01');
  await app.field('Price per unit').fill('1500');
  await app.field('Units').fill('100');
  await app.save();
  const main = page.getByRole('main');
  await expect(main).toContainText('₹1,50,000');

  await app.button('Refresh prices').click();
  await app.told('Prices updated for 1 holding');
  await expect(main).toContainText('₹1,60,000');
  expect(app.sharesAsked).toHaveLength(1);
  expect(app.sharesAsked[0]).toContain('INFY.NS');
  expect(app.sharesAsked[0].length).toBeGreaterThanOrEqual(10);

  await app.button(/Infosys/).click();
  await app.button('Sell').click();
  await app.field('Price / NAV').fill('1600');
  await app.field('Units').fill('100');
  await app.save();

  // Held under a year: 10,000 gain at 20% is 2,000, and 4% cess makes it 2,080.
  await page.goto('/#/invest/tax');
  await expect(main).toContainText('₹2,080');
  const csv = await app.download(app.button('All gains'));
  expect(csv.name).toBe('capital-gains-FY2026-27.csv');
  expect(csv.content.toString()).toContain('Infosys');
});

test('a fixed deposit grows by itself and can be closed', async ({ app, page }) => {
  await app.createVault();
  await app.tab('Invest');
  await app.button('Add one').click();
  await app.field('Type').selectOption('FD');
  await app.field('Name').fill('SBI fixed deposit');
  await app.field('Amount').fill('100000');
  await app.field('Started on').fill('2025-12-29');
  await app.field('Rate (% a year)').fill('7.3');
  await app.field('Matures on').fill('2027-12-29');
  await app.save();

  // One year at 7.3%, added every three months: 1,00,000 × 1.01825⁴.
  await app.button(/SBI fixed deposit/).click();
  const main = page.getByRole('main');
  await expect(main).toContainText('₹1,07,502');

  await app.button('Close it').click();
  await app.save();
  await app.tab('Invest');
  await expect(main).toContainText('Sold or closed');
  await expect(main).toContainText('No investments yet');
});
