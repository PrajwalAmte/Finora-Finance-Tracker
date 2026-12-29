import type React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from './Button';
import { AmountField, DateField, Money, Segmented, SelectField, Sheet, TextField, Toggle } from './kit';
import { D, dec } from '../../domain/money';
import { nowStamp, today } from '../../domain/dates';
import { depositOn, depositTxn, isBankDeposit, monthlyPayments } from '../../domain/deposits';
import { computePosition } from '../../domain/portfolio';
import { create, live, newId, touch } from '../../domain/records';
import type { Deposit, DepositKind, Holding, Txn } from '../../domain/types';
import { SELF_OWNER_ID } from '../../vault/schema';
import { removeWithUndo } from '../actions';
import { day } from '../format';
import { DEPOSIT_LABEL } from '../labels';
import { toast } from '../toast';
import { useData, useStore } from '../vault';

/** The government's rates in December 2026, as a start. People see and can change them. */
const START_RATE: Partial<Record<DepositKind, string>> = { EPF: '8.25', PPF: '7.1' };

const okRate = (rate: string) => D(rate).gt(0) && D(rate).lte(20);

/** Add or edit an FD, RD, EPF or PPF. `typeField` switches back to the other kinds of investment. */
export const DepositSheet: React.FC<{ open: boolean; onClose: () => void; holding?: Holding; typeField: React.ReactNode }> = ({ open, onClose, holding, typeField }) => {
  const data = useData();
  const store = useStore();
  const old = holding?.deposit;
  const [kind, setKind] = useState<DepositKind>('FD');
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today());
  const [rate, setRate] = useState('');
  const [maturityDate, setMaturity] = useState('');
  const [paidOut, setPaidOut] = useState(false);
  const [monthly, setMonthly] = useState('');
  const [ownerId, setOwnerId] = useState(SELF_OWNER_ID);
  const [folio, setFolio] = useState('');
  const [nominee, setNominee] = useState('');

  useEffect(() => {
    if (!open) return;
    setKind(old?.kind ?? 'FD');
    setName(holding?.name ?? '');
    setRate(old?.rate ?? '');
    setMaturity(old?.maturityDate ?? '');
    setPaidOut(!!old?.paidOut);
    setMonthly(old?.monthly ?? '');
    setOwnerId(holding?.ownerId ?? SELF_OWNER_ID);
    setFolio(holding?.folio ?? '');
    setNominee(holding?.nominee ?? '');
    setAmount(''); setDate(today());
  }, [open, holding, old]);

  const pickKind = (k: DepositKind) => {
    setKind(k);
    if (!rate || rate === START_RATE[kind]) setRate(START_RATE[k] ?? '');
  };

  const bank = isBankDeposit(kind);
  const first = kind === 'RD' ? monthly : amount;
  const start = holding ? live(data.txns).filter(t => t.holdingId === holding.id).reduce((m, t) => (t.date < m ? t.date : m), today()) : date;
  const valid = okRate(rate) && (!bank || maturityDate > start) && (holding || (D(first).gt(0) && !!date && date <= today()));

  const build = (): { h: Holding; txns: Txn[] } => {
    const deposit: Deposit = {
      ...old, kind, rate: dec(rate),
      maturityDate: bank ? maturityDate : undefined,
      paidOut: (kind === 'FD' && paidOut) || undefined,
      monthly: kind !== 'FD' && D(monthly).gt(0) ? dec(monthly) : undefined,
      // Payments start after the first one, or from now when they are added to something older.
      monthlyFrom: kind === 'FD' ? undefined : old?.monthly ? old.monthlyFrom : holding ? today() : date,
      earlier: old ? old.earlier : holding && { type: holding.type, until: today() },
    };
    const fields = { name: name.trim() || DEPOSIT_LABEL[kind], type: 'FD' as const, taxClass: 'DEBT' as const, ownerId, folio: folio.trim() || undefined, nominee: nominee.trim() || undefined, deposit };
    if (holding) return { h: touch(holding, fields), txns: [] };
    const h = create<Holding>({ id: newId(), ...fields });
    const opening = depositTxn(h.id, 'BUY', first, date);
    return { h, txns: [opening, ...monthlyPayments(h, [opening])] };
  };

  const preview = useMemo(() => {
    if (!valid || holding) return null;
    const { h, txns } = build();
    const now = computePosition(h, txns).value;
    return { now, end: bank ? depositOn(h, txns, maturityDate).value : null };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valid, holding, kind, first, date, rate, maturityDate, paidOut, monthly]);

  const submit = () => {
    const { h, txns } = build();
    store.update(d => ({ ...d, holdings: holding ? d.holdings.map(x => (x.id === h.id ? h : x)) : [...d.holdings, h], txns: [...d.txns, ...txns] }));
    toast.success(holding ? 'Saved' : `${h.name} added`);
    onClose();
  };

  return (
    <Sheet open={open} onClose={onClose} title={holding ? 'Edit deposit' : 'Add investment'} footer={<Button size="lg" fullWidth disabled={!valid} onClick={submit}>Save</Button>}>
      {!old && typeField}
      {!old && <Segmented value={kind} onChange={pickKind} options={(['FD', 'RD', 'EPF', 'PPF'] as const).map(k => ({ value: k, label: k }))} />}
      {holding && !old && <p className="text-xs text-neutral-500 dark:text-neutral-400">Add the rate{bank ? ' and the date it matures' : ''}. Finora then works out the value every day, from the amounts you already added.</p>}
      <TextField label="Name" value={name} onChange={setName} placeholder={kind === 'FD' ? 'e.g. SBI fixed deposit' : DEPOSIT_LABEL[kind]} />
      {!holding && (
        <div className="grid grid-cols-2 gap-3">
          {kind === 'RD'
            ? <AmountField label="Every month" value={monthly} onChange={setMonthly} />
            : <AmountField label={kind === 'FD' ? 'Amount' : 'Balance'} value={amount} onChange={setAmount} />}
          <DateField label={kind === 'FD' ? 'Started on' : kind === 'RD' ? 'First payment' : 'As of'} value={date} onChange={setDate} max={today()} />
        </div>
      )}
      <div className={bank ? 'grid grid-cols-2 gap-3' : undefined}>
        <AmountField
          label="Rate (% a year)" value={rate} onChange={setRate} prefix=""
          hint={old ? `Counts from ${day(old.balanceDate ?? start)}.` : kind === 'EPF' ? 'EPFO sets it once a year.' : kind === 'PPF' ? 'The government can change it every quarter.' : undefined}
        />
        {bank && <DateField label="Matures on" value={maturityDate} onChange={setMaturity} min={start} />}
      </div>
      {old && <p className="text-xs text-neutral-500 dark:text-neutral-400">Renewed, or the rate changed? Use Update balance instead, so the interest so far stays right.</p>}
      {kind === 'FD' && <SelectField label="Interest" value={paidOut ? 'out' : 'in'} onChange={v => setPaidOut(v === 'out')} options={[{ value: 'in', label: 'Added to the deposit' }, { value: 'out', label: 'Paid to my bank account' }]} />}
      {(!bank || (kind === 'RD' && holding && !old)) && (
        <AmountField
          label={bank ? 'Every month' : 'Added every month (optional)'} value={monthly} onChange={setMonthly}
          hint={kind === 'EPF' ? 'Your share and your employer’s, without the pension part.' : kind === 'PPF' ? 'Leave this empty if you pay in now and then.' : undefined}
        />
      )}
      {preview && (
        <p role="status" className="rounded-2xl bg-primary-50 dark:bg-primary-400/10 px-4 py-3 text-sm">
          About <Money value={preview.now} className="font-semibold" /> today{preview.end && maturityDate > today() && <>, and <Money value={preview.end} className="font-semibold" /> on {day(maturityDate)}</>}.
        </p>
      )}
      {live(data.owners).length > 1 && <SelectField label="Owner" value={ownerId} onChange={setOwnerId} options={live(data.owners).map(o => ({ value: o.id, label: o.name }))} />}
      <details className="text-sm">
        <summary className="text-primary-600 cursor-pointer">More details</summary>
        <div className="space-y-4 mt-3">
          <TextField label="Account number" value={folio} onChange={setFolio} />
          <TextField label="Nominee" value={nominee} onChange={setNominee} hint="Both appear in your family emergency file." />
        </div>
      </details>
    </Sheet>
  );
};

export interface MoneyMove { kind: Txn['kind']; txn?: Txn }

const MOVE_TITLE: Record<Txn['kind'], string> = { BUY: 'Add money', SELL: 'Take money out', DIVIDEND: 'Interest paid to you' };

/** Money going into or out of a deposit. `move` is null while closed. */
export const DepositMoneySheet: React.FC<{ holding: Holding; move: MoneyMove | null; onClose: () => void }> = ({ holding, move, onClose }) => {
  const data = useData();
  const store = useStore();
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today());
  const [closes, setCloses] = useState(false);
  const txn = move?.txn;
  const worth = (on: string) => computePosition(holding, data.txns.filter(t => t.id !== txn?.id), on || today()).value;

  useEffect(() => {
    if (!move) return;
    const all = !!txn?.closes || (!txn && move.kind === 'SELL' && isBankDeposit(holding.deposit!.kind));
    setDate(txn?.date ?? today());
    setCloses(all);
    setAmount(txn?.amount ?? (all ? dec(worth(today()), 0) : ''));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [move]);

  if (!move) return null;
  const tooMuch = move.kind === 'SELL' && !closes && D(amount).gt(worth(date).plus(1));
  const valid = D(amount).gt(0) && !!date && date <= today() && !tooMuch;
  const submit = () => {
    const next = { ...depositTxn(holding.id, move.kind, amount, date), closes: (move.kind === 'SELL' && closes) || undefined };
    const { units, price, closes: ends } = next;
    store.update(d => ({ ...d, txns: txn ? d.txns.map(t => (t.id === txn.id ? touch(t, { date, units, price, amount: next.amount, closes: ends }) : t)) : [...d.txns, next] }), MOVE_TITLE[move.kind]);
    toast.success(ends ? `${holding.name} closed` : 'Saved', { label: 'Undo', onClick: () => store.undo() });
    onClose();
  };

  return (
    <Sheet
      open onClose={onClose} title={MOVE_TITLE[move.kind]}
      footer={<div className="flex gap-2">
        {txn && <Button variant="ghost" className="text-error-600" iconLeft={<Trash2 size={18} />} onClick={() => { removeWithUndo(store, 'txns', txn.id, 'Transaction deleted'); onClose(); }}>Delete</Button>}
        <Button size="lg" className="flex-1" disabled={!valid} onClick={submit}>Save</Button>
      </div>}
    >
      <AmountField label={closes ? 'Amount you got' : 'Amount'} value={amount} onChange={setAmount} autoFocus />
      {tooMuch && <p className="text-xs text-error-600">That is more than it holds.</p>}
      <DateField label="Date" value={date} onChange={setDate} max={today()} />
      {move.kind === 'SELL' && <div className="-mx-4"><Toggle checked={closes} onChange={v => { setCloses(v); if (v && !amount) setAmount(dec(worth(date), 0)); }} label="This closes the deposit" description="It moves to “Sold or closed”." /></div>}
    </Sheet>
  );
};

/** The real balance, after a passbook entry, a renewal or a new rate. */
export const DepositUpdateSheet: React.FC<{ open: boolean; onClose: () => void; holding: Holding }> = ({ open, onClose, holding }) => {
  const data = useData();
  const store = useStore();
  const d = holding.deposit!;
  const bank = isBankDeposit(d.kind);
  const [balance, setBalance] = useState('');
  const [date, setDate] = useState(today());
  const [rate, setRate] = useState(d.rate);
  const [maturityDate, setMaturity] = useState(d.maturityDate ?? '');
  useEffect(() => {
    if (!open) return;
    setBalance(''); setDate(today()); setRate(d.rate); setMaturity(d.maturityDate ?? '');
  }, [open, d]);

  if (!open) return null;
  const then = computePosition(holding, data.txns, date || today());
  const started = computePosition(holding, data.txns).firstBuy ?? today();
  const valid = D(balance).gt(0) && okRate(rate) && !!date && date <= today() && date >= started && (!bank || !!maturityDate);
  const submit = () => {
    const matured = !!d.maturityDate && d.maturityDate <= date;
    const deposit: Deposit = {
      ...d, balance: dec(balance), balanceDate: date, balanceSetAt: nowStamp(), rate: dec(rate), maturityDate: maturityDate || undefined,
      // A renewed RD is one amount from then on.
      ...(d.kind === 'RD' && matured ? { monthly: undefined, monthlyFrom: undefined } : {}),
    };
    // Interest already paid out was at the old rate, so it is written down before the rate changes.
    const written = live(data.txns).filter(t => t.holdingId === holding.id && t.kind === 'DIVIDEND' && t.date <= date).reduce((s, t) => s.plus(t.amount), D(0));
    const paid = then.dividends.minus(written);
    store.update(x => ({
      ...x,
      holdings: x.holdings.map(h => (h.id === holding.id ? touch(h, { deposit }) : h)),
      txns: paid.gt(0.005) ? [...x.txns, depositTxn(holding.id, 'DIVIDEND', paid, date)] : x.txns,
    }), 'Balance updated');
    toast.success('Balance updated', { label: 'Undo', onClick: () => store.undo() });
    onClose();
  };

  return (
    <Sheet open onClose={onClose} title="Update balance" footer={<Button size="lg" fullWidth disabled={!valid} onClick={submit}>Save</Button>}>
      <div className="grid grid-cols-2 gap-3">
        <AmountField label="Balance" value={balance} onChange={setBalance} autoFocus />
        <DateField label="As of" value={date} onChange={setDate} min={started} max={today()} />
      </div>
      <p className="text-xs text-neutral-500 dark:text-neutral-400">Finora worked out <Money value={then.value} /> for that day.</p>
      <div className={bank ? 'grid grid-cols-2 gap-3' : undefined}>
        <AmountField label="Rate from then on (%)" value={rate} onChange={setRate} prefix="" />
        {bank && <DateField label="Matures on" value={maturityDate} onChange={setMaturity} />}
      </div>
    </Sheet>
  );
};
