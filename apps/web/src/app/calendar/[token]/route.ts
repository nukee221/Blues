import { calendarPlayer, scheduleIcs, type CalendarEvent } from '@/lib/calendarFeed';
import { centralToday } from '@/lib/home';
import { publicOrigin } from '@/lib/publicOrigin';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

const gone = () => new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });

/** This year's and later tour events for a phone's calendar. The signed link stands in for signing in. */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const playerId = calendarPlayer((await params).token, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  if (!playerId) return gone();
  const admin = createAdminClient();
  const { data: player } = await admin.from('players').select('on_tour').eq('id', playerId).maybeSingle();
  if (!player?.on_tour) return gone();
  const { data, error } = await admin
    .from('events')
    .select('id, name, status, cancelled_at, rounds!inner(id, round_number, play_date, cancelled_at, change_note, tees(courses(name)))')
    .neq('status', 'draft')
    .gte('rounds.play_date', `${centralToday().slice(0, 4)}-01-01`)
    .order('id');
  if (error) return new Response('Try again later', { status: 503, headers: { 'Cache-Control': 'no-store' } });
  type Row = { id: string; name: string; status: string; cancelled_at: string | null; rounds: { id: string; round_number: number; play_date: string | null; cancelled_at: string | null; change_note: string | null; tees: { courses: { name: string } | null } | null }[] };
  const events: CalendarEvent[] = (data as unknown as Row[]).map((e) => ({
    id: e.id, name: e.name, status: e.status, cancelledAt: e.cancelled_at,
    rounds: e.rounds.map((r) => ({ id: r.id, number: r.round_number, date: r.play_date, cancelledAt: r.cancelled_at, note: r.change_note, course: r.tees?.courses?.name ?? null })).sort((a, b) => a.number - b.number),
  }));
  return new Response(scheduleIcs(events, publicOrigin(req)), {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'inline; filename="golf-schedule.ics"', 'Cache-Control': 'no-store' },
  });
}
