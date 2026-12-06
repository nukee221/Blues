import { describe, expect, it } from 'vitest';
import { movePlayer, type EditorGroup } from '@/components/TeeSheetEditor';

const g = (ids: string[], scorer: string | null = null): EditorGroup => ({ teeTime: '08:00', startHole: 1, playerIds: ids, scorerPlayerId: scorer });

describe('movePlayer (drag and drop on the tee sheet)', () => {
  const groups = [g(['a', 'b', 'c'], 'a'), g(['d', 'e'], 'e')];

  it('moves a player to another group, last in it; a scorer who leaves is cleared', () => {
    const out = movePlayer(groups, 'a', 1);
    expect(out.map((x) => x.playerIds)).toEqual([['b', 'c'], ['d', 'e', 'a']]);
    expect(out[0]!.scorerPlayerId).toBeNull();
    expect(out[1]!.scorerPlayerId).toBe('e');
  });

  it('dropped on a player in another group: the two swap places', () => {
    const out = movePlayer(groups, 'b', 1, 'd');
    expect(out.map((x) => x.playerIds)).toEqual([['a', 'd', 'c'], ['b', 'e']]);
    expect(out.map((x) => x.scorerPlayerId)).toEqual(['a', 'e']);
  });

  it('an unassigned player dropped on a grouped player takes their place', () => {
    const out = movePlayer(groups, 'z', 0, 'c');
    expect(out.map((x) => x.playerIds)).toEqual([['a', 'b', 'z'], ['d', 'e']]);
  });

  it('out of groups; dropped on a player in the same group is a move, not a swap', () => {
    expect(movePlayer(groups, 'e', -1).map((x) => x.playerIds)).toEqual([['a', 'b', 'c'], ['d']]);
    expect(movePlayer(groups, 'a', 0, 'b').map((x) => x.playerIds)).toEqual([['b', 'c', 'a'], ['d', 'e']]);
  });
});
