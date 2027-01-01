import { D, type Decimal, ZERO } from '../../src/domain/money';
import { addDays, daysBetween, monthEnd, monthStart, today, type ISODate } from '../../src/domain/dates';
import { live } from '../../src/domain/records';
import { catchUp } from '../../src/domain/catchUp';
import { computePositions, summarize, type Position } from '../../src/domain/portfolio';
import { netWorth } from '../../src/domain/networth';
import { safeToSpend, upcoming } from '../../src/domain/planner/calendar';
import { cardStatus } from '../../src/domain/cards';
import { remainingSchedule, totals, inMoratorium, accrueBalance } from '../../src/domain/loans';
import { harvestSuggestions, taxReport } from '../../src/domain/tax/capitalGains';
import { financialYear } from '../../src/domain/dates';
import type { EntryKind, VaultData } from '../../src/domain/types';

/** Rupees rounded to 2 places; the model sees plain numbers, never Decimal objects. */
const r = (v: Decimal | string | number | null | undefined): number => Math.round(D(v).toNumber() * 100) / 100;
const pct = (v: number | null | undefined): number | null => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 10000) / 100);

/**
 * Today's catch-up (EMIs, SIP buys, salary and bill entries) is applied in memory only, so the
 * answers match what the app shows now. Nothing is ever written back to the file.
 */
export function prepare(data: VaultData, asOf: ISODate = today()): VaultData {
  return catchUp(data, asOf).data;
}

const ownerName = (data: VaultData, id: string) => live(data.owners).find(o => o.id === id)?.name ?? id;

export function overview(data: VaultData, asOf: ISODate = today()) {
  const positions = computePositions(data, asOf);
  const nw = netWorth(data, undefined, positions);
  const s = summarize(positions, asOf);
  const sts = safeToSpend(data, asOf);
  return {
    asOf,
    netWorth: r(nw.netWorth),
    assets: r(nw.assets),
    liabilities: r(nw.liabilities),
    invested: r(nw.invested),
    unrealizedGain: r(s.unrealized),
    unrealizedGainPct: Math.round(s.unrealizedPct * 100) / 100,
    portfolioXirrPct: pct(s.xirr),
    holdingsCount: s.count,
    allocation: Object.fromEntries(Object.entries(nw.byType).map(([k, v]) => [k, r(v)])),
    thisMonth: {
      month: sts.month,
      expectedOrRecordedIncome: r(sts.income),
      commitmentsDue: r(sts.commitments),
      spentSoFar: r(sts.spent),
      safeToSpend: r(sts.safe),
      perDay: r(sts.perDay),
      daysLeft: sts.daysLeft,
    },
    people: live(data.owners).map(o => o.name),
  };
}

export function holdingsList(data: VaultData, opts: { owner?: string; type?: string; includeSold?: boolean } = {}, asOf: ISODate = today()) {
  const positions = computePositions(data, asOf)
    .filter(p => opts.includeSold || p.units.gt(0))
    .filter(p => !opts.type || p.holding.type === opts.type.toUpperCase())
    .filter(p => !opts.owner || ownerName(data, p.holding.ownerId).toLowerCase() === opts.owner.toLowerCase());
  return positions
    .sort((a, b) => b.value.cmp(a.value))
    .map(p => ({
      name: p.holding.name,
      type: p.holding.type,
      ...(p.holding.deposit ? { deposit: { kind: p.holding.deposit.kind, ratePct: r(p.holding.deposit.rate), maturesOn: p.holding.deposit.maturityDate ?? null } } : {}),
      owner: ownerName(data, p.holding.ownerId),
      units: r(p.units),
      avgCost: r(p.avgCost),
      price: r(p.price),
      invested: r(p.invested),
      value: r(p.value),
      unrealizedGain: r(p.unrealized),
      unrealizedGainPct: Math.round(p.unrealizedPct * 100) / 100,
      xirrPct: pct(p.xirr),
      priceDate: p.holding.priceDate ?? null,
      firstBuy: p.firstBuy ?? null,
    }));
}

export function spending(data: VaultData, month: string = today().slice(0, 7)) {
  const start = monthStart(`${month}-01`);
  const end = monthEnd(start);
  const entries = live(data.entries).filter(e => e.date >= start && e.date <= end);
  const spent = entries.filter(e => e.kind === 'EXPENSE');
  const income = entries.filter(e => e.kind === 'INCOME').reduce((s, e) => s.plus(D(e.amount)), ZERO);
  const byCategory = new Map<string, Decimal>();
  for (const e of spent) byCategory.set(e.category, (byCategory.get(e.category) ?? ZERO).plus(D(e.amount)));
  const total = spent.reduce((s, e) => s.plus(D(e.amount)), ZERO);
  const invested = live(data.txns).filter(t => t.sipId && t.kind === 'BUY' && t.date >= start && t.date <= end).reduce((s, t) => s.plus(D(t.amount)), ZERO);
  return {
    month,
    spent: r(total),
    income: r(income),
    investedViaSips: r(invested),
    leftAfterSpendAndSips: r(income.minus(total).minus(invested)),
    byCategory: [...byCategory.entries()].sort((a, b) => b[1].cmp(a[1])).map(([category, v]) => ({ category, amount: r(v), sharePct: total.gt(0) ? Math.round(v.div(total).times(1000).toNumber()) / 10 : 0 })),
    largest: spent.sort((a, b) => D(b.amount).cmp(D(a.amount))).slice(0, 5).map(e => ({ date: e.date, description: e.description, category: e.category, amount: r(e.amount) })),
  };
}

interface TxnFilter { from?: ISODate; to?: ISODate; category?: string; search?: string; kind?: EntryKind; limit?: number }

export function transactions(data: VaultData, f: TxnFilter = {}) {
  const q = f.search?.trim().toLowerCase();
  const rows = live(data.entries)
    .filter(e => (!f.from || e.date >= f.from) && (!f.to || e.date <= f.to))
    .filter(e => !f.category || e.category.toLowerCase() === f.category.toLowerCase())
    .filter(e => !f.kind || e.kind === f.kind)
    .filter(e => !q || `${e.description} ${e.category}`.toLowerCase().includes(q))
    .sort((a, b) => b.date.localeCompare(a.date));
  const limit = Math.min(Math.max(f.limit ?? 50, 1), 200);
  return {
    matched: rows.length,
    total: r(rows.filter(e => e.kind !== 'CARD_PAYMENT').reduce((s, e) => s.plus(e.kind === 'INCOME' ? D(e.amount) : D(e.amount).neg()), ZERO)),
    totalNote: 'Net: income minus expenses over all matched rows. Credit card bill payments are left out: the purchases are the expenses.',
    shown: Math.min(limit, rows.length),
    entries: rows.slice(0, limit).map(e => ({ date: e.date, kind: e.kind, description: e.description, category: e.category, paymentMethod: e.paymentMethod, amount: r(e.amount) })),
  };
}

export function cardsList(data: VaultData, asOf: ISODate = today()) {
  return live(data.cards).map(c => {
    const s = cardStatus(c, data.entries, asOf);
    return { name: c.name, holder: ownerName(data, c.ownerId), stillToPay: r(s.bill), dueOn: s.bill.gt(0) ? s.dueDate : null, overdue: s.overdue, spentSinceBill: r(s.next), nextBillOn: s.nextBillDate, owedInAll: r(s.owed) };
  });
}

export function loansList(data: VaultData, asOf: ISODate = today()) {
  return live(data.loans).map(l => {
    const sched = l.closedAt ? [] : remainingSchedule(l);
    const t = totals(sched);
    const waiting = inMoratorium(l, asOf);
    return {
      name: l.name,
      lender: l.lender ?? null,
      borrower: ownerName(data, l.ownerId),
      status: l.closedAt ? 'closed' : waiting ? 'repayment not started' : 'repaying',
      annualRatePct: r(l.annualRate),
      outstanding: r(l.balance),
      outstandingAsOf: l.balanceAsOf,
      emi: r(l.emi),
      firstEmiDate: l.firstEmiDate ?? null,
      projectedBalanceAtFirstEmi: waiting && l.firstEmiDate ? r(accrueBalance(l, l.firstEmiDate)) : null,
      monthsLeft: t.months,
      interestStillToPay: r(t.interest),
      endsOn: sched[sched.length - 1]?.date ?? null,
    };
  });
}

export function upcomingMoney(data: VaultData, days = 30, asOf: ISODate = today()) {
  const items = upcoming(data, Math.min(Math.max(days, 1), 120), asOf);
  return {
    from: asOf,
    to: addDays(asOf, days - 1),
    goingOut: r(items.filter(i => i.outflow).reduce((s, i) => s.plus(i.amount), ZERO)),
    comingIn: r(items.filter(i => !i.outflow).reduce((s, i) => s.plus(i.amount), ZERO)),
    items: items.map(i => ({ date: i.date, kind: i.kind, title: i.title, amount: r(i.amount), direction: i.outflow ? 'out' : 'in' })),
  };
}

export function sipsList(data: VaultData) {
  return live(data.sips).map(s => ({ name: s.name, amount: r(s.amount), dayOfMonth: s.dayOfMonth, status: s.status, startDate: s.startDate, endDate: s.endDate ?? null }));
}

export function capitalGains(data: VaultData, fy?: string, asOf: ISODate = today()) {
  const year = fy ?? financialYear(asOf);
  const positions: Position[] = computePositions(data, asOf);
  const rep = taxReport(positions, year, data.settings.slabRatePct);
  const harvest = harvestSuggestions(positions, rep.exemptionLeft, asOf);
  return {
    financialYear: year,
    disclaimer: 'Estimate from the data in Finora, not tax advice. Check with a chartered accountant before filing.',
    shortTermGain: r(rep.shortTermGain),
    longTermGain: r(rep.longTermGain),
    exemption112A: rep.exemption,
    exemptionUsed: r(rep.exemptionUsed),
    exemptionLeft: r(rep.exemptionLeft),
    estimatedTax: r(rep.totalTax),
    unusedLossesCarriedForward: { shortTerm: r(rep.carryForwardShort), longTerm: r(rep.carryForwardLong) },
    harvestingIdeas: harvest.slice(0, 8).map(h => ({ holding: h.position.holding.name, sellUnits: r(h.units), saleValue: r(h.saleValue), gainRealisedWithinExemption: r(h.gain), taxSavedLater: r(h.taxSaved) })),
  };
}

export function goalsList(data: VaultData, asOf: ISODate = today()) {
  return live(data.goals).map(g => ({ name: g.name, targetAmount: r(g.targetAmount), targetDate: g.targetDate, daysLeft: daysBetween(asOf, g.targetDate) }));
}
