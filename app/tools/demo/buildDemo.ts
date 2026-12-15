/**
 * Builds a made-up vault (fake person, fake numbers) for README screenshots:
 *   npx tsx tools/demo/buildDemo.ts > public/__demo.json
 * Everything is relative to today, so the screens always look current.
 */
import { catchUp } from '../../src/domain/catchUp';
import { netWorth } from '../../src/domain/networth';
import { addDays, addMonths, today } from '../../src/domain/dates';
import { create } from '../../src/domain/records';
import { emptyVault } from '../../src/vault/schema';
import { newLoanFields } from '../../src/domain/loans';
import type { Entry, Holding, Loan, Recurring, Sip, Snapshot, Txn } from '../../src/domain/types';

const now = today();
const stamp = (d: string) => `${d}T08:00:00.000Z`;
const data = emptyVault('demo-device', 'Rohan Mehta');

const funds: { name: string; type: Holding['type']; price: number; lots: [string, number, number][] }[] = [
  { name: 'Parag Parikh Flexi Cap Fund Direct Growth', type: 'MUTUAL_FUND', price: 84.2, lots: [['2024-02-12', 900, 62.1], ['2025-03-10', 500, 70.4], ['2026-01-10', 300, 78.9]] },
  { name: 'UTI Nifty 50 Index Fund Direct Growth', type: 'MUTUAL_FUND', price: 168.4, lots: [['2023-09-05', 700, 118.3], ['2025-06-10', 350, 149.7]] },
  { name: 'HDFC Mid-Cap Opportunities Fund Direct Growth', type: 'MUTUAL_FUND', price: 212.5, lots: [['2024-05-20', 600, 151.2], ['2025-11-10', 250, 189.8]] },
  { name: 'Nippon India Nifty BeES', type: 'ETF', price: 279.6, lots: [['2024-08-14', 120, 245.5]] },
  { name: 'Infosys', type: 'STOCK', price: 1612, lots: [['2024-04-02', 40, 1425]] },
];
const holdingIds: string[] = [];
for (const f of funds) {
  const h = create<Holding>({ ownerId: 'self', name: f.name, type: f.type, taxClass: 'EQUITY', currentPrice: String(f.price), priceDate: now, symbol: f.type === 'MUTUAL_FUND' ? undefined : f.name.split(' ')[0].toUpperCase() });
  holdingIds.push(h.id);
  data.holdings.push(h);
  for (const [date, units, price] of f.lots) {
    data.txns.push(create<Txn>({ holdingId: h.id, date, kind: 'BUY', units: String(units), price: String(price), amount: (units * price).toFixed(2), source: 'MANUAL' }));
  }
}

// Three SIPs on the 10th, with this and last month's instalments already recorded.
const sipPlan: [number, number, number][] = [[0, 5000, 5], [1, 4000, 5], [2, 4000, 5]];
for (const [i, amount] of sipPlan.map(([i, a]) => [i, a] as const)) {
  const sip = create<Sip>({ ownerId: 'self', name: funds[i].name, holdingId: holdingIds[i], amount: String(amount), dayOfMonth: 10, startDate: '2026-06-10', status: 'ACTIVE', autoRecord: true, lastInstallment: addMonths(now.slice(0, 8) + '10', now.slice(8) >= '10' ? 0 : -1) });
  data.sips.push(sip);
  for (let m = 0; m < 6; m++) {
    const date = addMonths('2026-06-10', m);
    if (date > now) break;
    const price = funds[i].price * (0.9 + 0.02 * m);
    const units = Math.round((amount / price) * 1000) / 1000;
    data.txns.push(create<Txn>({ holdingId: holdingIds[i], date, kind: 'BUY', units: String(units), price: price.toFixed(2), amount: String(amount), sipId: sip.id, source: 'SIP_AUTO' }));
  }
}

// A car loan that is well into repayment.
const loan = create<Loan>({
  ...newLoanFields({ principal: 450000, annualRate: 9.1, tenureMonths: 60, startDate: '2024-03-05', interestType: 'COMPOUND', compounding: 'MONTHLY' }),
  ownerId: 'self', name: 'Car loan', lender: 'HDFC Bank',
});
data.loans.push({ ...loan, createdAt: stamp('2024-03-05') });

const monthly = (name: string, kind: Recurring['kind'], amount: number, dayOfMonth: number, category: string) =>
  ({ ...create<Recurring>({ name, kind, amount: String(amount), dayOfMonth, category, active: true }), createdAt: stamp('2026-09-15') });
data.recurring.push(
  monthly('Salary', 'INCOME', 98000, 1, 'Salary'),
  monthly('Rent', 'EXPENSE', 17500, 1, 'Rent'),
  monthly('Internet', 'EXPENSE', 999, 7, 'Bills & Utilities'),
);

// Spending this month and last, on days that have already passed.
const spend: [number, string, string, string, number, string][] = [
  [2, 'Groceries', 'BigBasket order', 'UPI', 2140, 'Groceries'],
  [3, 'Food', 'Lunch with team', 'Credit Card', 640, 'Food'],
  [4, 'Transport', 'Metro recharge', 'UPI', 500, 'Transport'],
  [6, 'Shopping', 'Running shoes', 'Credit Card', 3899, 'Shopping'],
  [8, 'Food', 'Weekend brunch', 'Credit Card', 1480, 'Food'],
  [9, 'Personal Care', 'Salon', 'UPI', 700, 'Personal Care'],
  [11, 'Bills & Utilities', 'Electricity bill', 'Net Banking', 2260, 'Bills & Utilities'],
  [12, 'Transport', 'Cab to airport', 'UPI', 1150, 'Transport'],
  [14, 'Travel', 'Train tickets home', 'Credit Card', 2850, 'Travel'],
  [15, 'Food', 'Dinner out', 'Credit Card', 1920, 'Food'],
  [17, 'Groceries', 'Fruits and veg', 'UPI', 780, 'Groceries'],
  [19, 'Entertainment', 'Movie night', 'UPI', 900, 'Entertainment'],
  [21, 'Food', 'Chai and snacks', 'UPI', 230, 'Food'],
  [23, 'Health', 'Pharmacy', 'UPI', 640, 'Health'],
  [25, 'Shopping', 'Headphones', 'Credit Card', 2999, 'Shopping'],
  [27, 'Transport', 'Fuel', 'UPI', 1800, 'Transport'],
];
const ym = now.slice(0, 7);
for (const [month, factor] of [[ym, 1], [addMonths(`${ym}-01`, -1).slice(0, 7), 1.08]] as const) {
  for (const [d, category, description, paymentMethod, amount] of spend) {
    const date = `${month}-${String(d).padStart(2, '0')}`;
    if (date > now) continue;
    data.entries.push(create<Entry>({ ownerId: 'self', kind: 'EXPENSE', date, amount: String(Math.round(amount * factor)), description, category, paymentMethod, source: 'MANUAL' }));
  }
}

data.settings.monthlySavingsTarget = '10000';

// Bring EMIs, salary and bills up to date the way the app does on open, then build a history
// that ends where today's real net worth is, so the chart has no jump at the right edge.
const caught = catchUp(data, now).data;
const target = netWorth(caught).netWorth.toNumber();
const days = 150;
for (let i = days; i >= 1; i--) {
  const date = addDays(now, -i);
  const t = (days - i) / days;
  const wobble = 1 + Math.sin(i / 6) * 0.012;
  const nw = (target * (0.55 + 0.43 * t * t * 0.6 + 0.43 * t * 0.4)) * wobble;
  const assets = nw + 300000;
  caught.snapshots.push(create<Snapshot>({ id: `snap-${date}`, date, assets: assets.toFixed(2), liabilities: '300000.00', netWorth: nw.toFixed(2), invested: (assets * 0.78).toFixed(2), byType: {} }));
}

process.stdout.write(JSON.stringify(caught));
