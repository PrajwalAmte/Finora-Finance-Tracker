import { type FinoraApp, expect, test } from './app';

const HOLDINGS = 'Instrument,Qty.,Avg. cost,LTP\nINFY,10,1400,1500\nTCS,5,3000,4000\n';

async function importFile(app: FinoraApp, csv: string) {
  await app.page.goto('/#/invest/import');
  await app.chooseFile('Choose file', 'holdings.csv', csv);
  await app.field('Which broker is this file from?').selectOption('Zerodha');
}

test('a broker file adds holdings once, and asks about what is no longer in it', async ({ app, page }) => {
  await app.createVault();
  const main = page.getByRole('main');
  await importFile(app, HOLDINGS);
  await app.button('Import 2').click();
  await app.told('Imported: 2 new');
  await expect(main).toContainText('₹35,000');

  await importFile(app, HOLDINGS);
  await app.button('Import 2').click();
  await app.told('Imported: 0 new');
  await expect(main).toContainText('₹35,000');

  await importFile(app, HOLDINGS.split('\n').slice(0, 2).join('\n'));
  await expect(main).toContainText('Not in this file');
  await app.button(/TCS/).click();
  await app.button('Import 1').click();
  await app.told('1 sold');
  await expect(main).toContainText('₹15,000');
  await app.undo();
  await expect(main).toContainText('₹35,000');
});

test('a file that is not a holdings file is refused with a reason', async ({ app, page }) => {
  await app.createVault();
  await page.goto('/#/invest/import');
  await app.chooseFile('Choose file', 'notes.csv', 'hello,world\n1,2\n');
  await app.told('Could not find a holdings table');
});
