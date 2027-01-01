import { D, Decimal, ZERO } from '../money';
import { addDays, monthEnd, monthStart, monthlyOccurrences, today, type ISODate } from '../dates';
import { live } from '../records';
import { monthlyDates } from '../deposits';
import { cardStatus } from '../cards';
import type { VaultData } from '../types';

export type CalendarKind = 'EMI' | 'SIP' | 'DEPOSIT' | 'BILL' | 'CARD' | 'INCOME';

interface CalendarItem {
  date: ISODate;
  kind: CalendarKind;
  title: string;
  amount: Decimal;
  refId: string;
  /** Income is inflow; everything else is money leaving. */
  outflow: boolean;
}

/** Upcoming EMIs, SIP debits, monthly deposits, bills and income between `from` (exclusive) and `to` (inclusive). */
export function calendar(data: VaultData, from: ISODate, to: ISODate): CalendarItem[] {
  const items: CalendarItem[] = [];

  for (const loan of live(data.loans)) {
    if (loan.closedAt || D(loan.balance).lte(0)) continue;
    for (const date of monthlyOccurrences(loan.emiDay, from, to, loan.firstEmiDate)) {
      items.push({ date, kind: 'EMI', title: loan.name, amount: D(loan.emi), refId: loan.id, outflow: true });
    }
  }

  for (const sip of live(data.sips)) {
    if (sip.status !== 'ACTIVE') continue;
    const end = sip.endDate && sip.endDate < to ? sip.endDate : to;
    for (const date of monthlyOccurrences(sip.dayOfMonth, from, end, sip.startDate)) {
      items.push({ date, kind: 'SIP', title: sip.name, amount: D(sip.amount), refId: sip.id, outflow: true });
    }
  }

  for (const h of live(data.holdings)) {
    // EPF is taken out before the salary arrives.
    if (!h.deposit || h.deposit.kind === 'EPF') continue;
    for (const date of monthlyDates(h, data.txns, from, to)) {
      items.push({ date, kind: 'DEPOSIT', title: h.name, amount: D(h.deposit.monthly), refId: h.id, outflow: true });
    }
  }

  for (const r of live(data.recurring)) {
    if (!r.active) continue;
    for (const date of monthlyOccurrences(r.dayOfMonth, from, to)) {
      items.push({
        date, kind: r.kind === 'INCOME' ? 'INCOME' : 'BILL', title: r.name, amount: D(r.amount), refId: r.id,
        outflow: r.kind !== 'INCOME',
      });
    }
  }

  return inOrder(items);
}

const inOrder = (items: CalendarItem[]) => items.sort((a, b) => a.date.localeCompare(b.date) || Number(b.outflow) - Number(a.outflow));

/** Card bills are not in `calendar`: safe to spend already took off what was bought with the card. */
function cardBills(data: VaultData, to: ISODate, asOf: ISODate): CalendarItem[] {
  return live(data.cards).flatMap(card => {
    const s = cardStatus(card, data.entries, asOf);
    const item = (date: ISODate, title: string, amount: Decimal): CalendarItem => ({ date, kind: 'CARD', title, amount, refId: card.id, outflow: true });
    return [item(s.dueDate, card.name, s.bill), item(s.nextDueDate, `${card.name} (so far)`, s.next)].filter(i => i.amount.gt(0) && i.date >= asOf && i.date <= to);
  });
}

export function upcoming(data: VaultData, days: number, asOf: ISODate = today()): CalendarItem[] {
  // `days` days starting today: 30 days never reaches the same day next month.
  const to = addDays(asOf, days - 1);
  return inOrder([...calendar(data, addDays(asOf, -1), to), ...cardBills(data, to, asOf)]);
}

interface SafeToSpend {
  month: string;
  income: Decimal;
  /** True when no income was recorded yet and the expected recurring income was used. */
  incomeIsExpected: boolean;
  commitments: Decimal;
  spent: Decimal;
  savingsTarget: Decimal;
  safe: Decimal;
  perDay: Decimal;
  daysLeft: number;
}

/**
 * What you can still spend this month:
 *   income − every commitment due this month (EMIs, SIPs, bills) − discretionary spend so far − savings target.
 * Expenses recorded against a recurring bill or a loan are counted in commitments, not twice.
 */
export function safeToSpend(data: VaultData, asOf: ISODate = today()): SafeToSpend {
  const start = monthStart(asOf);
  const end = monthEnd(asOf);
  const entries = live(data.entries).filter(e => e.date >= start && e.date <= end);

  const recorded = entries.filter(e => e.kind === 'INCOME').reduce((s, e) => s.plus(D(e.amount)), ZERO);
  const month = calendar(data, addDays(start, -1), end);
  const expected = month.filter(i => !i.outflow).reduce((s, i) => s.plus(i.amount), ZERO);
  const incomeIsExpected = recorded.lt(expected);
  const income = Decimal.max(recorded, expected);

  const commitments = month.filter(i => i.outflow).reduce((s, i) => s.plus(i.amount), ZERO);
  const spent = entries.filter(e => e.kind === 'EXPENSE' && !e.recurringId).reduce((s, e) => s.plus(D(e.amount)), ZERO);
  const savingsTarget = D(data.settings.monthlySavingsTarget);

  const safe = income.minus(commitments).minus(spent).minus(savingsTarget);
  const daysLeft = Number(end.slice(8, 10)) - Number(asOf.slice(8, 10)) + 1;
  return {
    month: start.slice(0, 7),
    income,
    incomeIsExpected,
    commitments,
    spent,
    savingsTarget,
    safe,
    perDay: daysLeft > 0 && safe.gt(0) ? safe.div(daysLeft).toDecimalPlaces(0) : ZERO,
    daysLeft,
  };
}
