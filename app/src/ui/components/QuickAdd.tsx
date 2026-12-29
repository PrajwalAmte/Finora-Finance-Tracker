import type React from 'react';
import { useMemo, useState } from 'react';
import { ArrowUp, Sparkles } from 'lucide-react';
import { parseQuickAdd } from '../../capture/quickAdd';
import { create } from '../../domain/records';
import { dec } from '../../domain/money';
import type { Entry } from '../../domain/types';
import { learn, suggestCategory } from '../../capture/categorize';
import { useData, useStore } from '../vault';
import { EntrySheet, type EntryDraft } from './EntrySheet';
import { toast } from '../toast';
import { day, inr } from '../format';
import { SELF_OWNER_ID } from '../../vault/schema';

/**
 * One line to add an expense: "200 chai upi yesterday". Read as you type, with the category
 * suggested from your own history. Enter saves; tapping the preview opens the full form.
 */
export const QuickAdd: React.FC = () => {
  const data = useData();
  const store = useStore();
  const [text, setText] = useState('');
  const [sheet, setSheet] = useState<EntryDraft | null>(null);

  const parsed = useMemo(() => (text.trim() ? parseQuickAdd(text) : null), [text]);
  const suggestion = useMemo(() => (parsed?.description ? suggestCategory(data, parsed.description, parsed.kind) : null), [parsed, data]);

  const commit = () => {
    if (!parsed) return;
    if (!parsed.amount || !parsed.description) {
      setSheet(parsed);
      return;
    }
    const entry = create<Entry>({
      ownerId: SELF_OWNER_ID, kind: parsed.kind, date: parsed.date, amount: dec(parsed.amount), description: parsed.description,
      category: suggestion?.category ?? 'Other', paymentMethod: parsed.paymentMethod ?? suggestion?.paymentMethod ?? 'UPI', source: 'QUICK_ADD',
    });
    store.update(d => learn({ ...d, entries: [...d.entries, entry] }, entry.description, entry.category, entry.paymentMethod), 'Quick add');
    toast.success(`${inr(entry.amount)} · ${entry.category}`, { label: 'Undo', onClick: () => store.undo() });
    setText('');
  };

  return (
    <div>
      <form onSubmit={e => { e.preventDefault(); commit(); }} className="surface flex items-center gap-3 rounded-[22px] pl-4 pr-2 h-[60px] animate-rise focus-within:ring-2 focus-within:ring-primary-400/60">
        <span className="h-8 w-8 shrink-0 rounded-xl bg-primary-50 text-primary-600 dark:bg-primary-500/15 dark:text-primary-300 flex items-center justify-center"><Sparkles size={16} /></span>
        <input
          value={text} onChange={e => setText(e.target.value)} enterKeyHint="done"
          placeholder="Try “200 chai upi yesterday”"
          className="flex-1 min-w-0 bg-transparent outline-none text-[16px] placeholder:text-neutral-400"
          aria-label="Quick add an expense"
        />
        {text && (
          <button type="submit" aria-label="Add" className="pressable h-11 w-11 rounded-2xl bg-primary-600 dark:bg-primary-500 text-white flex items-center justify-center animate-pop-in"><ArrowUp size={20} strokeWidth={2.5} /></button>
        )}
      </form>
      {parsed && (
        <button onClick={() => setSheet({ ...parsed, category: suggestion?.category })} className="mt-2 w-full text-left px-4 text-xs text-neutral-500 dark:text-neutral-400 flex flex-wrap gap-x-2 animate-fade-in">
          <span className={parsed.kind === 'INCOME' ? 'text-success-600' : ''}>{parsed.kind === 'INCOME' ? 'Income' : 'Expense'}</span>
          <span>·</span><span className="font-medium text-neutral-700 dark:text-neutral-300">{parsed.amount ? inr(parsed.amount) : 'no amount yet'}</span>
          {parsed.description && <><span>·</span><span>{parsed.description}</span></>}
          {suggestion && <><span>·</span><span>{suggestion.category}{suggestion.learned ? ' (learned)' : ''}</span></>}
          <span>·</span><span>{day(parsed.date, 'dd MMM')}</span>
          {parsed.paymentMethod && <><span>·</span><span>{parsed.paymentMethod}</span></>}
          <span className="text-primary-600">Edit</span>
        </button>
      )}
      <EntrySheet open={!!sheet} onClose={() => { setSheet(null); setText(''); }} draft={sheet ?? undefined} />
    </div>
  );
};
