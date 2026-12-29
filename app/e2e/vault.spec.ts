import { PASSPHRASE, expect, test } from './app';

test('a vault opens with its passphrase only, and keeps what was added', async ({ app, page }) => {
  await app.createVault('Asha');
  await expect(page.getByRole('heading', { name: 'Asha' })).toBeVisible();
  await app.field('Quick add an expense').fill('200 chai upi');
  await app.button('Add').click();
  await app.told('₹200');

  await app.lock();
  await app.unlock('not my passphrase');
  await expect(page.getByText('That passphrase is not correct')).toBeVisible();
  await app.unlock();
  await app.tab('Spend');
  await expect(page.getByText('Chai', { exact: true })).toBeVisible();

  await app.reopen();
  await app.tab('Spend');
  await expect(page.getByText('Chai', { exact: true })).toBeVisible();
});

test('nothing typed can be read from the phone’s storage', async ({ app, page }) => {
  await app.createVault('Asha Kulkarni');
  await app.field('Quick add an expense').fill('200 secretchai upi');
  await app.button('Add').click();
  await app.reopen();
  await app.tab('Spend');
  await expect(page.getByText('Secretchai', { exact: true })).toBeVisible();
  const stored = (await app.stored()).toLowerCase();
  expect(stored).toContain('vault.bin');
  for (const typed of ['secretchai', 'kulkarni', PASSPHRASE]) expect(stored).not.toContain(typed);
});

test('the recovery code opens the vault and a new passphrase replaces the old one', async ({ app, page }) => {
  const code = await app.createVault();
  await app.lock();
  await app.button('Forgot passphrase? Use recovery code').click();
  await app.field('Recovery code').fill(code.toLowerCase());
  await app.button('Unlock').click();
  await expect(page.getByRole('heading', { name: 'Choose a new passphrase' })).toBeVisible();
  await app.field('Passphrase').fill('idli for breakfast');
  await app.field('Type it again').fill('idli for breakfast');
  await app.button('Save passphrase').click();
  await app.told('New passphrase saved');

  await app.lock();
  await app.unlock();
  await expect(page.getByText('That passphrase is not correct')).toBeVisible();
  await app.unlock('idli for breakfast');
  await app.tab('Home');
  await expect(page.getByRole('heading', { name: 'Asha' })).toBeVisible();
});

test('it locks by itself after the chosen time in the background', async ({ app, page }) => {
  await app.createVault();
  const show = (state: string) => page.evaluate(s => {
    Object.defineProperty(document, 'visibilityState', { value: s, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
  await show('hidden');
  await page.clock.setFixedTime('2026-12-29T10:01:00+05:30');
  await show('visible');
  await expect(page.getByText('Vault locked')).toBeHidden();
  await show('hidden');
  await page.clock.setFixedTime('2026-12-29T10:30:00+05:30');
  await show('visible');
  await expect(page.getByText('Vault locked')).toBeVisible();
});

test('a vault saved by the released version opens with everything in it', async ({ app, page }) => {
  await app.startWithReleasedVault();
  await app.unlock();
  await expect(page.getByRole('heading', { name: 'Asha' })).toBeVisible();

  await app.tab('Invest');
  await expect(page.getByText('₹1,95,000')).toBeVisible();
  for (const name of ['Parag Parikh Flexi Cap', 'Infosys', 'SBI fixed deposit']) await expect(page.getByText(name).first()).toBeVisible();

  // One EMI fell due since: 4,50,000 at 9% a year is 3,375 of interest, so 7,004 comes off.
  await app.tab('Loans');
  await expect(page.getByText('₹4,42,996').first()).toBeVisible();

  await app.reopen();
  await app.tab('Invest');
  await expect(page.getByText('₹1,95,000')).toBeVisible();
});

test('a phone whose storage cannot be read is never offered a new vault', async ({ app, page }) => {
  await page.addInitScript(() => { IDBFactory.prototype.open = () => { throw new Error('storage lost'); }; });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Could not open your data' })).toBeVisible();
  await expect(app.button('Create my vault')).toBeHidden();
});

test.describe('Safari on an iPhone', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1' });

  test('asks to be added to the Home Screen before a vault can be made', async ({ app, page }) => {
    await page.goto('/');
    await app.button('Create my vault').click();
    await expect(page.getByRole('heading', { name: 'Add Finora to your Home Screen' })).toBeVisible();
    await app.button('Back').click();
    await expect(app.button('Look around with sample data')).toBeVisible();
  });
});
