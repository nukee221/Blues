import { describe, expect, it } from 'vitest';
import { suggestPeople } from '@/lib/suggestions';

describe('people you may know', () => {
  const names: Record<string, string> = { a: 'Abe', b: 'Bo', c: 'Cy', d: 'Di', me: 'Me' };
  it('ranks by the strongest links; skips me and people I follow; reasons in a fixed order', () => {
    const links = [
      { playerId: 'a', reason: 'event' as const },
      { playerId: 'b', reason: 'club' as const },
      { playerId: 'b', reason: 'event' as const },
      { playerId: 'c', reason: 'group' as const },
      { playerId: 'c', reason: 'group' as const },
      { playerId: 'd', reason: 'team' as const },
      { playerId: 'me', reason: 'club' as const },
      { playerId: 'x', reason: 'group' as const },
    ];
    const out = suggestPeople('me', new Set(['x']), links, (id) => names[id] ?? id);
    expect(out).toEqual([
      { playerId: 'c', reasons: ['group'] }, // 3, played together twice
      { playerId: 'd', reasons: ['team'] }, // 3, a teammate once
      { playerId: 'b', reasons: ['club', 'event'] }, // 3, never played together
      { playerId: 'a', reasons: ['event'] },
    ]);
  });
});
