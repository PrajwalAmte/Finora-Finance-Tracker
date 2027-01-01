import type { Page } from '@playwright/test';
import { expect, test } from './app';

const fitsTheScreen = (page: Page) => page.evaluate(() => {
  const wide = [document.documentElement, ...document.querySelectorAll<HTMLElement>('main, [role=dialog], [role=dialog] > div')];
  return wide.every(e => e.scrollWidth <= e.clientWidth + 1);
});

test('every feature on the list opens its screen', async ({ app, page }) => {
  await app.openSample();
  await page.goto('/#/features');
  const rows = page.getByRole('main').getByRole('button');
  await expect(rows.first()).toBeVisible();
  const count = await rows.count();
  expect(count).toBeGreaterThan(15);
  for (let i = 0; i < count; i++) {
    const name = (await rows.nth(i).innerText()).split('\n')[0];
    await rows.nth(i).click();
    await expect(page.getByRole('heading', { name: 'Everything Finora can do' }), name).toBeHidden();
    await expect(page.getByRole('heading', { level: 1 }).first(), name).toBeVisible();
    expect(await fitsTheScreen(page), `${name} fits the screen`).toBe(true);
    await page.goto('/#/features');
    await expect(rows.nth(i)).toBeVisible();
  }
});

test('hiding amounts hides them on every screen', async ({ app, page }) => {
  await app.openSample();
  const main = page.getByRole('main');
  const amount = /₹\s?\d[\d,.]*/;
  await expect(main).toContainText(amount);
  await app.button('Hide amounts').click();
  for (const tab of ['Home', 'Invest', 'Spend', 'Loans', 'Plan'] as const) {
    await app.tab(tab);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(app.button('Show amounts')).toBeVisible();
    await expect(main, tab).not.toContainText(amount);
  }
  for (const [tab, row] of [['Invest', /Parag|Nifty|Infosys|HDFC/], ['Spend', /^HDFC Millennia/], ['Loans', /loan/i]] as const) {
    await app.tab(tab);
    await main.getByRole('button', { name: row }).first().click();
    await expect(app.button('Delete')).toBeVisible();
    await expect(main, `one of ${tab}`).not.toContainText(amount);
  }
});

test('home compares last month with this month, for everyone and for one person', async ({ app, page }) => {
  await app.openSample();
  const months = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Last month vs this month' }) });
  await expect(months).toContainText('Net worth');
  const everyone = await months.innerText();
  await app.button(/^Rohan/).click();
  await expect(months).not.toHaveText(everyone);
  expect(await fitsTheScreen(page)).toBe(true);
});

test('the sample saves nothing', async ({ app, page }) => {
  await app.openSample();
  await app.field('Quick add an expense').fill('200 chai upi');
  await app.button('Add').click();
  await app.told('₹200');
  expect(await app.stored()).not.toContain('vault.bin');
  await page.reload();
  await expect(app.button('Create my vault')).toBeVisible();
});
