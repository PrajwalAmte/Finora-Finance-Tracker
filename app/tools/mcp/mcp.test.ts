import { describe, expect, it } from 'vitest';
import { create } from '../../src/domain/records';
import { buy, holding, vault } from '../../src/domain/testFixtures';
import { createKeyring, encryptExport, encryptVault, importDataKey } from '../../src/vault/crypto';
import { encodeCloudFile } from '../../src/cloud/format';
import type { Card, Entry, Loan } from '../../src/domain/types';
import { openVaultBytes } from './vaultFile';
import { cardsList, holdingsList, loansList, overview, prepare, spending, transactions, upcomingMoney } from './queries';

const ASOF = '2026-11-18';

function sample() {
  const h = holding({ name: 'Parag Parikh Flexi Cap', currentPrice: '80' });
  const data = vault({ holdings: [h], txns: [buy(h.id, '2025-01-10', '100', '60')] });
  data.entries.push(
    create<Entry>({ ownerId: 'self', kind: 'EXPENSE', date: '2026-11-03', amount: '1200', description: 'Groceries run', category: 'Groceries', paymentMethod: 'UPI', source: 'MANUAL' }),
    create<Entry>({ ownerId: 'self', kind: 'EXPENSE', date: '2026-11-05', amount: '300', description: 'Chai', category: 'Food', paymentMethod: 'UPI', source: 'MANUAL' }),
    create<Entry>({ ownerId: 'self', kind: 'INCOME', date: '2026-11-01', amount: '90000', description: 'Salary', category: 'Salary', paymentMethod: 'Net Banking', source: 'MANUAL' }),
  );
  data.loans.push(create<Loan>({
    ownerId: 'self', name: 'Education Loan', principal: '400000', annualRate: '10.25', interestType: 'COMPOUND', compounding: 'MONTHLY',
    startDate: '2022-04-16', tenureMonths: 48, emi: '10000', emiDay: 28, balance: '471130', balanceAsOf: '2026-11-02', firstEmiDate: '2027-05-28',
  }));
  return data;
}

describe('opening files', () => {
  it('opens a .finora backup and a cloud file with the passphrase, and rejects a wrong one', async () => {
    const data = sample();
    const backup = await encryptExport(JSON.stringify(data), 'correct horse', 1000);
    expect((await openVaultBytes(backup, 'correct horse')).holdings).toHaveLength(1);
    await expect(openVaultBytes(backup, 'wrong')).rejects.toThrow();

    const { keyring, dataKey, recoveryCode } = await createKeyring('correct horse', 1000);
    const sealed = await encryptVault(await importDataKey(dataKey), JSON.stringify(data));
    const cloud = encodeCloudFile(keyring, sealed, 'phone', '2026-11-18T10:00:00Z');
    expect((await openVaultBytes(cloud, 'correct horse')).holdings).toHaveLength(1);
    expect((await openVaultBytes(cloud, recoveryCode)).holdings).toHaveLength(1);
  });
});

describe('queries', () => {
  const data = prepare(sample(), ASOF);

  it('overview reports net worth after the loan', () => {
    const o = overview(data, ASOF);
    expect(o.assets).toBe(8000);
    expect(o.liabilities).toBe(471130);
    expect(o.netWorth).toBe(8000 - 471130);
  });

  it('lists holdings with gain', () => {
    const [h] = holdingsList(data, {}, ASOF);
    expect(h).toMatchObject({ name: 'Parag Parikh Flexi Cap', units: 100, invested: 6000, value: 8000, unrealizedGain: 2000 });
  });

  it('summarises a month by category', () => {
    const s = spending(data, '2026-11');
    expect(s.byCategory[0]).toMatchObject({ category: 'Groceries', amount: 1200 });
    expect(s.spent).toBe(1500);
    expect(s.income).toBe(90000);
  });

  it('filters transactions by text and caps rows', () => {
    const t = transactions(data, { search: 'chai' });
    expect(t.matched).toBe(1);
    expect(transactions(data, { limit: 1 }).entries).toHaveLength(1);
  });

  it('reports what is owed on a card, and keeps the payment out of the totals', () => {
    const card = create<Card>({ ownerId: 'self', name: 'SBI Cashback', billDay: 10, dueDay: 28, due: '4000', billDate: '2026-11-10', asOf: '2026-11-12' });
    const on = (kind: Entry['kind'], amount: string) => create<Entry>({ ownerId: 'self', kind, date: '2026-11-15', amount, description: 'SBI', category: 'x', paymentMethod: 'Credit Card', cardId: card.id, source: 'MANUAL' });
    const withCard = { ...data, cards: [card], entries: [...data.entries, on('EXPENSE', '500'), on('CARD_PAYMENT', '1500')] };
    expect(cardsList(withCard, ASOF)).toEqual([{ name: 'SBI Cashback', holder: 'Me', stillToPay: 2500, dueOn: '2026-11-28', overdue: false, spentSinceBill: 500, nextBillOn: '2026-12-10', owedInAll: 3000 }]);
    expect(spending(withCard, '2026-11').spent).toBe(2000);
    expect(transactions(withCard, { search: 'sbi' })).toMatchObject({ matched: 2, total: -500 });
  });

  it('shows a loan whose repayment has not started', () => {
    const [l] = loansList(data, ASOF);
    expect(l.status).toBe('repayment not started');
    expect(l.firstEmiDate).toBe('2027-05-28');
    expect(l.projectedBalanceAtFirstEmi).toBeGreaterThan(471130);
  });

  it('returns a 30-day window', () => {
    expect(upcomingMoney(data, 30, ASOF).to).toBe('2026-12-17');
  });
});
