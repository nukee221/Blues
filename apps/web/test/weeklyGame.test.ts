import { describe, expect, it } from 'vitest';
import { addDays, dayText, gameDay, moneyList, payoutText, weeklyResults, type WeeklyEntry, type WeeklySettings } from '@/lib/weeklyGame';

const holes = Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 }));
const entry = (id: string, handicap: number | null, f: (h: number) => number | null): WeeklyEntry =>
  ({ id, name: id.toUpperCase(), handicap, holes, scores: holes.map((h) => f(h.number)) });
const base: WeeklySettings = { buyInCents: 1000, payout: 'skins', skinsShare: 50, places: [50, 30, 20], counts: 'gross', percent: 100, offLow: false };

describe('weekly game dates', () => {
  it('game day is today or the next one', () => {
    expect(gameDay(6, '2026-12-12')).toBe('2026-12-12'); // a Saturday
    expect(gameDay(6, '2026-12-08')).toBe('2026-12-12');
    expect(gameDay(2, '2026-12-09')).toBe('2026-12-15');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(dayText('2026-12-12')).toBe('Saturday, Dec 12');
  });
  it('describes the payout', () => {
    expect(payoutText(base)).toBe('Skins across all groups');
    expect(payoutText({ ...base, payout: 'places' })).toBe('Low top 3 (50/30/20)');
    expect(payoutText({ ...base, payout: 'both', skinsShare: 40 })).toBe('40% skins, 60% low top 3 (50/30/20)');
  });
});

describe('weekly results', () => {
  it('skins across the field: lowest alone wins; pot split by skins', () => {
    const r = weeklyResults([
      entry('a', 0, (h) => (h === 3 ? 3 : 4)),
      entry('b', 0, (h) => (h === 7 || h === 9 ? 3 : 4)),
      entry('c', 0, () => 4),
    ], base);
    expect(r.pot).toBe(3000);
    expect(r.totalSkins).toBe(3);
    expect(r.skinValue).toBe(1000);
    expect(r.winnings).toEqual({ a: 1000, b: 2000, c: 0 });
    expect(r.skins[2]).toEqual({ hole: 3, winner: 'a', score: 3 });
    expect(r.skins[0]!.winner).toBeNull();
    expect(r.done).toBe(true);
  });
  it('net strokes use the percent and off the low man across the whole field', () => {
    // b gets 18 strokes at 100%: a stroke on every hole, so b's 4s are net 3s and win every hole.
    const all4 = () => 4;
    expect(weeklyResults([entry('a', 0, all4), entry('b', 18, all4)], { ...base, counts: 'net' }).lines[0]).toMatchObject({ id: 'b', skins: 18 });
    // At 50%, b gets 9 strokes: holes 1–9 go to b, 10–18 tie.
    const half = weeklyResults([entry('a', 0, all4), entry('b', 18, all4)], { ...base, counts: 'net', percent: 50 });
    expect(half.winnings.b).toBe(2000);
    expect(half.totalSkins).toBe(9);
    // Off the low man: a 10 and a 12 play off 0 and 2.
    const off = weeklyResults([entry('a', 10, all4), entry('b', 12, all4)], { ...base, counts: 'net', offLow: true });
    expect(off.skins.filter((x) => x.winner === 'b').map((x) => x.hole)).toEqual([1, 2]);
  });
  it('low places with ties split the places', () => {
    const r = weeklyResults([
      entry('a', 0, () => 4), entry('b', 0, () => 4), entry('c', 0, (h) => (h === 1 ? 5 : 4)), entry('d', 0, () => 5),
    ], { ...base, payout: 'places' });
    expect(r.pot).toBe(4000);
    // a and b tie for 1st: (50 + 30)% of 4000 split = 1600 each; c is 3rd: 800.
    expect(r.winnings).toEqual({ a: 1600, b: 1600, c: 800, d: 0 });
    expect(r.lines.map((l) => [l.id, l.position, l.tied])).toEqual([['a', 1, true], ['b', 1, true], ['c', 3, false], ['d', 4, false]]);
  });
  it('places only pay finished rounds; fewer finishers share the places that exist', () => {
    const r = weeklyResults([entry('a', 0, () => 4), entry('b', 0, (h) => (h <= 9 ? 3 : null))], { ...base, payout: 'places' });
    expect(r.winnings).toEqual({ a: 2000, b: 0 });
    expect(r.lines.map((l) => l.id)).toEqual(['a', 'b']);
    expect(r.done).toBe(false);
  });
  it('both: the share goes to skins; with no skins, it all goes to places', () => {
    const r = weeklyResults([entry('a', 0, (h) => (h === 1 ? 3 : 4)), entry('b', 0, () => 4)], { ...base, payout: 'both', skinsShare: 50, places: [100] });
    expect(r.winnings).toEqual({ a: 2000, b: 0 });
    const none = weeklyResults([entry('a', 0, () => 4), entry('b', 0, () => 4), entry('c', 0, (h) => (h === 1 ? 5 : 4))], { ...base, payout: 'both', places: [100] });
    expect(none.placesPot).toBe(3000);
    expect(none.winnings).toEqual({ a: 1500, b: 1500, c: 0 });
  });
  it('left early: no place money even with every score, skins on the holes they played stay, and the week can still be done (HQ #34)', () => {
    const gone = { ...entry('b', 0, () => 3), left: true };
    const r = weeklyResults([entry('a', 0, () => 4), gone], { ...base, payout: 'places', places: [100] });
    expect(r.winnings.b).toBe(0);
    expect(r.lines.find((x) => x.id === 'a')).toMatchObject({ position: 1 });
    expect(r.done).toBe(true);
    expect(weeklyResults([entry('a', 0, () => 4), gone], base).lines.find((x) => x.id === 'b')).toMatchObject({ skins: 18, position: null });
  });
  it('skins only with no skins won gives the money back', () => {
    const r = weeklyResults([entry('a', 0, () => 4), entry('b', 0, () => 4)], base);
    expect(r.winnings).toEqual({ a: 1000, b: 1000 });
  });
  it('a member signed up with no round yet is in the pot but not the low man', () => {
    const r = weeklyResults([entry('a', 10, () => 4), entry('b', 12, () => 4), { id: 'c', name: 'C', handicap: null, holes: [], scores: [] }], { ...base, counts: 'net', offLow: true });
    expect(r.pot).toBe(3000);
    expect(r.skins.filter((x) => x.winner === 'b').map((x) => x.hole)).toEqual([1, 2]);
    expect(r.lines.at(-1)).toMatchObject({ id: 'c', thru: 0, position: null });
  });
  it('every cent is paid', () => {
    const r = weeklyResults([entry('a', 0, (h) => (h <= 2 ? 3 : 4)), entry('b', 0, (h) => (h === 3 ? 3 : 4)), entry('c', 0, () => 4)], base);
    expect(r.winnings.a! + r.winnings.b! + r.winnings.c!).toBe(3000);
    expect(r.winnings).toEqual({ a: 2000, b: 1000, c: 0 });
  });
  it('season money list nets out the buy-ins', () => {
    const rows = moneyList([
      { buyInCents: 1000, lines: [{ id: 'a', name: 'A', cents: 3000 }, { id: 'b', name: 'B', cents: 0 }, { id: 'c', name: 'C', cents: 0 }] },
      { buyInCents: 1000, lines: [{ id: 'b', name: 'B', cents: 2000 }, { id: 'a', name: 'A', cents: 0 }] },
    ]);
    expect(rows).toEqual([
      { id: 'a', name: 'A', played: 2, won: 3000, net: 1000 },
      { id: 'b', name: 'B', played: 2, won: 2000, net: 0 },
      { id: 'c', name: 'C', played: 1, won: 0, net: -1000 },
    ]);
  });
});
