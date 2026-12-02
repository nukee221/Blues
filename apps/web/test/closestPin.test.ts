import { describe, expect, it } from 'vitest';
import { ctpLeaders, formatDistance } from '@/lib/closestPin';

describe('closest to the pin', () => {
  it('formats feet and inches', () => {
    expect([formatDistance(100), formatDistance(11), formatDistance(144)]).toEqual(['8 ft 4 in', '11 in', '12 ft']);
  });
  it('shortest distance wins each hole; a tie goes to the one entered first', () => {
    const m = (groupId: string, hole: number, playerId: string, inches: number, t: string) => ({ groupId, hole, playerId, inches, updatedAt: t });
    const l = ctpLeaders([m('g1', 3, 'a', 90, '2027-01-01T10:00'), m('g2', 3, 'b', 60, '2027-01-01T11:00'), m('g3', 3, 'c', 60, '2027-01-01T12:00'), m('g1', 7, 'd', 200, '2027-01-01T10:30')]);
    expect([l.get(3)!.playerId, l.get(7)!.playerId, l.has(12)]).toEqual(['b', 'd', false]);
  });
});
