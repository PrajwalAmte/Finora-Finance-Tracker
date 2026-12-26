import { describe, expect, it } from 'vitest';
import { routePriceRequest } from './priceProxy';

const req = (path: string, init: { site?: string | null; method?: string; body?: string } = {}) => {
  const headers: Record<string, string> = {};
  if (init.site !== null) headers['Sec-Fetch-Site'] = init.site ?? 'same-origin';
  return new Request(`https://finora.vercel.app${path}`, { method: init.method ?? 'GET', headers, body: init.body });
};
const ask = (symbols: unknown) => req('/api/shares', { method: 'POST', body: JSON.stringify(symbols) });
const spark = (...quotes: [string, number?][]) => JSON.stringify({
  spark: { result: quotes.map(([symbol, regularMarketPrice]) => ({ symbol, response: [{ meta: { regularMarketPrice, regularMarketTime: 1798106887 } }] })) },
});

function upstream(body = 'ok', status = 200) {
  const calls: string[] = [];
  const fetcher = async (url: string) => {
    calls.push(url);
    return new Response(body, { status });
  };
  return { calls, fetcher };
}

describe('routePriceRequest', () => {
  it('relays the AMFI file with CDN caching', async () => {
    const u = upstream('Scheme Code;...');
    const res = await routePriceRequest(req('/api/amfi'), u.fetcher);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('Scheme Code;...');
    expect(u.calls).toEqual(['https://portal.amfiindia.com/spages/NAVAll.txt']);
    expect(res.headers.get('Cache-Control')).toContain('s-maxage=21600');
  });

  it('returns price and time for each symbol Yahoo knows', async () => {
    const u = upstream(spark(['M&M.NS', 3442], ['OLD.NS']));
    const res = await routePriceRequest(ask(['M&M.NS', 'OLD.NS', 'M&M.NS']), u.fetcher);
    expect(await res.json()).toEqual({ 'M&M.NS': [3442, 1798106887] });
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(u.calls).toEqual(['https://query1.finance.yahoo.com/v7/finance/spark?interval=1d&range=1d&symbols=M%26M.NS%2COLD.NS']);
  });

  it('asks Yahoo for 20 at a time and keeps what arrived when one call fails', async () => {
    let n = 0;
    const res = await routePriceRequest(ask(Array.from({ length: 45 }, (_, i) => `S${i}.NS`)), async () => (++n === 2 ? new Response('', { status: 500 }) : new Response(spark([`S${n}.NS`, n]))));
    expect(n).toBe(3);
    expect(Object.keys(await res.json() as object)).toEqual(['S1.NS', 'S3.NS']);
  });

  it('accepts nothing but a short list of tickers', async () => {
    const u = upstream();
    for (const bad of [[], {}, 'INFY.NS', null, [1], ['../admin'], ['https://evil.com'], ['A,B'], ['A'.repeat(30)], Array.from({ length: 201 }, (_, i) => `S${i}.NS`)]) {
      expect((await routePriceRequest(ask(bad), u.fetcher)).status, JSON.stringify(bad)).toBe(400);
    }
    expect((await routePriceRequest(req('/api/shares', { method: 'POST', body: '{' }), u.fetcher)).status).toBe(400);
    expect(u.calls).toHaveLength(0);
  });

  it('refuses requests from other websites, other paths and other methods', async () => {
    const u = upstream();
    expect((await routePriceRequest(req('/api/amfi', { site: 'cross-site' }), u.fetcher)).status).toBe(403);
    expect((await routePriceRequest(req('/api/amfi', { site: 'same-site' }), u.fetcher)).status).toBe(403);
    expect((await routePriceRequest(req('/api/other'), u.fetcher)).status).toBe(404);
    expect((await routePriceRequest(req('/api/amfi', { method: 'POST' }), u.fetcher)).status).toBe(405);
    expect((await routePriceRequest(req('/api/shares'), u.fetcher)).status).toBe(405);
    expect(u.calls).toHaveLength(0);
    // Older browsers without Fetch Metadata still work.
    expect((await routePriceRequest(req('/api/amfi', { site: null }), u.fetcher)).status).toBe(200);
  });

  it('reports upstream failures as 502', async () => {
    expect((await routePriceRequest(req('/api/amfi'), upstream('', 503).fetcher)).status).toBe(502);
    expect((await routePriceRequest(req('/api/amfi'), async () => { throw new Error('down'); })).status).toBe(502);
    expect((await routePriceRequest(ask(['INFY.NS']), upstream('', 503).fetcher)).status).toBe(502);
  });
});
