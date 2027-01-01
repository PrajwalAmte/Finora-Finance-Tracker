import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Target } from 'lucide-react';
import { GoalSheet } from '../components/GoalSheet';
import { AmountField, HeroCard, List, Money, Panel, PrivacyToggle, Row, Screen, Section, Segmented, Stat } from '../components/kit';
import { RecurringSheet } from '../components/RecurringSheet';
import { useData, usePositions, useStore } from '../vault';
import { D } from '../../domain/money';
import { live } from '../../domain/records';
import { safeToSpend, upcoming } from '../../domain/planner/calendar';
import { goalProgress } from '../../domain/planner/goals';
import type { Goal, Recurring } from '../../domain/types';
import { setSettings } from '../actions';
import { cx, day } from '../format';
import { CALENDAR_LABEL } from '../labels';
import { calendarVisual, categoryVisual, rowIcon } from '../visuals';
import { useOpenParam } from '../openParam';

export default function PlanPage() {
  const data = useData();
  const store = useStore();
  const navigate = useNavigate();
  const positions = usePositions();
  const [range, setRange] = useState<'30' | '90'>('30');
  const [recurring, setRecurring] = useState<{ item?: Recurring; startWith?: Recurring['kind'] } | null>(null);
  const [goal, setGoal] = useState<{ goal?: Goal } | null>(null);
  useOpenParam(what => {
    if (what === 'income') setRecurring({ startWith: 'INCOME' });
    if (what === 'goal') setGoal({});
  });
  const sts = useMemo(() => safeToSpend(data), [data]);
  const items = useMemo(() => upcoming(data, Number(range)), [data, range]);
  const goals = useMemo(() => live(data.goals).map(g => goalProgress(g, positions, data.sips)), [data.goals, data.sips, positions]);
  const outflow = items.filter(i => i.outflow).reduce((s, i) => s.plus(i.amount), D(0));
  const inflow = items.filter(i => !i.outflow).reduce((s, i) => s.plus(i.amount), D(0));

  return (
    <Screen title="Plan" actions={<PrivacyToggle />}>
      <HeroCard>
        <div className="text-[10.5px] font-semibold uppercase tracking-[0.2em] text-neutral-500 dark:text-neutral-400">Safe to spend · {sts.daysLeft} days left this month</div>
        <div className={cx('font-display text-[36px] leading-tight font-extrabold tracking-[-0.03em] mt-1', sts.safe.lt(0) ? 'text-error-500' : '')}><Money value={sts.safe} animate /></div>
        <div className="mt-3 space-y-1.5 text-sm">
          {[
            [sts.incomeIsExpected ? 'Income (expected)' : 'Income', sts.income, false],
            ['EMIs, SIPs and bills this month', sts.commitments, true],
            ['Spent so far', sts.spent, true],
            ['Savings target', sts.savingsTarget, true],
          ].map(([label, v, minus]) => (
            <div key={label as string} className="flex justify-between"><span className="text-neutral-500 dark:text-neutral-400">{label as string}</span><span className="num font-semibold">{minus ? '− ' : ''}<Money value={v as never} /></span></div>
          ))}
        </div>
      </HeroCard>

      <Panel className="p-4">
        <AmountField label="Monthly savings target" value={data.settings.monthlySavingsTarget === '0' ? '' : data.settings.monthlySavingsTarget} onChange={v => setSettings(store, { monthlySavingsTarget: v || '0' })} hint="Taken out before safe to spend is worked out." />
      </Panel>

      <Section title="Money calendar" action={<div className="w-36"><Segmented value={range} onChange={setRange} options={[{ value: '30', label: '30 days' }, { value: '90', label: '90 days' }]} /></div>}>
        <Panel className="p-3 grid grid-cols-2 gap-3 mb-2">
          <Stat label="Going out" value={<Money value={outflow} short />} />
          <Stat label="Coming in" value={<Money value={inflow} short className="text-success-600" />} />
        </Panel>
        {items.length === 0 ? (
          <Panel className="p-4 text-sm text-neutral-500">Nothing due. Add your regular bills and income below.</Panel>
        ) : (
          <List>
            {items.map(i => (
              <Row key={`${i.kind}-${i.refId}-${i.date}`} onClick={i.kind === 'CARD' ? () => navigate(`/spend/cards/${i.refId}`) : undefined} {...rowIcon(calendarVisual(i.kind))} title={i.title} subtitle={`${day(i.date, 'EEE dd MMM')} · ${CALENDAR_LABEL[i.kind]}`}
                trailing={<Money value={i.outflow ? i.amount.neg() : i.amount} className={i.outflow ? '' : 'text-success-600'} />} />
            ))}
          </List>
        )}
      </Section>

      <Section title="Regular income and bills" action={<button className="text-sm text-primary-600" onClick={() => setRecurring({})}>Add</button>}>
        {live(data.recurring).length === 0 ? (
          <Panel className="p-4 text-sm text-neutral-500">Add your salary and fixed bills to complete the calendar and safe to spend.</Panel>
        ) : (
          <List>
            {live(data.recurring).map(r => (
              <Row key={r.id} onClick={() => setRecurring({ item: r })} {...rowIcon(categoryVisual(r.category, r.kind === 'INCOME'))} title={r.name} subtitle={`Day ${r.dayOfMonth} · ${r.category}${r.active ? '' : ' · paused'}`} trailing={<Money value={r.amount} className={r.kind === 'INCOME' ? 'text-success-600' : ''} />} />
            ))}
          </List>
        )}
      </Section>

      <Section title="Goals" action={<button className="text-sm text-primary-600 inline-flex items-center gap-1" onClick={() => setGoal({})}><Plus size={14} /> New</button>}>
        {goals.length === 0 ? (
          <Panel className="p-4 text-sm text-neutral-500 flex gap-2"><Target size={18} className="shrink-0" /> Link investments and SIPs to a goal to see if you are on track, after inflation.</Panel>
        ) : (
          <div className="space-y-2">
            {goals.map(g => (
              <Panel key={g.goal.id} className="p-4" onClick={() => setGoal({ goal: g.goal })}>
                <div className="flex justify-between items-baseline">
                  <div className="font-semibold">{g.goal.name}</div>
                  <div className={cx('text-xs font-medium', g.onTrack ? 'text-success-600' : 'text-warning-600')}>{g.onTrack ? 'On track' : 'Behind'}</div>
                </div>
                <div className="text-xs text-neutral-500 mt-0.5">Needs <Money value={g.futureTarget} short /> by {day(g.goal.targetDate, 'MMM yyyy')} (incl. {g.goal.inflationPct}% inflation)</div>
                <div className="h-2 rounded-full bg-neutral-200 dark:bg-neutral-800 mt-3 overflow-hidden"><div className={cx('h-full', g.onTrack ? 'bg-success-500' : 'bg-primary-500')} style={{ width: `${g.progressPct}%` }} /></div>
                <div className="grid grid-cols-3 gap-2 mt-3">
                  <Stat label="Have" value={<Money value={g.currentValue} short />} />
                  <Stat label="Projected" value={<Money value={g.projected} short />} />
                  <Stat label={g.onTrack ? 'Surplus' : 'Add a month'} value={g.onTrack ? <Money value={g.projected.minus(g.futureTarget)} short /> : <Money value={g.extraMonthly} short />} />
                </div>
              </Panel>
            ))}
          </div>
        )}
      </Section>

      <RecurringSheet open={!!recurring} onClose={() => setRecurring(null)} item={recurring?.item} startWith={recurring?.startWith} />
      <GoalSheet open={!!goal} onClose={() => setGoal(null)} goal={goal?.goal} />
    </Screen>
  );
}
