import { afterEach, describe, expect, it } from 'vitest';
import { cardStatus } from '../domain/cards';
import { catchUp } from '../domain/catchUp';
import { setClock, today } from '../domain/dates';
import { insights } from '../domain/insights';
import { netWorthChanges } from '../domain/changes';
import { netWorth, snapshotSeries } from '../domain/networth';
import { safeToSpend, upcoming } from '../domain/planner/calendar';
import { computePositions } from '../domain/portfolio';
import { live } from '../domain/records';
import { sampleVault } from './sample';

afterEach(() => setClock(() => new Date()));

describe('sampleVault', () => {
  // Month starts, month ends, a leap day and years ahead: the sample must never look stale or broken.
  for (const day of ['2026-12-26', '2027-01-01', '2027-03-31', '2027-04-01', '2028-02-29', '2031-08-09']) {
    it(`fills every screen on ${day}`, () => {
      setClock(() => new Date(`${day}T10:00:00`));
      const data = sampleVault();
      const positions = computePositions(data);

      expect(positions.every(p => p.units.gt(0) && !p.oversold)).toBe(true);
      expect(positions.some(p => p.realizedLots.length > 0)).toBe(true);
      expect(live(data.owners)).toHaveLength(2);
      expect(live(data.goals).length).toBeGreaterThan(0);
      expect(live(data.loans).filter(l => !l.closedAt)).toHaveLength(1);
      expect(live(data.entries).some(e => e.kind === 'INCOME')).toBe(true);
      expect(upcoming(data, 30).length).toBeGreaterThan(0);
      expect(safeToSpend(data).safe.gt(0)).toBe(true);
      const owed = cardStatus(data.cards[0], data.entries);
      expect(owed.owed.gt(0) && owed.next.gte(0) && !owed.overdue).toBe(true);
      expect([...data.txns, ...data.entries].every(r => r.date <= today())).toBe(true);

      // Tips are believable: only the one-off purchase may look like a spike, and there is always one tip to show.
      const tips = insights(data, positions);
      expect(tips.filter(i => i.key.startsWith('spend-') && !i.key.startsWith('spend-Shopping'))).toEqual([]);
      expect(tips.some(i => i.key.startsWith('loan-costly-'))).toBe(true);

      // The chart ends at today's net worth without a jump.
      const series = snapshotSeries(data);
      const [before, last] = series.slice(-2);
      expect(last.date).toBe(today());
      expect(last.value).toBeCloseTo(netWorth(data).netWorth.toNumber(), 1);
      expect(Math.abs(last.value / before.value - 1)).toBeLessThan(0.01);
      for (const o of data.owners) {
        const own = snapshotSeries(data, 180, o.id);
        expect(own).toHaveLength(series.length);
        expect(own[own.length - 1].value).toBeCloseTo(netWorth(data, o.id).netWorth.toNumber(), 1);
        expect(Math.abs(own[own.length - 1].value / own[own.length - 2].value - 1)).toBeLessThan(0.01);
      }

      // Last month is believable too: something was put in, and prices moved a few percent at most.
      const { lastMonth } = netWorthChanges(data, positions);
      expect(lastMonth!.putIn.toNumber()).toBeGreaterThan(12000);
      expect(lastMonth!.deposits.gt(0) && lastMonth!.loans.gt(0)).toBe(true);
      expect(Math.abs(lastMonth!.investments.minus(lastMonth!.putIn).toNumber())).toBeLessThan(40000);
    });
  }

  it('is already caught up, so opening it applies nothing', () => {
    const { report } = catchUp(sampleVault());
    expect(report).toMatchObject({ emisApplied: 0, sipInstallments: 0 });
  });
});
