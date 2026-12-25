import { describe, expect, it } from 'vitest';
import { calendarLinks, calendarPath, calendarPlayer, scheduleIcs, type CalendarEvent } from '@/lib/calendarFeed';
import { isPublicPath } from '@/lib/publicPaths';

const secret = 'made-up-test-secret';
const me = '3f2b8c1e-0d4a-4b6f-9a77-5f0d1c2b3a49';
const now = new Date('2026-12-25T18:00:00Z');
const ev = (o: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: 'e1', name: 'Spring Open', status: 'published', cancelledAt: null,
  rounds: [{ id: 'r1', number: 1, date: '2027-03-31', cancelledAt: null, note: null, course: 'Cherokee Ridge' }], ...o,
});
const ics = (...events: CalendarEvent[]) => scheduleIcs(events, 'https://golf.example', now);
const lines = (text: string) => text.replace(/\r\n /g, '').split('\r\n');

describe('the private calendar link', () => {
  it('names one player, and a changed or made-up link is refused', () => {
    const path = calendarPath(me, secret);
    const token = path.replace('/calendar/', '');
    expect(calendarPlayer(token, secret)).toBe(me);
    expect(calendarPlayer(token, 'another-secret')).toBeNull();
    expect(calendarPlayer(token.replace('3f2b', '3f2c'), secret)).toBeNull();
    for (const bad of ['', 'x', `${me}.ics`, `${me}.`, `${me}.short.ics`]) expect(calendarPlayer(bad, secret)).toBeNull();
  });
  it('opens without signing in: a phone’s calendar cannot sign in', () => {
    expect(isPublicPath(calendarPath(me, secret))).toBe(true);
  });
  it('gives a link for iPhone and Mac, one for Google Calendar, and one to copy', () => {
    const l = calendarLinks('https://golf.example', '/calendar/abc.ics');
    expect(l.apple).toBe('webcal://golf.example/calendar/abc.ics');
    expect(l.google).toBe('https://calendar.google.com/calendar/r?cid=webcal%3A%2F%2Fgolf.example%2Fcalendar%2Fabc.ics');
    expect(l.copy).toBe('https://golf.example/calendar/abc.ics');
  });
});

describe('the schedule as a calendar', () => {
  it('has one all-day entry per round, ending the next day, with the course and a link', () => {
    const l = lines(ics(ev()));
    expect(l[0]).toBe('BEGIN:VCALENDAR');
    expect(l).toContain('DTSTART;VALUE=DATE:20270331');
    expect(l).toContain('DTEND;VALUE=DATE:20270401');
    expect(l).toContain('SUMMARY:Spring Open');
    expect(l).toContain('LOCATION:Cherokee Ridge');
    expect(l).toContain('URL:https://golf.example/events/e1');
    expect(l).toContain('UID:r1@golf.example');
    expect(l.slice(-2)).toEqual(['END:VCALENDAR', '']);
  });
  it('names the round only when the event has more than one', () => {
    const two = ev({ rounds: [ev().rounds[0]!, { ...ev().rounds[0]!, id: 'r2', number: 2, date: '2027-04-01' }] });
    expect(lines(ics(two)).filter((x) => x.startsWith('SUMMARY'))).toEqual(['SUMMARY:Spring Open: Round 1', 'SUMMARY:Spring Open: Round 2']);
  });
  it('leaves out drafts and rounds with no date yet', () => {
    expect(ics(ev({ status: 'draft' }))).not.toContain('VEVENT');
    expect(ics(ev({ rounds: [{ ...ev().rounds[0]!, date: null }] }))).not.toContain('VEVENT');
  });
  it('marks a cancelled event or round, in words too', () => {
    for (const e of [ev({ cancelledAt: '2027-03-01T00:00:00Z' }), ev({ rounds: [{ ...ev().rounds[0]!, cancelledAt: '2027-03-01T00:00:00Z' }] })]) {
      expect(lines(ics(e))).toEqual(expect.arrayContaining(['STATUS:CANCELLED', 'SUMMARY:Cancelled: Spring Open']));
    }
  });
  it('keeps the same entry when a round moves, so the phone moves it', () => {
    const moved = lines(ics(ev({ rounds: [{ ...ev().rounds[0]!, date: '2027-04-07', note: 'Moved from Mar 31 (rain)' }] })));
    expect(moved).toEqual(expect.arrayContaining(['UID:r1@golf.example', 'DTSTART;VALUE=DATE:20270407', 'DESCRIPTION:Moved from Mar 31 (rain)']));
  });
  it('is safe with commas, new lines and long or accented names (no line over 75 bytes)', () => {
    const name = `Señor’s Cup, North; South\\East\nEND:VEVENT ${'ñ'.repeat(80)}`;
    const text = ics(ev({ name }));
    expect(lines(text)).toContain(`SUMMARY:Señor’s Cup\\, North\\; South\\\\East\\nEND:VEVENT ${'ñ'.repeat(80)}`);
    for (const l of text.split('\r\n')) expect(Buffer.byteLength(l)).toBeLessThanOrEqual(75);
    expect(text.split('\r\n').filter((l) => l === 'END:VEVENT')).toHaveLength(1);
  });
});
