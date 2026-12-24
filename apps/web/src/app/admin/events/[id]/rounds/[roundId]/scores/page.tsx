import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { allRows } from '@/lib/allRows';
import { getTeeInfo } from '@/lib/courses';
import { formatRoundDate, formatTeeTime } from '@/lib/time';
import ScoreSheet, { type SheetGroup } from '@/components/ScoreSheet';

export const dynamic = 'force-dynamic';

/** Commissioner: every group of a round on one screen, to type in or fix scores (e.g. paper cards). */
export default async function RoundScoresPage({ params }: { params: Promise<{ id: string; roundId: string }> }) {
  await requireCommissioner();
  const { id, roundId } = await params;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuid.test(id) || !uuid.test(roundId)) notFound();
  const admin = createAdminClient();
  const { data: round } = await admin.from('rounds').select('id, round_number, play_date, tee_id').eq('id', roundId).eq('event_id', id).maybeSingle();
  if (!round) notFound();
  const [{ data: event }, { data: groups }, tee] = await Promise.all([
    admin.from('events').select('id, name').eq('id', id).single(),
    admin.from('groups').select('id, tee_time, start_hole, locked, created_at').eq('round_id', roundId).order('tee_time', { ascending: true, nullsFirst: false }).order('created_at'),
    getTeeInfo(round.tee_id, admin),
  ]);
  if (!event) notFound();
  const gids = (groups ?? []).map((g) => g.id as string);
  const [{ data: members }, scores] = gids.length
    ? await Promise.all([
        admin.from('group_players').select('group_id, player_id, playing_handicap, withdrawn').in('group_id', gids),
        allRows<{ group_id: string; player_id: string; hole: number; gross: number | null }>((a, b) => admin.from('scores').select('group_id, player_id, hole, gross').in('group_id', gids).lte('hole', 18).order('id').range(a, b)),
      ])
    : [{ data: [] }, []];
  const pids = [...new Set((members ?? []).map((m) => m.player_id as string))];
  const { data: people } = pids.length ? await admin.from('players').select('id, name').in('id', pids) : { data: [] };
  const nameOf = new Map((people ?? []).map((p) => [p.id as string, p.name as string]));

  const sheet: SheetGroup[] = (groups ?? []).map((g, i) => ({
    id: g.id as string,
    label: `Group ${i + 1}${g.tee_time ? ` · ${formatTeeTime(round.play_date, g.tee_time as string)}` : ''}${g.start_hole && g.start_hole !== 1 ? ` · hole ${g.start_hole}` : ''}`,
    locked: g.locked === true,
    players: (members ?? [])
      .filter((m) => m.group_id === g.id)
      .map((m) => ({
        id: m.player_id as string,
        name: nameOf.get(m.player_id as string) ?? 'Player',
        playing: (m.playing_handicap as number | null) ?? null,
        withdrawn: m.withdrawn === true,
        gross: Object.fromEntries((scores ?? []).filter((s) => s.group_id === g.id && s.player_id === m.player_id && s.gross != null).map((s) => [s.hole as number, s.gross as number])),
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  }));

  return (
    <div className="space-y-4">
      <Link href={`/admin/events/${id}/rounds/${roundId}`} className="inline-flex min-h-[44px] items-center text-green-800">
        ← Round {round.round_number} groups
      </Link>
      <h1 className="text-2xl font-bold">Round {round.round_number} scores</h1>
      <p className="text-gray-600">
        {event.name} · {formatRoundDate(round.play_date)}. Type gross scores and save each group. Every change is logged. Signing stays on each card.
      </p>
      {sheet.length === 0 ? <p>No groups yet.</p> : <ScoreSheet holes={tee.holes.map((h) => ({ number: h.number, par: h.par }))} groups={sheet} />}
    </div>
  );
}
