import { afterEach, describe, expect, it } from 'vitest';
import { applyStatement } from '../importers/apply';
import { parseHoldingsSheet } from '../importers/sheets';
import { netWorthChanges, type Change } from './changes';
import { nowStamp, setClock } from './dates';
import { depositTxn } from './deposits';
import { snapshotFor } from './networth';
import { computePositions } from './portfolio';
import { create, remove, upsertMany } from './records';
import { buy, holding, vault } from './testFixtures';
import type { Holding, Loan, Owner, Txn, VaultData } from './types';

const on = (date: string) => setClock(() => new Date(`${date}T10:00:00`));
afterEach(() => setClock(() => new Date()));

/** Opens Finora on a day, does something, and leaves, which saves that day's net worth. */
function visit(data: VaultData, date: string, act: (d: VaultData) => VaultData = d => d): VaultData {
  on(date);
  const next = act(data);
  return { ...next, snapshots: upsertMany(next.snapshots, [snapshotFor(next)]) };
}
const changes = (data: VaultData, date: string, ownerId?: string) => {
  on(date);
  return netWorthChanges(data, computePositions(data), ownerId);
};
const show = (c: Change | null) => c && [c.from, c.to, ...[c.investments, c.deposits, c.loans, c.total, c.putIn].map(v => Math.round(v.toNumber()))];
/** Takes functions, so that everything is stamped with the day of the visit. */
const add = (h: Holding, ...txns: (() => Txn)[]) => (d: VaultData): VaultData => ({ ...d, holdings: [...d.holdings, { ...h, createdAt: nowStamp() }], txns: [...d.txns, ...txns.map(t => t())] });
const setPrice = (h: Holding, currentPrice: string, priceDate: string) => (d: VaultData): VaultData => ({ ...d, holdings: d.holdings.map(x => (x.id === h.id ? { ...x, currentPrice, priceDate } : x)) });
const newLoan = (balance: string) => create<Loan>({ ownerId: 'self', name: 'Car', principal: '50000', annualRate: '10', interestType: 'COMPOUND', compounding: 'MONTHLY', startDate: '2025-01-05', tenureMonths: 60, emi: '1000', emiDay: 5, balance, balanceAsOf: '2026-10-30' });

describe('last month and this month', () => {
  const fund = holding({ currentPrice: '100', priceDate: '2026-10-30' });

  it('say what moved net worth, and how much of it was put in', () => {
    on('2026-10-30');
    const loan = newLoan('30000');
    let d = visit(vault(), '2026-10-30', x => add(fund, () => buy(fund.id, '2026-01-01', '100', '80'))({ ...x, loans: [loan] }));
    d = visit(d, '2026-11-29', x => ({ ...setPrice(fund, '110', '2026-11-29')(x), txns: [...x.txns, buy(fund.id, '2026-11-10', '10', '105')], loans: [{ ...loan, balance: '29000' }] }));
    d = visit(d, '2026-12-20', setPrice(fund, '105', '2026-12-20'));
    const c = changes(d, '2026-12-29');
    // November: 110 × 110 − 100 × 100, of which 10 × 105 was put in. December: the price fell by 5.
    expect(show(c.lastMonth)).toEqual(['2026-10-30', '2026-11-29', 2100, 0, 1000, 3100, 1050]);
    expect(show(c.thisMonth)).toEqual(['2026-11-29', '2026-12-29', -550, 0, 0, -550, 0]);
    // The last 30 days start at the 29th of November too.
    expect(show(c.recent)).toEqual(show(c.thisMonth));
  });

  it('do not call an old investment a gain when it is added or imported later', () => {
    let d = visit(vault(), '2026-11-28', add(fund, () => buy(fund.id, '2026-01-01', '100', '100')));
    const old = holding({ name: 'Old', currentPrice: '50', priceDate: '2026-12-10' });
    d = visit(d, '2026-12-10', add(old, () => buy(old.id, '2020-01-01', '1000', '10'), () => buy(old.id, '2026-12-05', '20', '50')));
    expect(show(changes(d, '2026-12-29').thisMonth)).toEqual(['2026-11-28', '2026-12-29', 1000, 0, 0, 1000, 1000]);
    // Nor its removal a loss, if it was a mistake.
    const gone = visit(d, '2027-01-03', x => ({ ...x, holdings: remove(x.holdings, old.id), txns: x.txns.map(t => (t.holdingId === old.id ? { ...t, deletedAt: '2027-01-03T05:00:00.000Z' } : t)) }));
    expect(show(changes(gone, '2027-01-04').thisMonth)).toEqual(['2026-12-10', '2027-01-04', 0, 0, 0, 0, 0]);
  });

  it('do not count a broker’s first file as money put in, but do count what is new in the next', () => {
    const file = (...rows: string[]) => parseHoldingsSheet(new TextEncoder().encode(['Instrument,Qty.,Avg. cost,LTP,Cur. val', ...rows].join('\n')));
    const importOn = (date: string, ...rows: string[]) => (d: VaultData) => {
      const p = file(...rows);
      return applyStatement(d, p, p.holdings, { ownerId: 'self', broker: 'Zerodha', asOf: date }).data;
    };
    let d = visit(vault(), '2026-11-28', add(fund, () => buy(fund.id, '2026-01-01', '100', '100')));
    d = visit(d, '2026-12-08', importOn('2026-12-08', 'INFY,10,1000,1500,15000'));
    expect(show(changes(d, '2026-12-09').thisMonth)).toEqual(['2026-11-28', '2026-12-09', 0, 0, 0, 0, 0]);
    d = visit(d, '2027-01-08', importOn('2027-01-08', 'INFY,10,1000,1500,15000', 'TCS,2,3000,3000,6000'));
    expect(show(changes(d, '2027-01-09').thisMonth)).toEqual(['2026-12-08', '2027-01-09', 6000, 0, 0, 6000, 6000]);
  });

  it('take a new EPF or PPF balance as already there, and count only what comes after it', () => {
    let d = visit(vault(), '2026-11-30', add(fund, () => buy(fund.id, '2026-01-01', '100', '100')));
    on('2026-12-05');
    const epf = holding({ type: 'FD', taxClass: 'DEBT', deposit: { kind: 'EPF', rate: '12' } });
    d = visit(d, '2026-12-05', add(epf, () => depositTxn(epf.id, 'BUY', 500000, '2026-12-05')));
    d = visit(d, '2026-12-20', x => ({ ...x, txns: [...x.txns, depositTxn(epf.id, 'BUY', 9000, '2026-12-20')] }));
    // A month at 12% a year on 5,00,000 is 5,000, and a few days on 9,000 are 26 to 27.
    const c = changes(d, '2027-01-05').thisMonth!;
    expect([c.from, c.putIn.toNumber()]).toEqual(['2026-12-20', 0]);
    const december = changes(d, '2026-12-31').thisMonth!;
    expect(december.putIn.toNumber()).toBe(9000);
    expect(december.deposits.toNumber()).toBeGreaterThan(9000 + 4000);
    expect(december.deposits.toNumber()).toBeLessThan(9000 + 4500);
  });

  it('do not count a year of interest as this month’s when an old FD gets its rate, or an “Other” becomes one', () => {
    const fd = holding({ name: 'FD', type: 'FD', taxClass: 'DEBT', currentPrice: '100000', priceDate: '2026-01-01' });
    const pf = holding({ name: 'PF', type: 'OTHER', currentPrice: '200000', priceDate: '2026-01-01' });
    let d = visit(vault(), '2026-11-30', x => add(pf, () => buy(pf.id, '2026-04-01', '1', '200000'))(add(fd, () => buy(fd.id, '2025-12-20', '1', '100000'))(x)));
    d = visit(d, '2026-12-20', x => ({
      ...x, holdings: x.holdings.map(h => ({
        ...h, type: 'FD' as const,
        deposit: { kind: h.id === fd.id ? 'FD' as const : 'PPF' as const, rate: '7', maturityDate: h.id === fd.id ? '2028-12-20' : undefined, earlier: { type: h.type, until: '2026-12-20' } },
      })),
    }));
    // A month at 7% on 1,06,768 is about 610, and 30 days on 2,00,000 are 1,151. The rest was earned before.
    const c = changes(d, '2026-12-30').thisMonth!;
    expect(show(c)?.slice(0, 3)).toEqual(['2026-11-30', '2026-12-30', 0]);
    expect(c.deposits.toNumber()).toBeGreaterThan(1151 + 580);
    expect(c.deposits.toNumber()).toBeLessThan(1151 + 640);
    expect(c.putIn.toNumber()).toBe(0);
  });

  it('do not count a loan added today as a loss, or one deleted as a gain', () => {
    let d = visit(vault(), '2026-11-30', add(fund, () => buy(fund.id, '2026-01-01', '100', '100')));
    on('2026-12-05');
    const loan = newLoan('40000');
    d = visit(d, '2026-12-05', x => ({ ...x, loans: [loan] }));
    expect(show(changes(d, '2026-12-29').thisMonth)).toEqual(['2026-11-30', '2026-12-29', 0, 0, 0, 0, 0]);
    on('2027-01-02');
    d = { ...d, loans: remove(d.loans, loan.id) };
    expect(show(changes(d, '2027-01-02').thisMonth)).toEqual(['2026-12-05', '2027-01-02', 0, 0, 0, 0, 0]);
  });

  it('use the days Finora was opened, and stay quiet when there is nothing to compare', () => {
    const start = add(fund, () => buy(fund.id, '2026-01-01', '100', '100'));
    expect(changes(vault(), '2026-12-29')).toEqual({ recent: null, lastMonth: null, thisMonth: null });
    let d = visit(vault(), '2026-12-10', start);
    expect(changes(d, '2026-12-10').thisMonth).toBeNull();
    expect([show(changes(d, '2026-12-29').thisMonth)?.slice(0, 2), changes(d, '2026-12-29').lastMonth]).toEqual([['2026-12-10', '2026-12-29'], null]);
    d = visit(visit(vault(), '2026-08-20', start), '2026-11-12');
    expect(show(changes(d, '2026-12-29').lastMonth)?.slice(0, 2)).toEqual(['2026-08-20', '2026-11-12']);
    d = visit(vault(), '2026-08-20', start);
    expect([show(changes(d, '2026-12-29').thisMonth)?.slice(0, 2), changes(d, '2026-12-29').lastMonth]).toEqual([['2026-08-20', '2026-12-29'], null]);
  });

  it('work for one person, once their own days are saved', () => {
    const hers = holding({ ownerId: 'spouse', currentPrice: '10', priceDate: '2026-11-30' });
    const family = vault({ owners: [...vault().owners, create<Owner>({ id: 'spouse', name: 'Spouse', relation: 'SPOUSE' })] });
    let d = visit(family, '2026-11-30', x => add(hers, () => buy(hers.id, '2026-01-01', '100', '10'))(add(fund, () => buy(fund.id, '2026-01-01', '100', '100'))(x)));
    d = visit(d, '2026-12-20', setPrice(hers, '12', '2026-12-20'));
    expect(show(changes(d, '2026-12-29', 'spouse').thisMonth)).toEqual(['2026-11-30', '2026-12-29', 200, 0, 0, 200, 0]);
    expect(show(changes(d, '2026-12-29', 'self').thisMonth)).toEqual(['2026-11-30', '2026-12-29', 0, 0, 0, 0, 0]);
    const before = { ...d, snapshots: d.snapshots.map(s => ({ ...s, byOwner: undefined })) };
    expect(changes(before, '2026-12-29', 'spouse').thisMonth).toBeNull();
    expect(show(changes(before, '2026-12-29').thisMonth)).toEqual(['2026-11-30', '2026-12-29', 200, 0, 0, 200, 0]);
  });
});
