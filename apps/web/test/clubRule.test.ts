import { describe, expect, it } from 'vitest';
import { clubRule } from '@/lib/clubRule';

describe('club rule', () => {
  it('a 4-club event reads as an honor rule', () => {
    expect(clubRule(4)).toBe('4-club event: each player may carry only 4 clubs. Honor rule.');
  });
  it('no limit: nothing to show', () => {
    expect(clubRule(null)).toBeNull();
    expect(clubRule(undefined)).toBeNull();
  });
});

describe('tee-sheet email', () => {
  it('shows the club rule when the event has one', async () => {
    const { renderTeeSheetEmail } = await import('@/emails/teeSheet');
    const base = { playerName: 'Tom', eventName: 'Hackers Cup', roundNumber: 1, roundDate: 'Sat May 15', teeTime: '9:00 AM', startHole: 1, groupMates: [], code: 'ABCD', link: 'https://x/c/ABCD' };
    expect(renderTeeSheetEmail({ ...base, clubRule: clubRule(4) })).toContain('4-club event: each player may carry only 4 clubs. Honor rule.');
    expect(renderTeeSheetEmail(base)).not.toContain('-club event');
  });
});
