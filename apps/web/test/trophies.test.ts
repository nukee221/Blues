import { describe, expect, it } from 'vitest';
import { newMoments, placesFromPoints, recordsBoard, runOf, trophyRoom, type TrophyRound } from '@/lib/trophies';
import { gameWinners } from '@/lib/games/winners';

const nine = Array.from({ length: 9 }, (_, i) => ({ number: i + 1, par: [4, 3, 5, 4, 4, 3, 4, 5, 4][i]!, strokeIndex: i + 1 }));
const eighteen = [...nine, ...nine.map((h) => ({ ...h, number: h.number + 9 }))];
let n = 0;
const round = (date: string, diffs: number[], over: Partial<TrophyRound> = {}): TrophyRound => {
  const holes = diffs.length === 9 ? nine : eighteen;
  return { key: `everyday:${++n}`, date, order: n, label: 'Cherokee', course: 'Cherokee', kind: 'everyday', holes, gross: holes.map((h, i) => h.par + diffs[i]!), hcp: 10, putts: null, ...over };
};
const z18 = Array(18).fill(0) as number[];
const none = { places: [], gameWins: {}, tourEvents: [] };

describe('trophy room', () => {
  const a = round('2026-01-01', z18.map((_, i) => (i < 4 ? 1 : 0))); // 76 (+4)
  const b = round('2026-02-01', z18.map((_, i) => (i === 2 ? -2 : i === 5 ? -1 : 0)), { kind: 'tour', label: 'Masters', course: 'Goose Pond', hcp: 4 }); // 69 (−3)
  const c = round('2026-03-01', [0, -2, 0, 0, 0, 0, 0, 0, 1]); // 9 holes: an ace on the par 3 2nd
  const room = trophyRoom([c, a, b], { places: [{ eventId: 'e', name: 'Masters', date: '2026-02-01', place: 1 }], gameWins: { skins: 2, wolf: 1 }, tourEvents: [{ date: '1', played: true }, { date: '2', played: false }, { date: '3', played: true }] });
  const rec = Object.fromEntries(room.records.map((r) => [r.id, r]));
  it('records: lowest, net, to par for 18 and 9; most birdies and pars', () => {
    expect(rec.low18).toMatchObject({ value: '69 (-3)', round: { course: 'Goose Pond' } });
    expect(rec.net18!.value).toBe('65');
    expect(rec.par9!.value).toBe('-1');
    expect(rec.birdies!.value).toBe('2 birdies or better');
    expect(rec.putts).toBeUndefined();
  });
  it('aces, eagles, course bests and counts', () => {
    expect(room.aces).toMatchObject([{ hole: 2, par: 3 }]);
    expect(room.eagles).toMatchObject([{ hole: 3 }]);
    expect(room.courseBests.map((x) => [x.course, x.gross])).toEqual([['Cherokee', 76], ['Goose Pond', 69]]);
    const cnt = Object.fromEntries(room.counts.map((x) => [x.id, x.value]));
    expect(cnt).toMatchObject({ rounds: 3, rounds18: 2, rounds9: 1, holes: 45, aces: 1, courses: 2, tourWins: 1, tourTop3: 1, gameWins: 3 });
  });
  it('streaks: best and current', () => {
    const st = Object.fromEntries(room.streaks.map((x) => [x.id, x.streak]));
    // a's last 14 holes, all of b, c's first 8.
    expect(st.parOrBetter).toMatchObject({ best: 14 + 18 + 8, current: 0 });
    expect(st.bogeyFree).toMatchObject({ best: 1 });
    expect(st.under).toMatchObject({ best: 2, current: 2 });
    expect(st.tourEvents).toMatchObject({ best: 1, current: 1 });
  });
  it('fewest putts only from 18 holes with every putt', () => {
    const p = round('2026-04-01', z18, { putts: Array(18).fill(2) });
    expect(trophyRoom([p], none).records.find((r) => r.id === 'putts')!.value).toBe('36 putts');
  });
  it('runOf counts the run at the end as current', () => {
    expect(runOf([1, 1, 0, 1], (x) => x === 1, String)).toEqual({ best: 2, current: 1, bestEnded: '1' });
  });
});

describe('places, board and moments', () => {
  it('places from season points share ties', () => {
    expect([...placesFromPoints([{ player_id: 'a', points: 10 }, { player_id: 'b', points: 10 }, { player_id: 'c', points: 5 }])]).toEqual([['a', 1], ['b', 1], ['c', 3]]);
  });
  it('the board ranks lowest first for scores, most first for counts', () => {
    const board = recordsBoard([
      { id: 'p1', name: 'Ann', rounds: [round('2026-01-01', z18.map((_, i) => (i === 0 ? 1 : 0)))] },
      { id: 'p2', name: 'Bo', rounds: [round('2026-01-01', z18), round('2026-01-02', z18)] },
    ]);
    const b = Object.fromEntries(board.map((x) => [x.id, x.top.map((e) => e.name)]));
    expect(b.low18).toEqual(['Bo', 'Ann']);
    expect(b.rounds).toEqual(['Bo', 'Ann']);
  });
  it('a new personal best, birdies and an ace from one round', () => {
    const r1 = round('2026-01-01', z18.map((_, i) => (i < 3 ? 1 : 0)));
    const r2 = round('2026-01-02', z18.map((_, i) => (i === 1 ? -2 : i === 4 ? -1 : 0)));
    expect(newMoments([r1, r2], r2.key).map((m) => m.id)).toEqual(['low18', 'net18', 'birdies', 'ace2']);
    expect(newMoments([r1], r1.key)).toEqual([]);
  });
});

describe('game winners', () => {
  const holes = nine.slice(0, 2);
  it('skins: most skins; best ball: the winning team', () => {
    const scores = { a: [3, 3], b: [4, 3], c: [4, 4], d: [5, 4] };
    const ps = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
    expect(gameWinners('skins', { counts: 'gross', carryover: true, money: 'per_skin', strokes: {} }, holes, ps, scores)).toEqual(['a']);
    expect(gameWinners('best_ball', { teams: { a: 'A', b: 'A', c: 'B', d: 'B' }, balls: 1, format: 'match', counts: 'gross', strokes: {} }, holes, ps, scores)).toEqual(['a', 'b']);
    expect(gameWinners('nope', {}, holes, ps, scores)).toEqual([]);
  });
});
