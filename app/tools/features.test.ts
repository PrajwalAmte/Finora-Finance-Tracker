import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { sampleVault } from '../src/demo/sample';
import { emptyVault } from '../src/vault/schema';
import { featureRoute, features, searchFeatures } from '../src/ui/features';

const read = (f: string) => readFileSync(join(__dirname, '../src/ui', f), 'utf8');

describe('features', () => {
  it('each lead to a page that exists, with or without data', () => {
    const paths = [...read('App.tsx').matchAll(/<Route path="([^"*]+)"/g)].map(m => new RegExp(`^${m[1].replace(/:id/g, '[^/]+')}$`));
    for (const data of [emptyVault('d'), sampleVault()]) {
      for (const f of features()) {
        const path = featureRoute(f, data).split('?')[0];
        expect(paths.some(p => p.test(path)), `${f.id} → ${path}`).toBe(true);
      }
    }
  });

  it('only ask pages to open forms those pages know', () => {
    const page: Record<string, string> = { '/invest': 'Invest', '/plan': 'Plan', '/loans': 'Loans', '/spend': 'Spend', '/settings': 'Settings' };
    for (const f of features()) {
      const [path, query] = featureRoute(f, emptyVault('d')).split('?open=');
      if (!query) continue;
      const source = read(`pages/${page[path]}.tsx`);
      expect(source.includes(`what === '${query}'`) || source.includes(`id="settings-${query}"`), `${f.id} → ${query}`).toBe(true);
    }
  });

  it('are found by the words people use', () => {
    const ids = (q: string) => searchFeatures(q).map(f => f.id);
    expect(ids('tax')).toEqual(expect.arrayContaining(['gains', 'harvest']));
    expect(ids('budget')).toEqual(['safe']);
    expect(ids('nominee')).toEqual(['emergency']);
    expect(ids('credit card')).toEqual(['cards']);
    expect(ids('zerodha')).toEqual(['import']);
    expect(ids('  ')).toEqual([]);
  });

  it('are explained in one short sentence', () => {
    for (const f of features()) {
      expect(f.title.length, f.title).toBeLessThanOrEqual(30);
      expect(f.body.length, f.body).toBeLessThanOrEqual(85);
    }
  });

  it('offer cloud sync only where a cloud service is set up', async () => {
    expect(features().some(f => f.id === 'cloud')).toBe(false);
    vi.stubEnv('VITE_DROPBOX_APP_KEY', 'test');
    vi.resetModules();
    const fresh = await import('../src/ui/features');
    expect(fresh.features().some(f => f.id === 'cloud')).toBe(true);
    vi.unstubAllEnvs();
  });
});
