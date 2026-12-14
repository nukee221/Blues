import { describe, expect, it } from 'vitest';
import { chatText, followRoundText, followWinText, matchReminderText, reminderText, resultText, teeSheetText } from '@/lib/notifyText';

describe('notification text', () => {
  it('tee sheet names the partners', () => {
    expect(teeSheetText('Masters', '8:10', ['Dave', 'Terry'])).toEqual({ title: 'Masters', body: 'Masters: you tee off 8:10 with Dave and Terry' });
    expect(teeSheetText('Masters', '8:10', ['Dave', 'Terry', 'Mike']).body).toBe('Masters: you tee off 8:10 with Dave, Terry and Mike');
  });
  it('tee sheet with nobody else in the group', () => {
    expect(teeSheetText('Masters', '8:10', []).body).toBe('Masters: you tee off 8:10');
  });
  it('reminder says tomorrow, the time and the course', () => {
    expect(reminderText('Masters', '8:10', 'Hampton Cove')).toEqual({ title: 'Masters tomorrow', body: 'You tee off 8:10 at Hampton Cove' });
  });
  it('reminder before groups, or on the day', () => {
    expect(reminderText('Masters', null, 'Hampton Cove')).toEqual({ title: 'Masters tomorrow', body: 'You play at Hampton Cove' });
    expect(reminderText('Masters', '8:10', null, 'today').title).toBe('Masters today');
    expect(reminderText('Masters', '8:10', null, 'today').body).toBe('You tee off 8:10');
  });
  it('bracket match reminder names the match and the opponent', () => {
    expect(matchReminderText('Match Play Cup', 'Round 2, match 3', 'Dave Smith')).toEqual({ title: 'Match Play Cup tomorrow', body: 'Round 2, match 3 vs Dave Smith' });
  });
  it('result gives the place and points', () => {
    expect(resultText('Masters', 3, 40)).toEqual({ title: 'Masters is final', body: 'Masters is final: you finished 3rd, 40 points' });
    expect(resultText('Masters', 1, 100).body).toBe('Masters is final: you finished 1st, 100 points');
    expect(resultText('Masters', 12, 1).body).toBe('Masters is final: you finished 12th, 1 point');
  });
  it('chat body over 120 characters is cut with an ellipsis', () => {
    const t = chatText('Dave', 'x'.repeat(200));
    expect(t.title).toBe('Dave in Chat');
    expect(t.body).toHaveLength(120);
    expect(t.body.endsWith('…')).toBe(true);
    expect(chatText('Dave', 'Who has a 4th?').body).toBe('Who has a 4th?');
  });
  it('followed player texts', () => {
    expect(followRoundText('Dave Smith', 'Hampton Cove', 78)).toEqual({ title: 'Dave Smith posted a round', body: 'Dave Smith shot 78 at Hampton Cove' });
    expect(followWinText('Dave Smith', 'Masters')).toEqual({ title: 'Dave Smith won', body: 'Dave Smith won the Masters' });
  });
});
