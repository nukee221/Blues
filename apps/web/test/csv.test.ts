import { describe, expect, it } from 'vitest';
import { toCsv } from '@/lib/csv';

describe('spreadsheet export', () => {
  it('quotes only what needs it, keeps numbers, blanks for null; formulas stay text', () => {
    const out = toCsv(['name', 'points', 'note'], [['Wayne O\'Bannon', 162.5, null], ['Smith, Tim', -2, 'said "hi"'], ['=HYPERLINK("x")', 0, '+1 eagle']]);
    expect(out.startsWith('﻿')).toBe(true);
    expect(out.slice(1).split('\r\n')).toEqual([
      'name,points,note',
      "Wayne O'Bannon,162.5,",
      '"Smith, Tim",-2,"said ""hi"""',
      `"'=HYPERLINK(""x"")",0,'+1 eagle`,
      '',
    ]);
  });
  it('a tab, return or spaces in front of a formula do not get past the guard', () => {
    const out = toCsv(['x'], [['\t=cmd'], [' =cmd'], ['  @x'], ['-2.5']]).slice(1).split('\r\n');
    expect(out.slice(1, 5)).toEqual(["'\t=cmd", "' =cmd", "'  @x", '-2.5']);
  });
});
