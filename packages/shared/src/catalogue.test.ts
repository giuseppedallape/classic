import { describe, expect, it } from 'vitest';
import { catalogueSortKey } from './catalogue.ts';

describe('catalogueSortKey', () => {
  it.each([
    ['1007', '001007'],
    ['27 No. 2', '000027 no 000002'],
    ['XVI:52', 'xvi 000052'],
    ['8 Nr. 1', '000008 nr 000001'],
    ['007', '000007'],
    ['  Anh. 3a ', 'anh 000003a'],
    ['Č 5', 'c 000005'],
  ])('%s → %s', (input, expected) => {
    expect(catalogueSortKey(input)).toBe(expected);
  });

  it('ordina in modo naturale', () => {
    const numbers = ['100', '27 No. 2', '9', '27 No. 1', '27', 'XVI:52', 'XVI:9'];
    const sorted = [...numbers].sort((a, b) =>
      catalogueSortKey(a).localeCompare(catalogueSortKey(b)),
    );
    expect(sorted).toEqual(['9', '27', '27 No. 1', '27 No. 2', '100', 'XVI:9', 'XVI:52']);
  });
});
