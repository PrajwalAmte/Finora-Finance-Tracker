import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { canHide, mixIn, yahooSymbol } from './shareGroups';

const lines = readFileSync(join(__dirname, 'shareGroups.ts'), 'utf8').match(/GROUPS = `\n([\s\S]*?)\n`/)![1].split('\n').map(l => l.split(' '));

/** These back "yours are mixed with others" on the "Where your data is" screen. */
describe('share groups', () => {
  it('has at least ten shares in every group and no share twice', () => {
    expect(Math.min(...lines.map(l => l.length))).toBeGreaterThanOrEqual(10);
    expect(new Set(lines.flat()).size).toBe(lines.flat().length);
    expect(lines.flat().filter(s => !/^[A-Z0-9&-]+$/.test(s))).toEqual([]);
  });

  it('sends the same names whichever share of a group is owned', () => {
    for (const group of lines) {
      const asked = group.map(s => JSON.stringify(mixIn([`${s}.NS`])));
      expect(new Set(asked).size, group[0]).toBe(1);
      expect(mixIn([`${group[0]}.NS`]).symbols).toHaveLength(group.length);
    }
  });

  it('keeps the exchange, joins groups and names shares it cannot hide', () => {
    const bse = mixIn(['INFY.BO']);
    expect(bse.symbols).toContain('INFY.BO');
    expect(bse.symbols.every(s => s.endsWith('.BO'))).toBe(true);
    expect(bse.exposed).toEqual([]);
    expect(mixIn(['INFY.NS', '500325.BO', '^NSEI'])).toMatchObject({ exposed: ['500325.BO', '^NSEI'] });
    expect(mixIn(['INFY.NS', '500325.BO']).symbols).toContain('500325.BO');
  });

  it('knows which shares it can hide', () => {
    expect(['infy', 'RELIANCE.BO', 'M&M', '20MICRONS', 'GILT5YBEES'].map(canHide)).toEqual([true, true, true, true, true]);
    expect(['500325.BO', 'SGBAUG28V', 'INF', ''].map(canHide)).toEqual([false, false, false, false]);
  });

  it('assumes NSE when no exchange is given', () => {
    expect(['infy ', 'M&M', '500325.BO', '^NSEI'].map(yahooSymbol)).toEqual(['INFY.NS', 'M&M.NS', '500325.BO', '^NSEI']);
  });
});
