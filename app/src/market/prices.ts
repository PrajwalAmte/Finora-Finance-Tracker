import { getText } from '../platform/net';
import { readCache, writeCache } from '../platform/files';
import { price } from '../domain/money';
import { nowStamp, stampDate, today, toISODate } from '../domain/dates';
import { live, touch } from '../domain/records';
import type { Holding, VaultData } from '../domain/types';
import { lookup, parseNavAll, type NavIndex, type NavLookup } from './amfi';
import { mixIn, yahooSymbol } from './shareGroups';

const NAV_CACHE = 'amfi-nav.json';

let memo: { index: NavIndex; lookup: NavLookup } | null = null;

/** Cached NAV index; fetched at most once a day. The cache is public data and stays unencrypted. */
export async function navIndex(force = false): Promise<NavLookup> {
  if (!force && memo && stampDate(memo.index.fetchedAt) === today()) return memo.lookup;
  if (!force && !memo) {
    const cached = await readCache(NAV_CACHE);
    if (cached) {
      const index = JSON.parse(cached) as NavIndex;
      memo = { index, lookup: lookup(index) };
      if (stampDate(index.fetchedAt) === today()) return memo.lookup;
    }
  }
  try {
    const text = await getText('/api/amfi', {
      to: 'AMFI', why: 'Today’s prices for every mutual fund', sent: 'Nothing about you. The same file is downloaded for everyone.',
    });
    const index = parseNavAll(text, nowStamp());
    if (index.schemes.length < 100) throw new Error('AMFI returned an unexpected file');
    memo = { index, lookup: lookup(index) };
    await writeCache(NAV_CACHE, JSON.stringify(index)).catch(() => {});
    return memo.lookup;
  } catch (e) {
    // Offline: keep using yesterday's (or older) NAVs.
    if (memo) return memo.lookup;
    throw e;
  }
}

/** The relay's limit for one request. */
const PER_REQUEST = 200;

/** Prices by Yahoo symbol. Asks for each share's whole group, never for the share alone. */
async function sharePrices(owned: string[]): Promise<Map<string, { price: number; date: string }>> {
  const { symbols, exposed } = mixIn(owned);
  const note = {
    to: 'Yahoo Finance',
    why: 'Prices of shares and ETFs',
    sent: `${symbols.length} symbols. ${exposed.length < symbols.length ? 'Yours are mixed with others of similar size, and nothing says which are yours.' : ''}${exposed.length ? ` Not on Finora’s list, so not hidden: ${exposed.join(', ')}.` : ''} Never how much you hold.`.replace(/ +/g, ' '),
  };
  const found = new Map<string, { price: number; date: string }>();
  for (let i = 0; i < symbols.length; i += PER_REQUEST) {
    const text = await getText('/api/shares', note, { method: 'POST', body: JSON.stringify(symbols.slice(i, i + PER_REQUEST)) });
    for (const [symbol, [p, time]] of Object.entries(JSON.parse(text) as Record<string, [price: number, time: number]>)) {
      found.set(symbol, { price: p, date: toISODate(new Date(time * 1000)) });
    }
  }
  return found;
}

interface RefreshResult {
  data: VaultData;
  updated: number;
  failed: string[];
}

/** Update every holding's price: AMFI for mutual funds (by scheme code or ISIN), Yahoo for listed symbols. */
export async function refreshPrices(data: VaultData): Promise<RefreshResult> {
  const holdings = live(data.holdings);
  const failed: string[] = [];
  const updates = new Map<string, Holding>();

  const funds = holdings.filter(h => h.type === 'MUTUAL_FUND' || (!h.symbol && (h.schemeCode || h.isin)));
  if (funds.length) {
    try {
      const nav = await navIndex();
      for (const h of funds) {
        const s = (h.schemeCode && nav.byCode.get(h.schemeCode)) || (h.isin && nav.byIsin.get(h.isin.toUpperCase()));
        if (!s) {
          failed.push(h.name);
          continue;
        }
        updates.set(h.id, touch(h, { currentPrice: price(s.nav), priceDate: s.date, schemeCode: h.schemeCode ?? s.code }));
      }
    } catch {
      failed.push(...funds.map(f => f.name));
    }
  }

  const listed = holdings.filter(h => h.symbol && !updates.has(h.id) && !funds.includes(h));
  if (listed.length) {
    try {
      const prices = await sharePrices(listed.map(h => yahooSymbol(h.symbol!)));
      for (const h of listed) {
        const q = prices.get(yahooSymbol(h.symbol!));
        if (q) updates.set(h.id, touch(h, { currentPrice: price(q.price), priceDate: q.date }));
        else failed.push(h.name);
      }
    } catch {
      failed.push(...listed.map(h => h.name));
    }
  }

  return {
    data: {
      ...data,
      holdings: data.holdings.map(h => updates.get(h.id) ?? h),
      settings: { ...data.settings, lastPriceRefreshAt: nowStamp(), updatedAt: data.settings.updatedAt },
    },
    updated: updates.size,
    failed,
  };
}
