import { describe, expect, it } from 'vitest';
import { parseQuickAdd } from './quickAdd';
import { learn, merchantKey, suggestCategory } from './categorize';
import { vault } from '../domain/testFixtures';

const TODAY = '2026-10-29'; // a Thursday

describe('parseQuickAdd', () => {
  it.each([
    ['200 chai upi yesterday', { amount: '200', description: 'Chai', paymentMethod: 'UPI', date: '2026-10-28', kind: 'EXPENSE' }],
    ['spent 1,250 on groceries at dmart via card', { amount: '1250', description: 'Groceries dmart', paymentMethod: 'Debit Card', date: TODAY }],
    ['+50k salary', { amount: '50000', kind: 'INCOME', description: 'Salary' }],
    ['uber 450 3 oct', { amount: '450', description: 'Uber', date: '2026-10-03' }],
    ['₹99 netflix cc 01/10', { amount: '99', description: 'Netflix', paymentMethod: 'Credit Card', date: '2026-10-01' }],
    ['lunch 320 monday', { amount: '320', description: 'Lunch', date: '2026-10-26' }],
    ['rent 25000 28 dec', { amount: '25000', date: '2025-12-28' }],
    ['refund 499 amazon', { kind: 'INCOME', amount: '499' }],
  ])('%s', (text, expected) => {
    expect(parseQuickAdd(text, TODAY)).toMatchObject(expected);
  });

  it('returns no amount when there is none', () => {
    expect(parseQuickAdd('coffee', TODAY).amount).toBeNull();
  });
});

describe('categorize', () => {
  it('uses keywords first, then what the user taught it', () => {
    const data = vault();
    expect(suggestCategory(data, 'Swiggy order', 'EXPENSE').category).toBe('Food');
    expect(suggestCategory(data, 'Sharma Stores', 'EXPENSE').category).toBe('Other');
    const taught = learn(data, 'Sharma Stores 1234', 'Groceries', 'UPI');
    expect(suggestCategory(taught, 'SHARMA STORES #99', 'EXPENSE')).toMatchObject({ category: 'Groceries', paymentMethod: 'UPI', learned: true });
  });

  it('normalises merchant names', () => {
    expect(merchantKey('UPI/SWIGGY*ORDER/123456/Payment')).toBe('swiggy order');
  });
});
