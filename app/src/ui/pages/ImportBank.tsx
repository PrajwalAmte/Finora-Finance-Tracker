import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileUp } from 'lucide-react';
import { Button } from '../components/Button';
import { ReadHere } from '../components/Privacy';
import { List, Money, Panel, Screen, SelectField } from '../components/kit';
import { pickFile } from '../../platform/device';
import { parseBankStatement } from '../../importers';
import { applyBankRows, prepareBankRows, type BankRow } from '../../importers/apply';
import { live } from '../../domain/records';
import { CARD_PAYMENT, CREDIT_CARD } from '../../domain/cards';
import { isCardStatement } from '../../capture/categorize';
import { choiceFor, paidWithOptions, readPaidWith } from '../paidWith';
import { useData, useStore } from '../vault';
import { toast } from '../toast';
import { cx, day } from '../format';
import { SELF_OWNER_ID } from '../../vault/schema';

export default function ImportBankPage() {
  const data = useData();
  const store = useStore();
  const navigate = useNavigate();
  const [rows, setRows] = useState<BankRow[] | null>(null);
  const [include, setInclude] = useState<Set<number>>(new Set());
  const [bank, setBank] = useState<string | undefined>();
  const [method, setMethod] = useState('Net Banking');
  const [ownerId, setOwnerId] = useState(SELF_OWNER_ID);
  const [busy, setBusy] = useState(false);
  const [showIncome, setShowIncome] = useState(true);

  const choose = async () => {
    const f = await pickFile(['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel', 'text/csv', 'text/comma-separated-values', 'application/pdf']);
    if (!f) return;
    setBusy(true);
    try {
      const preview = parseBankStatement(f.bytes);
      const prepared = prepareBankRows(store.get(), preview.transactions);
      setRows(prepared);
      setBank(preview.bankName);
      setMethod(isCardStatement(preview.transactions) ? choiceFor(data, CREDIT_CARD) : 'Net Banking');
      setInclude(new Set(prepared.map((r, i) => (r.duplicate ? -1 : i)).filter(i => i >= 0)));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const paid = readPaidWith(data, method);
  const cards = live(data.cards);
  /** A category, or the id of the card that was paid. */
  const setChoice = (i: number, choice: string) => setRows(r => r && r.map((x, j) => {
    if (j !== i) return x;
    const cardId = cards.find(c => c.id === choice)?.id;
    return { ...x, category: cardId ? CARD_PAYMENT : choice, cardId, edited: true };
  }));

  const confirm = () => {
    if (!rows) return;
    const chosen = rows.filter((_, i) => include.has(i));
    const res = applyBankRows(store.get(), chosen, { ownerId, ...paid });
    store.update(() => res.data, 'Bank import');
    const done = [res.added && `${res.added} ${res.added === 1 ? 'entry' : 'entries'} imported`, res.corrected && `${res.corrected} corrected`];
    toast.success(done.filter(Boolean).join(', '), { label: 'Undo', onClick: () => store.undo() });
    void navigate('/spend', { replace: true });
  };

  const known = rows?.filter(r => r.duplicate).length ?? 0;
  const wrong = rows?.filter(r => r.misdated).length ?? 0;
  const payments = rows?.filter((r, i) => r.category === CARD_PAYMENT && include.has(i)).length ?? 0;
  const miscounted = rows?.filter(r => r.miscounted && r.category === CARD_PAYMENT).length ?? 0;
  const fixing = rows?.filter((r, i) => (r.misdated || (r.miscounted && r.category === CARD_PAYMENT)) && include.has(i)).length ?? 0;
  const paymentOptions = cards.length > 0 && !paid.cardId
    ? [...cards.map(c => ({ value: c.id, label: `${CARD_PAYMENT}: ${c.name}` })), { value: CARD_PAYMENT, label: `${CARD_PAYMENT}: another card` }]
    : [{ value: CARD_PAYMENT, label: CARD_PAYMENT }];
  const visible = rows?.map((r, i) => [r, i] as const).filter(([r]) => showIncome || r.kind === 'EXPENSE') ?? [];

  return (
    <Screen title="Import bank statement" back>
      {!rows ? (
        <>
          <Panel className="p-4 text-sm text-neutral-600 dark:text-neutral-400">
            Download your statement as <b>Excel or CSV</b> from net banking. HDFC, ICICI, SBI, Axis, Kotak and most other banks work.
          </Panel>
          <Button size="lg" fullWidth iconLeft={<FileUp size={18} />} isLoading={busy} onClick={choose}>Choose statement</Button>
          <ReadHere />
        </>
      ) : (
        <>
          <Panel className="p-4 text-sm">
            <div className="font-semibold">{bank ? `${bank} statement` : 'Bank statement'}: {rows.length} transactions</div>
            {known > 0 && <div className="text-neutral-500">{known} {known === 1 ? 'looks like an entry you already have, so it is' : 'look like entries you already have, so they are'} unticked.</div>}
            {wrong > 0 && <div className="mt-1 text-warning-700 dark:text-warning-300">An earlier import saved {wrong} of these with a wrong date. Importing again corrects {wrong === 1 ? 'it' : 'them'}.</div>}
            {payments > 0 && <div className="mt-1 text-neutral-500">{payments === 1 ? 'A credit card bill payment is' : `${payments} credit card bill payments are`} not counted as spending. What you bought with the card is.</div>}
            {miscounted > 0 && <div className="mt-1 text-warning-700 dark:text-warning-300">{miscounted === 1 ? 'One of them was' : `${miscounted} of them were`} counted as spending or income before. Importing corrects {miscounted === 1 ? 'it' : 'them'}.</div>}
          </Panel>
          <div className="grid grid-cols-2 gap-3">
            <SelectField label="Paid with" value={method} onChange={setMethod} options={paidWithOptions(data, method)} />
            {live(data.owners).length > 1 ? (
              <SelectField label="Account of" value={ownerId} onChange={setOwnerId} options={live(data.owners).map(o => ({ value: o.id, label: o.name }))} />
            ) : (
              <SelectField label="Show" value={showIncome ? 'all' : 'exp'} onChange={v => setShowIncome(v === 'all')} options={[{ value: 'all', label: 'Everything' }, { value: 'exp', label: 'Only debits' }]} />
            )}
          </div>
          <List>
            {visible.map(([r, i]) => (
              <div key={i} className={cx('flex items-center gap-3 px-4 py-3', !include.has(i) && 'opacity-50')}>
                <input type="checkbox" className="h-5 w-5 accent-primary-600" checked={include.has(i)} onChange={() => setInclude(s => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; })} />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium truncate">{r.narration || '—'}</div>
                  <div className="text-xs text-neutral-500 flex items-center gap-2">
                    <span className="whitespace-nowrap">{day(r.date, 'dd MMM')}</span>
                    <select aria-label={`Category of ${r.narration}`} value={(!paid.cardId && r.cardId) || r.category} onChange={e => setChoice(i, e.target.value)} className="min-w-0 bg-transparent text-primary-600 text-xs dark:[color-scheme:dark]">
                      {(r.kind === 'INCOME' ? data.settings.incomeCategories : data.settings.categories).concat(r.category).filter((c, j, a) => c !== CARD_PAYMENT && a.indexOf(c) === j).map(c => <option key={c}>{c}</option>)}
                      {paymentOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                    {r.duplicate && <span className="whitespace-nowrap text-warning-600">duplicate?</span>}
                    {r.misdated && <span className="whitespace-nowrap text-warning-600">was {day(r.misdated.date, 'dd MMM')}</span>}
                  </div>
                </div>
                <Money value={r.amount} className={cx('text-sm font-medium', r.category === CARD_PAYMENT ? 'text-neutral-500' : r.kind === 'INCOME' && 'text-success-600')} />
              </div>
            ))}
          </List>
          <Button size="lg" fullWidth disabled={include.size === 0} onClick={confirm}>{fixing === 0 ? `Import ${include.size}` : fixing === include.size ? `Correct ${fixing}` : `Import ${include.size - fixing}, correct ${fixing}`}</Button>
        </>
      )}
    </Screen>
  );
}
