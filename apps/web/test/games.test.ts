import { describe, expect, it } from 'vitest';
import { roundHoles } from '@/lib/casualRound';
import { STANDARD_STABLEFORD, stablefordBoard, stablefordPoints } from '@/lib/games/stableford';
import { money, payments, settlePoints } from '@/lib/games/settle';
import { settleSkins, skinsBoard } from '@/lib/games/skins';
import { betText, nassauBoard, settleNassau } from '@/lib/games/nassau';
import { bestBallBoard, randomTeams, settleTeams } from '@/lib/games/bestBall';
import { wolfBoard } from '@/lib/games/wolf';
import { SHAMBLE_POINTS, shambleBoard, shambleDrives, shambleMargin, type ShambleSettings } from '@/lib/games/shamble';
import { vegasBoard, vegasNumber, vegasTeams, type VegasSettings } from '@/lib/games/vegas';
import { scrambleBoard, scrambleWinner, shortOnDrives, teamHandicap, type ScrambleSettings } from '@/lib/games/scramble';

const holes = [
  { number: 1, par: 4, strokeIndex: 1 },
  { number: 2, par: 3, strokeIndex: 3 },
  { number: 3, par: 5, strokeIndex: 2 },
] as { number: number; par: number; strokeIndex: number }[];

describe('stableford points', () => {
  it('standard: double 0, bogey 1, par 2, birdie 3, eagle 4, albatross 5; worse than double 0; better than albatross 5', () => {
    expect([-4, -3, -2, -1, 0, 1, 2, 3, 6].map((d) => stablefordPoints(d, STANDARD_STABLEFORD))).toEqual([5, 5, 4, 3, 2, 1, 0, 0, 0]);
  });
  it('the group can change them (modified Stableford)', () => {
    const mod = { albatross: 8, eagle: 5, birdie: 2, par: 0, bogey: -1, double: -3, worse: -3 };
    expect([-2, -1, 0, 1, 2, 4].map((d) => stablefordPoints(d, mod))).toEqual([5, 2, 0, -1, -3, -3]);
  });
});

describe('stableford board', () => {
  it('gross and net, with strokes on the hardest holes', () => {
    const b = stablefordBoard(holes, [{ id: 'a' }, { id: 'b' }], { a: [5, 3, 6], b: [4, null, null] }, { points: STANDARD_STABLEFORD, counts: 'net', strokes: { a: 2, b: 0 } });
    // a: bogey(1) par(2) bogey(1) = 4 gross; strokes on SI 1 and 2: par(2) par(2) par(2) = 6 net.
    expect(b[0]).toMatchObject({ gross: 4, net: 6, thru: 3 });
    expect(b[1]).toMatchObject({ gross: 2, net: 2, thru: 1 });
    expect(b[1]!.holes[1]).toBeNull();
  });
});

describe('settle up', () => {
  it('every pair settles the difference in points', () => {
    expect(settlePoints({ a: 36, b: 30, c: 30 }, 100)).toEqual({ a: 1200, b: -600, c: -600 });
    expect(settlePoints({ a: 10, b: 10 }, 500)).toEqual({ a: 0, b: 0 });
  });
  it('who pays whom, in few payments', () => {
    expect(payments({ a: 1200, b: -600, c: -600 })).toEqual([{ from: 'b', to: 'a', cents: 600 }, { from: 'c', to: 'a', cents: 600 }]);
    expect(payments({ a: 500, b: 300, c: -800 })).toEqual([{ from: 'c', to: 'a', cents: 500 }, { from: 'c', to: 'b', cents: 300 }]);
    expect(payments({ a: 0, b: 0 })).toEqual([]);
  });
  it('money text', () => {
    expect(money(600)).toBe('$6');
    expect(money(-250)).toBe('$2.50');
  });
});

describe('skins', () => {
  const base = { counts: 'gross' as const, money: 'per_skin' as const, strokes: {} };
  const sc = { a: [4, 3, 5], b: [4, 4, 4], c: [5, 4, 6] };
  it('ties carry over when the group picks it', () => {
    const r = skinsBoard(holes, [{ id: 'a' }, { id: 'b' }, { id: 'c' }], sc, { ...base, carryover: true });
    expect(r.holes.map((h) => h.result)).toEqual(['carried', 'won', 'won']);
    expect(r.won).toEqual({ a: 2, b: 1, c: 0 });
    expect(r.total).toBe(3);
  });
  it('or are lost', () => {
    const r = skinsBoard(holes, [{ id: 'a' }, { id: 'b' }, { id: 'c' }], sc, { ...base, carryover: false });
    expect(r.won).toEqual({ a: 1, b: 1, c: 0 });
    expect(r.holes[0]).toMatchObject({ result: 'lost' });
  });
  it('net: strokes on the hardest holes; a hole waits for every score, and so do the holes after it', () => {
    const r = skinsBoard(holes, [{ id: 'a' }, { id: 'b' }], { a: [5, 3, null], b: [4, 3, 4] }, { ...base, counts: 'net', carryover: true, strokes: { a: 1 } });
    expect(r.holes.map((h) => h.result)).toEqual(['carried', 'carried', 'open']);
    expect(r.carried).toBe(2);
  });
  it('money: a set amount a skin, or a pot split by skins won', () => {
    expect(settleSkins({ a: 2, b: 1, c: 0 }, 'per_skin', 200)).toEqual({ a: 600, b: 0, c: -600 });
    expect(settleSkins({ a: 2, b: 1, c: 0 }, 'pot', 1000)).toEqual({ a: 1000, b: 0, c: -1000 });
    const odd = settleSkins({ a: 1, b: 1, c: 1 }, 'pot', 1000);
    expect(Object.values(odd).reduce((x, y) => x + y, 0)).toBe(0);
    expect(settleSkins({ a: 0, b: 0 }, 'pot', 500)).toEqual({ a: 0, b: 0 });
  });
});

describe('nassau', () => {
  const h18 = Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 }));
  const par = Array(18).fill(4);
  const base = { counts: 'gross' as const, strokes: {} };
  it('match play: front, back and total; presses when 2 down in the latest bet on a nine', () => {
    // a wins 1–2 (2 up: press from 3); b wins 3–6: the press is 2 down after 4 (press from 5), that one after 6 (from 7).
    const a = [3, 3, 4, 4, 4, 4, ...par.slice(6)];
    const b = [4, 4, 3, 3, 3, 3, ...par.slice(6)];
    const [p] = nassauBoard(h18, [{ id: 'a' }, { id: 'b' }], { a, b }, { ...base, format: 'match', presses: true });
    const front = p!.bets.filter((x) => x.from <= 9 && x.name !== 'Total');
    expect(front.map((x) => [x.name, x.from, x.status])).toEqual([['Front', 1, -2], ['Press', 3, -4], ['Press', 5, -2], ['Press', 7, 0]]);
    expect(p!.bets.find((x) => x.name === 'Back')).toMatchObject({ status: 0, done: true });
    expect(p!.bets.find((x) => x.name === 'Total')).toMatchObject({ status: -2, done: true });
  });
  it('no presses unless the group allows them; stroke play counts strokes', () => {
    const a = [3, 3, ...par.slice(2)];
    const [p] = nassauBoard(h18, [{ id: 'a' }, { id: 'b' }], { a, b: par }, { ...base, format: 'stroke', presses: false });
    expect(p!.bets.map((x) => [x.name, x.status])).toEqual([['Front', 2], ['Back', 0], ['Total', 2]]);
  });
  it('everyone against everyone; a bet stops at the first hole someone has not scored', () => {
    const r = nassauBoard(h18, [{ id: 'a' }, { id: 'b' }, { id: 'c' }], { a: par, b: par, c: [4, null, ...par.slice(2)] }, { ...base, format: 'match', presses: false });
    expect(r.map((p) => `${p.a}${p.b}`)).toEqual(['ab', 'ac', 'bc']);
    expect(r[1]!.bets[0]).toMatchObject({ thru: 1, done: false });
  });
  it('settle: each bet won is worth the stake; halved pays nothing', () => {
    const pairs = [{ a: 'a', b: 'b', bets: [
      { name: 'Front' as const, from: 1, to: 9, status: 2, thru: 9, done: true },
      { name: 'Back' as const, from: 10, to: 18, status: 0, thru: 9, done: true },
      { name: 'Total' as const, from: 1, to: 18, status: -1, thru: 18, done: true },
      { name: 'Press' as const, from: 5, to: 9, status: 1, thru: 5, done: true },
    ] }];
    expect(settleNassau(pairs, ['a', 'b'], 500)).toEqual({ won: { a: 2, b: 1 }, cents: { a: 500, b: -500 } });
    expect(betText(-2, 'match')).toBe('2 up');
    expect(betText(1, 'stroke')).toBe('1 stroke');
    expect(betText(0, 'match')).toBe('All square');
  });
});

describe('best ball', () => {
  const four = [{ id: 'a1' }, { id: 'a2' }, { id: 'b1' }, { id: 'b2' }];
  const teams = { a1: 'A', a2: 'A', b1: 'B', b2: 'B' } as const;
  const sc = { a1: [4, 4, 6], a2: [5, 2, 5], b1: [4, 3, 5], b2: [4, 3, 5] };
  const base = { teams, counts: 'gross' as const, strokes: {} };
  it('best ball, match play', () => {
    const r = bestBallBoard(holes, four, sc, { ...base, balls: 1, format: 'match' });
    expect(r.holes).toEqual([{ a: 4, b: 4 }, { a: 2, b: 3 }, { a: 5, b: 5 }]);
    expect(r).toMatchObject({ status: 1, thru: 3, done: true });
  });
  it('best 2 balls, total score', () => {
    const r = bestBallBoard(holes, four, sc, { ...base, balls: 2, format: 'total' });
    expect([r.totalA, r.totalB, r.status]).toEqual([26, 24, -2]);
  });
  it('a hole waits for every score; net strokes', () => {
    const r = bestBallBoard(holes, four, { ...sc, b2: [4, null, 5] }, { ...base, balls: 1, format: 'match', counts: 'net', strokes: { a2: 1 } });
    expect(r.holes[0]).toEqual({ a: 4, b: 4 });
    expect(r).toMatchObject({ thru: 1, done: false });
  });
  it('losers each pay the stake, split among the winners', () => {
    expect(settleTeams(['a', 'b'], ['c', 'd'], 500)).toEqual({ a: 500, b: 500, c: -500, d: -500 });
    expect(settleTeams(['a'], ['b', 'c'], 500)).toEqual({ a: 1000, b: -500, c: -500 });
    const odd = settleTeams(['a', 'b'], ['c'], 501);
    expect(odd.a! + odd.b!).toBe(501);
  });
  it('random teams are as even as possible', () => {
    const t = randomTeams(['w', 'x', 'y', 'z']);
    expect(Object.values(t).filter((v) => v === 'A')).toHaveLength(2);
    expect(Object.values(randomTeams(['x', 'y', 'z'])).filter((v) => v === 'B')).toHaveLength(1);
  });
});

describe('scramble', () => {
  const m = (key: string, hcp: number) => ({ key, name: key.toUpperCase(), hcp });
  const teams = [{ name: 'One', members: [m('a', 4), m('b', 10), m('c', 20), m('d', 30)] }, { name: 'Two', members: [m('e', 0), m('f', 0)] }];
  const base: ScrambleSettings = { teams, handicap: 'gross', percents: [20, 15, 10, 5], minDrives: 0, format: 'total' };
  it('team handicap: a share of each, lowest first; extra players count 0', () => {
    expect(teamHandicap([30, 4, 20, 10], [20, 15, 10, 5])).toBe(Math.round(0.8 + 1.5 + 2 + 1.5));
    expect(teamHandicap([10, 10, 10, 10, 10, 10], [20, 15, 10, 5])).toBe(5);
  });
  it('one team plays par; totals and to par', () => {
    const r = scrambleBoard(holes, { ...base, teams: [teams[0]!] }, { 0: { score: [3, 3, 4], drive: [null, null, null] } });
    expect(r.lines[0]).toMatchObject({ gross: 10, par: 12, thru: 3, done: true });
    expect(scrambleWinner({ ...base, teams: [teams[0]!] }, r)).toBeNull();
  });
  it('two or more teams: lowest net wins, with the team handicap on the hardest holes', () => {
    const sc = { 0: { score: [4, 3, 5], drive: [] }, 1: { score: [3, 3, 5], drive: [] } };
    const gross = scrambleBoard(holes, base, sc);
    expect(scrambleWinner(base, gross)).toBe(1);
    const pct = { ...base, handicap: 'percent' as const };
    const net = scrambleBoard(holes, pct, sc);
    expect(net.lines[0]!.hcp).toBe(6);
    expect(scrambleWinner(pct, net)).toBe(0);
  });
  it('match play between two teams', () => {
    const r = scrambleBoard(holes, { ...base, format: 'match' }, { 0: { score: [3, 3, 5], drive: [] }, 1: { score: [4, 3, null], drive: [] } });
    expect(r.match).toEqual({ status: 1, thru: 2 });
  });
  it('minimum drives: warns once the holes left are not enough', () => {
    const t = { name: 'x', members: [m('a', 0), m('b', 0)] };
    expect(shortOnDrives(t, ['a', 'a', null, null], 2)).toEqual([]);
    expect(shortOnDrives(t, ['a', 'a', 'a', null], 2)).toEqual(['B']);
  });
});

describe('wolf', () => {
  const four = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
  const base = { order: ['a', 'b', 'c', 'd'], blind: true, lastPlaceWolf: false, counts: 'gross' as const, strokes: {} };
  it('the wolf turns in order; with a partner, each loser pays each winner 1', () => {
    const r = wolfBoard(holes, four, { a: [4, 3, 5], b: [3, 3, 5], c: [5, 2, 5], d: [5, 3, 5] }, { ...base, picks: { '1': 'b', '2': 'lone', '3': 'blind' } });
    expect(r.holes.map((h) => h.wolf)).toEqual(['a', 'b', 'c']);
    expect(r.holes[0]).toMatchObject({ result: 'won', points: { a: 2, b: 2, c: -2, d: -2 } });
    // Lone wolf b (3) loses to c's 2: ×2, b pays each of three 2.
    expect(r.holes[1]).toMatchObject({ result: 'lost', points: { b: -6, a: 2, c: 2, d: 2 } });
    // Blind wolf c ties the best of the rest: halved.
    expect(r.holes[2]).toMatchObject({ result: 'halved' });
    expect(r.totals).toEqual({ a: 4, b: -4, c: 0, d: 0 });
  });
  it('blind wolf only when allowed; a hole waits for the pick and every score', () => {
    const r = wolfBoard(holes, four, { a: [4, 3, 5], b: [3, 3, 5], c: [5, 2, 5], d: [5, null, 5] }, { ...base, blind: false, picks: { '1': 'blind', '2': 'lone' } });
    expect(r.holes.map((h) => h.result)).toEqual(['open', 'open', 'open']);
  });
  it('last place is the wolf on the last two holes when the group picks it', () => {
    const sc = { a: [3, 4, 4], b: [4, 4, 4], c: [4, 4, 4], d: [4, 4, 4] };
    const r = wolfBoard(holes, four, sc, { ...base, lastPlaceWolf: true, picks: { '1': 'lone' } });
    // a wins hole 1 alone (+6, the rest -2): three tied for last, so the order stands.
    expect(r.holes[1]!.wolf).toBe('b');
    const r3 = wolfBoard(holes, [{ id: 'a' }, { id: 'b' }, { id: 'c' }], { a: [3, 4, 4], b: [4, 3, 4], c: [4, 4, 4] }, { ...base, order: ['a', 'b', 'c'], lastPlaceWolf: true, picks: { '1': 'b' } });
    // Hole 1: a+b beat c; c is alone in last, so c is the wolf on 2 and 3.
    expect(r3.holes.map((h) => h.wolf)).toEqual(['a', 'c', 'c']);
  });
});

describe('vegas', () => {
  const four = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
  const base: VegasSettings = { teams: { a: 'A', b: 'A', c: 'B', d: 'B' }, switch: 'none', flip: 'birdie', big: 'high_first', counts: 'gross', strokes: {} };
  it('makes the number low digit first; 10 or more goes first; a flip turns it', () => {
    expect(vegasNumber(5, 4, false)).toBe(45);
    expect(vegasNumber(4, 11, false)).toBe(114);
    expect(vegasNumber(4, 5, true)).toBe(54);
  });
  it('the lower number wins the difference; a birdie flips the other team; both birdies cancel', () => {
    // Hole 1 (par 4): 4+5 = 45 v 5+5 = 55, team 1 +10. Hole 2 (par 3): a birdies, c+d 3+4 = 34 flips to 43; 23 v 43.
    // Hole 3 (par 5): a and c both birdie, nothing flips: 45 v 46.
    const r = vegasBoard(holes, four, { a: [4, 2, 4], b: [5, 3, 5], c: [5, 3, 4], d: [5, 4, 6] }, base);
    expect(r.holes.map((h) => [h.numA, h.numB, h.diff])).toEqual([[45, 55, 10], [23, 43, 20], [45, 46, 1]]);
    expect(r.holes[1]).toMatchObject({ flippedB: true, flippedA: false });
    expect(r.totals).toEqual({ a: 31, b: 31, c: -31, d: -31 });
  });
  it('eagle only, or no flip, when the group picks it', () => {
    const sc = { a: [4, 2, 4], b: [5, 3, 5], c: [5, 3, 5], d: [5, 4, 6] };
    expect(vegasBoard(holes, four, sc, { ...base, flip: 'eagle' }).holes[1]!.numB).toBe(34);
    expect(vegasBoard(holes, four, sc, { ...base, flip: 'none' }).holes[1]!.numB).toBe(34);
    // Eagle on the par 5 (3) flips: 56 becomes 65.
    expect(vegasBoard(holes, four, { ...sc, a: [4, 2, 3] }, { ...base, flip: 'eagle' }).holes[2]).toMatchObject({ numA: 35, numB: 65, flippedB: true });
  });
  it('big scores: high digit first, capped at 9, or capped at double par', () => {
    const sc = { a: [4, 3, 5], b: [11, 3, 5], c: [5, 3, 5], d: [5, 3, 5] };
    expect(vegasBoard(holes, four, sc, base).holes[0]!.numA).toBe(114);
    expect(vegasBoard(holes, four, sc, { ...base, big: 'cap9' }).holes[0]!.numA).toBe(49);
    expect(vegasBoard(holes, four, sc, { ...base, big: 'double_par' }).holes[0]!.numA).toBe(48);
  });
  it('net strokes count; a hole waits for every score; partners change every 6 when picked', () => {
    // a gets a stroke on hole 1 (index 1): 4 becomes 3.
    expect(vegasBoard(holes, four, { a: [4], b: [5], c: [5], d: [5] }, { ...base, counts: 'net', strokes: { a: 1 } }).holes[0]!.numA).toBe(35);
    expect(vegasBoard(holes, four, { a: [4], b: [null], c: [5], d: [5] }, base).holes[0]!.numA).toBeNull();
    const s = { ...base, switch: 'six' as const };
    expect(vegasTeams(['a', 'b', 'c', 'd'], s, 5)).toEqual({ a: ['a', 'b'], b: ['c', 'd'] });
    expect(vegasTeams(['a', 'b', 'c', 'd'], s, 6)).toEqual({ a: ['a', 'c'], b: ['b', 'd'] });
    expect(vegasTeams(['a', 'b', 'c', 'd'], s, 17)).toEqual({ a: ['a', 'd'], b: ['b', 'c'] });
  });
});

describe('shamble', () => {
  const four = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
  const base: ShambleSettings = {
    mode: 'two', teams: { a: 'A', b: 'A', c: 'B', d: 'B' }, scoring: 'stableford', balls: 1, points: SHAMBLE_POINTS,
    counts: 'gross', percent: 75, strokes: {}, drives: 'off', minDrives: 0, fourClub: false, money: 'player',
  };
  // Pars 4, 3, 5.
  const sc = { a: [3, 3, 6], b: [4, 4, 5], c: [4, 3, 5], d: [5, 3, 4] };
  it('Stableford with the tour points: the best score a hole counts', () => {
    const r = shambleBoard(holes, four, sc, base);
    // A: birdie 4 + par 2 + par 2 = 8. B: par 2 + par 2 + birdie 4 = 8.
    expect(r.lines.map((l) => l.total)).toEqual([8, 8]);
    expect(shambleMargin(base, r)).toBe(0);
  });
  it('best 2, total strokes and match play', () => {
    const two = shambleBoard(holes, four, sc, { ...base, balls: 2, scoring: 'stroke' });
    expect(two.lines.map((l) => [l.total, l.par])).toEqual([[3 + 4 + 3 + 4 + 5 + 6, 24], [4 + 5 + 3 + 3 + 4 + 5, 24]]);
    expect(shambleMargin({ ...base, balls: 2, scoring: 'stroke' }, two)).toBe(-1);
    const m = shambleBoard(holes, four, sc, { ...base, scoring: 'match' });
    // Hole 1 A wins (3 v 4), hole 2 halved, hole 3 B wins (5 v 4): all square.
    expect(m.match).toEqual({ status: 0, thru: 3 });
  });
  it('net uses the share of handicap; one team plays the course', () => {
    // c gets 75% of 4 = 3 strokes: holes 1-3 each get one; c's 4,3,5 become 3,2,4.
    const r = shambleBoard(holes, four, sc, { ...base, counts: 'net', strokes: { c: 4 } });
    expect(r.lines[1]!.total).toBe(4 + 4 + 4);
    const one = shambleBoard(holes, four, sc, { ...base, mode: 'one', scoring: 'stroke' });
    expect(one.lines).toHaveLength(1);
    expect(one.lines[0]!.total).toBe(3 + 3 + 4);
    expect(shambleMargin({ ...base, mode: 'one' }, one)).toBeNull();
  });
  it('a hole waits for every score; drives used come from the saved picks', () => {
    const r = shambleBoard(holes, four, { ...sc, d: [5, null, 4] }, base);
    expect(r.lines[1]!.holes).toEqual([2, null, 4]);
    expect(shambleDrives(holes, { ...base, driveUsed: { 'A:1': 'a' } }, r.lines[0]!)).toEqual(['a', '', '']);
  });
});

describe('teeing off on 10 (18 holes)', () => {
  const played = roundHoles(Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 })), 18, 10); // 10 to 18, then 1 to 9
  const ab = [{ id: 'a' }, { id: 'b' }];
  const on = (f: (hole: number) => number | null) => played.map((h) => f(h.number));
  const strokes = { a: 0, b: 0 };
  it('skins: decided from the first hole played, and carries follow the order played', () => {
    const s = { counts: 'gross' as const, carryover: true, money: 'per_skin' as const, strokes };
    const early = skinsBoard(played, ab, { a: on((h) => (h === 10 ? 3 : null)), b: on((h) => (h === 10 ? 4 : null)) }, s);
    expect(early.won).toEqual({ a: 1, b: 0 });
    // Tied on 10 to 18, then a alone wins hole 1: nine carried and its own.
    const all = skinsBoard(played, ab, { a: on((h) => (h === 1 ? 3 : 4)), b: on(() => 4) }, s);
    expect(all.won).toEqual({ a: 10, b: 0 });
    expect(all.carried).toBe(8);
  });
  it('Nassau: the first bet is the back nine, named for the holes it covers', () => {
    const [p] = nassauBoard(played, ab, { a: on((h) => (h >= 10 ? 3 : null)), b: on((h) => (h >= 10 ? 4 : null)) }, { format: 'match', counts: 'gross', presses: false, strokes });
    expect(p!.bets.map((b) => [b.name, b.from, b.to, b.status, b.done])).toEqual([['Back', 10, 18, 9, true], ['Front', 1, 9, 0, false], ['Total', 10, 9, 9, false]]);
  });
});
