import type React from 'react';
import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from './Button';
import { AmountField, DateField, SelectField, Segmented, Sheet, TextField } from './kit';
import { D, dec } from '../../domain/money';
import { today } from '../../domain/dates';
import { create, live, touch } from '../../domain/records';
import { CARD_PAYMENT, usualCard } from '../../domain/cards';
import type { Entry, EntryKind } from '../../domain/types';
import { learn, suggestCategory, suggestKind } from '../../capture/categorize';
import { useData, useStore } from '../vault';
import { removeWithUndo } from '../actions';
import { cardName, choiceFor, paidWithOptions, readPaidWith } from '../paidWith';
import { toast } from '../toast';
import { SELF_OWNER_ID } from '../../vault/schema';

export interface EntryDraft {
  kind?: EntryKind;
  amount?: string | null;
  date?: string;
  description?: string;
  category?: string;
  paymentMethod?: string;
}

const KIND_LABEL: Record<EntryKind, string> = { EXPENSE: 'Expense', INCOME: 'Income', CARD_PAYMENT: 'Card payment' };
const HINT: Record<EntryKind, string> = { EXPENSE: 'Swiggy, petrol, rent…', INCOME: 'Salary, refund…', CARD_PAYMENT: 'Credit card bill' };

/** Add or edit an expense, income or card payment. `draft` is what quick add read. Saving teaches Finora this merchant's category. */
export const EntrySheet: React.FC<{ open: boolean; onClose: () => void; entry?: Entry; draft?: EntryDraft }> = ({ open, onClose, entry, draft }) => {
  const data = useData();
  const store = useStore();
  const [kind, setKind] = useState<EntryKind>('EXPENSE');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today());
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [method, setMethod] = useState('UPI');
  const [cardId, setCardId] = useState('');
  const [ownerId, setOwnerId] = useState(SELF_OWNER_ID);
  const [touchedCategory, setTouchedCategory] = useState(false);
  const [touchedKind, setTouchedKind] = useState(false);

  useEffect(() => {
    if (!open) return;
    const k = entry?.kind ?? draft?.kind ?? 'EXPENSE';
    setKind(k);
    setAmount(entry?.amount ?? draft?.amount ?? '');
    setDate(entry?.date ?? draft?.date ?? today());
    setDescription(entry?.description ?? draft?.description ?? '');
    setOwnerId(entry?.ownerId ?? SELF_OWNER_ID);
    const desc = entry?.description ?? draft?.description ?? '';
    const s = suggestCategory(data, desc, k);
    setCategory(entry?.category ?? draft?.category ?? s.category);
    setMethod(entry ? (cardName(data, entry.cardId) && entry.cardId) || entry.paymentMethod : choiceFor(data, draft?.paymentMethod ?? s.paymentMethod ?? 'UPI'));
    setCardId(entry?.kind === 'CARD_PAYMENT' ? entry.cardId ?? '' : usualCard(data)?.id ?? '');
    setTouchedCategory(!!entry);
    setTouchedKind(!!entry);
    // Only when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, entry, draft]);

  const readsAs = (text: string) => suggestKind(data, text, 'EXPENSE', date, entry?.source === 'IMPORT' ? 'BANK' : 'TYPED');

  // Re-suggest while the user types a description, until they pick a category themselves.
  useEffect(() => {
    if (!open || touchedCategory || !description) return;
    const s = suggestCategory(data, description, kind);
    setCategory(s.category);
    if (s.paymentMethod) setMethod(choiceFor(data, s.paymentMethod));
  }, [description, kind, open, touchedCategory, data]);

  const describe = (text: string) => {
    setDescription(text);
    if (!touchedKind && kind !== 'INCOME') setKind(readsAs(text));
  };

  const paysCard = kind === 'CARD_PAYMENT';
  const cards = live(data.cards);
  const categories = kind === 'INCOME' ? data.settings.incomeCategories : data.settings.categories;
  const valid = D(amount).gt(0) && (paysCard || description.trim().length > 0) && !!date;

  const submit = () => {
    if (!valid) return;
    const fields = {
      kind, amount: dec(amount), date, description: description.trim() || HINT.CARD_PAYMENT, ownerId,
      ...(paysCard ? { category: CARD_PAYMENT, paymentMethod: entry?.paymentMethod ?? 'Other', cardId: cardId || undefined } : { category: category || categories[0], ...readPaidWith(data, method) }),
    };
    const taken = entry?.kind ?? (kind === 'INCOME' ? kind : readsAs(description));
    const corrected = paysCard !== (taken === 'CARD_PAYMENT');
    store.update(d => {
      const rec = entry
        ? touch(entry, fields)
        : create<Entry>({ ...fields, source: draft ? 'QUICK_ADD' : 'MANUAL' });
      const next = { ...d, entries: entry ? d.entries.map(e => (e.id === rec.id ? rec : e)) : [...d.entries, rec] };
      return paysCard && !corrected ? next : learn(next, rec.description, rec.category, paysCard ? undefined : rec.paymentMethod, corrected ? kind : undefined);
    });
    toast.success(entry ? 'Saved' : `${KIND_LABEL[kind]} added`);
    onClose();
  };

  return (
    <Sheet
      open={open} onClose={onClose} title={entry ? 'Edit' : `Add ${KIND_LABEL[kind].toLowerCase()}`}
      footer={
        <div className="flex gap-2">
          {entry && (
            <Button variant="ghost" className="text-error-600" iconLeft={<Trash2 size={18} />} onClick={() => { removeWithUndo(store, 'entries', entry.id, 'Entry deleted'); onClose(); }}>Delete</Button>
          )}
          <Button size="lg" className="flex-1" disabled={!valid} onClick={submit}>Save</Button>
        </div>
      }
    >
      <Segmented value={kind} onChange={k => { setKind(k); setTouchedKind(true); setTouchedCategory(false); }} options={(['EXPENSE', 'INCOME', 'CARD_PAYMENT'] as const).map(value => ({ value, label: KIND_LABEL[value] }))} />
      {paysCard && <p className="text-xs text-neutral-500 dark:text-neutral-400 ml-1">Paying a credit card bill is not new spending. What you bought with the card already counts.</p>}
      <AmountField label="Amount" value={amount} onChange={setAmount} autoFocus={!entry} />
      <TextField label="What for" value={description} onChange={describe} placeholder={HINT[kind]} />
      {paysCard && cards.length > 0 && <SelectField label="Card" value={cardId} onChange={setCardId} options={[...cards.map(c => ({ value: c.id, label: c.name })), { value: '', label: 'Another card' }]} />}
      {!paysCard && <div className="grid grid-cols-2 gap-3">
        <SelectField label="Category" value={category} onChange={v => { setCategory(v); setTouchedCategory(true); }} options={[...new Set([...categories, category])].filter(Boolean).map(c => ({ value: c, label: c }))} />
        <SelectField label="Paid with" value={method} onChange={setMethod} options={paidWithOptions(data, method)} />
      </div>}
      <div className="grid grid-cols-2 gap-3">
        <DateField label="Date" value={date} onChange={setDate} max={today()} />
        {live(data.owners).length > 1 && (
          <SelectField label="Whose" value={ownerId} onChange={setOwnerId} options={live(data.owners).map(o => ({ value: o.id, label: o.name }))} />
        )}
      </div>
    </Sheet>
  );
};
