import { describe, expect, it } from 'vitest';
import { isFollowed } from '@/lib/followStrip';

describe('followed rows', () => {
  const f = new Set(['a']);
  it('a followed player, or a team with one on it', () => {
    expect(isFollowed({ playerId: 'a' }, f)).toBe(true);
    expect(isFollowed({ playerId: 'b' }, f)).toBe(false);
    expect(isFollowed({ playerId: 'team1', members: [{ playerId: 'x' }, { playerId: 'a' }] }, f)).toBe(true);
  });
});
