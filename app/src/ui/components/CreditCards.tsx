import type React from 'react';
import { useNavigate } from 'react-router-dom';
import { CreditCard } from 'lucide-react';
import { cardStatus, recordsCardSpends } from '../../domain/cards';
import { today } from '../../domain/dates';
import { live } from '../../domain/records';
import type { Card } from '../../domain/types';
import { cx, day } from '../format';
import { useData } from '../vault';
import { List, Money, Row, Section } from './kit';

/** The cards on Spend, or an invitation to add one to someone who already spends with a card. */
export const CreditCards: React.FC<{ onAdd: () => void }> = ({ onAdd }) => {
  const data = useData();
  const navigate = useNavigate();
  const cards = live(data.cards);

  const row = (card: Card) => {
    const s = cardStatus(card, data.entries);
    return (
      <Row
        key={card.id} icon={<CreditCard size={19} />} title={card.name} onClick={() => navigate(`/spend/cards/${card.id}`)} chevron
        subtitle={s.bill.gt(0) ? <span className={cx(s.overdue && 'text-error-600 dark:text-error-400')}><Money value={s.bill} /> {s.overdue ? 'was due' : 'due'} {day(s.dueDate, 'dd MMM')}</span> : `Next bill ${day(s.nextBillDate, 'dd MMM')}`}
        trailing={<Money value={s.owed} />} trailingSub={<span className="text-neutral-500">owed</span>}
      />
    );
  };

  if (cards.length > 0) {
    return (
      <Section title="Credit cards" action={<button className="text-sm text-primary-600" onClick={onAdd}>Add card</button>}>
        <List>{cards.map(row)}</List>
      </Section>
    );
  }
  if (!recordsCardSpends(data, today())) return null;
  return <List><Row icon={<CreditCard size={19} />} title="Add your credit card" subtitle="See what you owe and when to pay it" onClick={onAdd} chevron /></List>;
};
