import { describe, expect, it } from 'vitest';
import { parseSpot } from '@/lib/pasteSpot';

describe('parseSpot: a spot copied from Google Maps', () => {
  it('reads the numbers a long-press copies', () => {
    expect(parseSpot('8.95251, -79.63702')).toEqual({ lat: 8.95251, lon: -79.63702 });
    expect(parseSpot('  8.95251,-79.63702 ')).toEqual({ lat: 8.95251, lon: -79.63702 });
  });
  it('reads degrees, minutes and seconds', () => {
    const p = parseSpot('8°57\'09.0"N 79°38\'13.3"W')!;
    expect(p.lat).toBeCloseTo(8.9525, 4);
    expect(p.lon).toBeCloseTo(-79.63703, 4);
  });
  it('reads a Google Maps link', () => {
    expect(parseSpot('https://www.google.com/maps/place/8%C2%B057/@8.95251,-79.63702,17z')).toEqual({ lat: 8.95251, lon: -79.63702 });
    expect(parseSpot('https://maps.google.com/?q=8.95251,-79.63702')).toEqual({ lat: 8.95251, lon: -79.63702 });
  });
  it('refuses anything that is not a spot on Earth', () => {
    expect(parseSpot('')).toBeNull();
    expect(parseSpot('hole 3 tee')).toBeNull();
    expect(parseSpot('95.1, -79.6')).toBeNull();
    expect(parseSpot('8.9, -190')).toBeNull();
    expect(parseSpot('8, -79')).toBeNull(); // too rough to be a tee or green
  });
});
