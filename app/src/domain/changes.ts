import { D, type Decimal, ZERO } from './money';
import { addMonths, daysBetween, monthStart, stampDate, today, type ISODate } from './dates';
import { computePosition, type Position } from './portfolio';
import { netWorth, partsOf, total, type Parts } from './networth';
import { live } from './records';
import { openingBalance } from './deposits';
import type { Holding, Snapshot, Txn, VaultData } from './types';

/** How net worth moved between two days. Each part is what it did for net worth, so paying off a loan is a plus. */
export interface Change {
  from: ISODate;
  to: ISODate;
  investments: Decimal;
  deposits: Decimal;
  loans: Decimal;
  total: Decimal;
  /** Bought and paid in, less sold and taken out. The rest of investments and deposits is prices and interest. */
  putIn: Decimal;
}

interface Point { date: ISODate; parts: Parts }

const partOf = (h: Holding) => (h.type === 'FD' ? 'deposits' : 'investments');

const after = (stamp: string | undefined, date: ISODate) => !!stamp && stampDate(stamp) > date;

/**
 * The entry that brought in something held for longer than Finora has known about it: an EPF or PPF
 * balance, or a broker's first file, which has no purchase dates. It is not money put in on that day.
 */
function broughtIn(data: VaultData, h: Holding, txns: Txn[], date: ISODate): Txn | undefined {
  const first = live(txns).reduce<Txn | undefined>((a, t) => (!a || t.date < a.date ? t : a), undefined);
  if (!first || first.date <= date) return undefined;
  if (h.deposit) return openingBalance(h, txns);
  if (!first.id.startsWith('imp-adj-')) return undefined;
  const knownBroker = data.holdings.some(x => x.ownerId === h.ownerId && x.importSource === h.importSource && x.broker === h.broker && !after(x.createdAt, date));
  return knownBroker ? undefined : first;
}

/**
 * A day's saved net worth, corrected for what Finora has learned since. Something added or imported
 * today with an older date was there all along, so it is not a gain, and removing a mistake is not a loss.
 * Nor is a year of interest this month's gain because an old FD was given its rate today.
 */
function pointAt(data: VaultData, byHolding: Map<string, Txn[]>, s: Snapshot, ownerId?: string): Point | null {
  const parts = partsOf(s, ownerId);
  if (!parts) return null;
  for (const h of data.holdings) {
    if (ownerId && h.ownerId !== ownerId) continue;
    const txns = byHolding.get(h.id) ?? [];
    const opening = h.deletedAt ? undefined : broughtIn(data, h, txns, s.date);
    const earlier = h.deposit?.earlier && h.deposit.earlier.until > s.date ? h.deposit.earlier : undefined;
    if (!opening && !earlier && !txns.some(t => after(t.createdAt, s.date) || after(t.deletedAt, s.date))) continue;
    const thought = txns.filter(t => !after(t.createdAt, s.date) && (!t.deletedAt || after(t.deletedAt, s.date))).map(t => ({ ...t, deletedAt: undefined }));
    const real = h.deletedAt ? [] : live(txns).map(t => (t === opening ? { ...t, date: s.date } : t));
    const saved = earlier ? { ...h, type: earlier.type, deposit: undefined } : h;
    parts[partOf(saved)] = parts[partOf(saved)].minus(computePosition(saved, thought, s.date).value);
    parts[partOf(h)] = parts[partOf(h)].plus(computePosition(h, real, s.date).value);
  }
  for (const l of data.loans) {
    if ((ownerId && l.ownerId !== ownerId) || l.closedAt) continue;
    const known = !after(l.createdAt, s.date);
    if (!l.deletedAt && !known) parts.loans = parts.loans.plus(D(l.balance));
    if (known && after(l.deletedAt, s.date)) parts.loans = parts.loans.minus(D(l.balance));
  }
  return { date: s.date, parts };
}

function between(data: VaultData, byHolding: Map<string, Txn[]>, a: Point, b: Point, ownerId?: string): Change {
  let putIn = ZERO;
  for (const h of live(data.holdings)) {
    if (ownerId && h.ownerId !== ownerId) continue;
    const txns = byHolding.get(h.id) ?? [];
    const opening = broughtIn(data, h, txns, a.date);
    for (const t of live(txns)) {
      if (t === opening || t.kind === 'DIVIDEND' || t.date <= a.date || t.date > b.date) continue;
      putIn = t.kind === 'BUY' ? putIn.plus(D(t.amount)).plus(D(t.charges)) : putIn.minus(D(t.amount)).plus(D(t.charges));
    }
  }
  return {
    from: a.date, to: b.date, putIn,
    investments: b.parts.investments.minus(a.parts.investments),
    deposits: b.parts.deposits.minus(a.parts.deposits),
    loans: a.parts.loans.minus(b.parts.loans),
    total: total(b.parts).minus(total(a.parts)),
  };
}

export interface Changes {
  /** Over the last 30 days, or as many as there are. */
  recent: Change | null;
  lastMonth: Change | null;
  thisMonth: Change | null;
}

/**
 * Net worth is saved on the days Finora is opened, so a month is measured between the last such day
 * before it began and the last one in it. The dates are part of the answer.
 */
export function netWorthChanges(data: VaultData, positions: Position[], ownerId?: string, asOf: ISODate = today()): Changes {
  const byHolding = new Map<string, Txn[]>();
  for (const t of data.txns) {
    const list = byHolding.get(t.holdingId);
    if (list) list.push(t); else byHolding.set(t.holdingId, [t]);
  }
  const days = live(data.snapshots).filter(s => s.date < asOf && partsOf(s, ownerId)).sort((a, b) => a.date.localeCompare(b.date));
  const point = (s: Snapshot | undefined) => (s ? pointAt(data, byHolding, s, ownerId) : null);
  const lastBefore = (date: ISODate) => days.filter(s => s.date < date).pop();
  const now: Point = { date: asOf, parts: partsOf(netWorth(data, ownerId, positions)) };
  const change = (a: Point | null, b: Point | null) => (a && b && a.date < b.date ? between(data, byHolding, a, b, ownerId) : null);

  const start = monthStart(asOf);
  const before = addMonths(start, -1);
  const close = lastBefore(start);
  const closing = point(close);
  return {
    recent: change(point(days.find(s => daysBetween(s.date, asOf) <= 30)), now),
    lastMonth: close && close.date >= before ? change(point(lastBefore(before) ?? days.find(s => s.date >= before)), closing) : null,
    thisMonth: change(closing ?? point(days[0]), now),
  };
}
