import { describe, expect, it } from 'vitest';
import { DEFAULT_BAG, bagOf, clubLabel, isClub, teeClubs } from '@/lib/bag';
import { EMPTY_STATS, golfStats, statsFromRow, statsToRow, type StatRound } from '@/lib/golfStats';

describe('my bag', () => {
  it('cleans a saved bag: known clubs, standard order, no repeats; default when unset or empty', () => {
    expect(bagOf(null)).toEqual(DEFAULT_BAG);
    expect(bagOf([])).toEqual(DEFAULT_BAG);
    expect(bagOf(['PW', 'D', 'D', 'banana', '7i'])).toEqual(['D', '7i', 'PW']);
    expect(DEFAULT_BAG).toHaveLength(14);
    expect(isClub('3H')).toBe(true);
    expect(isClub('3h')).toBe(false);
    expect(clubLabel('SW')).toBe('Sand wedge');
  });
  it('tee clubs: no putter; a club already picked stays offered after it leaves the bag', () => {
    expect(teeClubs(['D', '7i', 'Pu'])).toEqual(['D', '7i']);
    expect(teeClubs(['D', '7i', 'Pu'], '3W')).toEqual(['D', '3W', '7i']);
  });
  it('tee club round-trips through the database row, and is left out before 0088', () => {
    const s = { ...EMPTY_STATS, teeClub: '3W' };
    expect(statsToRow(s)).toMatchObject({ tee_club: '3W' });
    expect(statsToRow(s, 77)).not.toHaveProperty('tee_club');
    expect(statsToRow(s, 63)).not.toHaveProperty('green');
    expect(statsFromRow({ putts: null, fairway: null, penalties: null, sand: null, up_down: null, tee_club: 'D' }).teeClub).toBe('D');
  });
  it('off the tee by club: shots, fairways hit on par 4/5s, average to par', () => {
    const holes = [{ number: 1, par: 4, strokeIndex: 1 }, { number: 2, par: 4, strokeIndex: 2 }, { number: 3, par: 3, strokeIndex: 3 }, { number: 4, par: 5, strokeIndex: 4 }];
    const r: StatRound = {
      key: 'everyday:a', date: '2026-12-08', label: 'x', everyday: true, holes, gross: [4, 6, 3, 5],
      stats: [
        { ...EMPTY_STATS, teeClub: 'D', fairway: 'hit' },
        { ...EMPTY_STATS, teeClub: 'D', fairway: 'left' },
        { ...EMPTY_STATS, teeClub: '7i' },
        { ...EMPTY_STATS, teeClub: 'D', fairway: 'hit' },
      ],
    };
    const s = golfStats([r]);
    expect(s.byTeeClub).toEqual([
      { club: 'D', shots: 3, fairways: 3, firPct: 67, toPar: 0.67 },
      { club: '7i', shots: 1, fairways: 0, firPct: null, toPar: 0 },
    ]);
  });
});

describe('more clubs (0092)', () => {
  it('mini driver, 4 wood, 7 hybrid and chipper sit in order', () => {
    expect(bagOf(['Pu', 'Ch', '7H', '4W', 'MD', 'D'])).toEqual(['D', 'MD', '4W', '7H', 'Ch', 'Pu']);
    expect(clubLabel('MD')).toBe('Mini driver');
  });
});
