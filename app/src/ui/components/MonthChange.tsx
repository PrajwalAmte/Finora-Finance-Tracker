import type React from 'react';
import { Money, Panel, Section } from './kit';
import { daysBetween, monthStart, type ISODate } from '../../domain/dates';
import type { Change, Changes } from '../../domain/changes';
import { cx, day, tone } from '../format';

/** Finora saves net worth on the days it is opened, so a month can only be named when it was opened near its start. */
function heading(c: Change, month: ISODate, name: string, short: string): { title: string; range?: string } {
  const range = `${day(c.from, 'd MMM')} to ${short}`;
  return daysBetween(c.from, monthStart(month)) <= 7 ? { title: name, range } : { title: range };
}

export const MonthChange: React.FC<{ changes: Changes }> = ({ changes: { thisMonth: now, lastMonth: last } }) => {
  if (!now) return null;
  const columns = [
    ...(last ? [{ change: last, ...heading(last, last.to, day(last.to, 'MMMM'), day(last.to, 'd MMM')) }] : []),
    { change: now, ...heading(now, now.to, day(now.to, 'MMMM'), 'today') },
  ];
  const rows = ([['Investments', 'investments'], ['Deposits', 'deposits'], ['Loans', 'loans']] as const)
    .filter(([, part]) => columns.some(c => c.change[part].abs().gte(1)));
  const grid = cx('grid gap-x-3 items-baseline', last ? 'grid-cols-[5rem_1fr_1fr]' : 'grid-cols-[1fr_auto]');
  const earned = now.investments.plus(now.deposits).minus(now.putIn);
  const amount = (c: Change, part: 'total' | 'investments' | 'deposits' | 'loans', className?: string) => (
    <Money key={c.from} value={c[part]} short signed className={cx('text-right', tone(c[part].toDecimalPlaces(0)), className)} />
  );

  return (
    <Section title={last ? 'Last month vs this month' : 'This month'}>
      <Panel className="p-5">
        <div className={cx(grid, 'text-[12.5px] font-semibold')}>
          <span />
          {columns.map(c => (
            <span key={c.title} className="text-right">
              {c.title}
              {c.range && <span className="block text-[11px] font-normal text-neutral-500 dark:text-neutral-400">{c.range}</span>}
            </span>
          ))}
        </div>
        <div className={cx(grid, 'mt-3 font-bold')}>
          <span className="text-[14px]">Net worth</span>
          {columns.map(c => amount(c.change, 'total', 'font-display text-lg'))}
        </div>
        <div className="mt-2.5 pt-2.5 border-t hairline space-y-1.5 text-[13.5px]">
          {rows.map(([label, part]) => (
            <div key={part} className={grid}>
              <span className="text-neutral-500 dark:text-neutral-400">{label}</span>
              {columns.map(c => amount(c.change, part, 'font-semibold'))}
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
          {now.putIn.abs().gte(1) && <>{last ? 'This month you' : 'You'} {now.putIn.gt(0) ? 'put in' : 'took out'} <Money value={now.putIn.abs()} short className="whitespace-nowrap" />. </>}
          {earned.abs().gte(1) && <>Prices and interest: <Money value={earned} short signed className="whitespace-nowrap" />. </>}
          {rows.some(([, part]) => part === 'loans') && 'Paying off a loan counts as a plus.'}
        </p>
      </Panel>
    </Section>
  );
};
