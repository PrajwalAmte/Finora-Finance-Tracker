import { describe, expect, it } from 'vitest';
import { create, live } from '../domain/records';
import { buy, holding, vault } from '../domain/testFixtures';
import { safeToSpend } from '../domain/planner/calendar';
import { newLoanFields } from '../domain/loans';
import { suggestKind } from '../capture/categorize';
import type { Card, Entry, Loan, Recurring, Sip, VaultData } from '../domain/types';
import { applyBankRows, prepareBankRows, type BankRow } from './apply';
import { parseBankSheet } from './sheets';

const ASOF = '2026-12-28';
const entry = (date: string, amount: string, description: string, fields: Partial<Entry> = {}) =>
  create<Entry>({ ownerId: 'self', kind: 'EXPENSE', date, amount, description, category: 'Shopping', paymentMethod: 'Credit Card', source: 'MANUAL', ...fields });
const salary = entry('2026-12-01', '100000', 'Salary', { kind: 'INCOME', category: 'Salary', paymentMethod: 'Net Banking' });
const SPENDS = [entry('2026-12-05', '8000', 'Shoes'), entry('2026-12-09', '4000', 'Dinner')];
const card = (name: string, fields: Partial<Card> = {}) => create<Card>({ ownerId: 'self', name, billDay: 18, dueDay: 5, due: '0', billDate: '2026-11-18', asOf: '2026-11-20', ...fields });

const read = (...rows: string[]) => parseBankSheet(new TextEncoder().encode(['Date,Narration,Debit,Credit,Balance', ...rows].join('\n'))).transactions;
function add(data: VaultData, rows: string[], change: (r: BankRow) => BankRow = r => r, cardId?: string) {
  const prepared = prepareBankRows(data, read(...rows));
  const res = applyBankRows(data, prepared.filter(r => !r.duplicate).map(change), { ownerId: 'self', paymentMethod: cardId ? 'Credit Card' : 'Net Banking', cardId });
  const s = safeToSpend(res.data, ASOF);
  return { ...res, prepared, income: s.income.toNumber(), spent: s.spent.toNumber(), safe: s.safe.toNumber() };
}

describe('a credit card bill being paid', () => {
  const data = vault({ entries: [salary, ...SPENDS] });

  it.each([
    'BILLDESK HDFC CREDIT CARD PAYMENT', 'UPI-CRED-CREDITCARD', 'UPI-CRED CLUB-CRED.CLUB@AXISB-645', 'CC 000036XXXXXX1234 AUTOPAY SI-TAD',
    'IB BILLPAY DR-HDFCSI-552365XXXXXX1234', 'BIL/ONL/000412/ICICI BANK CREDIT CA/', 'NEFT DR-SBI CARDS AND PAYMENT SERVICES', 'INF/INFT/0312/CC BILLPAY', 'ACH D-AMERICAN EXPRESS-991',
  ])('is not new spending: %s', narration => {
    const r = add(data, [`20/12/2026,${narration},12000,,50000`]);
    expect([r.added, r.income, r.spent, r.safe]).toEqual([1, 100000, 12000, 88000]);
    expect(live(r.data.entries).find(e => e.source === 'IMPORT')).toMatchObject({ kind: 'CARD_PAYMENT', category: 'Card payment' });
  });

  it.each(['CREDIT CARD ANNUAL FEE', 'UPI-CRED-RENT TO OWNER', 'POS 416021XXXXXX1234 SWIGGY', 'DEBIT CARD PAYMENT AMAZON', 'CREDIT INTEREST ADJUSTMENT', 'UPI-CREDILA'])('leaves other payments as spending: %s', narration => {
    expect(add(data, [`20/12/2026,${narration},500,,50000`]).spent).toBe(12500);
  });

  it('stays an expense when nothing bought with the card is in Finora, because then it is the only record', () => {
    const r = add(vault({ entries: [salary] }), ['20/12/2026,UPI-CRED-CREDITCARD,12000,,50000']);
    expect([r.spent, live(r.data.entries)[1].kind]).toEqual([12000, 'EXPENSE']);
  });

  it('on the card’s own statement is not income, and refunds still are', () => {
    const file = ['05/12/2026,SHOES,8000,,', '09/12/2026,DINNER,4000,,', '12/12/2026,AMAZON REFUND,,1000,', '20/12/2026,PAYMENT RECEIVED THANK YOU,,7000,', '21/12/2026,NETBANKING TRANSFER,,5000,'];
    const r = add(vault({ entries: [salary] }), file);
    expect([r.added, r.income, r.spent]).toEqual([5, 101000, 12000]);
    expect(add(r.data, file).added).toBe(0);
  });

  it('is counted once when both the bank’s and the card’s statement show it', () => {
    const bank = ['20/12/2026,UPI-CRED-CREDITCARD,12000,,50000'], own = ['05/12/2026,SHOES,8000,,', '09/12/2026,DINNER,4000,,', '22/12/2026,PAYMENT RECEIVED THANK YOU,,12000,'];
    const start = vault({ entries: [salary] });
    const cardFirst = add(add(start, own).data, bank);
    expect([cardFirst.added, cardFirst.spent]).toEqual([0, 12000]);
    // The bank's came first, so the bill was all Finora knew of. The purchases take its place.
    const bankFirst = add(add(start, bank).data, own);
    expect([bankFirst.added, bankFirst.corrected, bankFirst.spent, bankFirst.income]).toEqual([2, 1, 12000, 100000]);
  });

  it('that an earlier import or the person counted as spending is corrected, once', () => {
    const row = '20/12/2026,UPI-CRED-CREDITCARD,12000,,50000';
    const ref = prepareBankRows(data, read(row))[0].sourceRef;
    const imported = { ...data, entries: [...data.entries, entry('2026-12-20', '12000', 'UPI-CRED-CREDITCARD', { id: ref, sourceRef: ref, source: 'IMPORT' })] };
    const typed = { ...data, entries: [...data.entries, entry('2026-12-19', '12000', 'Credit card bill', { paymentMethod: 'UPI' })] };
    for (const before of [imported, typed]) {
      expect(safeToSpend(before, ASOF).spent.toNumber()).toBe(24000);
      const r = add(before, [row]);
      expect([r.added, r.corrected, r.spent, live(r.data.entries).length]).toEqual([0, 1, 12000, 4]);
      const again = add(r.data, [row]);
      expect([again.added, again.corrected]).toEqual([0, 0]);
    }
  });

  it('follows the person’s correction, this time and the next', () => {
    const toShopping = (r: BankRow): BankRow => ({ ...r, category: 'Shopping', cardId: undefined, edited: true });
    const r = add(data, ['20/12/2026,UPI-CRED-GIFT STORE,500,,50000'], toShopping);
    expect(r.spent).toBe(12500);
    expect(add(r.data, ['27/12/2026,UPI-CRED-GIFT STORE,700,,49300']).spent).toBe(13200);

    const toPayment = (x: BankRow): BankRow => ({ ...x, category: 'Card payment', edited: true });
    const p = add(data, ['20/12/2026,MY BANK 4421,12000,,50000'], toPayment);
    expect(p.spent).toBe(12000);
    expect(add(p.data, ['27/12/2026,MY BANK 4421,300,,49300']).spent).toBe(12000);
  });

  it('goes to the card it names, or the one with that bill', () => {
    const hdfc = card('HDFC Millennia'), sbi = card('SBI Cashback');
    const two = vault({ cards: [hdfc, sbi], entries: [salary, { ...SPENDS[0], cardId: hdfc.id }, { ...SPENDS[1], cardId: sbi.id }] });
    const paid = (narration: string, amount: number) => prepareBankRows(two, read(`20/12/2026,${narration},${amount},,1`))[0].cardId;
    expect(paid('BILLDESK HDFC CREDIT CARD PAYMENT', 500)).toBe(hdfc.id);
    expect(paid('UPI-CRED-CREDITCARD', 4000)).toBe(sbi.id);
    expect(paid('UPI-CRED-CREDITCARD', 999)).toBeUndefined();
  });

  it('typed in one line needs the word bill, due or payment', () => {
    const kind = (text: string, d = data) => suggestKind(d, text, 'EXPENSE', ASOF);
    for (const text of ['12000 credit card bill', 'paid cc bill 12000', '12000 card payment', 'hdfc card dues 900']) expect(kind(text), text).toBe('CARD_PAYMENT');
    for (const text of ['450 swiggy credit card', '900 electricity bill credit card', '300 dinner sbi card', '450 credit swiggy']) expect(kind(text), text).toBe('EXPENSE');
    expect(kind('12000 credit card bill', vault())).toBe('EXPENSE');
  });
});

describe('money Finora already sets aside', () => {
  const loan = create<Loan>({ ownerId: 'self', name: 'Car loan', ...newLoanFields({ principal: '500000', annualRate: '9', tenureMonths: 60, startDate: '2026-01-05', interestType: 'COMPOUND', compounding: 'MONTHLY', emi: '10000' }) });
  const fund = holding();
  const sip = create<Sip>({ ownerId: 'self', name: 'Nifty SIP', holdingId: fund.id, amount: '5000', dayOfMonth: 10, startDate: '2026-07-10', status: 'ACTIVE', autoRecord: true });

  it('takes an EMI off once, and still shows it as spent', () => {
    const data = vault({ loans: [loan], entries: [salary] });
    const r = add(data, ['07/12/2026,ACH D- HDFC LTD EMI 1234,10000,,50000']);
    expect([r.added, r.spent, r.safe]).toEqual([1, 0, 90000]);
    expect(live(r.data.entries)[1]).toMatchObject({ kind: 'EXPENSE', recurringId: loan.id });
    // Another payment of the same amount is its own expense.
    expect(add(data, ['07/12/2026,ACH D- HDFC LTD EMI 1234,10000,,50000', '08/12/2026,UPI-RAVI,10000,,40000']).safe).toBe(80000);
    expect(add(vault({ entries: [salary] }), ['07/12/2026,ACH D- HDFC LTD EMI 1234,10000,,50000']).safe).toBe(90000);
  });

  it('leaves out an SIP or deposit payment that is already in Finora', () => {
    const data = vault({ sips: [sip], holdings: [fund], txns: [buy(fund.id, '2026-12-10', '49.9975', '100', { sipId: sip.id })], entries: [salary] });
    const r = add(data, ['11/12/2026,ACH D- INDIAN CLEARING CORP,5000,,50000']);
    expect([r.added, r.safe]).toEqual([0, 95000]);
    expect(add(data, ['11/12/2026,UPI-RAVI KUMAR,5000,,50000']).safe).toBe(90000);
    expect(add(vault({ entries: [salary] }), ['11/12/2026,ACH D- INDIAN CLEARING CORP,5000,,50000']).spent).toBe(5000);
  });

  it('takes a monthly bill off once when it was paid a few days later', () => {
    const rent = create<Recurring>({ name: 'Rent', kind: 'EXPENSE', amount: '20000', dayOfMonth: 1, category: 'Rent', active: true });
    const added = entry('2026-12-01', '20000', 'Rent', { category: 'Rent', source: 'RECURRING', recurringId: rent.id });
    expect(add(vault({ recurring: [rent], entries: [salary, added] }), ['04/12/2026,NEFT DR-LANDLORD,20000,,50000']).safe).toBe(80000);
  });
});
