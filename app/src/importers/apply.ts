import { D, Decimal, dec, price, units } from '../domain/money';
import { addDays, daysBetween, today, type ISODate } from '../domain/dates';
import { create, live, stableHash, touch, tombstone, upsertMany } from '../domain/records';
import { computePosition } from '../domain/portfolio';
import type { Entry, Holding, Sip, TaxClass, Txn, VaultData } from '../domain/types';
import { learn, suggestCategory } from '../capture/categorize';
import type { NavLookup } from '../market/amfi';
import { isinOf, symbolOf } from '../market/isin';
import type { ParsedBankTxn, ParsedHolding, ParsedTxn, StatementPreview } from './types';

interface ApplyStatementResult {
  data: VaultData;
  holdingsAdded: number;
  holdingsUpdated: number;
  holdingsSold: number;
  txnsAdded: number;
  estimatesReplaced: number;
  typedReplaced: number;
  sipsCreated: number;
}

function guessTaxClass(h: ParsedHolding): TaxClass {
  if (h.type === 'BOND' || h.type === 'FD') return 'DEBT';
  if (h.type === 'GOLD' || h.type === 'OTHER') return 'OTHER';
  if (h.type === 'MUTUAL_FUND') {
    const n = h.name.toLowerCase();
    if (/\b(liquid|overnight|money market|gilt|debt|bond|corporate|banking & psu|banking and psu|credit risk|duration|floater|treasury|income fund|fixed maturity|fmp)\b/.test(n)) return 'DEBT';
    if (/\b(gold|silver|international|overseas|nasdaq|us equity|global|fund of funds?|fof)\b/.test(n)) return 'OTHER';
  }
  return 'EQUITY';
}

function holdingKey(ownerId: string, h: ParsedHolding): string {
  const ident = h.isin ?? (h.symbol ?? h.name).toUpperCase().replace(/\s+/g, '-');
  return `h-${ownerId}-${ident}${h.folio ? `-${h.folio.replace(/[^\w]/g, '')}` : ''}`;
}

type Named = Pick<ParsedHolding, 'isin' | 'symbol' | 'name'>;

/** NSE's symbol where it has one. Some brokers use codes of their own, or add the exchange or series. */
function nseSymbol(s: Named): string | undefined {
  return (s.isin && symbolOf(s.isin)) || s.symbol?.trim().toUpperCase().replace(/(\.(NS|BO)|-(EQ|BE|BZ))$/, '');
}

/** The same fund or share, even when one file gives only its ISIN and the other only its symbol. */
function isSame(a: Named, b: Named): boolean {
  if (a.isin && b.isin && a.isin.toUpperCase() === b.isin.toUpperCase()) return true;
  const symbol = nseSymbol(a);
  if (symbol && symbol === nseSymbol(b)) return true;
  return !(a.isin && b.isin) && a.name.toLowerCase() === b.name.toLowerCase();
}

/** Ids from the content, so importing twice adds nothing. Two equal purchases on one day (two SIPs in a fund) are numbered. */
function importIds(h: Holding, txns: ParsedTxn[]): string[] {
  const seen = new Map<string, number>();
  return txns.map(t => {
    const key = `${h.id}|${t.date}|${t.kind}|${t.units}|${t.amount}`;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    return `imp-${stableHash(n > 1 ? `${key}|${n}` : key)}`;
  });
}
/** Fund houses print "1234567 / 89" where brokers print "1234567". */
const folioNumber = (folio: string) => folio.split('/')[0].replace(/\W/g, '');

/**
 * A fund typed in by hand may have the scheme's other ISIN, or only a name. "HDFC Flexicap" is enough
 * when a single fund in the file has all of those words.
 */
function isTypedFund(h: Holding, p: ParsedHolding, file: ParsedHolding[]): boolean {
  if ((h.importSource && h.importSource !== 'WEB_V1') || h.type !== 'MUTUAL_FUND' || p.type !== 'MUTUAL_FUND') return false;
  if (h.isin || h.schemeCode) return !!h.schemeCode && h.schemeCode === p.schemeCode;
  const words = h.name.toLowerCase().split(/[^a-z0-9]+/).filter(w => w && !/^(fund|scheme|plan|option)$/.test(w));
  const fits = (x: ParsedHolding) => words.every(w => x.name.toLowerCase().replace(/[^a-z0-9]/g, '').includes(w));
  return words.length > 1 && fits(p) && file.filter(fits).every(x => x.isin === p.isin);
}

/** No statement lists a bank deposit or a provident fund, and an FD can have the same name as the bank's share. */
const listable = (data: VaultData) => live(data.holdings).filter(h => !h.deposit);

/** What Finora already has of a listed holding: every broker's, and the same folio where the file gives one. */
function findExisting(data: VaultData, ownerId: string, p: ParsedHolding, file: ParsedHolding[]): Holding[] {
  const same = listable(data).filter(h => h.ownerId === ownerId && (isSame(h, p) || isTypedFund(h, p, file)));
  const inFolio = (h: Holding) => !!p.folio && !!h.folio && folioNumber(h.folio) === folioNumber(p.folio);
  // Once a folio has its own holding, a typed one without a folio is something the person keeps apart.
  const known = same.some(inFolio);
  const folio = same.filter(h => !p.folio || inFolio(h) || (!h.folio && (h.importSource || !known)));
  if (folio.length || !p.transactions.length) return folio;
  // Older versions could put two folios of a fund in one holding.
  const ids = new Set(data.txns.map(t => t.id));
  return same.filter(h => importIds(h, p.transactions).some(id => ids.has(id)));
}

const MIN_UNITS = 0.0005;
const isAdjustment = (t: Txn) => t.id.startsWith('imp-adj-');
const isTyped = (t: Txn) => !t.id.startsWith('imp-') && !t.estimated;
const isOpening = (t: Txn) => t.id.startsWith('imp-open-');
const isHistory = (t: Txn) => t.id.startsWith('imp-') && !isAdjustment(t);
/** Fund house statements list every transaction in their period, which can be none. */
const hasHistory = (p: ParsedHolding) => p.transactions.length > 0 || !!p.openingUnits;

/** The last day before a statement's own transactions, and the units held by then. */
function openingOf(p: ParsedHolding, preview: StatementPreview, asOf: ISODate): { date: ISODate; units: Decimal } {
  const first = p.transactions.reduce((m, t) => (t.date < m ? t.date : m), asOf);
  if (!p.transactions.length) return { date: addDays(preview.periodStart ?? first, -1), units: D(p.units) };
  const bought = p.transactions.reduce((s, t) => (t.kind === 'BUY' ? s.plus(t.units) : t.kind === 'SELL' ? s.minus(t.units) : s), D(0));
  return { date: addDays(preview.periodStart ?? first, -1), units: p.historyMismatch ? D(p.units).minus(bought) : D(0) };
}

/** Entries typed in by hand that a fund statement has too, with the real date, units and NAV. */
function typedCopies(txns: Txn[], existing: Holding[], p: ParsedHolding, preview: StatementPreview, asOf: ISODate): Txn[] {
  const typed = txns.filter(isTyped);
  const covered = typed.filter(t => t.date <= asOf);
  // Everything is dated after the statement: typed in without looking up the real dates.
  if (!covered.length) return txns.some(isHistory) ? [] : typed;
  const opening = openingOf(p, preview, asOf);
  if (opening.units.lte(0.001)) return covered;
  // The statement has no dates for what was bought before it begins. The typed ones do, so they stay, unless
  // they come to more than it says and no earlier statement agreed with them, or one already has all of it.
  const unitsBefore = (list: Txn[]) => existing.reduce((s, h) => s.plus(computePosition(h, list, opening.date).units), D(0));
  const real = txns.filter(t => !isAdjustment(t) && !t.estimated);
  const tooMany = unitsBefore(real).gt(opening.units.plus(0.001));
  const alreadyThere = unitsBefore(real.filter(isHistory)).gte(opening.units.minus(0.001));
  const agreed = real.some(isHistory) || existing.some(h => h.folio && h.importSource?.startsWith('CAS_'));
  return tooMany && (alreadyThere || !agreed) ? covered : covered.filter(t => t.date > opening.date);
}

interface TypedFund {
  holding: Holding;
  entries: number;
  units: Decimal;
}

/** Funds whose typed entries a fund statement would replace, for the person to check. */
export function typedInStatement(data: VaultData, preview: StatementPreview, selected: ParsedHolding[], ownerId: string): TypedFund[] {
  const copies = new Set<Txn>();
  for (const p of selected) {
    if (!hasHistory(p)) continue;
    const existing = findExisting(data, ownerId, p, preview.holdings);
    const txns = live(data.txns).filter(t => existing.some(h => h.id === t.holdingId));
    typedCopies(txns, existing, p, preview, preview.statementDate ?? today()).forEach(t => copies.add(t));
  }
  return live(data.holdings).flatMap(holding => {
    const own = [...copies].filter(t => t.holdingId === holding.id);
    return own.length ? [{ holding, entries: own.length, units: computePosition(holding, own).units }] : [];
  });
}

/** Shares from broker files imported before Finora asked which broker they came from. */
export function withoutBroker(data: VaultData, ownerId: string): Holding[] {
  const holdings = live(data.holdings).filter(h => h.ownerId === ownerId);
  return holdings.some(h => h.broker) ? [] : holdings.filter(h => h.importSource === 'BROKER_SHEET');
}

export function nameBroker(data: VaultData, holdings: Holding[], broker: string): VaultData {
  return { ...data, holdings: upsertMany(data.holdings, holdings.map(h => touch(h, { broker }))) };
}

interface ImportOptions {
  ownerId: string;
  /** Whose account a broker file shows. Each broker's shares are a holding of their own, as tax counts them. */
  broker?: string;
  asOf?: ISODate;
}

/**
 * Compare a broker's file with that broker's holding. Units beyond it may already be in Finora with no
 * known broker (typed in, or from a depository statement), so those are matched first, whole holdings
 * before parts. `extra` is what is left to add.
 */
function placeUnits(data: VaultData, existing: Holding[], p: ParsedHolding, broker: string, asOf: ISODate) {
  const unitsOf = (h: Holding) => computePosition(h, data.txns, asOf).units;
  const own = existing.find(h => h.broker === broker);
  const have = own ? unitsOf(own) : D(0);
  let extra = Decimal.max(0, D(p.units).minus(have));
  const loose = existing.filter(h => !h.broker).map(h => ({ holding: h, units: unitsOf(h), found: D(0) })).sort((a, b) => b.units.cmp(a.units));
  const isPlaced = (l: { units: Decimal; found: Decimal }) => l.units.minus(l.found).lte(MIN_UNITS);
  for (const l of loose) {
    if (extra.lt(l.units.minus(MIN_UNITS))) continue;
    l.found = l.units;
    extra = Decimal.max(0, extra.minus(l.units));
  }
  const part = loose.find(l => !isPlaced(l));
  if (part) {
    part.found = extra;
    extra = D(0);
  }
  return { own, have, loose, isPlaced, extra };
}

interface MissingHolding {
  holding: Holding;
  /** Units the file does not account for. */
  units: Decimal;
  held: Decimal;
  /** Last known price per unit. */
  price: Decimal;
}

/**
 * Units from earlier that a new file does not account for: sold since then, or kept with another
 * broker. Only the person knows which, so the import page asks. Brokers often export funds and shares
 * as separate files, so a file without funds says nothing about funds, and the other way round.
 * Fund statements are left out: they carry the sales themselves.
 */
export function missingFromFile(data: VaultData, preview: StatementPreview, { ownerId, broker, asOf = preview.statementDate ?? today() }: ImportOptions): MissingHolding[] {
  if (preview.source === 'CAS_MF') return [];
  const kinds = new Set(preview.holdings.map(p => p.type === 'MUTUAL_FUND'));
  const position = (h: Holding, date?: ISODate) => computePosition(h, data.txns, date);
  const missing: MissingHolding[] = [];
  for (const h of listable(data)) {
    if (h.ownerId !== ownerId || (broker && h.broker && h.broker !== broker)) continue;
    if (preview.skipped?.some(isin => isSame(h, { isin, name: isin }))) continue;
    const then = position(h, asOf);
    // A statement can be weeks old, and some of it may have been sold in Finora since.
    const held = Decimal.min(then.units, position(h).units);
    let units = held;
    const listed = preview.holdings.find(p => isSame(h, p) || isTypedFund(h, p, preview.holdings));
    if (!listed) {
      if (!h.importSource || !kinds.has(h.type === 'MUTUAL_FUND')) continue;
    } else {
      // Listed holdings are set to what the file says, unless Finora does not know which broker has them.
      if (!broker || h.broker) continue;
      const { loose } = placeUnits(data, findExisting(data, ownerId, listed, preview.holdings), listed, broker, asOf);
      units = held.minus(loose.find(l => l.holding.id === h.id)?.found ?? 0);
    }
    if (units.gt(MIN_UNITS)) missing.push({ holding: h, units, held, price: then.price });
  }
  return missing;
}

/**
 * Turn a confirmed statement preview into vault records for one owner (self, spouse, parent…).
 *  - With a transaction history (CAMS/KFintech): every transaction is added with a content-derived id,
 *    so importing the same statement twice changes nothing. SIP installments recorded at an estimated
 *    NAV, units that came from a file without a history, and typed entries are replaced by the real ones.
 *  - Depository statements: they total every broker, so they are compared with the total in Finora.
 *  - Broker files: they show one broker, so they are compared with that broker's holding. Units whose
 *    broker is not known yet (typed in, or from a depository statement) are taken to be these ones.
 * The last two have no history: the difference becomes one opening or adjusting transaction.
 *  - `sold`: ids from `missingFromFile` that the person says they sold.
 *  - `keepTyped`: ids from `typedInStatement` that the person says the statement does not include.
 */
export function applyStatement(
  data: VaultData,
  preview: StatementPreview,
  selected: ParsedHolding[],
  opts: ImportOptions & { nav?: NavLookup; sold?: Set<string>; keepTyped?: Set<string> },
): ApplyStatementResult {
  const { ownerId, broker } = opts;
  const asOf = opts.asOf ?? preview.statementDate ?? today();
  // Units held before a period statement began have no dates in the file; the day before the period
  // is the most honest date (long-term unless proven otherwise) and keeps XIRR from starting too late.
  const openingDate = preview.periodStart ? addDays(preview.periodStart, -1) : undefined;
  const holdings = new Map<string, Holding>();
  const newTxns: Txn[] = [];
  const movedTxns: Txn[] = [];
  const replaced = new Set<Txn>();
  const dropped = new Set<Txn>();
  const newSips: Sip[] = [];
  /** Holdings that turned out to be the same one, and the holding each went into. */
  const merged = new Map<string, string>();
  /** Funds with a history in this file, and the units a newer file without one had added or taken off. */
  const funds = new Map<string, { into: Holding; holdings: Map<string, Holding>; newer: Txn[] }>();
  let typedReplaced = 0;
  let holdingsAdded = 0;
  let holdingsUpdated = 0;

  const txnsOf = (h: Holding) => live(data.txns).filter(t => t.holdingId === h.id);
  const unitsOf = (h: Holding, date = asOf) => computePosition(h, data.txns, date).units;
  const adjust = (h: Holding, change: Decimal, px: string | Decimal, target: string | Decimal, date = asOf) => {
    if (change.abs().lte(MIN_UNITS)) return;
    // The same numbers can come up twice in a day (40, then 25, then 40 again), and each is a change of its own.
    let id = `imp-adj-${stableHash(`${h.id}|${asOf}|${target.toString()}`)}`;
    while (data.txns.some(t => t.id === id && !t.deletedAt)) id = `imp-adj-${stableHash(id)}`;
    newTxns.push(create<Txn>({
      id, holdingId: h.id, date, kind: change.gt(0) ? 'BUY' : 'SELL',
      units: units(change.abs()), price: price(px), amount: dec(change.abs().times(px)), source: 'IMPORT',
    }));
  };

  const merge = (from: Holding, into: Holding) => {
    merged.set(from.id, into.id);
    for (const t of newTxns) if (t.holdingId === from.id) t.holdingId = into.id;
    movedTxns.push(...txnsOf(from).filter(t => !dropped.has(t)).map(t => touch(t, { holdingId: into.id })));
    holdings.set(from.id, tombstone(from));
  };

  /** Older versions could put two folios of a fund in one holding, where one folio's balance says little. */
  const holdsOtherFolios = (p: ParsedHolding, h: Holding) => {
    const folios = preview.holdings.filter(x => x.isin === p.isin).length;
    return folios > 1 && live(data.holdings).filter(x => x.ownerId === ownerId && x.isin === h.isin).length < folios;
  };

  const missing = missingFromFile(data, preview, { ownerId, broker, asOf });
  const sold = new Set(missing.filter(m => opts.sold?.has(m.holding.id)).map(m => m.holding.id));
  for (const m of missing) {
    if (sold.has(m.holding.id)) adjust(m.holding, m.units.neg(), m.price, m.held.minus(m.units));
    // Not sold and no longer in this broker's file: it is with some other broker.
    else if (broker && m.holding.broker) holdings.set(m.holding.id, touch(m.holding, { broker: undefined }));
  }

  for (const p of selected) {
    const scheme = p.isin ? opts.nav?.byIsin.get(p.isin) : undefined;
    // Including what this file has changed so far, so a second folio does not take over the first.
    const found = findExisting({ ...data, holdings: upsertMany(data.holdings, [...holdings.values()]) }, ownerId, p, preview.holdings);
    const existing = found.filter(h => !opts.keepTyped?.has(h.id) || txnsOf(h).some(isHistory));
    const latest = scheme?.nav ?? p.price;
    const symbol = nseSymbol(p);
    const isin = p.isin ?? (symbol && isinOf(symbol));
    const fieldsFor = (h?: Holding): Partial<Holding> => ({
      isin: isin ?? h?.isin,
      symbol: (isin && symbolOf(isin)) ?? p.symbol ?? h?.symbol,
      folio: p.folio ?? h?.folio,
      amc: p.amc ?? scheme?.amc ?? h?.amc,
      schemeCode: p.schemeCode ?? scheme?.code ?? h?.schemeCode,
      ...(latest && { currentPrice: price(latest), priceDate: scheme?.date ?? asOf }),
    });
    const update = (h: Holding, extra: Partial<Holding> = {}) => {
      const next = touch(h, { ...fieldsFor(h), ...extra });
      holdings.set(h.id, next);
      return next;
    };
    const add = () => {
      let id = `${holdingKey(ownerId, p)}${broker ? `-${broker.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : ''}`;
      while (data.holdings.some(x => x.id === id && !x.deletedAt)) id += '-2';
      const h = create<Holding>({
        id, ownerId, name: p.name, type: p.type, taxClass: guessTaxClass(p), broker, brokerAsOf: broker && asOf, importSource: preview.source, ...fieldsFor(),
      });
      holdings.set(h.id, h);
      holdingsAdded++;
      return h;
    };
    // Every broker's holding of a share has the same price.
    existing.forEach(h => update(h));
    if (existing.length) holdingsUpdated++;

    if (hasHistory(p)) {
      const opening = openingOf(p, preview, asOf);
      const target = existing.find(h => txnsOf(h).some(isHistory)) ?? existing.find(h => !h.broker) ?? existing[0];
      const h = target ? update(target, { broker: undefined, importSource: preview.source }) : add();
      // This history already contains what was typed in, and the units that files without one had added.
      const before = existing.flatMap(txnsOf);
      for (const t of typedCopies(before, existing, p, preview, asOf)) {
        if (opts.keepTyped?.has(t.holdingId)) continue;
        dropped.add(t);
        typedReplaced++;
      }
      const fund = funds.get(p.isin ?? p.name) ?? { into: h, holdings: new Map<string, Holding>(), newer: [] };
      funds.set(p.isin ?? p.name, fund);
      for (const x of [h, ...existing]) fund.holdings.set(x.id, x);
      for (const x of existing) {
        for (const t of txnsOf(x)) {
          // An opening balance from before this statement begins still stands.
          if (!isAdjustment(t) && !(isOpening(t) && t.date > opening.date)) continue;
          dropped.add(t);
          if (t.date > asOf) fund.newer.push(t);
        }
        if (x.id !== h.id && (!x.importSource || (txnsOf(x).length && txnsOf(x).every(t => dropped.has(t))))) merge(x, h);
      }
      const existingTxns = before.filter(t => !dropped.has(t));
      const ids = new Set(existingTxns.map(t => t.id));
      const importId = importIds(h, p.transactions);
      for (const [i, t] of p.transactions.entries()) {
        const id = importId[i];
        if (ids.has(id)) continue;
        ids.add(id);
        newTxns.push(create<Txn>({ id, holdingId: h.id, date: t.date, kind: t.kind, units: t.units, price: t.price, amount: t.amount, source: 'IMPORT' }));
        // Real installment replaces the estimate recorded on app open.
        if (t.kind === 'BUY') {
          const est = existingTxns.find(x => x.estimated && !replaced.has(x) && Math.abs(daysBetween(x.date, t.date)) <= 4 && D(x.amount).minus(D(t.amount)).abs().lte(D(t.amount).times(0.02).plus(1)));
          if (est) replaced.add(est);
        }
      }
      // An estimate the statement does not confirm was a different day or amount, or never happened. The
      // last few days are left alone: units can take that long to appear.
      for (const t of existingTxns) {
        if (t.estimated && t.date <= addDays(asOf, -5) && (opening.units.lte(0.001) || t.date > opening.date)) replaced.add(t);
      }
      // Units from before the period should come to its opening balance. Earlier statements or typed entries
      // may already have them; otherwise the difference is what was bought or sold in between.
      const counted = existingTxns.filter(t => t.date <= opening.date && !(isTyped(t) && opts.keepTyped?.has(t.holdingId)));
      let earlier = existing.reduce((sum, x) => sum.plus(computePosition(x, counted, opening.date).units), D(0));
      for (const t of counted.filter(x => x.estimated && !replaced.has(x)).reverse()) {
        if (earlier.lte(opening.units.plus(0.001))) break;
        replaced.add(t);
        earlier = earlier.minus(t.units);
      }
      const gap = opening.units.minus(earlier);
      let openId = `imp-open-${stableHash(`${h.id}|${p.transactions.reduce((m, t) => (t.date < m ? t.date : m), asOf)}`)}`;
      while (ids.has(openId)) openId = `imp-open-${stableHash(openId)}`;
      if (gap.gt(0.001)) {
        // Cost of the opening units: the statement's total cost of what is held now, less what the
        // period's own purchases cost. With redemptions in the period that can come out too low, so
        // it falls back to the average cost.
        const periodBuys = p.transactions.reduce((sum, t) => (t.kind === 'BUY' ? sum.plus(t.amount) : sum), D(0));
        const openCost = p.avgCost ? D(p.avgCost).times(p.units).minus(periodBuys) : D(0);
        const cost = openCost.gt(0) ? openCost.div(opening.units) : D(p.avgCost ?? p.transactions[0]?.price ?? latest ?? 0);
        newTxns.push(create<Txn>({
          id: openId, holdingId: h.id, date: opening.date, kind: 'BUY',
          units: units(gap), price: price(cost), amount: dec(gap.times(cost)), source: 'IMPORT',
        }));
      } else if (gap.lt(-0.001) && !holdsOtherFolios(p, h)) {
        newTxns.push(create<Txn>({
          id: openId, holdingId: h.id, date: opening.date, kind: 'SELL',
          units: units(gap.abs()), price: price(p.price ?? latest ?? 0), amount: dec(gap.abs().times(p.price ?? latest ?? 0)), source: 'IMPORT',
        }));
      }
      // A SIP in the last 45 days with no SIP record yet: create one so future installments are tracked.
      const sipBuys = p.transactions.filter(t => t.systematic && t.kind === 'BUY').sort((a, b) => a.date.localeCompare(b.date));
      const last = sipBuys[sipBuys.length - 1];
      const hasSip = live(data.sips).some(s => existing.some(x => x.id === s.holdingId)) || newSips.some(s => s.holdingId === h.id);
      if (last && !hasSip && daysBetween(last.date, today()) <= 45) {
        newSips.push(create<Sip>({
          ownerId, name: p.name, holdingId: h.id, schemeCode: h.schemeCode, isin: p.isin,
          amount: last.amount, dayOfMonth: Number(last.date.slice(8, 10)), startDate: sipBuys[0].date,
          status: 'ACTIVE', autoRecord: true, lastInstallment: last.date,
        }));
      }
      continue;
    }

    const cost = p.avgCost ?? p.price ?? latest ?? '0';
    const openedOn = p.openingUnits && openingDate ? openingDate : asOf;
    const sellPrice = (h: Holding) => p.price ?? latest ?? computePosition(h, data.txns, asOf).avgCost;

    if (broker) {
      const { own, have, loose, isPlaced, extra } = placeUnits(data, existing, p, broker, asOf);
      let h = own;
      for (const l of loose) {
        // The rest is with another broker, or not explained yet: these units are already counted.
        if (!isPlaced(l) && !(sold.has(l.holding.id) && l.found.gt(MIN_UNITS))) continue;
        if (!h) h = l.holding;
        else if (l.units.gt(MIN_UNITS)) merge(l.holding, h);
      }
      if (!h && extra.lte(MIN_UNITS)) continue;
      const target = h ? update(h, { broker, brokerAsOf: asOf, importSource: preview.source }) : add();
      const less = have.minus(p.units);
      if (less.gt(0)) adjust(target, less.neg(), sellPrice(target), p.units, openedOn);
      else adjust(target, extra, cost, p.units, openedOn);
      continue;
    }

    // A file read later but dated after this statement may have recorded what was already true on its date.
    // So may an entry typed in without its real date, which is likely when nothing is dated earlier.
    const total = existing.reduce((s, h) => s.plus(unitsOf(h)), D(0));
    const later = existing.flatMap(txnsOf).filter(t => t.date > asOf && (isAdjustment(t) || (isTyped(t) && total.isZero())));
    const sum = (kind: Txn['kind']) => later.reduce((s, t) => (t.kind === kind ? s.plus(t.units) : s), D(0));
    const more = D(p.units).minus(total.plus(sum('BUY')));
    let less = total.minus(sum('SELL')).minus(p.units);
    if (more.gt(0) || existing.length === 0) {
      const loose = existing.find(h => !h.broker);
      const h = loose ? update(loose, { importSource: preview.source }) : add();
      adjust(h, more, cost, p.units, openedOn);
    } else if (less.gt(0)) {
      // Which broker sold is not in the statement. It is not one whose own file is newer than this, so units
      // with no known broker go first, then the broker whose file is oldest, then the largest holding.
      const filed = (h: Holding) => (h.broker && h.brokerAsOf) || '';
      const order = existing.filter(h => filed(h) < asOf).sort((a, b) => filed(a).localeCompare(filed(b)) || unitsOf(b).cmp(unitsOf(a)));
      for (const h of order) {
        const units = Decimal.min(less, unitsOf(h), unitsOf(h, today()));
        adjust(h, units.neg(), sellPrice(h), p.units);
        less = less.minus(units);
      }
    }
  }

  const changed = () => [...movedTxns, ...[...replaced, ...dropped].map(t => tombstone(t)), ...newTxns];
  // A broker's file read after the statement's date still counts for whatever the statement does not explain.
  for (const { into, holdings: all, newer } of funds.values()) {
    if (!newer.length) continue;
    const last = newer.reduce((a, b) => (b.date > a.date ? b : a));
    const held = (txns: Txn[], of = [...all.values()]) => of.reduce((s, h) => s.plus(computePosition(h, txns, last.date).units), D(0));
    const net = newer.reduce((s, t) => (t.kind === 'BUY' ? s.plus(t.units) : s.minus(t.units)), D(0));
    const now = upsertMany(data.txns, changed());
    // A folio that is new to Finora does not explain a sale in the ones it knew.
    const known = [...all.values()].filter(h => data.holdings.some(x => x.id === h.id));
    const change = net.gt(0)
      ? Decimal.max(0, Decimal.min(net, held(data.txns).minus(held(now))))
      : Decimal.min(0, held(data.txns).minus(held(now, known)));
    adjust(into, change, last.price, held(data.txns), last.date);
  }
  const sips = data.sips.map(x => (x.holdingId && merged.has(x.holdingId) ? touch(x, { holdingId: merged.get(x.holdingId) }) : x));
  const goals = data.goals.map(g => (g.holdingIds.some(id => merged.has(id)) ? touch(g, { holdingIds: [...new Set(g.holdingIds.map(id => merged.get(id) ?? id))] }) : g));
  return {
    data: { ...data, holdings: upsertMany(data.holdings, [...holdings.values()]), txns: upsertMany(data.txns, changed()), sips: upsertMany(sips, newSips), goals },
    holdingsAdded,
    holdingsUpdated,
    holdingsSold: sold.size,
    txnsAdded: newTxns.length,
    estimatesReplaced: replaced.size,
    typedReplaced,
    sipsCreated: newSips.length,
  };
}

export interface BankRow extends ParsedBankTxn {
  category: string;
  sourceRef: string;
  duplicate: boolean;
  /** The entry an earlier import made from this row, with a wrong date. */
  misdated?: Entry;
  /** The user changed the suggested category, so the choice is worth learning. */
  edited?: boolean;
}

const rowText = (r: ParsedBankTxn) => `${r.date}|${r.amount}|${r.narration}|${r.balance ?? ''}`;
const bankRef = (text: string) => `bank-${stableHash(text)}`;

/** One reference per row. Rows that are the same in every way (two metro rides, in a file with no balance) are numbered. */
function bankRefs(rows: ParsedBankTxn[]): string[] {
  const seen = new Map<string, number>();
  return rows.map(r => {
    const n = (seen.get(rowText(r)) ?? 0) + 1;
    seen.set(rowText(r), n);
    return bankRef(n > 1 ? `${rowText(r)}|${n}` : rowText(r));
  });
}

/**
 * Categorise bank rows and find those already in the vault: the same statement imported twice, or
 * typed by hand. Finora used to read 03/12/2026 in a CSV as 12 March, so it also looks for the entry
 * that mistake made. The reference holds the date, amount, text and balance, so the match is exact.
 */
export function prepareBankRows(data: VaultData, rows: ParsedBankTxn[]): BankRow[] {
  const existing = live(data.entries);
  const byRef = new Map(existing.flatMap(e => (e.sourceRef ? [[e.sourceRef, e] as const] : [])));
  const refs = bankRefs(rows);
  const inFile = new Set(refs);
  const claimed = new Set<Entry>();
  const misread = rows.map(r => {
    const ref = r.misread && bankRef(rowText(r.misread));
    // When another row of this file has the misread reference, the entry is that row's own.
    const entry = ref && !inFile.has(ref) ? byRef.get(ref) : undefined;
    if (!entry || entry.kind !== r.kind || claimed.has(entry)) return undefined;
    claimed.add(entry);
    return entry;
  });
  // An entry whose date was changed by hand since then is left alone.
  const misdated = rows.map((r, i) => (!byRef.has(refs[i]) && misread[i]?.date !== r.date && misread[i]?.date === r.misread?.date ? misread[i] : undefined));
  const moving = new Set(misdated);
  const others = existing.filter(e => e.source !== 'MANUAL' && !moving.has(e));
  return rows.map((r, i) => {
    const wrong = misdated[i];
    const nearDup = others.some(e => e.kind === r.kind && e.amount === r.amount && Math.abs(daysBetween(e.date, r.date)) <= 1);
    return {
      ...r, category: wrong?.category ?? suggestCategory(data, r.narration, r.kind).category, sourceRef: refs[i], misdated: wrong,
      duplicate: !wrong && (byRef.has(refs[i]) || !!misread[i] || nearDup),
    };
  });
}

export function applyBankRows(data: VaultData, rows: BankRow[], opts: { ownerId: string; paymentMethod: string }): { data: VaultData; added: number; corrected: number } {
  let next = data;
  let corrected = 0;
  const entries: Entry[] = [];
  for (const r of rows) {
    const wrong = r.misdated && live(data.entries).find(e => e.id === r.misdated?.id);
    if (wrong) {
      // A new id, as if it had been read correctly the first time: ids come from the row's own date.
      entries.push(tombstone(wrong), { ...touch(wrong, { date: r.date, category: r.category, sourceRef: r.sourceRef }), id: r.sourceRef });
      corrected++;
    } else {
      entries.push(create<Entry>({
        id: r.sourceRef, ownerId: opts.ownerId, kind: r.kind, date: r.date, amount: r.amount,
        description: r.narration.slice(0, 120), category: r.category, paymentMethod: opts.paymentMethod,
        source: 'IMPORT', sourceRef: r.sourceRef,
      }));
    }
    if (r.edited) next = learn(next, r.narration, r.category);
  }
  return { data: { ...next, entries: upsertMany(next.entries, entries) }, added: rows.length - corrected, corrected };
}
