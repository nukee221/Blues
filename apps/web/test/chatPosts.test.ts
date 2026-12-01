import { describe, expect, it } from 'vitest';
import { podium } from '@/lib/chatPosts';

describe('chat podium line', () => {
  it('top three by points', () => {
    expect(podium([{ name: 'Wood', points: 75 }, { name: 'Smith', points: 500 }, { name: 'Edwards', points: 112.5 }, { name: 'King', points: 10 }]))
      .toBe('1. Smith 500 · 2. Edwards 112.5 · 3. Wood 75');
  });
});
