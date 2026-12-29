import { expect, test } from './app';

test.use({ serviceWorkers: 'allow' });

test('after the first visit it opens and saves with no internet', async ({ app, context, page }) => {
  await app.createVault();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await context.setOffline(true);
  await app.reopen();
  await app.field('Quick add an expense').fill('200 chai upi');
  await app.button('Add').click();
  await app.reopen();
  await app.tab('Spend');
  await expect(page.getByText('Chai', { exact: true })).toBeVisible();
  for (const [path, title] of [['invest/import', 'Import investments'], ['invest/tax', 'Capital gains tax'], ['plan', 'Plan'], ['settings', 'Settings'], ['privacy', 'Where your data is']]) {
    await page.goto(`/#/${path}`);
    await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  }
});
