import type React from 'react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CreditCard, Landmark, LayoutGrid, LineChart, Repeat, Target, Wallet } from 'lucide-react';
import { List, Money, Row, Screen, Section } from '../components/kit';
import { FeatureRow } from '../components/FeatureList';
import { featureRoute, searchFeatures } from '../features';
import { EntrySheet } from '../components/EntrySheet';
import { useData } from '../vault';
import { cardStatus } from '../../domain/cards';
import { live } from '../../domain/records';
import type { DecInput } from '../../domain/money';
import type { Entry } from '../../domain/types';
import { day } from '../format';
import { DEPOSIT_LABEL } from '../labels';

export default function SearchPage() {
  const data = useData();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [entry, setEntry] = useState<Entry | null>(null);

  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (s.length < 2) return [];
    const hit = (...fields: (string | undefined)[]) => fields.some(f => f?.toLowerCase().includes(s));
    const out: { key: string; icon: React.ReactNode; title: string; subtitle: string; amount?: DecInput; go: () => void }[] = [];
    for (const h of live(data.holdings)) if (hit(h.name, h.symbol, h.isin, h.folio, h.deposit && DEPOSIT_LABEL[h.deposit.kind], h.deposit?.kind)) out.push({ key: h.id, icon: <LineChart size={18} />, title: h.name, subtitle: [h.deposit ? DEPOSIT_LABEL[h.deposit.kind] : 'Investment', h.broker].filter(Boolean).join(' · '), go: () => { void navigate(`/invest/${h.id}`); } });
    for (const l of live(data.loans)) if (hit(l.name, l.lender, l.accountRef)) out.push({ key: l.id, icon: <Landmark size={18} />, title: l.name, subtitle: 'Loan', amount: l.balance, go: () => { void navigate(`/loans/${l.id}`); } });
    for (const c of live(data.cards)) if (hit(c.name)) out.push({ key: c.id, icon: <CreditCard size={18} />, title: c.name, subtitle: 'Credit card', amount: cardStatus(c, data.entries).owed, go: () => { void navigate(`/spend/cards/${c.id}`); } });
    for (const sp of live(data.sips)) if (hit(sp.name)) out.push({ key: sp.id, icon: <Repeat size={18} />, title: sp.name, subtitle: 'SIP', amount: sp.amount, go: () => { void navigate('/invest'); } });
    for (const g of live(data.goals)) if (hit(g.name)) out.push({ key: g.id, icon: <Target size={18} />, title: g.name, subtitle: 'Goal', go: () => { void navigate('/plan'); } });
    const entries = live(data.entries).filter(e => hit(e.description, e.category) || e.amount === s).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 50);
    for (const e of entries) out.push({ key: e.id, icon: <Wallet size={18} />, title: e.description, subtitle: `${day(e.date)} · ${e.category}`, amount: e.amount, go: () => setEntry(e) });
    return out;
  }, [q, data, navigate]);

  const found = useMemo(() => (q.trim().length < 2 ? [] : searchFeatures(q).slice(0, 5)), [q]);

  return (
    <Screen title="Search" back>
      <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Funds, loans, expenses, or a feature" className="w-full h-12 px-4 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-[16px]" />
      {results.length > 0 && (
        <List>
          {results.map(r => <Row key={r.key} icon={r.icon} title={r.title} subtitle={r.subtitle} trailing={r.amount ? <Money value={r.amount} /> : undefined} onClick={r.go} />)}
        </List>
      )}
      {found.length > 0 && (
        <Section title="Things you can do">
          <List>{found.map(f => <FeatureRow key={f.id} feature={f} onOpen={() => navigate(featureRoute(f, data))} />)}</List>
        </Section>
      )}
      {q.trim().length < 2 && (
        <List><Row icon={<LayoutGrid size={18} />} title="Everything Finora can do" onClick={() => navigate('/features')} chevron /></List>
      )}
      {q.trim().length >= 2 && results.length === 0 && found.length === 0 && <p className="text-sm text-neutral-500 text-center py-8">Nothing found</p>}
      <EntrySheet open={!!entry} onClose={() => setEntry(null)} entry={entry ?? undefined} />
    </Screen>
  );
}
