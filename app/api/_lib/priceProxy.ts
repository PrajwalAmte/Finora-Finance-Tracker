/**
 * Price relay, served as Vercel Functions on the app's own domain:
 *
 *   GET  /api/amfi     → AMFI's daily NAV file (identical for everyone; CDN-cached 6 h)
 *   POST /api/shares   → prices for a list of Yahoo symbols: ["INFY.NS", …] → {"INFY.NS": [price, unix time], …}
 *
 * The symbols travel in the request body, not the address, because hosts log addresses. The app
 * mixes in shares the person does not own (src/market/shareGroups.ts), so even this relay cannot
 * tell which are theirs.
 *
 * Browsers cannot call AMFI or Yahoo directly (no CORS headers). Nothing else is
 * relayed: no arbitrary URLs, no request headers or cookies forwarded, and nothing is stored or logged.
 * Files under api/_lib are not exposed as functions by Vercel.
 */

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;
type Quotes = Record<string, [price: number, time: number]>;

const AMFI_URL = 'https://portal.amfiindia.com/spages/NAVAll.txt';
const YAHOO_URL = (symbols: string[]) => `https://query1.finance.yahoo.com/v7/finance/spark?interval=1d&range=1d&symbols=${encodeURIComponent(symbols.join(','))}`;
/** Yahoo refuses more than this in one call. */
const YAHOO_LIMIT = 20;
const MAX_SYMBOLS = 200;
/** NSE/BSE tickers and indices: INFY.NS, NIFTYBEES.NS, RELIANCE.BO, ^NSEI, M&M.NS, BAJAJ-AUTO.NS */
const SYMBOL = /^[A-Z0-9^][A-Z0-9.&^-]{0,24}$/;
const UPSTREAM_HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; FinoraPrices/1.0)', Accept: '*/*' };

function plain(status: number, message: string): Response {
  return new Response(message, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' } });
}

async function amfi(fetcher: Fetcher): Promise<Response> {
  const res = await fetcher(AMFI_URL, { headers: UPSTREAM_HEADERS });
  if (!res.ok) return plain(502, `Upstream returned ${res.status}`);
  const ttl = 6 * 3600;
  return new Response(res.body, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      // s-maxage: Vercel's CDN answers repeat requests itself, so the function and AMFI are hit rarely.
      'Cache-Control': `public, max-age=${ttl}, s-maxage=${ttl}, stale-while-revalidate=${ttl}`,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

/** The symbols asked for, or null if the body is anything but a short list of tickers. */
async function readSymbols(request: Request): Promise<string[] | null> {
  try {
    const body: unknown = JSON.parse(await request.text());
    if (!Array.isArray(body) || !body.length || body.length > MAX_SYMBOLS) return null;
    return body.every((s): s is string => typeof s === 'string' && SYMBOL.test(s)) ? [...new Set(body)] : null;
  } catch {
    return null;
  }
}

async function yahoo(symbols: string[], fetcher: Fetcher): Promise<Quotes> {
  const res = await fetcher(YAHOO_URL(symbols), { headers: UPSTREAM_HEADERS });
  if (!res.ok) throw new Error(`Upstream returned ${res.status}`);
  const json = await res.json() as {
    spark?: { result?: { symbol: string; response?: { meta?: { regularMarketPrice?: number; regularMarketTime?: number } }[] }[] | null };
  };
  const quotes: Quotes = {};
  for (const { symbol, response } of json.spark?.result ?? []) {
    const { regularMarketPrice: price, regularMarketTime: time } = response?.[0]?.meta ?? {};
    if (price && time) quotes[symbol] = [price, time];
  }
  return quotes;
}

async function shares(request: Request, fetcher: Fetcher): Promise<Response> {
  const symbols = await readSymbols(request);
  if (!symbols) return plain(400, 'Bad symbols');
  const calls: Promise<Quotes>[] = [];
  for (let i = 0; i < symbols.length; i += YAHOO_LIMIT) calls.push(yahoo(symbols.slice(i, i + YAHOO_LIMIT), fetcher));
  // One failed call must not lose the prices the others returned.
  const answered = (await Promise.allSettled(calls)).flatMap(r => (r.status === 'fulfilled' ? [r.value] : []));
  if (!answered.length) return plain(502, 'Upstream unreachable');
  return Response.json(Object.assign({}, ...answered), { headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

/**
 * Route one request. Browsers tag every request with Sec-Fetch-Site; anything a page on another
 * site sends is refused, so other websites cannot use this as their price feed. (Older browsers
 * omit the header and are allowed.)
 */
export async function routePriceRequest(request: Request, fetcher: Fetcher = fetch): Promise<Response> {
  const site = request.headers.get('Sec-Fetch-Site');
  if (site && site !== 'same-origin' && site !== 'none') return plain(403, 'Forbidden');

  const path = new URL(request.url).pathname.replace(/\/+$/, '');
  const route = { '/api/amfi': 'GET', '/api/shares': 'POST' }[path];
  if (!route) return plain(404, 'Not found');
  if (request.method !== route) return plain(405, 'Method not allowed');
  try {
    return await (path === '/api/amfi' ? amfi(fetcher) : shares(request, fetcher));
  } catch {
    return plain(502, 'Upstream unreachable');
  }
}
