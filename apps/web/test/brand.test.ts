import { describe, expect, it } from 'vitest';
import { splitGolf } from '@/lib/brand';

describe('splitGolf', () => {
  it('finds the word Golf to draw in gold', () => {
    expect(splitGolf('Huntsville Golf Tour')).toEqual(['Huntsville ', 'Golf', ' Tour']);
    expect(splitGolf('Golf Format Club')).toEqual(['', 'Golf', ' Format Club']);
  });
  it('leaves names without it alone, and does not match inside a word', () => {
    expect(splitGolf('Monday Skins Club')).toEqual(['Monday Skins Club', '', '']);
    expect(splitGolf('Golfers United')).toEqual(['Golfers United', '', '']);
  });
});
