import { expect, test } from './app';

const FILE_PASSPHRASE = 'only for this file';

test('a backup moves everything to a new phone, and only its own passphrase opens it', async ({ app, page }) => {
  await app.createVault('Asha');
  await app.field('Quick add an expense').fill('200 chai upi');
  await app.button('Add').click();
  await page.goto('/#/settings/backup');
  await app.field('Passphrase for this file').fill(FILE_PASSPHRASE);
  await app.field('Type it again').fill(FILE_PASSPHRASE);
  const backup = await app.download(app.button('Save encrypted backup'));
  expect(backup.name).toBe('finora-2026-12-29.finora');
  expect(backup.content.toString('latin1').toLowerCase()).not.toContain('chai');

  await page.goto('/privacy.html');
  await page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase('Disc');
    req.onsuccess = resolve;
    req.onerror = () => reject(req.error ?? new Error('not deleted'));
  }));
  await page.goto('/');
  await app.button('I already use Finora').click();
  await app.button(/From a backup file/).click();
  await app.chooseFile('Choose file', backup.name, backup.content);
  await app.field('Passphrase used for that file').fill('something else');
  await app.button('Open backup').click();
  await app.told('Wrong passphrase for this file');
  await app.field('Passphrase used for that file').fill(FILE_PASSPHRASE);
  await app.button('Open backup').click();
  await app.finishSetup('a new phone passphrase');
  await expect(page.getByRole('heading', { name: 'Asha' })).toBeVisible();
  await app.tab('Spend');
  await expect(page.getByText('Chai', { exact: true })).toBeVisible();
});

test('the Excel report and the family emergency file are saved', async ({ app, page }) => {
  await app.openSample();
  await page.goto('/#/settings');
  const excel = await app.download(app.button(/Export to Excel/));
  expect(excel.name).toBe('finora-2026-12-29.xlsx');
  expect(excel.content.subarray(0, 2).toString()).toBe('PK');
  await app.button(/Family emergency file/).click();
  const pdf = await app.download(app.sheet.getByRole('button').last());
  expect(pdf.name).toBe('family-emergency-file-2026-12-29.pdf');
  expect(pdf.content.subarray(0, 4).toString()).toBe('%PDF');
});
