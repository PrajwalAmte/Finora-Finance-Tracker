import type React from 'react';
import { useEffect, useState } from 'react';
import { Button } from './Button';
import { AmountField, DateField, Segmented, Sheet, Toggle } from './kit';
import { cardStatus, payBill } from '../../domain/cards';
import { D, Decimal, ZERO } from '../../domain/money';
import { today } from '../../domain/dates';
import type { Card } from '../../domain/types';
import { useData, useStore } from '../vault';
import { inr } from '../format';
import { toast } from '../toast';

/** Record a bill that was paid, and settle any difference between the bank's bill and what Finora has. */
export const PayBillSheet: React.FC<{ open: boolean; onClose: () => void; card: Card }> = ({ open, onClose, card }) => {
  const data = useData();
  const store = useStore();
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today());
  const [addExtra, setAddExtra] = useState<boolean | null>(null);
  const [whole, setWhole] = useState<'PART' | 'WHOLE'>('PART');

  const s = cardStatus(card, data.entries);
  const known = s.bill.gt(0) ? s.bill : Decimal.max(s.next, ZERO);

  useEffect(() => {
    if (!open) return;
    setAmount(known.gt(0) ? known.toString() : ''); setDate(today()); setAddExtra(null); setWhole('PART');
    // Only when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const more = D(amount).minus(known);
  // Someone who pays all they owe is not missing any spends.
  const extra = addExtra ?? !D(amount).eq(s.owed);
  const valid = D(amount).gt(0) && date >= card.asOf && date <= today();

  const submit = () => {
    store.update(d => payBill(d, card, { amount, date, extra: more.gt(0) && extra ? more : undefined, settled: more.lt(0) && whole === 'WHOLE' }), 'Card payment');
    toast.success('Payment recorded', { label: 'Undo', onClick: () => store.undo() });
    onClose();
  };

  return (
    <Sheet open={open} onClose={onClose} title="Pay bill" footer={<Button size="lg" fullWidth disabled={!valid} onClick={submit}>Save</Button>}>
      <p className="text-sm text-neutral-500 dark:text-neutral-400">Pay in your bank’s app, then record it here. It is not counted as spending again.</p>
      <AmountField label="Amount paid" value={amount} onChange={setAmount} />
      <DateField label="Paid on" value={date} onChange={setDate} min={card.asOf} max={today()} />
      {more.gt(0) && (
        <div className="-mx-4"><Toggle
          checked={extra} onChange={setAddExtra} label={`Add ${inr(more)} as an expense`}
          description="You paid more than Finora had for this card. Keep this on if the bill had spends you missed, fees or interest."
        /></div>
      )}
      {more.lt(0) && D(amount).gt(0) && s.bill.gt(0) && (
        <div className="space-y-2">
          <Segmented value={whole} onChange={setWhole} options={[{ value: 'PART', label: 'Part of the bill' }, { value: 'WHOLE', label: 'The whole bill' }]} />
          <p className="text-xs text-neutral-500 dark:text-neutral-400 ml-1">{whole === 'PART' ? `${inr(more.neg())} stays due.` : `Finora had ${inr(more.neg())} more. It will show nothing left to pay on this bill.`}</p>
        </div>
      )}
    </Sheet>
  );
};
