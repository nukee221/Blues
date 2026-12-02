import { createServerClient } from '@/lib/supabase/server';
import { formatDayDate } from '@/lib/time';
import { formatPodPoints, podName } from '@/lib/pods';

type Db = Awaited<ReturnType<typeof createServerClient>>;
type Match = { id: string; round_number: number; stage: string; pod: number | null; player_a: string; player_b: string; winner: string | null; halved: boolean; forfeit: boolean; played_on: string | null; course: string | null };

/**
 * An imported match play event or team cup (Batch 4 step 6c): the results as they were, since there are no rounds
 * to show. Team cup: the final score and the teams. Match play: the final places with season points, then every
 * match, round by round (pods, then the playoffs).
 */
export default async function ImportedResults({ supabase, eventId, format }: { supabase: Db; eventId: string; format: 'match_play' | 'ryder_cup' | 'stroke' }) {
  const [{ data: aw }, { data: teams }, { data: tm }, { data: ms }] = await Promise.all([
    supabase.from('points_awards').select('player_id, points').eq('event_id', eventId),
    supabase.from('teams').select('id, name, score, sort_order').eq('event_id', eventId).order('sort_order'),
    supabase.from('team_members').select('team_id, player_id').eq('event_id', eventId),
    format === 'match_play' ? supabase.from('match_results').select('id, round_number, stage, pod, player_a, player_b, winner, halved, forfeit, played_on, course').eq('event_id', eventId).order('round_number') : Promise.resolve({ data: [] as Match[] }),
  ]);
  const matches = (ms ?? []) as Match[];
  const awards = ((aw ?? []) as { player_id: string; points: number }[]).map((a) => ({ id: a.player_id, points: Number(a.points) }));
  const ids = [...new Set([...awards.map((a) => a.id), ...((tm ?? []) as { player_id: string }[]).map((m) => m.player_id), ...matches.flatMap((m) => [m.player_a, m.player_b])])];
  const { data: people } = ids.length ? await supabase.from('public_players').select('id, name').in('id', ids) : { data: [] };
  const name = new Map(((people ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name]));
  const nm = (id: string) => name.get(id) ?? 'Player';

  if (format === 'ryder_cup') {
    const ts = (teams ?? []) as { id: string; name: string; score: number | null }[];
    const pts = new Map(awards.map((a) => [a.id, a.points]));
    return (
      <section aria-labelledby="results" className="space-y-3">
        <h2 id="results" className="eyebrow border-b-2 border-gold-400/70 pb-2 text-silver-300">Result</h2>
        {ts.every((t) => t.score != null) && (
          <p className="display text-3xl text-white">{ts.map((t) => `${t.name} ${formatPodPoints(Number(t.score))}`).join(' – ')}</p>
        )}
        {ts.map((t) => {
          const members = ((tm ?? []) as { team_id: string; player_id: string }[]).filter((m) => m.team_id === t.id).map((m) => m.player_id).sort((a, b) => nm(a).localeCompare(nm(b)));
          return (
            <div key={t.id} className="row-card p-3">
              <p className="font-semibold text-gold-400">{t.name}{members[0] && pts.has(members[0]) ? ` · ${pts.get(members[0])} points each` : ''}</p>
              <p className="text-sm text-white">{members.map(nm).join(', ')}</p>
            </div>
          );
        })}
      </section>
    );
  }

  const places = [...awards].sort((a, b) => b.points - a.points || nm(a.id).localeCompare(nm(b.id)));
  const rounds = [...new Set(matches.map((m) => m.round_number))];
  return (
    <section aria-labelledby="results" className="space-y-4">
      <h2 id="results" className="eyebrow border-b-2 border-gold-400/70 pb-2 text-silver-300">Results</h2>
      <ol aria-label="Final places" className="divide-y divide-white/10">
        {places.map((a) => {
          const pos = 1 + places.filter((o) => o.points > a.points).length;
          const tied = places.filter((o) => o.points === a.points).length > 1;
          return (
            <li key={a.id} className="flex min-h-[44px] items-center justify-between gap-2 text-white">
              <span><span className="mr-2 inline-block w-8 text-gold-400">{tied ? 'T' : ''}{pos}</span>{nm(a.id)}</span>
              <span className="text-sm text-silver-300">{a.points} pts</span>
            </li>
          );
        })}
      </ol>
      {rounds.length > 0 && <div aria-label="Matches" className="space-y-3">
        {rounds.map((rn) => {
          const inRound = matches.filter((m) => m.round_number === rn);
          const playoff = inRound.some((m) => m.stage === 'playoff');
          return (
            <div key={rn} className="row-card p-3">
              <p className="eyebrow text-[10px] text-gold-400">Round {rn}{playoff ? ' · Playoffs' : ''}</p>
              <ul className="mt-1 space-y-1 text-sm text-white">
                {inRound.map((m) => {
                  const [w, l] = m.winner === m.player_b ? [m.player_b, m.player_a] : [m.player_a, m.player_b];
                  const text = m.halved ? `${nm(m.player_a)} halved with ${nm(m.player_b)}` : m.winner ? `${nm(w)} beat ${nm(l)}` : `${nm(m.player_a)} v ${nm(m.player_b)}`;
                  const extra = [m.pod != null ? podName(m.pod - 1) : null, m.forfeit ? 'forfeit' : null, m.played_on ? formatDayDate(m.played_on) : null].filter(Boolean).join(' · ');
                  return <li key={m.id}>{text}{extra && <span className="text-silver-300"> · {extra}</span>}</li>;
                })}
              </ul>
            </div>
          );
        })}
      </div>}
    </section>
  );
}
