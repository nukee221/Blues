import { describe, expect, it } from 'vitest';
import { checkInList, strokeDots } from '@/lib/printSheets';

const holes = Array.from({ length: 18 }, (_, i) => ({ strokeIndex: i + 1 }));

describe('print sheets', () => {
  it('stroke dots: one on the hardest holes up to the playing handicap; two past 18; none in gross', () => {
    const d = strokeDots([{ id: 'a', name: 'A', playing: 3 }, { id: 'b', name: 'B', playing: 20 }], holes, false);
    expect(d.a!.slice(0, 4)).toEqual([1, 1, 1, 0]);
    expect(d.b!.slice(0, 3)).toEqual([2, 2, 1]);
    expect(strokeDots([{ id: 'a', name: 'A', playing: 3 }], holes, true).a!.every((x) => x === 0)).toBe(true);
  });
  it('check-in list: everyone A–Z with their group', () => {
    const rows = checkInList([
      { label: 'Group 1', teeTime: '8:00 AM', startHole: 1, code: null, players: [{ id: '1', name: 'Zed', playing: 4 }] },
      { label: 'Group 2', teeTime: '8:10 AM', startHole: 1, code: null, players: [{ id: '2', name: 'Abe', playing: 9 }] },
    ]);
    expect(rows.map((r) => [r.name, r.group])).toEqual([['Abe', 'Group 2'], ['Zed', 'Group 1']]);
  });
});
