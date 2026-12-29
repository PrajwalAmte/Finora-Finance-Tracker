import { readFileSync } from 'node:fs';
import { expect, test as base, type Locator, type Page } from '@playwright/test';

export { expect };

export const PASSPHRASE = 'my dosa is always crispy';
export const NOW = '2026-12-29T10:00:00+05:30';

type Tab = 'Home' | 'Invest' | 'Spend' | 'Loans' | 'Plan';

/** AMFI's daily file: two funds the tests use, and enough others for the app to accept it. */
const AMFI = [
  'Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Plan;Option;Net Asset Value;Date',
  'Open Ended Schemes(Equity Scheme - Flexi Cap Fund)',
  'PPFAS Mutual Fund',
  '122639;INF879O01027;-;Parag Parikh Flexi Cap Fund;Direct Plan;Growth;90.0000;28-Dec-2026',
  ...Array.from({ length: 120 }, (_, i) => `${200000 + i};INF000X${String(i).padStart(5, '0')};-;Test Fund ${i};Direct Plan;Growth;10.0000;28-Dec-2026`),
].join('\n');

const SHARE_PRICES: Record<string, [number, number]> = { 'INFY.NS': [1600, Date.parse(NOW) / 1000], 'TCS.NS': [4000, Date.parse(NOW) / 1000] };

/** What a person does with Finora, by the words they see on the screen. */
export class FinoraApp {
  /** Bodies sent to Finora's own price relay. */
  readonly sharesAsked: string[][] = [];
  constructor(readonly page: Page) {}

  button(name: string | RegExp, within: Page | Locator = this.page) {
    return within.getByRole('button', { name, exact: typeof name === 'string' });
  }

  field(label: string | RegExp) {
    return this.page.getByLabel(label, { exact: typeof label === 'string' });
  }

  get sheet() {
    return this.page.getByRole('dialog').last();
  }

  async tab(name: Tab) {
    await this.page.getByRole('link', { name, exact: true }).click();
  }

  async told(text: string | RegExp) {
    await expect(this.page.getByRole('status').filter({ hasText: text })).toBeVisible();
  }

  async undo() {
    await this.button('Undo').last().click();
  }

  /** Save the open sheet and wait for it to close. */
  async save() {
    await this.button('Save', this.sheet).click();
    await expect(this.page.getByRole('dialog')).toHaveCount(0);
  }

  async chooseFile(button: string, name: string, content: string | Buffer) {
    const chooser = this.page.waitForEvent('filechooser');
    await this.button(button).click();
    await (await chooser).setFiles({ name, mimeType: name.endsWith('.csv') ? 'text/csv' : 'application/octet-stream', buffer: Buffer.from(content) });
  }

  /** Download what a button saves. The share sheet is a phone feature the test browser cannot use. */
  async download(button: Locator) {
    await this.page.evaluate(() => Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true }));
    const saved = this.page.waitForEvent('download');
    await button.click();
    const file = await saved;
    return { name: file.suggestedFilename(), content: readFileSync(await file.path()) };
  }

  async openSample() {
    await this.page.goto('/');
    await this.button('Look around with sample data').click();
    await expect(this.page.getByText('Sample data. Nothing is saved.')).toBeVisible();
  }

  /** From the passphrase step to the open vault. Returns the recovery code. */
  async finishSetup(passphrase = PASSPHRASE) {
    await this.field('Passphrase').fill(passphrase);
    await this.field('Type it again').fill(passphrase);
    await this.button('Continue').click();
    await expect(this.page.getByRole('heading', { name: 'Your recovery code' })).toBeVisible();
    const groups = await this.page.locator('.font-mono span').allInnerTexts();
    await this.field(/To confirm, type the last group/).fill(groups[groups.length - 1]);
    await this.button('I’ve saved it').click();
    await expect(this.page.getByRole('link', { name: 'Home', exact: true })).toBeVisible();
    return groups.join('-');
  }

  async createVault(name = 'Asha') {
    await this.page.goto('/');
    await this.button('Create my vault').click();
    await this.field('Your name').fill(name);
    return this.finishSetup();
  }

  async lock() {
    await this.tab('Home');
    await this.button('Settings').click();
    await this.button('Lock now').click();
    await expect(this.page.getByText('Vault locked')).toBeVisible();
  }

  async unlock(passphrase = PASSPHRASE) {
    await this.field('Passphrase').fill(passphrase);
    await this.button('Unlock').click();
  }

  /** Changes are written 0.6 seconds after the last one, or at once when the app goes to the background. */
  async reopen() {
    await this.page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await this.page.waitForTimeout(300);
    await this.page.reload();
    await this.unlock();
    await expect(this.page.getByRole('link', { name: 'Home', exact: true })).toBeVisible();
  }

  /** Everything Finora has stored in this browser, as one text. */
  stored() {
    return this.page.evaluate(async () => {
      if (!(await indexedDB.databases()).some(d => d.name === 'Disc')) return '';
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('Disc');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('no storage'));
      });
      const files = await new Promise<{ path: string; content: string }[]>(resolve => {
        const req = db.transaction('FileStorage').objectStore('FileStorage').getAll();
        req.onsuccess = () => resolve(req.result as { path: string; content: string }[]);
      });
      db.close();
      return files.map(f => {
        try {
          return `${f.path} ${f.content} ${atob(f.content)}`;
        } catch {
          return `${f.path} ${f.content}`;
        }
      }).join('\n') + JSON.stringify({ ...localStorage, ...sessionStorage });
    });
  }

  /** Start on a phone that already has a vault saved by the version released on 27 December 2026. */
  async startWithReleasedVault() {
    const files = JSON.parse(readFileSync(new URL('./fixtures/released-vault.json', import.meta.url), 'utf8')) as unknown[];
    await this.page.goto('/privacy.html');
    await this.page.evaluate(async rows => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('Disc', 1);
        req.onupgradeneeded = () => { req.result.createObjectStore('FileStorage', { keyPath: 'path' }).createIndex('by_folder', 'folder'); };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('no storage'));
      });
      await new Promise<void>(resolve => {
        const tx = db.transaction('FileStorage', 'readwrite');
        rows.forEach(r => tx.objectStore('FileStorage').put(r));
        tx.oncomplete = () => resolve();
      });
      db.close();
    }, files);
    await this.page.goto('/');
  }
}

/**
 * Every test runs on 29 December 2026, with made-up prices, and fails if the app logs an error or
 * contacts anyone but its own website.
 */
export const test = base.extend<{ app: FinoraApp }>({
  app: async ({ page, baseURL }, run) => {
    const app = new FinoraApp(page);
    const problems: string[] = [];
    page.on('pageerror', e => problems.push(`Error on the page: ${e.message}`));
    page.on('console', m => { if (m.type() === 'error') problems.push(`Error in the console: ${m.text()}`); });
    page.on('request', r => { if (/^https?:/.test(r.url()) && !r.url().startsWith(`${baseURL}/`)) problems.push(`Request to ${r.url()}`); });
    await page.clock.setFixedTime(NOW);
    await page.route('**/api/amfi', route => route.fulfill({ body: AMFI, contentType: 'text/plain' }));
    await page.route('**/api/shares', route => {
      const symbols = route.request().postDataJSON() as string[];
      app.sharesAsked.push(symbols);
      return route.fulfill({ json: Object.fromEntries(symbols.filter(s => s in SHARE_PRICES).map(s => [s, SHARE_PRICES[s]])) });
    });
    await run(app);
    expect(problems).toEqual([]);
  },
});
