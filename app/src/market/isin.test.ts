import { describe, expect, it } from 'vitest';
import { isinOf, symbolOf } from './isin';
import { canHide } from './shareGroups';

describe('share codes', () => {
  it('goes both ways, in any case, and says when a share is not on the list', () => {
    expect(symbolOf('ine009a01021')).toBe('INFY');
    expect(isinOf('m&m')).toBe('INE101A01026');
    expect(symbolOf('INE000000000')).toBeUndefined();
    expect(isinOf('NOTASHARE')).toBeUndefined();
  });

  it('names shares the way price lookups do', () => {
    for (const isin of ['INE009A01021', 'INE040A01034', 'INF204KB14I2']) expect(canHide(symbolOf(isin)!)).toBe(true);
  });
});
