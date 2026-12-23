import { describe, expect, it } from 'vitest';
import { accYards, clubDistance } from '@/lib/clubDistance';

// Colonial hole 3 (Stephen, Dec 2026): the hole is mapped at 200, the golfer stood at 160 and was told a 200-yard club.
const at160 = { toGreen: 160, playsLike: null, teeToGreen: 200 };
const ask = (p: Partial<Parameters<typeof clubDistance>[0]> = {}) => clubDistance({ reading: at160, accM: 5, weak: false, onTee: true, ...p });

describe('clubDistance: which yards the club advice uses', () => {
  it('uses the live distance on the tee, not the mapped length', () => {
    expect(ask()).toEqual({ yards: 160, from: 'live', tee: true });
  });
  it('uses plays-like when the heights are known, on the tee and in the fairway', () => {
    const reading = { ...at160, playsLike: 166 };
    expect(ask({ reading })).toEqual({ yards: 166, from: 'live', tee: true });
    expect(ask({ reading, onTee: false })).toEqual({ yards: 166, from: 'live', tee: false });
  });
  it('15 m is good enough; 16 m is not', () => {
    expect(ask({ accM: 15 })).toMatchObject({ yards: 160 });
    expect(ask({ accM: 16 })).toEqual({ unsure: 'rough' });
  });
  it('no accuracy from the phone is not taken as perfect', () => {
    for (const accM of [null, 0, -1, NaN]) expect(ask({ accM })).toEqual({ unsure: 'unknown' });
  });
  it('a weak or old signal gives no club, however good the last fix was', () => {
    expect(ask({ weak: true })).toEqual({ unsure: 'weak' });
  });
  it('before the first fix, or more than 700 yards away, uses the mapped tee and says so', () => {
    const map = { yards: 200, from: 'map', tee: true };
    expect(ask({ reading: null, mapped: 200, accM: null })).toEqual(map);
    expect(ask({ reading: { ...at160, toGreen: 1760 }, onTee: false })).toEqual(map);
    expect(ask({ reading: { ...at160, toGreen: 700 }, onTee: false })).toMatchObject({ yards: 700, from: 'live' });
  });
  it('no tee mapped and no fix: nothing to say', () => {
    expect(ask({ reading: null, mapped: null })).toBeNull();
    expect(ask({ reading: { toGreen: 1760, playsLike: null, teeToGreen: null } })).toBeNull();
  });
  it('the accuracy in words is the same number as the ± line', () => {
    expect([0, 5, 15, 16, 23].map(accYards)).toEqual([1, 5, 16, 17, 25]);
  });
});
