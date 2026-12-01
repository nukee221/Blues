import { describe, expect, it } from 'vitest';
import { copyName, eventCopy } from '@/lib/eventCopy';

describe('copy an event', () => {
  const src = {
    id: 'old', name: 'Hackers Cup', season_id: 's2026', status: 'final', registration_deadline: '2026-05-01T17:00:00Z',
    event_type: 'regular', format: 'stroke', handicap_mode: 'net', allowance_pct: 75, scoring: 'shamble',
    stableford_points: { albatross: 8, eagle: 6, birdie: 4, par: 2, bogey: 1, double: 0, worse: 0 }, scores_per_hole: 1,
    team_points: 'average', club_limit: 4, team_size: 2, created_at: 'x',
  };
  it('keeps how the event is played; a new draft in the chosen season, no dates', () => {
    const { fields } = eventCopy(src, [], 's2027');
    expect(fields).toMatchObject({
      name: 'Hackers Cup (copy)', season_id: 's2027', status: 'draft', registration_deadline: null,
      scoring: 'shamble', allowance_pct: 75, club_limit: 4, team_size: 2, stableford_points: src.stableford_points,
    });
    expect(fields).not.toHaveProperty('id');
    expect(fields).not.toHaveProperty('created_at');
  });
  it('copies the event’s own rounds (tees, no dates), not per-match bracket rounds', () => {
    const { rounds } = eventCopy(src, [
      { round_number: 2, tee_id: 't2', kind: 'stroke' },
      { round_number: 1, tee_id: 't1', kind: 'stroke' },
      { round_number: 3, tee_id: 't1', kind: 'match' },
    ], 's2027');
    expect(rounds).toEqual([
      { round_number: 1, tee_id: 't1', kind: 'stroke', play_date: null },
      { round_number: 2, tee_id: 't2', kind: 'stroke', play_date: null },
    ]);
  });
  it('long names still fit', () => {
    expect(copyName('x'.repeat(90)).length).toBe(80);
  });
});
