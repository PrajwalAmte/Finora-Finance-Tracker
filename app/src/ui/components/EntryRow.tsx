import type React from 'react';
import { D } from '../../domain/money';
import type { Entry } from '../../domain/types';
import { cardName } from '../paidWith';
import { useData } from '../vault';
import { categoryVisual, rowIcon } from '../visuals';
import { Money, Row } from './kit';

export const EntryRow: React.FC<{ entry: Entry; subtitle?: string; onClick: () => void }> = ({ entry: e, subtitle, onClick }) => {
  const data = useData();
  const paidWith = cardName(data, e.cardId) ?? (e.kind === 'CARD_PAYMENT' ? undefined : e.paymentMethod);
  return (
    <Row
      onClick={onClick} {...rowIcon(categoryVisual(e.category, e.kind === 'INCOME'))} title={e.description}
      subtitle={subtitle ?? [e.category, paidWith].filter(Boolean).join(' · ')}
      trailing={e.kind === 'EXPENSE' ? <Money value={D(e.amount).neg()} /> : <Money value={e.amount} className={e.kind === 'INCOME' ? 'text-success-600' : 'text-neutral-500'} />}
    />
  );
};
