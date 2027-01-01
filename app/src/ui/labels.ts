import type { CalendarKind } from '../domain/planner/calendar';
import type { AssetType, DepositKind, Holding, Owner } from '../domain/types';

/** The same share can be with two brokers, so a list where that matters names the broker too. */
export const nameWithBroker = (h: Holding) => [h.name, h.broker].filter(Boolean).join(' · ');

export const TYPE_LABEL: Record<AssetType, string> = {
  MUTUAL_FUND: 'Mutual funds', STOCK: 'Stocks', ETF: 'ETFs', BOND: 'Bonds', GOLD: 'Gold', FD: 'Deposits', OTHER: 'Other',
};

export const DEPOSIT_LABEL: Record<DepositKind, string> = { FD: 'Fixed deposit', RD: 'Recurring deposit', EPF: 'EPF', PPF: 'PPF' };

export const CALENDAR_LABEL: Record<CalendarKind, string> = { EMI: 'EMI', SIP: 'SIP', DEPOSIT: 'Deposit', BILL: 'Bill', CARD: 'Card bill', INCOME: 'Income' };

export const RELATION_LABEL: Record<Owner['relation'], string> = { SELF: 'Me', SPOUSE: 'Spouse', PARENT: 'Parent', CHILD: 'Child', OTHER: 'Other' };

/** Rough passphrase strength: length and character variety. Shown, not enforced beyond 8 characters. */
export function strength(p: string): { score: 0 | 1 | 2 | 3; label: string } {
  let s = 0;
  if (p.length >= 10) s++;
  if (p.length >= 14) s++;
  if (/[a-z]/.test(p) && /[A-Z0-9]/.test(p) && /[^a-zA-Z0-9]/.test(p)) s++;
  if (/\s/.test(p) && p.split(/\s+/).length >= 4) s = 3;
  const score = Math.min(3, s) as 0 | 1 | 2 | 3;
  return { score, label: ['Too easy to guess', 'Okay', 'Good', 'Strong'][score] };
}
