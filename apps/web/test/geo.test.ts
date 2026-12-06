import { describe, expect, it } from 'vitest';
import { gpsReading, playsLike, yardsBetween } from '@/lib/geo';

describe('geo', () => {
  it('measures Goose Pond Lake hole 12 (tee T31 to green G17) close to its 367-yard card', () => {
    const y = yardsBetween({ lat: 34.5864746, lon: -86.0804443 }, { lat: 34.5835868, lon: -86.0814926 });
    expect(Math.round(y)).toBeGreaterThanOrEqual(364);
    expect(Math.round(y)).toBeLessThanOrEqual(370);
  });
  it('plays a yard longer for every 3 feet uphill', () => {
    expect(playsLike(172, -24.2)).toBe(164);
    expect(playsLike(350, 20.2)).toBe(357);
    expect(playsLike(150, 0)).toBe(150);
  });
});

describe('gpsReading', () => {
  // Goose Pond Lake hole 8: tee 642.3 ft, green 618.1 ft, 172 yds.
  const geo = { tee: { lat: 34.5896688, lon: -86.0759342, elevFt: 642.3 }, green: { lat: 34.5883253, lon: -86.0764616, elevFt: 618.1 } };
  it('on the tee: full drop', () => {
    expect(gpsReading(geo.tee, geo)).toEqual({ toGreen: 172, playsLike: 164, teeToGreen: 172 });
  });
  it('halfway: half the drop is left', () => {
    const mid = { lat: (geo.tee.lat + geo.green.lat) / 2, lon: (geo.tee.lon + geo.green.lon) / 2 };
    const r = gpsReading(mid, geo)!;
    expect(r.toGreen).toBe(86);
    expect(r.playsLike).toBe(82);
  });
  it('no green, no reading; no heights, no plays-like', () => {
    expect(gpsReading(geo.tee, { tee: geo.tee })).toBeNull();
    expect(gpsReading(geo.tee, { green: { ...geo.green, elevFt: null } })!.playsLike).toBeNull();
  });
});
