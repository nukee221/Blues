import { describe, expect, it } from 'vitest';
import { draftState, snakeTeam } from '../src/ryderCup';

describe('Ryder Cup snake draft', () => {
  it('first team picks 1st, the other 2nd and 3rd, then 4th and 5th back to the first …', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((n) => snakeTeam(n, 'red'))).toEqual(['red', 'blue', 'blue', 'red', 'red', 'blue', 'blue', 'red']);
    expect(snakeTeam(1, 'blue')).toBe('blue');
    expect(snakeTeam(2, 'blue')).toBe('red');
  });
  it('state: captains on their teams, who is on the clock, who is left; done when everyone is picked', () => {
    const field = ['rc', 'bc', 'p1', 'p2', 'p3', 'p4'];
    const captains = { red: 'rc', blue: 'bc' };
    let s = draftState(field, captains, [], 'red');
    expect([s.red, s.blue, s.available.length, s.nextPick, s.onClock, s.done]).toEqual([['rc'], ['bc'], 4, 1, 'red', false]);
    s = draftState(field, captains, [{ playerId: 'p1', team: 'red', pickNo: 1 }, { playerId: 'p2', team: 'blue', pickNo: 2 }], 'red');
    expect([s.nextPick, s.onClock, s.available]).toEqual([3, 'blue', ['p3', 'p4']]);
    s = draftState(field, captains, [
      { playerId: 'p1', team: 'red', pickNo: 1 }, { playerId: 'p2', team: 'blue', pickNo: 2 },
      { playerId: 'p3', team: 'blue', pickNo: 3 }, { playerId: 'p4', team: 'red', pickNo: 4 },
    ], 'red');
    expect([s.done, s.onClock, s.red, s.blue]).toEqual([true, null, ['rc', 'p1', 'p4'], ['bc', 'p2', 'p3']]);
  });
});
