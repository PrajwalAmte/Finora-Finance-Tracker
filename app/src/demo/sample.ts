import { CREDIT_CARD, cardStatus, lastBillDate, payBill } from '../domain/cards';
import { catchUp } from '../domain/catchUp';
import { addDays, addMonths, dayInMonth, nowStamp, today, type ISODate } from '../domain/dates';
import { newLoanFields } from '../domain/loans';
import { computePosition } from '../domain/portfolio';
import { create } from '../domain/records';
import type { Card, Entry, Goal, Holding, Loan, Owner, Recurring, Sip, Snapshot, Txn, VaultData } from '../domain/types';
import { emptyVault } from '../vault/schema';

/**
 * A made-up vault (fake people, fake numbers) that fills every screen. Used by "Look around with
 * sample data" on the welcome screen.
 *
 * Every date is relative to `now`, so the sample never looks stale.
 */

interface SampleHolding {
  owner?: string;
  name: string;
  type: Holding['type'];
  taxClass: Holding['taxClass'];
  symbol?: string;
  folio?: string;
  nominee?: string;
  price: number;
  /** [months ago, units, price paid] */
  lots: [number, number, number][];
  /** [days ago, units, sale price] */
  sold?: [number, number, number];
  /** [rate, months until it matures] */
  deposit?: [number, number];
}

const SPOUSE = 'sample-spouse';

const HOLDINGS: SampleHolding[] = [
  { name: 'Parag Parikh Flexi Cap Fund Direct Growth', type: 'MUTUAL_FUND', taxClass: 'EQUITY', folio: '10234567', nominee: 'Ananya Mehta', price: 84.2, lots: [[34, 900, 62.1], [21, 500, 70.4], [11, 300, 78.9]], sold: [75, 250, 80.2] },
  { name: 'UTI Nifty 50 Index Fund Direct Growth', type: 'MUTUAL_FUND', taxClass: 'EQUITY', folio: '50981234', nominee: 'Ananya Mehta', price: 168.4, lots: [[39, 700, 118.3], [18, 350, 149.7]] },
  { name: 'HDFC Mid-Cap Opportunities Fund Direct Growth', type: 'MUTUAL_FUND', taxClass: 'EQUITY', folio: '77120345', price: 212.5, lots: [[31, 600, 151.2], [13, 250, 189.8]] },
  { name: 'Nippon India Nifty BeES', type: 'ETF', taxClass: 'EQUITY', symbol: 'NIFTYBEES', price: 279.6, lots: [[28, 120, 245.5]] },
  { name: 'Infosys', type: 'STOCK', taxClass: 'EQUITY', symbol: 'INFY', price: 1612, lots: [[32, 40, 1425]] },
  { owner: SPOUSE, name: 'Sovereign Gold Bond', type: 'GOLD', taxClass: 'OTHER', nominee: 'Rohan Mehta', price: 9150, lots: [[26, 12, 6210]] },
  { owner: SPOUSE, name: 'SBI Fixed Deposit', type: 'FD', taxClass: 'DEBT', nominee: 'Rohan Mehta', price: 1, lots: [[12, 100000, 1]], deposit: [7.1, 12] },
];

/** [holding index, monthly amount] */
const SIPS: [number, number][] = [[0, 5000], [1, 4000], [2, 4000]];

/** [day of month, category, description, paid with, amount] */
const SPENDING: [number, string, string, string, number][] = [
  [2, 'Groceries', 'BigBasket order', 'UPI', 2140],
  [3, 'Food', 'Lunch with team', 'Credit Card', 640],
  [4, 'Transport', 'Metro recharge', 'UPI', 500],
  [6, 'Shopping', 'Running shoes', 'Credit Card', 3899],
  [8, 'Food', 'Weekend brunch', 'Credit Card', 1480],
  [9, 'Personal Care', 'Salon', 'UPI', 700],
  [11, 'Bills & Utilities', 'Electricity bill', 'Net Banking', 2260],
  [12, 'Transport', 'Cab to airport', 'UPI', 1150],
  [14, 'Travel', 'Train tickets home', 'Credit Card', 2850],
  [15, 'Food', 'Dinner out', 'Credit Card', 1920],
  [17, 'Groceries', 'Fruits and veg', 'UPI', 780],
  [19, 'Entertainment', 'Movie night', 'UPI', 900],
  [21, 'Food', 'Chai and snacks', 'UPI', 230],
  [23, 'Health', 'Pharmacy', 'UPI', 640],
  [25, 'Shopping', 'Headphones', 'Credit Card', 2999],
  [27, 'Transport', 'Fuel', 'UPI', 1800],
];

const stamp = (d: ISODate) => `${d}T08:00:00.000Z`;

export function sampleVault(now: ISODate = today()): VaultData {
  let data = emptyVault('sample', 'Rohan Mehta');
  data.owners.push(create<Owner>({ id: SPOUSE, name: 'Ananya Mehta', relation: 'SPOUSE' }));

  const holdingIds = HOLDINGS.map(f => {
    const h = create<Holding>({
      ownerId: f.owner ?? 'self', name: f.name, type: f.type, taxClass: f.taxClass, symbol: f.symbol, folio: f.folio, nominee: f.nominee,
      ...(f.deposit
        ? { deposit: { kind: 'FD' as const, rate: String(f.deposit[0]), maturityDate: addMonths(now, f.deposit[1]) } }
        : { currentPrice: String(f.price), priceDate: now }),
    });
    data.holdings.push(h);
    const trade = (kind: 'BUY' | 'SELL', date: ISODate, units: number, price: number) =>
      data.txns.push(create<Txn>({ holdingId: h.id, date, kind, units: String(units), price: String(price), amount: (units * price).toFixed(2), source: 'MANUAL' }));
    for (const [monthsAgo, units, price] of f.lots) trade('BUY', addMonths(now, -monthsAgo), units, price);
    if (f.sold) trade('SELL', addDays(now, -f.sold[0]), f.sold[1], f.sold[2]);
    return h.id;
  });

  const thisTenth = dayInMonth(now, 10);
  const lastTenth = thisTenth <= now ? thisTenth : addMonths(thisTenth, -1);
  const sipIds = SIPS.map(([i, amount]) => {
    const fund = HOLDINGS[i];
    const sip = create<Sip>({
      ownerId: 'self', name: fund.name, holdingId: holdingIds[i], amount: String(amount), dayOfMonth: 10,
      startDate: addMonths(lastTenth, -5), status: 'ACTIVE', autoRecord: true, lastInstallment: lastTenth,
    });
    data.sips.push(sip);
    for (let m = 0; m < 6; m++) {
      const price = fund.price * (0.9 + 0.02 * m);
      data.txns.push(create<Txn>({
        holdingId: holdingIds[i], date: addMonths(lastTenth, m - 5), kind: 'BUY', sipId: sip.id, source: 'SIP_AUTO',
        units: String(Math.round((amount / price) * 1000) / 1000), price: price.toFixed(2), amount: String(amount),
      }));
    }
    return sip.id;
  });

  const loanStart = dayInMonth(addMonths(now, -33), 5);
  data.loans.push({
    ...create<Loan>({
      ...newLoanFields({ principal: 450000, annualRate: 11.2, tenureMonths: 60, startDate: loanStart, interestType: 'COMPOUND', compounding: 'MONTHLY' }),
      ownerId: 'self', name: 'Car loan', lender: 'HDFC Bank',
    }),
    createdAt: stamp(loanStart),
  });

  const monthly = (name: string, kind: Recurring['kind'], amount: number, dayOfMonth: number, category: string) =>
    ({ ...create<Recurring>({ name, kind, amount: String(amount), dayOfMonth, category, active: true }), createdAt: stamp(addMonths(now, -5)) });
  data.recurring.push(
    monthly('Salary', 'INCOME', 98000, 1, 'Salary'),
    monthly('Rent', 'EXPENSE', 17500, 1, 'Rent'),
    monthly('Internet', 'EXPENSE', 999, 7, 'Bills & Utilities'),
  );

  data.goals.push(
    create<Goal>({ name: 'House down payment', targetAmount: '1500000', targetDate: addMonths(now, 72), inflationPct: '6', expectedReturnPct: '11', holdingIds: [holdingIds[1], holdingIds[2]], sipIds: [sipIds[1], sipIds[2]] }),
    create<Goal>({ name: 'Trip to Japan', targetAmount: '300000', targetDate: addMonths(now, 20), inflationPct: '5', expectedReturnPct: '9', holdingIds: [holdingIds[0]], sipIds: [sipIds[0]] }),
  );

  const firstBill = lastBillDate(18, addMonths(dayInMonth(now, 1), -3));
  const card = create<Card>({ ownerId: 'self', name: 'HDFC Millennia', billDay: 18, dueDay: 5, due: '0', billDate: firstBill, asOf: firstBill });
  data.cards.push(card);

  // Four months of spending, on days that have already passed. Tips compare a month with the three before it.
  for (const [monthsAgo, factor] of [[0, 1], [1, 1.08], [2, 0.94], [3, 1.03]]) {
    const first = addMonths(dayInMonth(now, 1), -monthsAgo);
    for (const [d, category, description, paymentMethod, amount] of SPENDING) {
      const date = dayInMonth(first, d);
      // The shoes are a one-off, so this month's shopping stands out the way a real splurge would.
      if (date > now || (monthsAgo > 0 && description === 'Running shoes')) continue;
      data.entries.push(create<Entry>({ ownerId: 'self', kind: 'EXPENSE', date, amount: String(Math.round(amount * factor)), description, category, paymentMethod, cardId: paymentMethod === CREDIT_CARD ? card.id : undefined, source: 'MANUAL' }));
    }
  }

  // Every card bill is paid in full on the day it is due.
  for (let billed = addMonths(firstBill, 1); billed <= now; billed = addMonths(billed, 1)) {
    const { bill, dueDate } = cardStatus(card, data.entries, billed);
    if (dueDate <= now) data = payBill(data, card, { amount: bill, date: dueDate });
  }

  data.settings.monthlySavingsTarget = '10000';
  // Otherwise the sample would open with "no backup yet" and "prices are old" warnings.
  data.settings.lastExportAt = nowStamp();
  data.settings.lastPriceRefreshAt = nowStamp();

  // Everything was added on its own date, so no month looks as if it all arrived at once.
  data.txns = data.txns.map(t => ({ ...t, createdAt: stamp(t.date) }));
  data.holdings = data.holdings.map((h, i) => ({ ...h, createdAt: stamp(addMonths(now, -HOLDINGS[i].lots[0][0])) }));

  // Bring EMIs, salary and bills up to date the way the app does on open, then work out the days before
  // from the same transactions, with prices that rise slowly up to today's.
  const caught = catchUp(data, now).data;
  const owed = caught.loanEvents.filter(e => e.balanceAfter).sort((a, b) => a.date.localeCompare(b.date));
  const history: Snapshot[] = [];
  for (let i = 150; i >= 1; i--) {
    const date = addDays(now, -i);
    const prices = 1 - 0.07 * (i / 150) + Math.sin(i / 6) * 0.008 * Math.min(1, i / 20);
    const parts = caught.owners.map(o => {
      let investments = 0;
      let deposits = 0;
      for (const h of caught.holdings.filter(x => x.ownerId === o.id)) {
        if (h.deposit) deposits += computePosition(h, caught.txns, date).value.toNumber();
        else for (const t of caught.txns) if (t.holdingId === h.id && t.date <= date) investments += Number(t.units) * (t.kind === 'BUY' ? 1 : -1) * Number(h.currentPrice) * prices;
      }
      const loans = o.id === 'self' ? Number(owed.filter(e => e.date <= date).pop()?.balanceAfter ?? 0) : 0;
      return [o.id, { investments, deposits, loans }] as const;
    });
    const sum = (k: 'investments' | 'deposits' | 'loans') => parts.reduce((s, [, p]) => s + p[k], 0);
    const assets = sum('investments') + sum('deposits');
    history.push(create<Snapshot>({
      id: `snap-${date}`, date, assets: assets.toFixed(2), liabilities: sum('loans').toFixed(2), netWorth: (assets - sum('loans')).toFixed(2),
      invested: (assets * 0.78).toFixed(2), byType: { FD: sum('deposits').toFixed(2) },
      byOwner: Object.fromEntries(parts.map(([id, p]) => [id, { investments: p.investments.toFixed(2), deposits: p.deposits.toFixed(2), loans: p.loans.toFixed(2) }])),
    }));
  }
  return { ...caught, snapshots: [...history, ...caught.snapshots] };
}
