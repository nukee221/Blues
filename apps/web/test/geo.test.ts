import { describe, expect, it } from 'vitest';
import { playsLike, yardsBetween } from '@/lib/geo';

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
