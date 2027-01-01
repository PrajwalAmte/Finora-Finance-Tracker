import { describe, expect, it } from 'vitest';
import { cardStatus, lastBillDate, looseSpends, payBill, startFrom, usualCard } from './cards';
import { catchUp } from './catchUp';
import { insights } from './insights';
import { netWorth } from './networth';
import { safeToSpend, upcoming } from './planner/calendar';
import { create, live } from './records';
import { vault } from './testFixtures';
import type { Card, Entry, Recurring, VaultData } from './types';

/** Billed on the 18th, due on the 5th. Added on 20 December with ₹12,000 of the 18 December bill still to pay. */
const card = create<Card>({ ownerId: 'self', name: 'HDFC Millennia', billDay: 18, dueDay: 5, due: '12000', billDate: '2026-12-18', asOf: '2026-12-20' });
const on = (date: string, amount: string, fields: Partial<Entry> = {}) =>
  create<Entry>({ ownerId: 'self', kind: 'EXPENSE', date, amount, description: 'x', category: 'Food', paymentMethod: 'Credit Card', cardId: card.id, source: 'MANUAL', ...fields });
const status = (data: VaultData, asOf: string) => {
  const s = cardStatus(data.cards[0], data.entries, asOf);
  return { bill: s.bill.toNumber(), due: s.dueDate, next: s.next.toNumber(), owed: s.owed.toNumber(), overdue: s.overdue };
};

describe('what is owed on a card', () => {
  it('is the last bill, and what was spent since', () => {
    const data = vault({ cards: [card], entries: [on('2026-12-10', '900'), on('2026-12-18', '100'), on('2026-12-22', '700'), on('2026-12-24', '200', { kind: 'INCOME' }), on('2026-12-23', '999', { cardId: undefined })] });
    expect(status(data, '2026-12-29')).toEqual({ bill: 12000, due: '2027-01-05', next: 500, owed: 12500, overdue: false });
    expect(status(data, '2027-01-05').overdue).toBe(false);
    expect(status(data, '2027-01-06').overdue).toBe(true);
    // The next bill takes in what was not paid.
    expect(status(data, '2027-01-18')).toEqual({ bill: 12500, due: '2027-02-05', next: 0, owed: 12500, overdue: false });
  });

  it('goes down with payments, oldest bill first, and can go below zero', () => {
    const data = vault({ cards: [card], entries: [on('2026-12-22', '700')] });
    const part = payBill(data, card, { amount: '5000', date: '2026-12-29' });
    expect(status(part, '2026-12-29')).toMatchObject({ bill: 7000, next: 700 });
    const all = payBill(part, card, { amount: '7500', date: '2026-12-30' });
    expect(status(all, '2026-12-30')).toMatchObject({ bill: 0, next: 200, owed: 200 });
    expect(status(payBill(all, card, { amount: '300', date: '2026-12-30' }), '2026-12-30')).toMatchObject({ bill: 0, next: -100, owed: -100 });
  });

  it('ignores a payment made before the amount still to pay was typed in', () => {
    const data = vault({ cards: [card], entries: [on('2026-12-19', '3000', { kind: 'CARD_PAYMENT' })] });
    expect(status(data, '2026-12-29').bill).toBe(12000);
  });

  it('starts again from the bank’s figure, whatever was recorded until then', () => {
    const data = vault({ cards: [card], entries: [on('2026-12-22', '700'), on('2026-12-29', '5000', { kind: 'CARD_PAYMENT' })] });
    const corrected = { ...data, cards: [{ ...card, ...startFrom(card, '7400', data.entries, '2026-12-29') }] };
    expect(status(corrected, '2026-12-29')).toMatchObject({ bill: 7400, next: 700 });
  });

  it('handles bills and due dates at the end of a month', () => {
    expect(lastBillDate(31, '2027-02-28')).toBe('2027-02-28');
    expect(lastBillDate(31, '2027-03-30')).toBe('2027-02-28');
    expect(lastBillDate(5, '2027-01-05')).toBe('2027-01-05');
    const same = { ...card, billDay: 5, dueDay: 25, billDate: '2026-12-05' };
    expect(cardStatus(same, [], '2026-12-29')).toMatchObject({ dueDate: '2026-12-25', overdue: true, nextDueDate: '2027-01-25' });
  });
});

describe('paying a bill', () => {
  const data = vault({ cards: [card], entries: [on('2026-12-22', '700')] });

  it('is not spending, and does not change net worth', () => {
    const paid = payBill(data, card, { amount: '12000', date: '2026-12-29' });
    expect(safeToSpend(paid, '2026-12-29').spent.toNumber()).toBe(700);
    expect(netWorth(paid, undefined, []).netWorth.toNumber()).toBe(netWorth(data, undefined, []).netWorth.toNumber());
  });

  it('can add what was missing as an expense, and then nothing is left over', () => {
    const paid = payBill(data, card, { amount: '12350', date: '2026-12-29', extra: '350' });
    expect(status(paid, '2026-12-29')).toMatchObject({ bill: 0, next: 700, owed: 700 });
    expect(safeToSpend(paid, '2026-12-29').spent.toNumber()).toBe(1050);
  });

  it('can settle a bill that was smaller than Finora thought, today or on an earlier day', () => {
    for (const date of ['2026-12-29', '2026-12-27']) {
      const paid = payBill(data, card, { amount: '11500', date, settled: true }, '2026-12-29');
      expect(status(paid, '2026-12-29'), date).toMatchObject({ bill: 0, next: 700 });
    }
  });
});

describe('a card elsewhere', () => {
  it('is in the calendar with its bill and what the next one has so far, but not taken off safe to spend', () => {
    const data = vault({ cards: [card], entries: [on('2026-12-22', '700')] });
    expect(upcoming(data, 60, '2026-12-29').map(i => [i.date, i.kind, i.title, i.amount.toNumber()])).toEqual([
      ['2027-01-05', 'CARD', 'HDFC Millennia', 12000], ['2027-02-05', 'CARD', 'HDFC Millennia (so far)', 700],
    ]);
    expect(upcoming(data, 7, '2026-12-29')).toEqual([]);
    expect(safeToSpend(data, '2027-01-03').commitments.toNumber()).toBe(0);
  });

  it('gets a tip once its bill is overdue', () => {
    const data = vault({ cards: [card] });
    const keys = (asOf: string) => insights(data, [], { asOf }).map(i => i.key).filter(k => k.startsWith('card-'));
    expect(keys('2027-01-05')).toEqual([]);
    expect(keys('2027-01-06')).toEqual([`card-overdue-${card.id}-2027-01-05`]);
  });

  it('takes monthly bills that are charged to it', () => {
    const netflix = { ...create<Recurring>({ name: 'Netflix', kind: 'EXPENSE', amount: '649', dayOfMonth: 22, category: 'Entertainment', active: true, cardId: card.id }), createdAt: '2026-12-20T06:00:00.000Z' };
    const on29 = (data: VaultData) => catchUp(data, '2026-12-29').data;
    expect(status(on29(vault({ cards: [card], recurring: [netflix] })), '2026-12-29').next).toBe(649);
    expect(live(on29(vault({ recurring: [netflix] })).entries)[0]).toMatchObject({ paymentMethod: 'UPI', cardId: undefined });
  });

  it('is the one used last when only "credit card" is said', () => {
    const other = create<Card>({ ...card, id: 'other', name: 'SBI Cashback' });
    const spend = (cardId: string, createdAt: string) => ({ ...on('2026-12-22', '10', { cardId }), createdAt });
    expect(usualCard(vault())).toBeUndefined();
    expect(usualCard(vault({ cards: [card, other] }))?.id).toBe(card.id);
    expect(usualCard(vault({ cards: [card, other], entries: [spend('other', '2026-12-24'), spend(card.id, '2026-12-23')] }))?.id).toBe('other');
  });

  it('can take the card spends already typed in since its last bill', () => {
    const entries = [on('2026-12-18', '1', { cardId: undefined }), on('2026-12-19', '2', { cardId: undefined }), on('2026-12-20', '3'), on('2026-12-21', '4', { cardId: undefined, paymentMethod: 'UPI' })];
    expect(looseSpends(vault({ entries }), '2026-12-18').map(e => e.amount)).toEqual(['2']);
  });
});
