import React, { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from './Button';
import { AmountField, DateField, Segmented, Sheet } from './kit';
import { D, dec, price, units as toUnits } from '../../domain/money';
import { today } from '../../domain/dates';
import { tradeFields } from '../../domain/portfolio';
import { create, touch } from '../../domain/records';
import type { Txn, TxnKind } from '../../domain/types';
import { removeWithUndo } from '../actions';
import { qty } from '../format';
import { toast } from '../toast';
import { useStore } from '../vault';

/** Record or edit a purchase, sale or dividend of one holding. */
export const TxnSheet: React.FC<{ open: boolean; onClose: () => void; holdingId: string; txn?: Txn; kind?: TxnKind; maxUnits: string }> = ({ open, onClose, holdingId, txn, kind: initialKind, maxUnits }) => {
  const store = useStore();
  const [kind, setKind] = useState<TxnKind>('BUY');
  const [date, setDate] = useState(today());
  const [unitsIn, setUnits] = useState('');
  const [priceIn, setPrice] = useState('');
  const [amount, setAmount] = useState('');
  const [charges, setCharges] = useState('');

  useEffect(() => {
    if (!open) return;
    setKind(txn?.kind ?? initialKind ?? 'BUY');
    setDate(txn?.date ?? today());
    setUnits(txn && txn.kind !== 'DIVIDEND' ? txn.units : '');
    setPrice(txn && txn.kind !== 'DIVIDEND' ? txn.price : '');
    setAmount(txn?.amount ?? '');
    setCharges(txn?.charges ?? '');
  }, [open, txn, initialKind]);

  const t = kind === 'DIVIDEND' ? { units: D(0), price: D(0), amount: D(amount) } : tradeFields({ units: unitsIn, price: priceIn, amount });
  const over = kind === 'SELL' && !txn && t.units.gt(D(maxUnits).plus(0.0001));
  const valid = kind === 'DIVIDEND' ? t.amount.gt(0) : t.units.gt(0) && t.price.gt(0) && !over;

  const submit = () => {
    const fields = { kind, date, units: toUnits(t.units), price: price(t.price), amount: dec(t.amount), charges: charges ? dec(charges) : undefined, estimated: false };
    store.update(d => ({
      ...d,
      txns: txn ? d.txns.map(x => (x.id === txn.id ? touch(x, fields) : x)) : [...d.txns, create<Txn>({ holdingId, source: 'MANUAL', ...fields })],
    }));
    toast.success('Saved');
    onClose();
  };

  return (
    <Sheet
      open={open} onClose={onClose} title={txn ? 'Edit transaction' : kind === 'SELL' ? 'Record a sale' : kind === 'DIVIDEND' ? 'Record a dividend' : 'Record a purchase'}
      footer={<div className="flex gap-2">
        {txn && <Button variant="ghost" className="text-error-600" iconLeft={<Trash2 size={18} />} onClick={() => { removeWithUndo(store, 'txns', txn.id, 'Transaction deleted'); onClose(); }}>Delete</Button>}
        <Button size="lg" className="flex-1" disabled={!valid} onClick={submit}>Save</Button>
      </div>}
    >
      <Segmented value={kind} onChange={setKind} options={[{ value: 'BUY', label: 'Buy' }, { value: 'SELL', label: 'Sell' }, { value: 'DIVIDEND', label: 'Dividend' }]} />
      <DateField label="Date" value={date} onChange={setDate} max={today()} />
      {kind === 'DIVIDEND' ? (
        <AmountField label="Amount received" value={amount} onChange={setAmount} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <AmountField label="Price / NAV" value={priceIn} onChange={setPrice} />
            <AmountField label="Units" value={unitsIn} onChange={setUnits} prefix="" hint={kind === 'SELL' ? `You hold ${qty(maxUnits)}` : undefined} />
          </div>
          <AmountField label="…or total amount" value={amount} onChange={setAmount} />
          <AmountField label="Charges (brokerage, STT, stamp duty)" value={charges} onChange={setCharges} />
          {over && <p className="text-xs text-error-600">That is more than the units you hold.</p>}
        </>
      )}
    </Sheet>
  );
};
