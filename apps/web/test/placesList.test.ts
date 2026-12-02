import { describe, expect, it } from 'vitest';
import { parsePlaces } from '@/lib/placesList';
import { parsePointsList, withPointsOptions } from '@/lib/pointsOptions';
import { cupEvent } from '@/lib/teamCup';

describe('places typed in', () => {
  it('reads "1st Name", "T3 Name", "Name 2nd", "Name, T11"; skips NA; flags the rest', () => {
    const r = parsePlaces('1st Josh Uberroth\nZach Gruman 2nd\nT3 Matt Bowen\n3. Shannon Hagarty\nIan Wagner, T11\nNA Matt Brittain\nPayton Brown NA\nno place here\n');
    expect(r.places).toEqual([
      { name: 'Josh Uberroth', position: 1 }, { name: 'Zach Gruman', position: 2 }, { name: 'Matt Bowen', position: 3 },
      { name: 'Shannon Hagarty', position: 3 }, { name: 'Ian Wagner', position: 11 },
    ]);
    expect(r.skipped).toEqual(['Matt Brittain', 'Payton Brown']);
    expect(r.bad).toEqual(['no place here']);
  });
  it('a places sheet reads as a Places table', () => {
    const e = cupEvent({ title: '2023 Masters', date: '2023-04-08', kind: 'places', teams: [], places: '1st A One\nT2 B Two\nT2 C Three' });
    expect(e.tables[0]).toEqual({ name: 'Places', header: ['Player', 'Place'], rows: [['A One', '1'], ['B Two', '2'], ['C Three', '2']] });
  });
});

describe('points options', () => {
  it('double points, team plus individual added up, or none', () => {
    const team = [{ playerId: 'a', points: 330 }, { playerId: 'b', points: 115 }];
    const ind = [{ playerId: 'a', points: 100 }, { playerId: 'b', points: 63.6 }, { playerId: 'c', points: 15 }];
    expect(withPointsOptions(team, ind, {})).toEqual([{ playerId: 'a', points: 430 }, { playerId: 'b', points: 178.6 }, { playerId: 'c', points: 15 }]);
    expect(withPointsOptions(team, [], { multiplier: '2' })).toEqual([{ playerId: 'a', points: 660 }, { playerId: 'b', points: 230 }]);
    expect(withPointsOptions(team, ind, { noPoints: true })).toEqual([]);
  });
  it('a points list', () => {
    expect(parsePointsList('330, 110 90;70')).toEqual([330, 110, 90, 70]);
    expect(parsePointsList('  ')).toBeNull();
    expect(() => parsePointsList('330, lots')).toThrow();
  });
});
