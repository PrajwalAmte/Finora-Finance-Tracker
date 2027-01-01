import { addDays, monthlyOccurrences, stampDate, today, type ISODate } from './dates';
import { create, live, upsertMany } from './records';
import { dec } from './money';
import { SELF_OWNER_ID } from '../vault/schema';
import { CREDIT_CARD } from './cards';
import { catchUpLoan } from './loans';
import { catchUpSip } from './sips';
import { monthlyPayments } from './deposits';
import { computePositions } from './portfolio';
import { snapshotFor } from './networth';
import type { Entry, Loan, LoanEvent, Sip, Txn, VaultData } from './types';

export interface CatchUpReport {
  emisApplied: number;
  loansClosed: string[];
  sipInstallments: number;
}

/**
 * Runs when the vault opens, because there is no server to run jobs. Applies everything that fell
 * due since the last run: EMIs, SIP installments, monthly deposits, salary and bills, and today's
 * net worth. Running it twice changes nothing.
 */
export function catchUp(data: VaultData, asOf: ISODate = today()): { data: VaultData; report: CatchUpReport; changed: boolean } {
  const report: CatchUpReport = { emisApplied: 0, loansClosed: [], sipInstallments: 0 };

  const loans: Loan[] = [];
  const loanEvents: LoanEvent[] = [];
  for (const loan of live(data.loans)) {
    const res = catchUpLoan(loan, asOf);
    if (res.events.length === 0) continue;
    loans.push(res.loan);
    loanEvents.push(...res.events);
    report.emisApplied += res.events.length;
    if (res.loan.closedAt && !loan.closedAt) report.loansClosed.push(loan.name);
  }

  const holdings = new Map(live(data.holdings).map(h => [h.id, h]));
  const sips: Sip[] = [];
  const txns: Txn[] = [];
  for (const sip of live(data.sips)) {
    const res = catchUpSip(sip, sip.holdingId ? holdings.get(sip.holdingId) : undefined, data.txns, asOf);
    if (res.sip !== sip) sips.push(res.sip);
    txns.push(...res.txns);
    report.sipInstallments += res.txns.length;
  }
  for (const h of holdings.values()) txns.push(...monthlyPayments(h, data.txns, asOf));

  let next: VaultData = data;
  if (loans.length || loanEvents.length || sips.length || txns.length) {
    next = {
      ...data,
      loans: upsertMany(data.loans, loans),
      loanEvents: upsertMany(data.loanEvents, loanEvents),
      sips: upsertMany(data.sips, sips),
      txns: upsertMany(data.txns, txns),
    };
  }

  // Salary and bills that came due since the rule was created become real entries, so Spend and
  // Home show them. Ids are deterministic, and a deleted entry is never brought back.
  const known = new Set(next.entries.map(e => e.id));
  const entries: Entry[] = [];
  const cards = new Set(live(next.cards).map(c => c.id));
  for (const r of live(next.recurring)) {
    if (!r.active) continue;
    const cardId = r.cardId && cards.has(r.cardId) ? r.cardId : undefined;
    const from = stampDate(r.createdAt);
    const month = (d: ISODate) => d.slice(0, 7);
    for (const date of monthlyOccurrences(r.dayOfMonth, addDays(from, -1), asOf)) {
      const id = `rec-${r.id}-${date}`;
      if (known.has(id)) continue;
      const kind = r.kind;
      // The user already logged this one by hand this month.
      const logged = live(next.entries).some(e => e.kind === kind && e.category === r.category && month(e.date) === month(date) && !e.recurringId);
      if (logged) continue;
      entries.push({
        ...create<Entry>({ ownerId: SELF_OWNER_ID, kind, date, amount: dec(r.amount), description: r.name, category: r.category, paymentMethod: cardId ? CREDIT_CARD : next.settings.paymentMethods[0] ?? 'Bank', cardId, source: 'RECURRING', recurringId: r.id }),
        id,
      });
    }
  }
  if (entries.length) next = { ...next, entries: upsertMany(next.entries, entries) };

  const hasSnapshot = data.snapshots.some(s => s.date === asOf && !s.deletedAt);
  const hasData = live(next.holdings).length > 0 || live(next.loans).length > 0;
  if (hasData && (!hasSnapshot || next !== data)) {
    next = { ...next, snapshots: upsertMany(next.snapshots, [snapshotFor(next, asOf, computePositions(next, asOf))]) };
  }

  const changed = next !== data || data.meta.lastCatchUpDate !== asOf;
  if (changed) next = { ...next, meta: { ...next.meta, lastCatchUpDate: asOf } };
  return { data: next, report, changed };
}
