import { describe, expect, it } from 'vitest';
import { DEFAULT_BAG, DEFAULT_BAG as BAG, bagOf, cleanYards, clubLabel, clubYards, isClub, suggestClub, suggestionText, teeClubs, teeSuggestion } from '@/lib/bag';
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


describe('club suggestions (0094)', () => {
  const mine = clubYards(['D', '3W', '5i', '6i', '7i', '8i', 'PW', 'SW', 'Pu'], { D: 240, '3W': 215, '6i': 160, '7i': 150, '8i': 140, PW: 120, SW: 90, Pu: 30, '5i': 'x' }, 14);
  it('uses my yards, guesses the rest from the index, and never the putter', () => {
    expect(mine.yards['7i']).toBe(150);
    expect(mine.yards['5i']).toBe(165); // guessed (typical 165 at a 14)
    expect(mine.yards.Pu).toBeUndefined();
    expect(mine.guessed).toBe(true);
    expect(clubYards(BAG, null, 3).yards.D).toBe(255); // 230 × 1.1, to the nearest 5
    expect(clubYards(BAG, null, 30).yards['7i']).toBe(125);
    expect(cleanYards({ '7i': 500, '8i': 5, PW: 120.4, LW: 60 }, ['7i', '8i', 'PW'])).toEqual({ PW: 120 });
  });
  it('one club when close, both when between, and words at the ends', () => {
    expect(suggestionText(suggestClub(151, mine))).toBe('7 iron (150)');
    expect(suggestionText(suggestClub(155, mine))).toBe('7 iron (150) or 6 iron (160)');
    expect(suggestionText(suggestClub(230, mine))).toBe('3 wood (215): your longest'); // no driver from the fairway
    expect(suggestionText(suggestClub(230, mine, true))).toBe('3 wood (215) or Driver (240)');
    expect(suggestionText(suggestClub(40, mine))).toBe('Sand wedge 9:00 (45) or less');
    expect(suggestClub(0, mine)).toBeNull();
  });
  it('wedge swings: 10:30 and 9:00 for PW, GW, SW and LW, typed or guessed (70% and 50%)', () => {
    const w = clubYards(['PW', 'SW', '7i'], { PW: 120, SW: 90, 'SW:1030': 70, '7i:9': 80 }, 14);
    expect(w.yards).toEqual({ PW: 120, 'PW:1030': 84, 'PW:9': 60, SW: 90, 'SW:1030': 70, 'SW:9': 45, '7i': 145 });
    expect(cleanYards({ 'SW:9': 50, 'D:9': 100, 'LW:1030': 40 }, ['D', 'SW'])).toEqual({ 'SW:9': 50 });
    expect(suggestionText(suggestClub(71, w))).toBe('Sand wedge 10:30 (70)');
    expect(suggestionText(suggestClub(77, w))).toBe('Sand wedge 10:30 (70) or Pitching wedge 10:30 (84)');
    expect(suggestionText(suggestClub(55, w))).toBe('Sand wedge 9:00 (45) or Pitching wedge 9:00 (60)');
  });
  it('off the tee: the club for a par 3, the longest on a long hole, a lay-up on a short par 4', () => {
    expect(suggestionText(teeSuggestion(150, 3, mine))).toBe('7 iron (150)');
    expect(suggestionText(teeSuggestion(410, 4, mine))).toBe('Driver (240)');
    expect(suggestionText(teeSuggestion(270, 4, mine))).toBe('5 iron (165) or 3 wood (215)'); // leaves about 100
  });
});
