import { describe, expect, it } from 'vitest';
import { applyStatement, missingFromFile } from '../importers/apply';
import { parseHoldingsSheet } from '../importers/sheets';
import { catchUp } from './catchUp';
import { addMonths } from './dates';
import { depositOn, depositPosition, depositTxn, growth, monthlyPayments } from './deposits';
import { insights } from './insights';
import { netWorth } from './networth';
import { safeToSpend, upcoming } from './planner/calendar';
import { computePositions, summarize } from './portfolio';
import { live, remove } from './records';
import { taxReport } from './tax/capitalGains';
import { buy, holding, vault } from './testFixtures';
import type { Deposit, Holding } from './types';

const deposit = (d: Partial<Deposit>, extra: Partial<Holding> = {}) =>
  holding({ name: 'My deposit', type: 'FD', taxClass: 'DEBT', deposit: { kind: 'FD', rate: '7', ...d }, ...extra });
const fd = (d: Partial<Deposit> = {}) => deposit({ maturityDate: '2028-01-10', ...d });
const into = (h: Holding, amount: number, date: string) => depositTxn(h.id, 'BUY', amount, date);
const out = (h: Holding, amount: number, date: string, closes?: boolean) => ({ ...depositTxn(h.id, 'SELL', amount, date), closes });

describe('what a deposit is worth', () => {
  it('matches a bank for an FD, where interest is added every quarter', () => {
    const h = fd();
    const txns = [into(h, 100000, '2026-01-10')];
    expect(depositPosition(h, txns, '2026-01-10').value.toNumber()).toBe(100000);
    expect(depositPosition(h, txns, '2027-01-10').value.toNumber()).toBeCloseTo(107185.9, 1);
    expect(depositPosition(h, txns, '2028-01-10').value.toNumber()).toBeCloseTo(100000 * 1.0175 ** 8, 2);
    // Nothing is earned after it matures.
    expect(depositPosition(h, txns, '2030-01-10').value.toNumber()).toBeCloseTo(100000 * 1.0175 ** 8, 2);
  });

  it('matches the formula banks use for an RD', () => {
    for (const [monthly, rate, n] of [[5000, 6.5, 12], [1000, 7, 24], [2500, 7.25, 60]]) {
      const h = deposit({ kind: 'RD', rate: String(rate), monthly: String(monthly), monthlyFrom: '2024-01-31', maturityDate: addMonths('2024-01-31', n) });
      const first = into(h, monthly, '2024-01-31');
      const all = [first, ...monthlyPayments(h, [first], '2035-01-01')];
      expect(all).toHaveLength(n);
      const i = rate / 400;
      const bank = (monthly * ((1 + i) ** (n / 3) - 1)) / (1 - (1 + i) ** (-1 / 3));
      // The 31st falls on the 28th to 30th in shorter months, which is a day or two of interest.
      expect(Math.abs(depositPosition(h, all, '2035-01-01').value.toNumber() / bank - 1)).toBeLessThan(0.0005);
    }
  });

  it('matches the usual PPF example: ₹1.5 lakh a year for 15 years', () => {
    const h = deposit({ kind: 'PPF', rate: '7.1' });
    const txns = Array.from({ length: 15 }, (_, y) => into(h, 150000, `${2010 + y}-04-01`));
    expect(Math.round(depositPosition(h, txns, '2025-04-01').value.toNumber())).toBe(4068209);
  });

  it('adds EPF interest once a year, on the balance of each month', () => {
    // Worked out by hand: 5,00,000 for 12 months, and 10,000 more each month from 1 May.
    const h = deposit({ kind: 'EPF', rate: '8.25', monthly: '10000', monthlyFrom: '2026-04-01' });
    const first = into(h, 500000, '2026-04-01');
    const txns = [first, ...monthlyPayments(h, [first], '2027-03-31')];
    const interest = (500000 * 12 + 10000 * (11 + 10 + 9 + 8 + 7 + 6 + 5 + 4 + 3 + 2 + 1)) * (0.0825 / 12);
    expect(depositPosition(h, txns, '2027-04-01').value.toNumber()).toBeCloseTo(610000 + interest, 2);
    // Before the year ends it is simple interest, after that it earns interest itself.
    expect(growth('EPF', '12', '2026-04-01', '2026-10-01').toNumber()).toBeCloseTo(1.06, 10);
    expect(growth('EPF', '12', '2026-10-01', '2027-10-01').toNumber()).toBeCloseTo(1.06 * 1.06, 10);
  });

  it('keeps an FD that pays its interest out at the same value, and counts what it paid', () => {
    const h = fd({ rate: '8', paidOut: true });
    const p = depositPosition(h, [into(h, 100000, '2026-01-10')], '2027-02-01');
    expect(p.value.toNumber()).toBe(100000);
    expect(p.dividends.toNumber()).toBe(8000);
    expect(p.xirr).toBeCloseTo(0.0776, 2);
  });
});

describe('money in and out of a deposit', () => {
  const h = deposit({ kind: 'PPF', rate: '12' });

  it('takes interest off what was taken out, from that day', () => {
    const p = depositPosition(h, [into(h, 100000, '2026-04-01'), out(h, 40000, '2026-10-01')], '2027-04-01');
    expect(p.value.toNumber()).toBeCloseTo(100000 * 1.12 - 40000 * 1.06, 2);
    expect(p.invested.toNumber()).toBe(60000);
    // What is left, plus what came out, less what went in, is always the interest.
    expect(p.unrealized.plus(p.realized).toNumber()).toBeCloseTo(p.value.toNumber() + 40000 - 100000, 6);
  });

  it('closes at the amount received, and opens again when that is undone', () => {
    const f = fd();
    const put = into(f, 100000, '2026-01-10');
    const close = out(f, 103000, '2026-12-01', true);
    const p = depositPosition(f, [put, close], '2027-06-01');
    expect([p.value, p.units, p.invested, p.realized].map(v => v.toNumber())).toEqual([0, 0, 0, 3000]);
    expect(depositPosition(f, remove([put, close], close.id), '2027-06-01').value.gt(100000)).toBe(true);
  });

  it('starts again from a balance read in a passbook', () => {
    const e = deposit({ kind: 'EPF', rate: '12', balance: '250000', balanceDate: '2026-04-01', balanceSetAt: '2026-04-02T10:00:00.000Z' });
    const before = into(e, 200000, '2025-06-01');
    const sameDayAfter = { ...into(e, 5000, '2026-04-01'), createdAt: '2026-04-03T10:00:00.000Z' };
    const sameDayBefore = { ...into(e, 7000, '2026-04-01'), createdAt: '2026-04-01T10:00:00.000Z' };
    const p = depositPosition(e, [before, sameDayBefore, sameDayAfter], '2026-10-01');
    expect(p.value.toNumber()).toBeCloseTo(255000 * 1.06, 2);
    expect(p.invested.toNumber()).toBe(212000);
    // The past is still worked out the old way.
    expect(depositPosition(e, [before], '2025-06-01').value.toNumber()).toBe(200000);
  });

  it('works for a fixed deposit added before deposits had rates', () => {
    const old = holding({ type: 'FD', taxClass: 'DEBT', currentPrice: '105000', priceDate: '2026-06-01' });
    const txns = [buy(old.id, '2026-01-10', '1', '100000')];
    expect(computePositions({ holdings: [old], txns }, '2027-01-10')[0].value.toNumber()).toBe(105000);
    const now = { ...old, deposit: { kind: 'FD' as const, rate: '7', maturityDate: '2028-01-10' } };
    expect(computePositions({ holdings: [now], txns }, '2027-01-10')[0].value.toNumber()).toBeCloseTo(107185.9, 1);
  });
});

describe('monthly deposits', () => {
  const rd = deposit({ kind: 'RD', rate: '7', monthly: '5000', monthlyFrom: '2026-08-05', maturityDate: '2027-02-05' }, { name: 'Post office RD' });
  const start = vault({ holdings: [rd], txns: [into(rd, 5000, '2026-08-05')] });

  it('are added on their day, once, until it matures', () => {
    const dec = catchUp(start, '2026-12-29').data;
    expect(live(dec.txns).map(t => t.date).sort()).toEqual(['2026-08-05', '2026-09-05', '2026-10-05', '2026-11-05', '2026-12-05']);
    expect(catchUp(dec, '2026-12-29').changed).toBe(false);
    expect(live(catchUp(dec, '2028-01-01').data.txns)).toHaveLength(6);
    // One that was missed and deleted does not come back.
    const missed = { ...dec, txns: remove(dec.txns, `dep-${rd.id}-2026-11-05`) };
    expect(live(catchUp(missed, '2026-12-30').data.txns)).toHaveLength(4);
    // None after it is closed.
    const closed = { ...dec, txns: [...dec.txns, out(rd, 25000, '2026-12-20', true)] };
    expect(live(catchUp(closed, '2027-01-10').data.txns)).toHaveLength(6);
  });

  it('are in the calendar and in safe to spend, except EPF', () => {
    const epf = deposit({ kind: 'EPF', rate: '8.25', monthly: '9000', monthlyFrom: '2026-08-05' });
    const data = { ...start, holdings: [rd, epf] };
    expect(upcoming(data, 60, '2026-12-29').map(i => [i.date, i.kind, i.amount.toNumber()])).toEqual([['2027-01-05', 'DEPOSIT', 5000]]);
    expect(safeToSpend(data, '2027-01-03').commitments.toNumber()).toBe(5000);
  });

  it('know what the deposit will come to', () => {
    const end = depositOn(rd, start.txns, '2027-02-05');
    expect(end.invested.toNumber()).toBe(30000);
    expect(end.value.toNumber()).toBeGreaterThan(30500);
  });
});

describe('deposits next to other investments', () => {
  const h = fd();
  const share = holding({ name: 'HDFC Bank', type: 'STOCK', isin: 'INE040A01034', currentPrice: '1000', importSource: 'BROKER' });
  const data = vault({ holdings: [{ ...h, name: 'HDFC Bank' }, share], txns: [into(h, 100000, '2026-01-10'), buy(share.id, '2025-01-10', '10', '900')] });

  it('count in net worth and in the yearly return of everything', () => {
    const positions = computePositions(data, '2027-01-10');
    expect(netWorth(data, undefined, positions).assets.toNumber()).toBeCloseTo(107185.9 + 10000, 1);
    const alone = summarize(positions.slice(0, 1), '2027-01-10');
    expect(alone.xirr).toBeCloseTo(0.0719, 3);
  });

  it('are never taken for a share with the same name in a broker file', () => {
    const file = parseHoldingsSheet(new TextEncoder().encode('Instrument,Qty.,Avg. cost,LTP,Invested,Cur. val,P&L\nHDFCBANK,25,900,1000,22500,25000,2500'));
    const named = { ...file, holdings: file.holdings.map(x => ({ ...x, name: 'HDFC Bank' })) };
    const opts = { ownerId: 'self', broker: 'Zerodha', asOf: '2027-01-10' };
    expect(missingFromFile(data, named, opts).map(m => m.holding.id)).not.toContain(h.id);
    const after = applyStatement(data, named, named.holdings, opts).data;
    expect(after.txns.filter(t => t.holdingId === h.id)).toHaveLength(1);
    expect(after.holdings.find(x => x.id === h.id)).toEqual(data.holdings[0]);
  });

  it('stay out of capital gains tax, since their interest is income', () => {
    const closed = [...data.txns, out(h, 107000, '2026-12-01', true)];
    expect(taxReport(computePositions({ ...data, txns: closed }, '2027-01-10'), '2026-27', '30').rows).toEqual([]);
  });

  it('bring up the day they mature, and nothing about prices or having too much in one place', () => {
    const only = vault({ holdings: [h, fd({ maturityDate: '2030-01-01' })], txns: [into(h, 900000, '2026-01-10')] });
    const keys = (asOf: string) => insights(only, computePositions(only, asOf), { asOf, synced: true }).map(i => i.key);
    expect(keys('2027-06-01')).toEqual([]);
    expect(keys('2027-12-20')).toEqual([`deposit-maturing-${h.id}-2028-01-10`]);
    expect(keys('2028-02-01')).toEqual([`deposit-matured-${h.id}-2028-01-10`]);
  });
});
