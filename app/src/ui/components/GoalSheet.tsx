import type React from 'react';
import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from './Button';
import { AmountField, DateField, Sheet, TextField } from './kit';
import { D, dec } from '../../domain/money';
import { addMonths, today } from '../../domain/dates';
import { create, live, touch } from '../../domain/records';
import type { Goal } from '../../domain/types';
import { removeWithUndo } from '../actions';
import { cx } from '../format';
import { nameWithBroker } from '../labels';
import { toast } from '../toast';
import { useData, useStore } from '../vault';

export const GoalSheet: React.FC<{ open: boolean; onClose: () => void; goal?: Goal }> = ({ open, onClose, goal }) => {
  const data = useData();
  const store = useStore();
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [date, setDate] = useState(addMonths(today(), 60));
  const [inflation, setInflation] = useState('6');
  const [ret, setRet] = useState('11');
  const [holdingIds, setHoldings] = useState<string[]>([]);
  const [sipIds, setSips] = useState<string[]>([]);
  useEffect(() => {
    if (!open) return;
    setName(goal?.name ?? ''); setTarget(goal?.targetAmount ?? ''); setDate(goal?.targetDate ?? addMonths(today(), 60));
    setInflation(goal?.inflationPct ?? '6'); setRet(goal?.expectedReturnPct ?? '11'); setHoldings(goal?.holdingIds ?? []); setSips(goal?.sipIds ?? []);
  }, [open, goal]);
  const toggle = (list: string[], setList: (v: string[]) => void, id: string) => setList(list.includes(id) ? list.filter(x => x !== id) : [...list, id]);
  const valid = name.trim() && D(target).gt(0) && date > today();
  const submit = () => {
    const fields = { name: name.trim(), targetAmount: dec(target), targetDate: date, inflationPct: inflation || '0', expectedReturnPct: ret || '0', holdingIds, sipIds };
    store.update(d => ({ ...d, goals: goal ? d.goals.map(g => (g.id === goal.id ? touch(g, fields) : g)) : [...d.goals, create<Goal>(fields)] }));
    toast.success('Goal saved');
    onClose();
  };
  return (
    <Sheet open={open} onClose={onClose} title={goal ? 'Edit goal' : 'New goal'} footer={<div className="flex gap-2">
      {goal && <Button variant="ghost" className="text-error-600" iconLeft={<Trash2 size={18} />} onClick={() => { removeWithUndo(store, 'goals', goal.id, 'Goal deleted'); onClose(); }}>Delete</Button>}
      <Button size="lg" className="flex-1" disabled={!valid} onClick={submit}>Save</Button>
    </div>}>
      <TextField label="Goal" value={name} onChange={setName} placeholder="House down payment, retirement, child’s education…" />
      <div className="grid grid-cols-2 gap-3">
        <AmountField label="Cost in today’s money" value={target} onChange={setTarget} />
        <DateField label="By" value={date} onChange={setDate} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <AmountField label="Inflation (% a year)" value={inflation} onChange={setInflation} prefix="" />
        <AmountField label="Expected return (%)" value={ret} onChange={setRet} prefix="" />
      </div>
      <div>
        <div className="text-sm font-medium mb-2">Investments set aside for this</div>
        <div className="flex flex-wrap gap-2">
          {live(data.holdings).map(h => (
            <button key={h.id} onClick={() => toggle(holdingIds, setHoldings, h.id)} className={cx('px-3 h-8 rounded-full text-xs border', holdingIds.includes(h.id) ? 'bg-primary-600 text-white border-primary-600' : 'border-neutral-300 dark:border-neutral-700')}>{nameWithBroker(h)}</button>
          ))}
          {live(data.holdings).length === 0 && <span className="text-xs text-neutral-500">Add investments first.</span>}
        </div>
      </div>
      {live(data.sips).length > 0 && (
        <div>
          <div className="text-sm font-medium mb-2">SIPs that feed it</div>
          <div className="flex flex-wrap gap-2">
            {live(data.sips).map(s => (
              <button key={s.id} onClick={() => toggle(sipIds, setSips, s.id)} className={cx('px-3 h-8 rounded-full text-xs border', sipIds.includes(s.id) ? 'bg-primary-600 text-white border-primary-600' : 'border-neutral-300 dark:border-neutral-700')}>{s.name}</button>
            ))}
          </div>
        </div>
      )}
    </Sheet>
  );
};
