import type React from 'react';
import { useState } from 'react';
import { Button } from './Button';
import { DepositMoneySheet, DepositUpdateSheet, type MoneyMove } from './DepositSheet';
import { HeroCard, List, Money, Row, Section, Stat } from './kit';
import { D } from '../../domain/money';
import { addMonths, today } from '../../domain/dates';
import { depositOn, isBankDeposit, isMonthlyPayment, openingBalance } from '../../domain/deposits';
import type { Position } from '../../domain/portfolio';
import type { Txn } from '../../domain/types';
import { day } from '../format';
import { useData } from '../vault';

/** What the investment page shows for a deposit: `txns` are its own, newest first. */
export const DepositView: React.FC<{ position: Position; txns: Txn[] }> = ({ position: p, txns }) => {
  const data = useData();
  const [move, setMove] = useState<MoneyMove | null>(null);
  const [updating, setUpdating] = useState(false);
  const h = p.holding;
  const d = h.deposit!;
  const bank = isBankDeposit(d.kind);
  const opening = openingBalance(h, txns);
  const closed = txns.find(t => t.closes);
  const matured = !!d.maturityDate && d.maturityDate <= today();
  const later = bank ? d.maturityDate! : addMonths(today(), 12);
  const interest = p.unrealized.plus(p.realized).plus(p.dividends);
  const label = (t: Txn) => {
    if (t.kind === 'SELL') return t.closes ? 'Closed' : 'Taken out';
    if (t.kind === 'DIVIDEND') return 'Interest paid to you';
    if (isMonthlyPayment(t)) return 'Monthly payment';
    return t === opening ? 'Balance when added' : 'Put in';
  };

  return (
    <>
      <HeroCard>
        <div className="text-[10.5px] font-semibold uppercase tracking-[0.2em] text-neutral-500 dark:text-neutral-400">{closed ? `Closed on ${day(closed.date)}` : matured ? `Matured on ${day(d.maturityDate)}` : 'Value today'}</div>
        <div className="font-display text-[36px] leading-tight font-extrabold tracking-[-0.03em] mt-1"><Money value={closed ? closed.amount : p.value} /></div>
        <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
          {d.rate}% a year{d.monthly && !closed && !matured && <> · <Money value={d.monthly} /> every month</>}{d.maturityDate && !matured && !closed ? ` · matures ${day(d.maturityDate)}` : ''}
        </div>
        <div className="grid grid-cols-3 gap-3 mt-4">
          <Stat label={closed ? 'Put in' : 'Your money'} value={<Money value={closed ? txns.filter(t => t.kind === 'BUY').reduce((s, t) => s.plus(t.amount), D(0)) : p.invested} short />} />
          <Stat label="Interest" value={<Money value={interest} short className="text-success-600 dark:text-success-400" />} sub={d.paidOut ? <span className="text-neutral-500">paid to you</span> : undefined} />
          {!closed && !matured && <Stat label={bank ? 'Maturity' : 'In a year'} value={<Money value={depositOn(h, data.txns, later).value} short />} />}
        </div>
        {!closed && (
          <div className={bank ? 'grid grid-cols-2 gap-2 mt-4' : 'grid grid-cols-3 gap-2 mt-4'}>
            {!bank && <Button size="sm" variant="secondary" onClick={() => setMove({ kind: 'BUY' })}>Add</Button>}
            <Button size="sm" variant="secondary" onClick={() => setMove({ kind: 'SELL' })}>{bank ? 'Close it' : 'Take out'}</Button>
            <Button size="sm" variant="secondary" onClick={() => setUpdating(true)}>{bank ? 'Update balance' : 'Update'}</Button>
          </div>
        )}
        {matured && !closed && <p className="mt-3 text-xs text-warning-700 dark:text-warning-400">It earns no more interest here. Close it if the money reached your bank, or update it if you renewed.</p>}
        <p className="mt-3 text-xs text-neutral-500 dark:text-neutral-400">
          {d.balance && !closed && <>Worked out from the balance of <Money value={d.balance} /> on {day(d.balanceDate)}. </>}
          {bank
            ? 'Your bank’s own figure can differ a little. The interest counts as income for tax, so it is not in Gains tax.'
            : 'Interest is counted as it builds up. Your passbook adds it once a year, so update the balance when it does.'}
        </p>
      </HeroCard>

      <Section title={`Money in and out (${txns.length})`}>
        <List>
          {txns.map(t => (
            <Row
              key={t.id} onClick={() => setMove({ kind: t.kind, txn: t })} title={label(t)} subtitle={day(t.date)}
              trailing={<Money value={t.kind === 'BUY' ? t.amount : D(t.amount).neg()} />}
            />
          ))}
        </List>
      </Section>

      <DepositMoneySheet holding={h} move={move} onClose={() => setMove(null)} />
      <DepositUpdateSheet open={updating} onClose={() => setUpdating(false)} holding={h} />
    </>
  );
};
