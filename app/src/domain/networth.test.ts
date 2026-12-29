import { describe, expect, it } from 'vitest';
import { create } from './records';
import { emptyVault } from '../vault/schema';
import { snapshotFor, snapshotSeries } from './networth';
import { buy, holding, vault } from './testFixtures';
import type { Loan, Owner, Snapshot } from './types';

describe('snapshotSeries', () => {
  it('adding an old loan today does not look like a drop in net worth', () => {
    const data = emptyVault('test');
    data.snapshots.push(create<Snapshot>({ id: 's1', date: '2026-10-10', assets: '700000', liabilities: '0', netWorth: '700000', invested: '600000', byType: {} }));
    data.loans.push({ ...create<Loan>({ ownerId: 'self', name: 'Edu', principal: '400000', annualRate: '10.25', interestType: 'COMPOUND', compounding: 'MONTHLY', startDate: '2022-04-16', tenureMonths: 48, emi: '10000', emiDay: 10, balance: '401130', balanceAsOf: '2026-11-02' }), createdAt: '2026-11-02T10:00:00.000Z' });
    expect(snapshotSeries(data)[0].value).toBe(700000 - 401130);
  });

  it('counts a loan from the local day it was added, also just after midnight', () => {
    const loan = { ...create<Loan>({ ownerId: 'self', name: 'Car', principal: '2000', annualRate: '10', interestType: 'COMPOUND', compounding: 'MONTHLY', startDate: '2026-01-01', tenureMonths: 24, emi: '100', emiDay: 5, balance: '2000', balanceAsOf: '2026-12-10' }), createdAt: '2026-12-09T19:30:00.000Z' };
    const day = (date: string, netWorth: string) => create<Snapshot>({ id: `snap-${date}`, date, assets: '8000', liabilities: '0', netWorth, invested: '8000', byType: {} });
    const data = vault({ loans: [loan], snapshots: [day('2026-12-09', '8000'), { ...day('2026-12-10', '6000'), liabilities: '2000' }] });
    expect(snapshotSeries(data).map(p => p.value)).toEqual([6000, 6000]);
  });

  it('follows one family member without mixing in the others', () => {
    const mine = holding({ currentPrice: '100' });
    const hers = holding({ ownerId: 'spouse', currentPrice: '100' });
    const loan = { ...create<Loan>({ ownerId: 'self', name: 'Car', principal: '2000', annualRate: '10', interestType: 'COMPOUND', compounding: 'MONTHLY', startDate: '2026-01-01', tenureMonths: 24, emi: '100', emiDay: 5, balance: '2000', balanceAsOf: '2026-12-20' }), createdAt: '2026-12-20T10:00:00.000Z' };
    const data = vault({
      owners: [...vault().owners, create<Owner>({ id: 'spouse', name: 'Spouse', relation: 'SPOUSE' })],
      holdings: [mine, hers], txns: [buy(mine.id, '2026-01-01', '50', '100'), buy(hers.id, '2026-01-01', '30', '100')],
    });
    const old = create<Snapshot>({ id: 'snap-2026-12-01', date: '2026-12-01', assets: '8000', liabilities: '0', netWorth: '8000', invested: '8000', byType: {} });
    const later = { ...data, loans: [loan], snapshots: [old, snapshotFor(data, '2026-12-10'), snapshotFor({ ...data, loans: [loan] }, '2026-12-29')] };

    const values = (ownerId?: string) => snapshotSeries(later, 180, ownerId).map(p => [p.date, p.value]);
    // The first snapshot is from before each person was saved, so only the family has it.
    expect(values()).toEqual([['2026-12-01', 6000], ['2026-12-10', 6000], ['2026-12-29', 6000]]);
    expect(values('self')).toEqual([['2026-12-10', 3000], ['2026-12-29', 3000]]);
    expect(values('spouse')).toEqual([['2026-12-10', 3000], ['2026-12-29', 3000]]);
  });
});
