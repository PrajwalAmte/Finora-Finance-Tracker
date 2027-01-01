import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Pencil, Trash2 } from 'lucide-react';
import { Button } from '../components/Button';
import { HeroCard, IconButton, List, Money, PrivacyToggle, Screen, Section, Stat } from '../components/kit';
import { CardSheet } from '../components/CardSheet';
import { EntryRow } from '../components/EntryRow';
import { EntrySheet } from '../components/EntrySheet';
import { PayBillSheet } from '../components/PayBillSheet';
import { useData, useStore } from '../vault';
import { cardStatus } from '../../domain/cards';
import { live } from '../../domain/records';
import type { Entry } from '../../domain/types';
import { removeWithUndo } from '../actions';
import { cx, day } from '../format';

const FIRST = 20;

export default function CardPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const data = useData();
  const store = useStore();
  const card = live(data.cards).find(c => c.id === id);
  const [edit, setEdit] = useState(false);
  const [paying, setPaying] = useState(false);
  const [editing, setEditing] = useState<Entry | null>(null);
  const [showAll, setShowAll] = useState(false);
  const entries = useMemo(() => live(data.entries).filter(e => e.cardId === id).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)), [data.entries, id]);
  if (!card) return <Screen title="Not found" back><p className="text-neutral-500">This card was deleted.</p></Screen>;
  const s = cardStatus(card, data.entries);

  const del = () => {
    removeWithUndo(store, 'cards', card.id, `${card.name} deleted`);
    void navigate('/spend', { replace: true });
  };

  return (
    <Screen title={card.name} subtitle={`Bill on day ${card.billDay} · due on day ${card.dueDay}`} back actions={<>
      <PrivacyToggle />
      <IconButton label="Edit" onClick={() => setEdit(true)}><Pencil size={18} /></IconButton>
      <IconButton label="Delete" onClick={del}><Trash2 size={18} /></IconButton>
    </>}>
      <HeroCard>
        <div className={cx('text-[10.5px] font-semibold uppercase tracking-[0.2em]', s.overdue ? 'text-error-600 dark:text-error-400' : 'text-neutral-500 dark:text-neutral-400')}>
          {s.bill.isZero() ? 'Nothing to pay now' : `${s.overdue ? 'Was due' : 'To pay by'} ${day(s.dueDate, 'dd MMM')}`}
        </div>
        <div className="font-display text-[36px] leading-tight font-extrabold tracking-[-0.03em] mt-1"><Money value={s.bill} /></div>
        <div className="grid grid-cols-3 gap-3 mt-4">
          <Stat label="New spends" value={<Money value={s.next} />} />
          <Stat label="Next bill" value={day(s.nextBillDate, 'dd MMM')} />
          <Stat label="Owed in all" value={<Money value={s.owed} />} />
        </div>
        <Button className="mt-4" fullWidth onClick={() => setPaying(true)}>Pay bill</Button>
      </HeroCard>

      <Section title="On this card" action={entries.length > FIRST && <button className="text-sm text-primary-600" onClick={() => setShowAll(v => !v)}>{showAll ? 'Less' : `All ${entries.length}`}</button>}>
        {entries.length === 0
          ? <p className="px-1 text-sm text-neutral-500">Choose {card.name} under “Paid with” when you add an expense, and it shows here.</p>
          : <List>{(showAll ? entries : entries.slice(0, FIRST)).map(e => <EntryRow key={e.id} entry={e} subtitle={`${day(e.date, 'dd MMM')} · ${e.category}`} onClick={() => setEditing(e)} />)}</List>}
      </Section>

      <CardSheet open={edit} onClose={() => setEdit(false)} card={card} />
      <PayBillSheet open={paying} onClose={() => setPaying(false)} card={card} />
      <EntrySheet open={!!editing} onClose={() => setEditing(null)} entry={editing ?? undefined} />
    </Screen>
  );
}
