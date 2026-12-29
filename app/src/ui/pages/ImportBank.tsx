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
      setInclude(new Set(prepared.map((r, i) => (r.duplicate ? -1 : i)).filter(i => i >= 0)));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const setCategory = (i: number, category: string) => setRows(r => r && r.map((x, j) => (j === i ? { ...x, category, edited: true } : x)));

  const confirm = () => {
    if (!rows) return;
    const chosen = rows.filter((_, i) => include.has(i));
    const res = applyBankRows(store.get(), chosen, { ownerId, paymentMethod: method });
    store.update(() => res.data, 'Bank import');
    const done = [res.added && `${res.added} ${res.added === 1 ? 'entry' : 'entries'} imported`, res.corrected && `${res.corrected} ${res.corrected === 1 ? 'date' : 'dates'} corrected`];
    toast.success(done.filter(Boolean).join(', '), { label: 'Undo', onClick: () => store.undo() });
    void navigate('/spend', { replace: true });
  };

  const known = rows?.filter(r => r.duplicate).length ?? 0;
  const wrong = rows?.filter(r => r.misdated).length ?? 0;
  const fixing = rows?.filter((r, i) => r.misdated && include.has(i)).length ?? 0;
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
          </Panel>
          <div className="grid grid-cols-2 gap-3">
            <SelectField label="Paid with" value={method} onChange={setMethod} options={data.settings.paymentMethods.map(m => ({ value: m, label: m }))} />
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
                    <select value={r.category} onChange={e => setCategory(i, e.target.value)} className="min-w-0 bg-transparent text-primary-600 text-xs dark:[color-scheme:dark]">
                      {(r.kind === 'INCOME' ? data.settings.incomeCategories : data.settings.categories).concat(r.category).filter((c, j, a) => a.indexOf(c) === j).map(c => <option key={c}>{c}</option>)}
                    </select>
                    {r.duplicate && <span className="whitespace-nowrap text-warning-600">duplicate?</span>}
                    {r.misdated && <span className="whitespace-nowrap text-warning-600">was {day(r.misdated.date, 'dd MMM')}</span>}
                  </div>
                </div>
                <Money value={r.amount} className={cx('text-sm font-medium', r.kind === 'INCOME' && 'text-success-600')} />
              </div>
            ))}
          </List>
          <Button size="lg" fullWidth disabled={include.size === 0} onClick={confirm}>{fixing === 0 ? `Import ${include.size}` : fixing === include.size ? `Correct ${fixing}` : `Import ${include.size - fixing}, correct ${fixing}`}</Button>
        </>
      )}
    </Screen>
  );
}
