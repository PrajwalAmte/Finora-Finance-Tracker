import { D, Decimal, ZERO, dec, type Dec, type DecInput } from './money';
import { addMonths, dayInMonth, monthlyOccurrences, monthStart, today, type ISODate } from './dates';
import { create, live, touch } from './records';
import type { Card, Entry, VaultData } from './types';

/** The category of every card payment. */
export const CARD_PAYMENT = 'Card payment';
/** The payment method of everything bought with a card, whether or not that card is in Finora. */
export const CREDIT_CARD = 'Credit Card';

interface CardStatus {
  billDate: ISODate;
  dueDate: ISODate;
  /** Still to pay on the last bill. */
  bill: Decimal;
  overdue: boolean;
  /** Spent since the last bill. Below zero when more was paid than billed. */
  next: Decimal;
  nextBillDate: ISODate;
  nextDueDate: ISODate;
  owed: Decimal;
}

const nextOn = (day: number, after: ISODate) => monthlyOccurrences(day, after, addMonths(after, 2))[0];

export function lastBillDate(billDay: number, asOf: ISODate = today()): ISODate {
  const date = dayInMonth(asOf, billDay);
  return date <= asOf ? date : dayInMonth(addMonths(monthStart(asOf), -1), billDay);
}

/** Purchases add to what is owed; refunds and payments take away from it. Payments clear the oldest bill first. */
export function cardStatus(card: Card, entries: Entry[], asOf: ISODate = today()): CardStatus {
  const latest = lastBillDate(card.billDay, asOf);
  const billDate = latest > card.billDate ? latest : card.billDate;
  let billed = D(card.due);
  let next = ZERO;
  for (const e of entries) {
    if (e.deletedAt || e.cardId !== card.id || e.date > asOf) continue;
    if (e.kind === 'CARD_PAYMENT') {
      if (e.date >= card.asOf) billed = billed.minus(D(e.amount));
    } else if (e.date > card.billDate) {
      const amount = e.kind === 'INCOME' ? D(e.amount).neg() : D(e.amount);
      if (e.date <= billDate) billed = billed.plus(amount);
      else next = next.plus(amount);
    }
  }
  const dueDate = nextOn(card.dueDay, billDate);
  const nextBillDate = nextOn(card.billDay, billDate);
  const bill = Decimal.max(billed, ZERO);
  return {
    billDate, dueDate, bill, overdue: bill.gt(0) && dueDate < asOf,
    next: next.plus(Decimal.min(billed, ZERO)), nextBillDate, nextDueDate: nextOn(card.dueDay, nextBillDate),
    owed: billed.plus(next),
  };
}

/** Start counting again from what the bank says is still to pay on the last bill. */
export function startFrom(card: { id?: string; billDay: number }, stillToPay: DecInput, entries: Entry[], asOf: ISODate = today()): { due: Dec; billDate: ISODate; asOf: ISODate } {
  const counted = live(entries).filter(e => card.id && e.cardId === card.id && e.kind === 'CARD_PAYMENT' && e.date >= asOf);
  return { due: dec(counted.reduce((s, e) => s.plus(D(e.amount)), D(stillToPay))), billDate: lastBillDate(card.billDay, asOf), asOf };
}

/**
 * Record a bill being paid. `extra` is the part of it that was not in Finora yet, added as an expense:
 * spends that were missed, fees or interest. `settled` means nothing is left to pay, whatever Finora had.
 */
export function payBill(data: VaultData, card: Card, { amount, date, extra, settled }: { amount: DecInput; date: ISODate; extra?: DecInput; settled?: boolean }, asOf: ISODate = today()): VaultData {
  const fields = { ownerId: card.ownerId, date, cardId: card.id, source: 'MANUAL' as const };
  const entries = [...data.entries, create<Entry>({ ...fields, kind: 'CARD_PAYMENT', amount: dec(amount), description: `${card.name} bill`, category: CARD_PAYMENT, paymentMethod: 'Other' })];
  if (D(extra).gt(0)) entries.push(create<Entry>({ ...fields, kind: 'EXPENSE', amount: dec(extra), description: `${card.name}: fees and missed spends`, category: 'Other', paymentMethod: CREDIT_CARD }));
  return { ...data, entries, cards: settled ? data.cards.map(c => (c.id === card.id ? touch(c, startFrom(c, ZERO, entries, asOf)) : c)) : data.cards };
}

/** Whether what was bought on the card before this payment is in Finora. If not, the payment is the only record of it. */
export function recordsCardSpends(data: VaultData, paidOn: ISODate): boolean {
  const since = addMonths(paidOn, -2);
  return live(data.cards).some(c => c.billDate <= paidOn)
    || live(data.entries).some(e => e.kind === 'EXPENSE' && e.paymentMethod === CREDIT_CARD && e.date >= since && e.date <= paidOn);
}

/** The card a payment is for: the only one, the one it names, or the one with exactly that bill. */
export function cardPaid(data: VaultData, text: string, amount: DecInput, date: ISODate): Card | undefined {
  const cards = live(data.cards);
  if (cards.length <= 1) return cards[0];
  const words = new Set(text.toLowerCase().split(/[^a-z]+/));
  const named = cards.filter(c => c.name.toLowerCase().split(/[^a-z]+/).some(w => w.length > 2 && !/^(bank|card|credit)$/.test(w) && words.has(w)));
  if (named.length === 1) return named[0];
  const billed = (named.length ? named : cards).filter(c => cardStatus(c, data.entries, date).bill.eq(D(amount)));
  return billed.length === 1 ? billed[0] : undefined;
}

/** The card "Credit Card" means when none is named: the one used last. */
export function usualCard(data: VaultData): Card | undefined {
  const cards = live(data.cards);
  const used = live(data.entries).filter(e => e.kind === 'EXPENSE' && cards.some(c => c.id === e.cardId));
  const last = used.reduce<Entry | undefined>((a, e) => (!a || e.createdAt > a.createdAt ? e : a), undefined);
  return cards.find(c => c.id === last?.cardId) ?? cards[0];
}

/** Credit card spends since the last bill that are not on any card yet. */
export function looseSpends(data: VaultData, billDate: ISODate): Entry[] {
  return live(data.entries).filter(e => e.kind === 'EXPENSE' && e.paymentMethod === CREDIT_CARD && !e.cardId && e.date > billDate);
}
