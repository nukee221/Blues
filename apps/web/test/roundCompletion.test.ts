import { describe, expect, it } from 'vitest';
import { byPlayer, gameWith, holeDoneAt, holesText, pastLeft, playOrder, roundCompletion, scrambleComplete, type RoundPlayerState } from '@/lib/roundCompletion';

const H = Array.from({ length: 18 }, (_, i) => i + 1);
const P = (id: string, leftAfter: number | null = null): RoundPlayerState => ({ id, name: id.toUpperCase(), leftAfter });
/** Scores on holes 1 to n. */
const thru = (n: number, blank: number[] = []) => H.map((h) => (h <= n && !blank.includes(h) ? 4 : null));
const T = Date.parse('2026-12-22T15:00:00Z');
const iso = (min: number) => new Date(T + min * 60_000).toISOString();
/** Hole h scored at h × 14 minutes. */
const times = (n: number, blank: number[] = []) => Object.fromEntries(H.filter((h) => h <= n && !blank.includes(h)).map((h) => [h, iso(h * 14)]));

describe('who is playing and what is missing', () => {
  const scores = { pat: thru(12), sam: thru(14), al: thru(14), bo: thru(14) };
  it('nobody marked: the blank holds 13 up, and nobody is taken to have left', () => {
    const c = roundCompletion({ holes: H, order: H, players: [P('pat'), P('sam'), P('al'), P('bo')], scores });
    expect(c.active).toHaveLength(4);
    expect(c.missing[0]).toEqual({ id: 'pat', name: 'PAT', hole: 13 });
    expect(c).toMatchObject({ allLeft: false, canFinish: false, late: [] });
  });
  it('one left after 12, three through 14: 15 is next', () => {
    const c = roundCompletion({ holes: H, order: H, players: [P('pat', 12), P('sam'), P('al'), P('bo')], scores });
    expect(Math.min(...c.missing.map((x) => x.hole))).toBe(15);
    expect(c.missing.some((x) => x.id === 'pat')).toBe(false);
  });
  it('finishes on the players still playing, and names one missing score', () => {
    const players = [P('pat', 12), P('sam'), P('al')];
    expect(roundCompletion({ holes: H, order: H, players, scores: { pat: thru(12), sam: thru(18), al: thru(18) } }).canFinish).toBe(true);
    const c = roundCompletion({ holes: H, order: H, players, scores: { pat: thru(12), sam: thru(18, [16]), al: thru(18) } });
    expect(c.canFinish).toBe(false);
    expect(c.missing).toEqual([{ id: 'sam', name: 'SAM', hole: 16 }]);
  });
  it('everyone left: never "finished" by itself, even with a complete scramble', () => {
    const c = roundCompletion({ holes: H, order: H, players: [P('pat', 12), P('sam', 14)], scores, scrambleDone: true });
    expect(c).toMatchObject({ allLeft: true, canFinish: false, missing: [] });
  });
  it('no players at all is not complete', () => {
    expect(roundCompletion({ holes: H, order: H, players: [], scores: {} })).toMatchObject({ allLeft: false, canFinish: false });
  });
  it('a score past the hole they left on is late, not missing', () => {
    const c = roundCompletion({ holes: H, order: H, players: [P('pat', 12), P('sam')], scores: { pat: thru(13), sam: thru(18) } });
    expect(c.late).toEqual([{ id: 'pat', name: 'PAT', hole: 13 }]);
    expect(c.canFinish).toBe(true);
  });
  it('a complete scramble finishes without player scores', () => {
    expect(roundCompletion({ holes: H, order: H, players: [P('sam')], scores: {}, scrambleDone: true }).canFinish).toBe(true);
    expect(scrambleComplete(2, 18, { 0: { score: thru(18) }, 1: { score: thru(18) } })).toBe(true);
    expect(scrambleComplete(2, 18, { 0: { score: thru(18) }, 1: { score: thru(18, [7]) } })).toBe(false);
    expect(scrambleComplete(2, 18, { 0: { score: thru(18) } })).toBe(false);
    expect(scrambleComplete(0, 18, {})).toBe(false);
  });
});

describe('playing order', () => {
  it('an 18-hole round from 10: after 2 comes 3 to 9, not 10', () => {
    const order = playOrder(H.map((number) => ({ number })), 10);
    expect(order.slice(0, 10)).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 1]);
    expect(H.filter((h) => pastLeft(order, 2, h))).toEqual([3, 4, 5, 6, 7, 8, 9]);
    const c = roundCompletion({ holes: H, order, players: [P('pat', 2), P('sam')], scores: { pat: H.map((h) => (h >= 10 || h <= 2 ? 4 : null)), sam: thru(18) } });
    expect(c).toMatchObject({ late: [], canFinish: true });
  });
  it('nine holes keep their own order', () => {
    expect(playOrder([10, 11, 12, 13, 14, 15, 16, 17, 18].map((number) => ({ number })), 10)).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18]);
  });
  it('writes holes in words a golfer reads', () => {
    expect(holesText(H, [16])).toBe('16');
    expect(holesText(H, [7, 13, 14, 15, 16, 17, 18])).toBe('7, 13–18');
    expect(holesText(H, [17, 18])).toBe('17, 18');
    expect(holesText(playOrder(H.map((number) => ({ number })), 10), [17, 18, 1, 2, 3])).toBe('17, 18, 1–3');
    expect(byPlayer(H, [{ id: 's', name: 'Sam', hole: 16 }, { id: 'a', name: 'Al', hole: 17 }, { id: 'a', name: 'Al', hole: 18 }]).map((x) => `${x.name}: ${x.text}`)).toEqual(['Sam: 16', 'Al: 17, 18']);
  });
});

describe('when each hole was finished', () => {
  it('waits only for players still playing, and keeps a leaver’s time on holes they played', () => {
    const at = { pat: { ...times(12), 5: iso(75) }, sam: times(14), al: times(14) };
    expect(Object.keys(holeDoneAt({ order: H, players: [P('pat'), P('sam'), P('al')], at }))).toHaveLength(12);
    const done = holeDoneAt({ order: H, players: [P('pat', 12), P('sam'), P('al')], at });
    expect(Object.keys(done).map(Number)).toEqual(H.slice(0, 14));
    expect(done[5]).toBe(iso(75));
  });
  it('a late score on 13 does not move hole 13’s time', () => {
    const at = { pat: { ...times(12), 13: iso(400) }, sam: times(14) };
    expect(holeDoneAt({ order: H, players: [P('pat', 12), P('sam')], at })[13]).toBe(iso(13 * 14));
  });
  it('a leaver’s blank on 7 does not hold 7 up; everyone gone means no hole is timed', () => {
    const at = { pat: times(12, [7]), sam: times(14) };
    expect(holeDoneAt({ order: H, players: [P('pat', 12), P('sam')], at })[7]).toBe(iso(7 * 14));
    expect(holeDoneAt({ order: H, players: [P('pat', 12), P('sam', 14)], at })).toEqual({});
  });
  it('compares times, not text (the database writes +00:00)', () => {
    const at = { sam: { 1: '2026-12-22T15:00:00+00:00' }, al: { 1: '2026-12-22T15:00:00.500Z' } };
    expect(holeDoneAt({ order: [1], players: [P('sam'), P('al')], at })[1]).toBe('2026-12-22T15:00:00.500Z');
  });
});

describe('side games', () => {
  it('every game but the scramble has the whole group in it, even with no strokes saved', () => {
    for (const kind of ['stableford', 'skins', 'nassau', 'best_ball', 'wolf', 'vegas', 'shamble']) expect(gameWith([{ kind, settings: { counts: 'gross', strokes: {} } }], 'pat')).not.toBeNull();
    expect(gameWith([{ kind: 'skins', settings: { strokes: {} } }], 'pat')).toBe('Skins');
    expect(gameWith([], 'pat')).toBeNull();
  });
  it('a scramble has only the players on its teams', () => {
    const g = [{ kind: 'scramble', settings: { teams: [{ members: [{ key: 'sam' }] }] } }];
    expect(gameWith(g, 'sam')).toBe('Scramble');
    expect(gameWith(g, 'pat')).toBeNull();
  });
});
