import { D, type Decimal, ZERO } from './money';
import { addMonths, daysBetween, financialYear, formatDay, monthKey, monthStart, stampDate, today, type ISODate } from './dates';
import { live } from './records';
import { cardStatus } from './cards';
import { depositOn } from './deposits';
import type { Position } from './portfolio';
import { dueInstallments } from './sips';
import { safeToSpend } from './planner/calendar';
import { harvestSuggestions, taxReport } from './tax/capitalGains';
import type { Holding, VaultData } from './types';

type Severity = 'ALERT' | 'WARN' | 'TIP' | 'GOOD';

export interface Insight {
  /** Stable per period, so dismissing hides it until the situation recurs next period. */
  key: string;
  severity: Severity;
  title: string;
  body: string;
  route?: string;
}

const fmt = (d: Decimal) => `₹${Math.round(d.toNumber()).toLocaleString('en-IN')}`;

/** Rule-based observations, worked out on the device. `synced`: the vault also has a copy in the person's own cloud. */
export function insights(data: VaultData, positions: Position[], { asOf = today(), synced = false }: { asOf?: ISODate; synced?: boolean } = {}): Insight[] {
  const out: Insight[] = [];
  const month = monthKey(asOf);

  const entries = live(data.entries).filter(e => e.kind === 'EXPENSE');
  const thisMonth = new Map<string, Decimal>();
  const prior = new Map<string, Decimal>();
  const priorStart = addMonths(monthStart(asOf), -3);
  for (const e of entries) {
    if (monthKey(e.date) === month) thisMonth.set(e.category, (thisMonth.get(e.category) ?? ZERO).plus(D(e.amount)));
    else if (e.date >= priorStart && e.date < monthStart(asOf)) prior.set(e.category, (prior.get(e.category) ?? ZERO).plus(D(e.amount)));
  }
  const dayOfMonth = Number(asOf.slice(8, 10));
  for (const [cat, spent] of thisMonth) {
    const avg = (prior.get(cat) ?? ZERO).div(3);
    if (avg.lt(1000)) continue;
    if (spent.gt(avg.times(1.4))) {
      const pct = Math.round(spent.div(avg).minus(1).times(100).toNumber());
      out.push({
        key: `spend-${cat}-${month}`, severity: 'WARN',
        title: `${cat} is ${pct}% above usual`,
        body: `${fmt(spent)} so far this month vs a ${fmt(avg)} monthly average${dayOfMonth < 20 ? `, with ${30 - dayOfMonth} days to go` : ''}.`,
        route: '/spend',
      });
    }
  }

  const sts = safeToSpend(data, asOf);
  if (sts.income.gt(0) && sts.safe.lt(0)) {
    out.push({
      key: `overspend-${month}`, severity: 'ALERT',
      title: 'Spending is ahead of income this month',
      body: `After EMIs, SIPs and bills you are ${fmt(sts.safe.neg())} over. Consider pausing discretionary spends.`,
      route: '/plan',
    });
  }

  for (const sip of live(data.sips)) {
    const due = dueInstallments(sip, asOf);
    if (due.length > 0 && !sip.autoRecord) {
      out.push({
        key: `sip-missed-${sip.id}-${due[due.length - 1]}`, severity: 'WARN',
        title: `${sip.name}: ${due.length} installment${due.length > 1 ? 's' : ''} not recorded`,
        body: 'Mark them paid or import your latest CAS so returns stay accurate.',
        route: '/invest',
      });
    }
  }

  for (const card of live(data.cards)) {
    const s = cardStatus(card, data.entries, asOf);
    if (!s.overdue) continue;
    out.push({
      key: `card-overdue-${card.id}-${s.dueDate}`, severity: 'ALERT',
      title: `${card.name} bill was due on ${formatDay(s.dueDate, 'd MMM')}`,
      body: `${fmt(s.bill)} is not marked as paid. If you paid it, tap to record it.`,
      route: `/spend/cards/${card.id}`,
    });
  }

  for (const loan of live(data.loans)) {
    if (loan.closedAt) continue;
    const bal = D(loan.balance);
    const months = bal.gt(0) && D(loan.emi).gt(0) ? Math.ceil(bal.div(D(loan.emi)).toNumber()) : 0;
    if (months > 0 && months <= 3) {
      out.push({
        key: `loan-ending-${loan.id}`, severity: 'GOOD',
        title: `${loan.name} closes in about ${months} month${months > 1 ? 's' : ''}`,
        body: `Plan where the ${fmt(D(loan.emi))} EMI goes next: a SIP keeps the habit going.`,
        route: `/loans/${loan.id}`,
      });
    }
    if (D(loan.annualRate).gte(11) && bal.gt(50000)) {
      out.push({
        key: `loan-costly-${loan.id}-${month}`, severity: 'TIP',
        title: `${loan.name} costs ${D(loan.annualRate).toString()}% a year`,
        body: 'Prepaying a loan this expensive usually beats investing. Tap to compare both.',
        route: `/loans/${loan.id}/simulate`,
      });
    }
  }

  for (const { holding: h, units } of positions) {
    const matures = h.deposit?.maturityDate;
    if (!matures || units.lte(0) || daysBetween(asOf, matures) > 30) continue;
    const worth = fmt(depositOn(h, data.txns, matures).value);
    const done = matures <= asOf;
    out.push({
      key: `deposit-${done ? 'matured' : 'maturing'}-${h.id}-${matures}`, severity: done ? 'WARN' : 'TIP',
      title: done ? `${h.name} has matured` : `${h.name} matures on ${formatDay(matures, 'd MMM')}`,
      body: done ? `It came to about ${worth}. Close it, or update it if you renewed.` : `It will be worth about ${worth}. Decide whether to renew it.`,
      route: `/invest/${h.id}`,
    });
  }

  // One holding that is too much of the total. Not for deposits: a large EPF balance is normal.
  const total = positions.reduce((s, p) => s.plus(p.value), ZERO);
  if (total.gt(100000)) {
    // The same share with two brokers is still one risk.
    const same = (a: Holding, b: Holding) => a.id === b.id || (!!a.isin && a.isin === b.isin) || (!!a.symbol && a.symbol === b.symbol);
    for (const [i, p] of positions.entries()) {
      if (p.holding.type === 'FD') continue;
      const all = positions.filter(x => same(x.holding, p.holding));
      if (positions.indexOf(all[0]) !== i) continue;
      const share = all.reduce((s, x) => s.plus(x.value), ZERO).div(total).times(100).toNumber();
      if (share >= 30 && positions.length > all.length) {
        out.push({
          key: `concentration-${p.holding.id}-${month}`, severity: 'TIP',
          title: `${Math.round(share)}% of your portfolio is in one holding`,
          body: `${p.holding.name} dominates. Check that this is intentional.`,
          route: `/invest/${p.holding.id}`,
        });
      }
    }
  }

  // Using up the tax-free limit matters most in January to March, before the financial year ends.
  const fy = financialYear(asOf);
  const report = taxReport(positions, fy, data.settings.slabRatePct);
  const harvest = harvestSuggestions(positions, report.exemptionLeft, asOf);
  const harvestable = harvest.reduce((s, h) => s.plus(h.gain), ZERO);
  const m = Number(asOf.slice(5, 7));
  if (harvestable.gt(10000) && (m >= 1 && m <= 3)) {
    out.push({
      key: `harvest-${fy}`, severity: 'TIP',
      title: `Book ${fmt(harvestable)} of tax-free gains before 31 March`,
      body: `You have ${fmt(report.exemptionLeft)} of unused LTCG exemption this year. Selling and buying back resets your cost.`,
      route: '/invest/tax',
    });
  }

  const lastRefresh = data.settings.lastPriceRefreshAt && stampDate(data.settings.lastPriceRefreshAt);
  if (positions.some(p => p.holding.type !== 'FD') && (!lastRefresh || daysBetween(lastRefresh, asOf) > 7)) {
    out.push({
      key: `prices-${month}-${Math.floor(dayOfMonth / 7)}`, severity: 'TIP',
      title: 'Prices are more than a week old',
      body: 'Refresh NAVs and stock prices to see your real net worth.',
      route: '/invest',
    });
  }
  const lastExport = data.settings.lastExportAt && stampDate(data.settings.lastExportAt);
  const hasRecords = live(data.entries).length + live(data.holdings).length > 0;
  if (!synced && hasRecords && (!lastExport || daysBetween(lastExport, asOf) > 7)) {
    out.push({
      key: `export-${month}-${Math.floor(dayOfMonth / 7)}`, severity: 'WARN',
      title: lastExport ? `Last backup was ${daysBetween(lastExport, asOf)} days ago` : 'No backup yet',
      body: 'Your data is only in this browser. Save an encrypted copy every week.',
      route: '/settings/backup',
    });
  }

  const dismissed = new Set(data.settings.dismissedInsights);
  const order: Record<Severity, number> = { ALERT: 0, WARN: 1, TIP: 2, GOOD: 3 };
  return out.filter(i => !dismissed.has(i.key)).sort((a, b) => order[a.severity] - order[b.severity]);
}
