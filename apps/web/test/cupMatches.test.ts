import { describe, expect, it } from 'vitest';
import { cupMatchesText, parseCupMatches } from '@/lib/cupMatches';

describe('cup matches typed in', () => {
  it('reads tee time, segment, both sides, points (½ and AS), and a note; flags the rest', () => {
    const r = parseCupMatches([
      '9:20 | Best ball | Shannon Hagarty & Adam Kim | Stephen Bonuchi, Tim Smith | 1-0 | 3&1',
      'Group 2 | Alternate shot | A One / B Two | C Three and D Four | ½-½',
      '9:20 | Singles | Shannon Hagarty | Stephen Bonuchi | AS',
      '9:20 | Singles | Adam Kim | Tim Smith | 0.5-0.5',
      'not a match',
      '9:20 | Singles | X | Y | lots',
    ].join('\n'));
    expect(r.bad).toEqual(['not a match', '9:20 | Singles | X | Y | lots']);
    expect(r.rows).toEqual([
      { label: '9:20', segment: 'best_ball', a: ['Shannon Hagarty', 'Adam Kim'], b: ['Stephen Bonuchi', 'Tim Smith'], pointsA: 1, pointsB: 0, note: '3&1' },
      { label: 'Group 2', segment: 'alt_shot', a: ['A One', 'B Two'], b: ['C Three', 'D Four'], pointsA: 0.5, pointsB: 0.5, note: null },
      { label: '9:20', segment: 'singles', a: ['Shannon Hagarty'], b: ['Stephen Bonuchi'], pointsA: 0.5, pointsB: 0.5, note: null },
      { label: '9:20', segment: 'singles', a: ['Adam Kim'], b: ['Tim Smith'], pointsA: 0.5, pointsB: 0.5, note: null },
    ]);
    expect(parseCupMatches(cupMatchesText(r.rows)).rows).toEqual(r.rows);
  });
});
