import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * The tour schedule as a calendar a phone can subscribe to. A calendar app cannot sign in, so each player has a private
 * link: their id and a signature only the server can make. It gives event names, dates and courses, nothing about people.
 */
export type CalendarRound = { id: string; number: number; date: string | null; cancelledAt: string | null; note: string | null; course: string | null };
export type CalendarEvent = { id: string; name: string; status: string; cancelledAt: string | null; rounds: CalendarRound[] };

const sign = (playerId: string, secret: string) => createHmac('sha256', secret).update(`calendar:v1:${playerId}`).digest('base64url').slice(0, 32);

export const calendarPath = (playerId: string, secret: string) => `/calendar/${playerId}.${sign(playerId, secret)}.ics`;

/** The player a link was made for, or null when it is not one of ours. */
export function calendarPlayer(token: string, secret: string): string | null {
  const m = /^([0-9a-f-]{36})\.([\w-]{32})\.ics$/.exec(token);
  if (!m) return null;
  return timingSafeEqual(Buffer.from(m[2]!), Buffer.from(sign(m[1]!, secret))) ? m[1]! : null;
}

export function calendarLinks(origin: string, path: string) {
  const copy = `${origin}${path}`;
  const apple = copy.replace(/^https?:/, 'webcal:');
  return { apple, google: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(apple)}`, copy };
}

const text = (s: string) => s.replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\r?\n/g, '\\n');

/** Lines longer than 75 bytes go on in the next one, after a space (RFC 5545). */
function fold(line: string): string {
  const out: string[] = [];
  let cur = '';
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch) > 75) {
      out.push(cur);
      cur = ' ';
    }
    cur += ch;
  }
  return [...out, cur].join('\r\n');
}

const day = (date: string, plus = 0) => new Date(Date.parse(`${date}T00:00:00Z`) + plus * 864e5).toISOString().slice(0, 10).replace(/-/g, '');

export function scheduleIcs(events: CalendarEvent[], origin: string, now: Date = new Date()): string {
  const stamp = `${now.toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`;
  const entries = events
    .filter((e) => e.status !== 'draft')
    .flatMap((e) => e.rounds.filter((r) => r.date).map((r) => {
      const off = !!(e.cancelledAt || r.cancelledAt);
      return [
        'BEGIN:VEVENT',
        `UID:${r.id}@${new URL(origin).hostname}`,
        `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${day(r.date!)}`,
        `DTEND;VALUE=DATE:${day(r.date!, 1)}`,
        `SUMMARY:${text(`${off ? 'Cancelled: ' : ''}${e.name}${e.rounds.length > 1 ? `: Round ${r.number}` : ''}`)}`,
        ...(r.course ? [`LOCATION:${text(r.course)}`] : []),
        ...(r.note ? [`DESCRIPTION:${text(r.note)}`] : []),
        `URL:${origin}/events/${e.id}`,
        `STATUS:${off ? 'CANCELLED' : 'CONFIRMED'}`,
        'TRANSP:TRANSPARENT',
        'END:VEVENT',
      ];
    }));
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Golf Format Club//Schedule//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Golf schedule', 'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H', ...entries.flat(), 'END:VCALENDAR', ''].map(fold).join('\r\n');
}
