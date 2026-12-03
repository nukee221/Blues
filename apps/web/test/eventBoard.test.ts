import { describe, expect, it } from 'vitest';
import { eventBoard, type RoundRows } from '@/lib/eventBoard';

const r = (playerId: string, thru: number, toPar: number, score: number, withdrawn = false) => ({
  playerId, name: playerId.toUpperCase(), homeClub: null, photoVersion: 0, thru, toPar, gross: score, net: score, withdrawn,
});

describe('event (36-hole) leaderboard', () => {
  const rounds: RoundRows[] = [
    { roundNumber: 1, rows: [r('a', 18, -2, 70), r('b', 18, 1, 73), r('c', 18, 0, 72), r('d', 0, 0, 0)] },
    { roundNumber: 2, rows: [r('a', 18, 3, 75), r('b', 9, -3, 33), r('c', 18, 0, 72), r('d', 0, 0, 0)] },
  ];

  it('ranks by total to par over every round, counting holes played so far', () => {
    // a: -2 then +3 = +1; b: +1 then -3 thru 9 = -2; c: 0 then 0 = E; d: not started
    const rows = eventBoard(rounds, 'net');
    expect(rows.map((x) => [x.playerId, x.position, x.tied, x.toPar])).toEqual([
      ['b', 1, false, -2],
      ['c', 2, false, 0],
      ['a', 3, false, 1],
      ['d', 0, false, 0],
    ]);
  });

  it('round columns: strokes when finished, null otherwise; thru follows the round in play', () => {
    const rows = eventBoard(rounds, 'net');
    const b = rows.find((x) => x.playerId === 'b')!;
    expect(b.rounds).toEqual([73, null]);
    expect(b.thru).toBe(9);
    expect(b.currentRound).toBe(2);
    const a = rows.find((x) => x.playerId === 'a')!;
    expect(a.rounds).toEqual([70, 75]);
    expect(a.total).toBe(145);
    expect(a.thru).toBe(18);
  });

  it('ties share a position; not started goes last with no position', () => {
    const rows = eventBoard(
      [{ roundNumber: 1, rows: [r('a', 18, 1, 73), r('c', 18, 1, 73), r('d', 0, 0, 0)] }, { roundNumber: 2, rows: [] }],
      'net',
    );
    expect(rows.map((x) => `${x.playerId}:${x.position}${x.tied ? 'T' : ''}`)).toEqual(['a:1T', 'c:1T', 'd:0']);
  });

  it('a withdrawal in any round puts the player last as WD', () => {
    const rows = eventBoard(
      [{ roundNumber: 1, rows: [r('a', 18, 5, 77), r('w', 18, -4, 68)] }, { roundNumber: 2, rows: [r('a', 4, 0, 16), r('w', 2, 0, 8, true)] }],
      'net',
    );
    expect(rows.map((x) => [x.playerId, x.withdrawn, x.position])).toEqual([['a', false, 1], ['w', true, 0]]);
  });

  it('gross mode adds gross strokes', () => {
    const rows = eventBoard([{ roundNumber: 1, rows: [{ ...r('a', 18, 2, 0), gross: 74, net: 66 }] }], 'gross');
    expect(rows[0]!.rounds).toEqual([74]);
  });
});

describe('event board in Stableford', () => {
  it('most total points first; round columns hold points', () => {
    const p = (id: string, thru: number, points: number) => ({ ...r(id, thru, 0, 70), points });
    const rows = eventBoard(
      [{ roundNumber: 1, rows: [p('a', 18, 36), p('b', 18, 40)] }, { roundNumber: 2, rows: [p('a', 18, 38), p('b', 9, 15)] }],
      'net',
      'stableford',
    );
    expect(rows.map((x) => [x.playerId, x.points, x.position, x.rounds])).toEqual([
      ['a', 74, 1, [36, 38]],
      ['b', 55, 2, [40, null]],
    ]);
  });
});

describe('event leaderboard, only the best round counts', () => {
  const rounds: RoundRows[] = [
    { roundNumber: 1, rows: [r('a', 18, -2, 70), r('b', 18, 1, 73), r('c', 18, 0, 72), r('d', 0, 0, 0), r('e', 9, -1, 35)] },
    { roundNumber: 2, rows: [r('a', 18, 3, 75), r('b', 9, -3, 33), r('c', 18, -1, 71), r('d', 0, 0, 0), r('e', 0, 0, 0)] },
  ];

  it('ranks by each player’s best finished round; a round in play only counts until one is finished', () => {
    // a: best -2 (70); c: best -1 (71); b: +1 finished (the -3 thru 9 is not finished yet); e: no finished round, -1 thru 9
    const rows = eventBoard(rounds, 'net', 'strokes', true);
    expect(rows.map((x) => [x.playerId, x.position, x.toPar, x.total])).toEqual([
      ['a', 1, -2, 70],
      ['c', 2, -1, 71],
      ['e', 2, -1, 0],
      ['b', 4, 1, 73],
      ['d', 0, 0, 0],
    ]);
    expect(rows.find((x) => x.playerId === 'a')!.best).toBe(0);
    expect(rows.find((x) => x.playerId === 'c')!.best).toBe(1);
  });

  it('Stableford: the round with the most points counts', () => {
    const p = (id: string, points: number) => ({ ...r(id, 18, 0, 72), points });
    const rows = eventBoard([{ roundNumber: 1, rows: [p('a', 30), p('b', 36)] }, { roundNumber: 2, rows: [p('a', 40), p('b', 20)] }], 'net', 'stableford', true);
    expect(rows.map((x) => [x.playerId, x.points, x.best])).toEqual([['a', 40, 1], ['b', 36, 0]]);
  });
});
