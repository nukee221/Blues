import { describe, expect, it } from 'vitest';
import { encodeInk, inkPath, validInk } from '@/lib/signatureInk';

describe('signature ink', () => {
  it('encodes strokes as whole-number points, clamped to the 600×200 box', () => {
    expect(encodeInk([[{ x: 10.4, y: 20.6 }, { x: 700, y: -5 }], [{ x: 3, y: 4 }]])).toBe('M10,21L600,0M3,4');
  });
  it('a real signature needs at least 8 points and only that format', () => {
    expect(validInk('M1,1L2,2L3,3L4,4L5,5L6,6L7,7L8,8')).toBe(true);
    expect(validInk('M1,1L2,2')).toBe(false);
    expect(validInk('')).toBe(false);
    expect(validInk('M1,1L2,2L3,3L4,4L5,5L6,6L7,7L8,8"><script>')).toBe(false);
  });
  it('draws as an SVG path', () => {
    expect(inkPath('M1,2L3,4')).toBe('M1 2 L3 4 ');
  });
});
