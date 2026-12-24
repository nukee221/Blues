import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { allRows } from '@/lib/allRows';
import { formatRoundDate } from '@/lib/time';
import { toParText } from '@/lib/casualRound';
import { playerLeagueHandicap } from '@/lib/leagueHandicapServer';
import LeagueHandicapCard from '@/components/LeagueHandicapCard';
import { roundsInPlay } from '@/lib/inPlayServer';
import { RoundsInPlay } from '@/components/RoundsInPlay';

export const dynamic = 'force-dynamic';

/** Everyday rounds I've played (outside tour events), newest first. */
export default async function RoundsPage() {
  const { player } = await requireUser();
  const admin = createAdminClient();
  // All at once (speed, Dec 2026).
  const [league, inPlay, { rows, rounds, sc }] = await Promise.all([
    playerLeagueHandicap(admin, player),
    roundsInPlay(admin, player.id),
    (async () => {
      const { data: mine } = await admin.from('casual_round_players').select('id, round_id').eq('player_id', player.id);
      const rows = (mine ?? []) as { id: string; round_id: string }[];
      if (!rows.length) return { rows, rounds: [], sc: [] };
      const [{ data: rounds }, sc] = await Promise.all([
        admin.from('casual_rounds').select('id, play_date, holes, finished_at, tees(name, holes(number, par), courses(name))').in('id', rows.map((r) => r.round_id)).order('play_date', { ascending: false }).order('created_at', { ascending: false }).limit(50),
        allRows((a, b) => admin.from('casual_scores').select('round_player_id, hole, gross').in('round_player_id', rows.map((r) => r.id)).order('round_player_id').order('hole').range(a, b)),
      ]);
      return { rows, rounds: rounds ?? [], sc };
    })(),
  ]);
  const diffOf = new Map((league?.differentials ?? []).flatMap((d) => d.keys.map((k) => [k, d] as const)));
  const myRow = new Map(rows.map((r) => [r.round_id, r.id]));
  const list = ((rounds ?? []) as unknown as { id: string; play_date: string; holes: number; finished_at: string | null; tees: { name: string; holes: { number: number; par: number }[]; courses: { name: string } | null } | null }[]).map((r) => {
    const s = ((sc ?? []) as { round_player_id: string; hole: number; gross: number }[]).filter((x) => x.round_player_id === myRow.get(r.id));
    const par = new Map((r.tees?.holes ?? []).map((h) => [h.number, h.par]));
    const gross = s.reduce((a, x) => a + x.gross, 0);
    const toPar = s.reduce((a, x) => a + x.gross - (par.get(x.hole) ?? 0), 0);
    return { ...r, gross, toPar, thru: s.length };
  });
  return (
    <div className="space-y-4">
      <RoundsInPlay rounds={inPlay} />
      <div>
        <p className="eyebrow text-gold-400">Everyday rounds</p>
        <h1 className="display text-4xl">My rounds</h1>
        <p className="text-silver-300">Any round outside tour events, on any tour course, with GPS. Finished rounds count toward your league handicap.</p>
      </div>
      {league && <LeagueHandicapCard league={league} />}
      <Link href="/rounds/new" className="btn-gold min-h-[56px] w-full">Start a round</Link>
      <ul className="divide-y divide-white/10">
        {list.map((r) => (
          <li key={r.id}>
            <Link href={`/rounds/${r.id}`} className="flex min-h-[64px] items-center gap-3 py-2">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{r.tees?.courses?.name ?? 'Course'}</span>
                <span className="block text-sm text-silver-300">{formatRoundDate(r.play_date)} · {r.tees?.name} tees · {r.holes} holes{r.finished_at ? '' : ' · in progress'}</span>
              </span>
              <span className="shrink-0 text-right">
                <span className="display block text-2xl">{r.thru ? r.gross : '—'}</span>
                {r.thru > 0 && <span className="block text-sm text-silver-300">{toParText(r.toPar)}{r.thru < r.holes ? ` thru ${r.thru}` : ''}</span>}
                {diffOf.get(`everyday:${r.id}`) && <span className="block text-xs text-gold-400">Diff {diffOf.get(`everyday:${r.id}`)!.value.toFixed(1)}</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {list.length === 0 && <p className="text-silver-300">No rounds yet.</p>}
    </div>
  );
}
