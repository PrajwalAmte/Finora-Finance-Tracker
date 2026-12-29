import type React from 'react';
import { useCallback, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, CheckSquare, FileUp, Lock, Square } from 'lucide-react';
import { Button } from '../components/Button';
import { ReadHere } from '../components/Privacy';
import { List, Money, Panel, Row, Screen, Section, SelectField, TextField } from '../components/kit';
import { pickFile } from '../../platform/device';
import { parseInvestmentStatement, ImportError, type StatementPreview } from '../../importers';
import { applyStatement, missingFromFile, nameBroker, typedInStatement, withoutBroker } from '../../importers/apply';
import type { NavLookup } from '../../market/amfi';
import { navIndex } from '../../market/prices';
import { today } from '../../domain/dates';
import { D } from '../../domain/money';
import { live } from '../../domain/records';
import type { VaultData } from '../../domain/types';
import { useData, useStore } from '../vault';
import { toast } from '../toast';
import { day, qty } from '../format';
import { nameWithBroker, TYPE_LABEL } from '../labels';
import { SELF_OWNER_ID } from '../../vault/schema';

const TYPES = ['application/pdf', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel', 'text/csv', 'text/comma-separated-values'];

const BROKERS = ['Zerodha', 'Groww', 'Upstox', 'Angel One', 'ICICI Direct', 'HDFC Securities', 'Kotak Securities', 'SBI Securities', '5paisa', 'Dhan', 'INDmoney', 'Paytm Money', 'Kuvera'];
const OTHER = 'other';

/** Names the broker a file came from. One that is not listed can be typed in. */
const BrokerField: React.FC<{ label: string; hint: string; value: string; onChange: (broker: string) => void }> = ({ label, hint, value, onChange }) => {
  const data = useData();
  const [typing, setTyping] = useState(false);
  const names = [...new Set([...live(data.holdings).flatMap(h => h.broker ?? []), ...BROKERS])];
  return (
    <>
      <SelectField
        label={label} hint={hint} value={typing ? OTHER : value}
        onChange={v => { setTyping(v === OTHER); onChange(v === OTHER ? '' : v); }}
        options={[{ value: '', label: 'Choose' }, ...names.map(n => ({ value: n, label: n })), { value: OTHER, label: 'Another one' }]}
      />
      {typing && <TextField label="Its name" value={value} onChange={v => onChange(names.find(n => n.toLowerCase() === v.trim().toLowerCase()) ?? v)} autoFocus />}
    </>
  );
};

export default function ImportStatementPage() {
  const data = useData();
  const store = useStore();
  const navigate = useNavigate();
  const [file, setFile] = useState<{ name: string; bytes: Uint8Array<ArrayBuffer> } | null>(null);
  const [needsPassword, setNeedsPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<StatementPreview | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [ownerId, setOwnerId] = useState(SELF_OWNER_ID);
  const [sold, setSold] = useState<Set<string>>(new Set());
  const [nav, setNav] = useState<NavLookup>();
  const [keepTyped, setKeepTyped] = useState<Set<string>>(new Set());
  const chosen = useMemo(() => (preview ? preview.holdings.filter((_, i) => selected.has(i)) : []), [preview, selected]);
  const typed = useMemo(() => (preview ? typedInStatement(data, preview, chosen, ownerId) : []), [data, preview, chosen, ownerId]);
  const [brokerName, setBroker] = useState('');
  const [earlierName, setEarlier] = useState('');
  const fromBroker = preview?.source === 'BROKER_SHEET';
  const broker = brokerName.trim() || undefined;
  const earlier = earlierName.trim();
  const asksEarlier = fromBroker && withoutBroker(data, ownerId).length > 0;
  const answered = !fromBroker || (!!broker && (!asksEarlier || !!earlier));
  const named = useCallback((d: VaultData) => (fromBroker && earlier ? nameBroker(d, withoutBroker(d, ownerId), earlier) : d), [fromBroker, earlier, ownerId]);
  const missing = useMemo(() => (preview && answered ? missingFromFile(named(data), preview, { ownerId, broker }) : []), [data, named, preview, answered, ownerId, broker]);

  const parse = async (bytes: Uint8Array, pass?: string) => {
    setBusy(true);
    try {
      // Best effort: the AMFI list gives scheme codes (for daily NAVs, and to recognise a typed fund) and fund house names.
      const [p, list] = await Promise.all([parseInvestmentStatement(bytes, pass), navIndex().catch(() => undefined)]);
      setNav(list);
      setPreview({ ...p, holdings: p.holdings.map(h => ({ ...h, schemeCode: h.schemeCode ?? (h.isin && list?.byIsin.get(h.isin)?.code) })) });
      setKeepTyped(new Set());
      setSelected(new Set(p.holdings.map((_, i) => i)));
      setSold(new Set());
      setBroker('');
      setEarlier('');
      setNeedsPassword(false);
    } catch (e) {
      if (e instanceof ImportError && (e.code === 'PASSWORD_NEEDED' || e.code === 'PASSWORD_WRONG')) {
        setNeedsPassword(true);
        if (e.code === 'PASSWORD_WRONG') toast.error('That password did not open the file');
      } else {
        toast.error((e as Error).message);
      }
    } finally {
      setBusy(false);
    }
  };

  const choose = async () => {
    const f = await pickFile(TYPES);
    if (!f) return;
    setFile(f);
    setPreview(null);
    setPassword('');
    await parse(f.bytes);
  };

  const confirm = () => {
    if (!preview) return;
    if (!answered) return toast.error('First choose the broker, near the top');
    const res = applyStatement(named(store.get()), preview, chosen, { ownerId, broker, nav, sold, keepTyped });
    store.update(() => res.data, 'Statement import');
    const parts = [`${res.holdingsAdded} new`, `${res.holdingsUpdated} updated`, `${res.txnsAdded} transactions`];
    if (res.holdingsSold) parts.push(`${res.holdingsSold} sold`);
    if (res.typedReplaced) parts.push(`${res.typedReplaced} typed replaced`);
    if (res.estimatesReplaced) parts.push(`${res.estimatesReplaced} estimates corrected`);
    if (res.sipsCreated) parts.push(`${res.sipsCreated} SIPs found`);
    toast.success(`Imported: ${parts.join(', ')}`, { label: 'Undo', onClick: () => store.undo() });
    void navigate('/invest', { replace: true });
  };

  const toggled = <T,>(set: Set<T>, item: T) => { const n = new Set(set); if (!n.delete(item)) n.add(item); return n; };

  return (
    <Screen title="Import investments" back>
      {!preview && (
        <>
          <Panel className="p-4 text-sm space-y-3">
            <p className="font-semibold">Files you can import</p>
            <ul className="space-y-3 text-neutral-600 dark:text-neutral-400">
              <li><b>Mutual funds: CAMS or KFintech statement (PDF).</b> Ask for the “detailed” one at camsonline.com or kfintech.com. It has every transaction, so returns and tax are exact. The password is the one you set there.</li>
              <li><b>Stocks, ETFs and bonds: CDSL or NSDL statement (PDF).</b> The email it came in explains the password, usually your PAN.</li>
              <li><b>Broker holdings file (Excel or CSV).</b> From Zerodha, Groww, Upstox, ICICI Direct, HDFC Sec, Angel One, 5paisa, Kotak and others.</li>
            </ul>
          </Panel>
          <Button size="lg" fullWidth iconLeft={<FileUp size={18} />} isLoading={busy && !needsPassword} onClick={choose}>{file ? 'Choose a different file' : 'Choose file'}</Button>
          <ReadHere />
          {needsPassword && file && (
            <Panel className="p-4 space-y-3">
              <div className="flex gap-2 items-center text-sm font-semibold"><Lock size={16} /> {file.name} is password protected</div>
              <form onSubmit={e => { e.preventDefault(); void parse(file.bytes, password); }} className="space-y-3">
                <TextField label="PDF password" type="password" value={password} onChange={setPassword} autoFocus autoComplete="off" hint="Used only to open this file. It is not saved." />
                <Button type="submit" fullWidth isLoading={busy} disabled={!password}>Open</Button>
              </form>
            </Panel>
          )}
        </>
      )}

      {preview && (
        <>
          <Panel className="p-4 text-sm">
            <div className="font-semibold">{preview.source === 'CAS_MF' ? 'Mutual fund statement' : preview.source === 'CAS_DEMAT' ? 'Depository statement' : 'Broker holdings'}</div>
            <div className="text-neutral-500">{preview.holdings.length} holdings found{preview.statementDate ? ` · as of ${day(preview.statementDate)}` : ''}</div>
          </Panel>
          {live(data.owners).length > 1 && (
            <SelectField label="Whose statement is this?" value={ownerId} onChange={v => { setOwnerId(v); setBroker(''); setEarlier(''); setSold(new Set()); setKeepTyped(new Set()); }} options={live(data.owners).map(o => ({ value: o.id, label: o.name }))} hint="Each person’s investments stay separate. Family shows everyone’s together." />
          )}
          {fromBroker && <BrokerField key={`file-${ownerId}`} label="Which broker is this file from?" hint="A share you hold with two brokers is added up." value={brokerName} onChange={v => { setBroker(v); setSold(new Set()); }} />}
          {asksEarlier && <BrokerField key={`earlier-${ownerId}`} label="And the file you imported before?" hint="Finora did not ask then. You only answer this once." value={earlierName} onChange={v => { setEarlier(v); setSold(new Set()); }} />}
          {preview.warnings.length > 0 && (
            <Panel className="p-4 text-xs text-warning-800 dark:text-warning-300 bg-warning-50 dark:bg-warning-950 border-warning-200 dark:border-warning-900 space-y-1">
              {preview.warnings.slice(0, 8).map((w, i) => <div key={i} className="flex gap-2"><AlertTriangle size={14} className="shrink-0 mt-0.5" />{w}</div>)}
            </Panel>
          )}
          <Section title="Choose what to import" action={<button className="text-sm text-primary-600" onClick={() => setSelected(selected.size === preview.holdings.length ? new Set() : new Set(preview.holdings.map((_, i) => i)))}>{selected.size === preview.holdings.length ? 'None' : 'All'}</button>}>
            <List>
              {preview.holdings.map((h, i) => (
                <Row
                  key={i} onClick={() => setSelected(s => toggled(s, i))}
                  icon={selected.has(i) ? <CheckSquare className="text-primary-600" size={20} /> : <Square size={20} />}
                  title={h.name}
                  subtitle={[TYPE_LABEL[h.type], h.folio && `Folio ${h.folio}`, `${qty(h.units)} units`, h.transactions.length ? `${h.transactions.length} transactions` : null].filter(Boolean).join(' · ')}
                  trailing={h.price ? <Money value={D(h.units).times(D(h.price))} short /> : undefined}
                />
              ))}
            </List>
          </Section>
          {typed.length > 0 && (
            <Section title="You typed these in">
              <p className="text-sm text-neutral-600 dark:text-neutral-400 px-1 mb-2">This statement has their real dates, units and prices, so those replace what you typed. Untick any you hold in a folio that is not in this statement.</p>
              <List>
                {typed.map(t => (
                  <Row
                    key={t.holding.id} onClick={() => setKeepTyped(s => toggled(s, t.holding.id))}
                    icon={keepTyped.has(t.holding.id) ? <Square size={20} /> : <CheckSquare className="text-primary-600" size={20} />}
                    title={t.holding.name}
                    subtitle={`${t.entries} ${t.entries === 1 ? 'entry' : 'entries'} · ${qty(t.units)} units · ${keepTyped.has(t.holding.id) ? 'keep' : 'replace'}`}
                  />
                ))}
              </List>
            </Section>
          )}
          {missing.length > 0 && (
            <Section title="Not in this file">
              <p className="text-sm text-neutral-600 dark:text-neutral-400 px-1 mb-2">Finora still has these, but this file does not. Tick the ones you sold. Leave any you hold with another broker.</p>
              <List>
                {missing.map(m => (
                  <Row
                    key={m.holding.id} onClick={() => setSold(s => toggled(s, m.holding.id))}
                    icon={sold.has(m.holding.id) ? <CheckSquare className="text-primary-600" size={20} /> : <Square size={20} />}
                    title={nameWithBroker(m.holding)}
                    subtitle={`${qty(m.units)}${m.units.lt(m.held) ? ` of your ${qty(m.held)}` : ''} units${sold.has(m.holding.id) ? ' · sold' : ''}`}
                    trailing={<Money value={m.units.times(m.price)} short />}
                  />
                ))}
              </List>
              {sold.size > 0 && <p className="text-xs text-neutral-500 mt-2 px-1">Recorded as sold on {day(preview.statementDate ?? today())} at the last known price. To correct the date or price, open it under Sold on the Invest page.</p>}
            </Section>
          )}
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => { setPreview(null); setFile(null); }}>Cancel</Button>
            <Button className="flex-1" size="lg" disabled={selected.size === 0} isLoading={busy} onClick={confirm}>Import {selected.size}</Button>
          </div>
          <p className="text-xs text-neutral-500 px-1">Importing the same statement again is safe: matching transactions are skipped.</p>
        </>
      )}
    </Screen>
  );
}
