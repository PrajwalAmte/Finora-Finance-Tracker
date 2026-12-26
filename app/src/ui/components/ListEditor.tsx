import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { Button } from './Button';
import { Sheet } from './kit';

/** Edit a plain list of names: categories, payment methods. */
export const ListEditor: React.FC<{ open: boolean; onClose: () => void; title: string; items: string[]; onSave: (items: string[]) => void }> = ({ open, onClose, title, items, onSave }) => {
  const [list, setList] = useState(items);
  const [value, setValue] = useState('');
  useEffect(() => { if (open) setList(items); }, [open, items]);
  return (
    <Sheet open={open} onClose={onClose} title={title} footer={<Button size="lg" fullWidth onClick={() => { onSave(list); onClose(); }}>Save</Button>}>
      <form className="flex gap-2" onSubmit={e => { e.preventDefault(); const v = value.trim(); if (v && !list.includes(v)) setList([...list, v]); setValue(''); }}>
        <input value={value} onChange={e => setValue(e.target.value)} placeholder="Add new" className="flex-1 h-11 px-3 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 text-[16px]" />
        <Button type="submit">Add</Button>
      </form>
      <div className="flex flex-wrap gap-2">
        {list.map(c => (
          <span key={c} className="inline-flex items-center gap-1 h-8 pl-3 pr-1 rounded-full bg-neutral-100 dark:bg-neutral-800 text-sm">
            {c}<button aria-label={`Remove ${c}`} className="p-1" onClick={() => setList(list.filter(x => x !== c))}><X size={14} /></button>
          </span>
        ))}
      </div>
    </Sheet>
  );
};
