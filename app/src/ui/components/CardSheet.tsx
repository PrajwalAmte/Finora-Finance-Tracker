import type React from 'react';
import { useEffect, useState } from 'react';
import { Button } from './Button';
import { AmountField, SelectField, Sheet, TextField, Toggle } from './kit';
import { cardStatus, lastBillDate, looseSpends, startFrom } from '../../domain/cards';
import { D, ZERO } from '../../domain/money';
import { create, live, touch, upsertMany } from '../../domain/records';
import type { Card } from '../../domain/types';
import { useData, useStore } from '../vault';
import { day, inr } from '../format';
import { toast } from '../toast';
import { SELF_OWNER_ID } from '../../vault/schema';

const isDay = (v: string) => Number(v) >= 1 && Number(v) <= 31;

/** Add or edit a credit card. Only its name and two dates: never the card number. */
export const CardSheet: React.FC<{ open: boolean; onClose: () => void; card?: Card }> = ({ open, onClose, card }) => {
  const data = useData();
  const store = useStore();
  const [name, setName] = useState('');
  const [billDay, setBillDay] = useState('');
  const [dueDay, setDueDay] = useState('');
  const [due, setDue] = useState('');
  const [ownerId, setOwnerId] = useState(SELF_OWNER_ID);
  const [takeSpends, setTakeSpends] = useState(true);

  useEffect(() => {
    if (!open) return;
    setName(card?.name ?? ''); setBillDay(card ? String(card.billDay) : ''); setDueDay(card ? String(card.dueDay) : '');
    setDue(''); setOwnerId(card?.ownerId ?? SELF_OWNER_ID); setTakeSpends(true);
  }, [open, card]);

  const valid = name.trim() && isDay(billDay) && isDay(dueDay);
  const billDate = isDay(billDay) ? lastBillDate(Number(billDay)) : undefined;
  const loose = !card && billDate ? looseSpends(data, billDate) : [];
  const status = card && cardStatus(card, data.entries);

  const submit = () => {
    if (!valid) return;
    const fields = { name: name.trim(), billDay: Number(billDay), dueDay: Number(dueDay), ownerId };
    const start = startFrom({ id: card?.id, billDay: fields.billDay }, due, data.entries);
    const rec = card ? touch(card, due ? { ...fields, ...start } : fields) : create<Card>({ ...fields, ...start });
    const taken = new Set(takeSpends ? loose.map(e => e.id) : []);
    store.update(d => ({ ...d, cards: upsertMany(d.cards, [rec]), entries: d.entries.map(e => (taken.has(e.id) ? touch(e, { cardId: rec.id }) : e)) }));
    toast.success(card ? 'Card saved' : 'Card added');
    onClose();
  };

  return (
    <Sheet open={open} onClose={onClose} title={card ? 'Edit card' : 'Add credit card'} footer={<Button size="lg" fullWidth disabled={!valid} onClick={submit}>Save</Button>}>
      <TextField label="Name" value={name} onChange={setName} placeholder="HDFC Millennia, SBI Cashback…" hint="Any name you like. Finora never needs the card number." />
      <div className="grid grid-cols-2 gap-3">
        <TextField label="Bill day" inputMode="numeric" value={billDay} onChange={v => setBillDay(v.replace(/\D/g, '').slice(0, 2))} placeholder="18" hint="Day of the month the bill is made" />
        <TextField label="Due day" inputMode="numeric" value={dueDay} onChange={v => setDueDay(v.replace(/\D/g, '').slice(0, 2))} placeholder="5" hint="Day it has to be paid by" />
      </div>
      <AmountField
        label="Still to pay on the last bill" value={due} onChange={setDue}
        hint={status ? `Finora shows ${inr(status.bill)} for the bill of ${day(status.billDate, 'dd MMM')}. Type your bank’s figure to correct it.` : `${billDate ? `The bill of ${day(billDate, 'dd MMM')}. ` : ''}Leave empty if it is paid.`}
      />
      {loose.length > 0 && billDate && (
        <div className="-mx-4"><Toggle
          checked={takeSpends} onChange={setTakeSpends} label={loose.length === 1 ? 'Include 1 card spend' : `Include ${loose.length} card spends`}
          description={`${inr(loose.reduce((s, e) => s.plus(D(e.amount)), ZERO))} already in Finora since ${day(billDate, 'dd MMM')}, paid by credit card.`}
        /></div>
      )}
      {live(data.owners).length > 1 && <SelectField label="Whose" value={ownerId} onChange={setOwnerId} options={live(data.owners).map(o => ({ value: o.id, label: o.name }))} />}
    </Sheet>
  );
};
