import React, { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from './Button';
import { AmountField, Segmented, SelectField, Sheet, TextField, Toggle } from './kit';
import { D, dec } from '../../domain/money';
import { create, touch } from '../../domain/records';
import type { EntryKind, Recurring } from '../../domain/types';
import { removeWithUndo } from '../actions';
import { useData, useStore } from '../vault';

/** Add or edit a salary, rent, subscription or any other amount that repeats every month. */
export const RecurringSheet: React.FC<{ open: boolean; onClose: () => void; item?: Recurring; startWith?: EntryKind }> = ({ open, onClose, item, startWith = 'EXPENSE' }) => {
  const data = useData();
  const store = useStore();
  const [kind, setKind] = useState<EntryKind>('EXPENSE');
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [dayOfMonth, setDay] = useState('1');
  const [category, setCategory] = useState('');
  const [active, setActive] = useState(true);
  useEffect(() => {
    if (!open) return;
    setKind(item?.kind ?? startWith); setName(item?.name ?? ''); setAmount(item?.amount ?? ''); setDay(String(item?.dayOfMonth ?? 1));
    setCategory(item?.category ?? ''); setActive(item?.active ?? true);
  }, [open, item, startWith]);
  const cats = kind === 'INCOME' ? data.settings.incomeCategories : data.settings.categories;
  const valid = name.trim() && D(amount).gt(0) && Number(dayOfMonth) >= 1 && Number(dayOfMonth) <= 31;
  const submit = () => {
    const fields = { kind, name: name.trim(), amount: dec(amount), dayOfMonth: Number(dayOfMonth), category: category || cats[0], active };
    store.update(d => ({ ...d, recurring: item ? d.recurring.map(r => (r.id === item.id ? touch(r, fields) : r)) : [...d.recurring, create<Recurring>(fields)] }));
    onClose();
  };
  return (
    <Sheet open={open} onClose={onClose} title={item ? 'Edit regular payment' : 'Regular income or bill'} footer={<div className="flex gap-2">
      {item && <Button variant="ghost" className="text-error-600" iconLeft={<Trash2 size={18} />} onClick={() => { removeWithUndo(store, 'recurring', item.id, 'Removed'); onClose(); }}>Delete</Button>}
      <Button size="lg" className="flex-1" disabled={!valid} onClick={submit}>Save</Button>
    </div>}>
      <Segmented value={kind} onChange={setKind} options={[{ value: 'EXPENSE', label: 'Bill' }, { value: 'INCOME', label: 'Income' }]} />
      <TextField label="Name" value={name} onChange={setName} placeholder={kind === 'INCOME' ? 'Salary' : 'Rent, electricity, Netflix…'} />
      <div className="grid grid-cols-2 gap-3">
        <AmountField label="Amount" value={amount} onChange={setAmount} />
        <TextField label="Day of month" inputMode="numeric" value={dayOfMonth} onChange={v => setDay(v.replace(/\D/g, '').slice(0, 2))} />
      </div>
      <SelectField label="Category" value={category || cats[0]} onChange={setCategory} options={cats.map(c => ({ value: c, label: c }))} />
      <div className="-mx-4"><Toggle checked={active} onChange={setActive} label="Active" /></div>
    </Sheet>
  );
};
