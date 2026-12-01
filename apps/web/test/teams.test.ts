import { describe, expect, it } from 'vitest';
import { drawTeams, drawWithPicks, teamName } from '@/lib/teams';

const field = [
  { id: 'a', index: 2 }, { id: 'b', index: 5 }, { id: 'c', index: 9 },
  { id: 'd', index: 12 }, { id: 'e', index: 16 }, { id: 'f', index: 20 },
];

describe('drawing teams', () => {
  it('balanced pairs: best with worst, so teams come out even', () => {
    expect(drawTeams(field, 2, 'balanced')).toEqual([['a', 'f'], ['b', 'e'], ['c', 'd']]);
  });
  it('random: every player once, teams of the chosen size', () => {
    const t = drawTeams(field, 2, 'random', () => 0.3);
    expect(t.map((x) => x.length)).toEqual([2, 2, 2]);
    expect(t.flat().sort()).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
  });
  it('teams of 4 with an odd number: one team is a player short', () => {
    const t = drawTeams([...field, { id: 'g', index: 25 }], 4, 'balanced');
    expect(t.map((x) => x.length)).toEqual([4, 3]);
  });
});

describe('team names', () => {
  it('last names joined, like Smith/Edwards', () => {
    expect(teamName(['Tom Smith', 'Rick Edwards'])).toBe('Smith/Edwards');
    expect(teamName(['Cher'])).toBe('Cher');
    expect(teamName([])).toBe('Team');
  });
});

describe("drawing with players' picks", () => {
  it('keeps each pick together; everyone else is balanced', () => {
    // a picked e (would normally be with f); c and d picked each other
    const { teams, unmet } = drawWithPicks(field, 2, [{ player: 'a', partner: 'e' }, { player: 'c', partner: 'd' }, { player: 'd', partner: 'c' }]);
    expect(unmet).toEqual([]);
    const together = (x: string, y: string) => teams.some((t) => t.includes(x) && t.includes(y));
    expect(together('a', 'e')).toBe(true);
    expect(together('c', 'd')).toBe(true);
    expect(teams.flat().sort()).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
  });
  it('a pick that cannot be met is reported (two players picked the same partner)', () => {
    const { unmet } = drawWithPicks(field, 2, [{ player: 'a', partner: 'f' }, { player: 'b', partner: 'f' }]);
    expect(unmet).toHaveLength(1);
  });
});
