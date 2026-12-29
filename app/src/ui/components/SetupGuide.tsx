import type React from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, ChevronRight, X } from 'lucide-react';
import { live } from '../../domain/records';
import type { VaultData } from '../../domain/types';
import { setSettings } from '../actions';
import { useCloud } from '../cloud';
import { cx } from '../format';
import { useData, useStore, useVault } from '../vault';
import { IconButton, Panel } from './kit';

const DISMISSED = 'setup-guide';

const STEPS: { title: string; body: string; route: string; done: (d: VaultData, cloud: boolean) => boolean }[] = [
  { title: 'Import your investments', body: 'One statement brings in every fund', route: '/invest/import', done: d => live(d.holdings).length > 0 },
  { title: 'Add your salary and bills', body: 'To see what is safe to spend', route: '/plan?open=income', done: d => live(d.recurring).length > 0 },
  { title: 'Log an expense', body: 'Type it in one line', route: '/spend', done: d => live(d.entries).some(e => !e.recurringId) },
  { title: 'Save a backup', body: 'We have no copy, so keep one of your own', route: '/settings/backup', done: (d, cloud) => cloud || !!d.settings.lastExportAt },
];

/** First steps on Home, each ticked off from the vault itself. Goes away when done or dismissed. */
export const SetupGuide: React.FC = () => {
  const data = useData();
  const store = useStore();
  const navigate = useNavigate();
  const { demo } = useVault();
  const cloud = !!useCloud().connection;
  const steps = STEPS.map(s => ({ ...s, isDone: s.done(data, cloud) }));
  const left = steps.filter(s => !s.isDone).length;
  if (demo || left === 0 || data.settings.dismissedInsights.includes(DISMISSED)) return null;

  return (
    <Panel className="overflow-hidden animate-rise">
      <div className="flex items-start justify-between pl-5 pr-2 pt-3">
        <div className="pt-1.5">
          <h2 className="font-display text-[17px] font-extrabold">Set up Finora</h2>
          <p className="text-[12.5px] text-neutral-500 dark:text-neutral-400">{steps.length - left} of {steps.length} done, in any order</p>
        </div>
        <IconButton label="Hide setup steps" onClick={() => setSettings(store, { dismissedInsights: [...data.settings.dismissedInsights, DISMISSED] })}><X size={17} /></IconButton>
      </div>
      <div className="mt-2 divide-y divide-neutral-100 dark:divide-white/[0.05]">
        {steps.map(s => (
          <button key={s.title} disabled={s.isDone} onClick={() => navigate(s.route)} className={cx('w-full flex items-center gap-3.5 px-5 py-3 text-left', !s.isDone && 'pressable active:bg-neutral-100 dark:active:bg-white/[0.04]')}>
            <span aria-hidden className={cx('shrink-0 h-6 w-6 rounded-full flex items-center justify-center', s.isDone ? 'bg-success-500 text-white dark:text-neutral-950' : 'ring-2 ring-inset ring-neutral-300 dark:ring-white/20')}>{s.isDone && <Check size={14} strokeWidth={3} />}</span>
            <span className="flex-1 min-w-0">
              <span className={cx('block text-[14.5px] font-semibold', s.isDone && 'text-neutral-500 dark:text-neutral-400')}>{s.title}{s.isDone && <span className="sr-only"> (done)</span>}</span>
              {!s.isDone && <span className="block text-[12.5px] leading-snug text-neutral-500 dark:text-neutral-400">{s.body}</span>}
            </span>
            {!s.isDone && <ChevronRight size={18} className="shrink-0 text-neutral-400 dark:text-neutral-600" />}
          </button>
        ))}
      </div>
    </Panel>
  );
};
