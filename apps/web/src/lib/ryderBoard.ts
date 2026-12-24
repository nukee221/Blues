import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ryderSegments, ryderTotals, type RcTeam, type RyderLineup, type RyderTeeTime } from '@hgt/scoring';
import { allRows } from '@/lib/allRows';
import { getTeeInfo } from '@/lib/courses';

export type BoardTeeTime = RyderTeeTime & { slot: number; groupId: string | null; signed: boolean };
export type RyderBoard = {
  teeTimes: BoardTeeTime[];
  red: number;
  blue: number;
  /** Every match on every card is decided. */
  complete: boolean;
  /** Every card is signed. */
  signed: boolean;
  /** The cup winner: most points, or the playoff winner when level; null while undecided. */
  winner: RcTeam | null;
  tied: boolean;
  playoffWinner: RcTeam | null;
};

/**
 * The Ryder Cup so far: each tee time's lineup (Red/Blue from ryder_lineups and rc_first_pick) and its
 * four 6-hole matches from the scores of its group, and the totals. Works with the user client (RLS)
 * or the service role.
 */
export async function loadRyderBoard(client: SupabaseClient, eventId: string): Promise<RyderBoard> {
  const { data: ev, error } = await client.from('events').select('id, rc_first_pick, rc_playoff_winner').eq('id', eventId).maybeSingle();
  if (error) throw new Error(error.message);
  const first: RcTeam = ev?.rc_first_pick === 'blue' ? 'blue' : 'red';
  const { data: rows, error: lErr } = await client.from('ryder_lineups').select('slot, first_a, first_b, second_a, second_b, group_id').eq('event_id', eventId).order('slot');
  if (lErr) throw new Error(lErr.message);
  const lineups = ((rows ?? []) as { slot: number; first_a: string | null; first_b: string | null; second_a: string | null; second_b: string | null; group_id: string | null }[])
    .filter((r) => r.first_a && r.first_b && r.second_a && r.second_b);
  const gids = lineups.map((l) => l.group_id).filter((g): g is string => !!g);
  const [{ data: groups }, scores, { data: round }] = await Promise.all([
    gids.length ? client.from('groups').select('id, locked').in('id', gids) : Promise.resolve({ data: [] }),
    gids.length ? allRows((a, b) => client.from('scores').select('group_id, player_id, hole, gross').in('group_id', gids).lte('hole', 18).order('id').range(a, b)) : Promise.resolve([]),
    client.from('rounds').select('tee_id').eq('event_id', eventId).eq('round_number', 1).maybeSingle(),
  ]);
  const tee = round?.tee_id ? await getTeeInfo(round.tee_id as string, client) : null;
  const holes = tee?.holes ?? Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 }));
  const lockedOf = new Map(((groups ?? []) as { id: string; locked: boolean }[]).map((g) => [g.id, g.locked]));
  const teeTimes: BoardTeeTime[] = lineups.map((l) => {
    const pair = (x: string, y: string): [string, string] => (first === 'red' ? [x, y] : [y, x]);
    const fp: [string, string] = [l.first_a!, l.first_b!];
    const sp: [string, string] = [l.second_a!, l.second_b!];
    const lineup: RyderLineup = { red: first === 'red' ? fp : sp, blue: first === 'red' ? sp : fp, singles: [pair(l.first_a!, l.second_a!), pair(l.first_b!, l.second_b!)] };
    const grid: Record<string, (number | null)[]> = {};
    for (const s of (scores as { group_id: string; player_id: string; hole: number; gross: number | null }[]).filter((x) => x.group_id === l.group_id)) {
      const i = holes.findIndex((h) => h.number === s.hole);
      if (i < 0) continue;
      (grid[s.player_id] ??= Array(holes.length).fill(null))[i] = s.gross;
    }
    return { slot: l.slot, groupId: l.group_id, signed: !!(l.group_id && lockedOf.get(l.group_id)), lineup, segments: ryderSegments(holes, grid, lineup).segments };
  });
  const { red, blue } = ryderTotals(teeTimes);
  const complete = teeTimes.length > 0 && teeTimes.every((t) => t.segments.every((s) => s.finished));
  const playoffWinner = ev?.rc_playoff_winner === 'red' || ev?.rc_playoff_winner === 'blue' ? (ev.rc_playoff_winner as RcTeam) : null;
  const tied = complete && red === blue;
  const winner: RcTeam | null = !complete ? null : red > blue ? 'red' : blue > red ? 'blue' : playoffWinner;
  return { teeTimes, red, blue, complete, signed: teeTimes.length > 0 && teeTimes.every((t) => t.signed), winner, tied, playoffWinner };
}
