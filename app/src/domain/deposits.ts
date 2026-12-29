import { D, Decimal, ZERO, dec, type DecInput } from './money';
import { addDays, addMonths, daysBetween, monthlyOccurrences, monthsBetween, today, type ISODate } from './dates';
import { create, live } from './records';
import { computePosition, sortTxns, type Position } from './portfolio';
import { xirr, type CashFlow } from './xirr';
import type { Deposit, DepositKind, Holding, Txn } from './types';

/** Banks and post offices, as against the two provident funds. */
export const isBankDeposit = (kind: DepositKind) => kind === 'FD' || kind === 'RD';

/** Months from one date to another, with the last part-month as a fraction. */
function months(from: ISODate, to: ISODate): number {
  const whole = monthsBetween(from, to);
  const start = addMonths(from, whole);
  return whole + daysBetween(start, to) / daysBetween(start, addMonths(from, whole + 1));
}

/** What ₹1 becomes. Banks add interest every quarter; EPF and PPF build it up monthly and add it on 31 March. */
export function growth(kind: DepositKind, rate: DecInput, from: ISODate, to: ISODate): Decimal {
  const one = new Decimal(1);
  if (to <= from) return one;
  const r = D(rate).div(100);
  if (isBankDeposit(kind)) return one.plus(r.div(4)).pow(months(from, to) / 3);
  const simple = (a: ISODate, b: ISODate) => one.plus(r.times(months(a, b)).div(12));
  let total = one;
  let at = from;
  let april = `${from.slice(0, 4)}-04-01`;
  if (april <= from) april = addMonths(april, 12);
  for (; april <= to; april = addMonths(april, 12)) {
    total = total.times(simple(at, april));
    at = april;
  }
  return at < to ? total.times(simple(at, to)) : total;
}

/** Days money goes in by itself, after the first payment and before the deposit matures or is closed. */
export function monthlyDates(holding: Holding, txns: Txn[], after: ISODate, until: ISODate): ISODate[] {
  const d = holding.deposit;
  if (!d?.monthly || !d.monthlyFrom || D(d.monthly).lte(0)) return [];
  if (live(txns).some(t => t.holdingId === holding.id && t.closes)) return [];
  const last = d.maturityDate && d.maturityDate <= until ? addDays(d.maturityDate, -1) : until;
  return monthlyOccurrences(Number(d.monthlyFrom.slice(8, 10)), after > d.monthlyFrom ? after : d.monthlyFrom, last);
}

/** The monthly payments up to a date that are not recorded yet. A deleted one stays deleted. */
export function monthlyPayments(holding: Holding, txns: Txn[], until: ISODate = today()): Txn[] {
  const known = new Set(txns.map(t => t.id));
  return monthlyDates(holding, txns, '', until)
    .map(date => depositTxn(holding.id, 'BUY', holding.deposit!.monthly, date, `dep-${holding.id}-${date}`))
    .filter(t => !known.has(t.id));
}

/** EPF and PPF are added with the balance they already have. */
export function openingBalance(holding: Holding, txns: Txn[]): Txn | undefined {
  if (!holding.deposit || isBankDeposit(holding.deposit.kind)) return undefined;
  return sortTxns(live(txns).filter(t => t.holdingId === holding.id && t.kind === 'BUY'))[0];
}

export const isMonthlyPayment = (t: Txn) => t.id.startsWith('dep-');

/** Money in or out. One unit is one rupee, so versions of Finora without deposits still show what was put in. */
export function depositTxn(holdingId: string, kind: Txn['kind'], amount: DecInput, date: ISODate, id?: string): Txn {
  return create<Txn>({ id, holdingId, kind, date, units: dec(amount), price: '1', amount: dec(amount), source: 'MANUAL' });
}

/** Interest a bank has paid out every quarter instead of adding it. */
function payouts(amount: Decimal, d: Deposit, from: ISODate, to: ISODate): CashFlow[] {
  const flows: CashFlow[] = [];
  for (let date = addMonths(from, 3), n = 2; date <= to; date = addMonths(from, 3 * n++)) {
    flows.push({ date, amount: amount.times(D(d.rate)).div(400).toNumber() });
  }
  return flows;
}

/**
 * A deposit has no price: its value is what went in, less what came out, each with interest since its
 * date. A balance read from a passbook replaces everything before it.
 */
export function depositPosition(holding: Holding, txns: Txn[], asOf: ISODate = today()): Position {
  const d = holding.deposit!;
  const own = sortTxns(live(txns).filter(t => t.holdingId === holding.id && t.date <= asOf));
  const closedOn = own.find(t => t.closes)?.date;
  const until = [asOf, d.maturityDate, closedOn].reduce<ISODate>((a, b) => (b && b < a ? b : a), asOf);
  const known = d.balance && d.balanceDate && d.balanceDate <= asOf ? { amount: D(d.balance), date: d.balanceDate, setAt: d.balanceSetAt ?? '' } : null;
  const inBalance = (t: Txn) => !!known && (t.date < known.date || (t.date === known.date && t.createdAt <= known.setAt));

  let paidIn = ZERO;
  let takenOut = ZERO;
  let interestPaid = ZERO;
  let value = ZERO;
  const flows: CashFlow[] = [];
  const earn = (amount: Decimal, from: ISODate) => {
    if (!d.paidOut) {
      value = value.plus(amount.times(growth(d.kind, d.rate, from, until)));
      return;
    }
    value = value.plus(amount);
    for (const f of payouts(amount, d, from, until)) {
      flows.push(f);
      interestPaid = interestPaid.plus(f.amount);
    }
  };
  if (known) earn(known.amount, known.date);
  for (const t of own) {
    const amount = D(t.amount);
    flows.push({ date: t.date, amount: (t.kind === 'BUY' ? amount.neg() : amount).toNumber() });
    if (t.kind === 'DIVIDEND') {
      interestPaid = interestPaid.plus(amount);
      continue;
    }
    if (t.kind === 'BUY') paidIn = paidIn.plus(amount); else takenOut = takenOut.plus(amount);
    if (!inBalance(t) && !t.closes) earn(t.kind === 'BUY' ? amount : amount.neg(), t.date);
  }
  value = closedOn ? ZERO : Decimal.max(0, value);
  // Money taken out counts as your own first. Only what is left over after that is interest you have used.
  const left = paidIn.minus(takenOut);
  const invested = closedOn ? ZERO : Decimal.max(0, left);
  const realized = closedOn ? left.neg() : Decimal.max(0, left.neg());
  const unrealized = value.minus(invested);
  return {
    holding, invested, value, unrealized, realized, flows,
    units: new Decimal(value.gt(0) ? 1 : 0),
    avgCost: invested,
    price: value,
    unrealizedPct: invested.gt(0) ? unrealized.div(invested).times(100).toNumber() : 0,
    dividends: interestPaid,
    lots: [],
    realizedLots: [],
    xirr: xirr(value.gt(0) ? [...flows, { date: asOf, amount: value.toNumber() }] : flows),
    firstBuy: own.find(t => t.kind === 'BUY')?.date,
    oversold: false,
    hasEstimated: false,
  };
}

/** The same deposit on a later day, with its monthly payments made until then. */
export function depositOn(holding: Holding, txns: Txn[], date: ISODate): Position {
  return computePosition(holding, [...txns, ...monthlyPayments(holding, txns, date)], date);
}
