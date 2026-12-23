import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { HoleInfo, TeeInfo } from '@hgt/scoring';
import { getTeeInfo } from '@/lib/courses';
import { roundHoles } from '@/lib/casualRound';
import { isPlaceholderRating, leagueHandicap, type HcpRound, type LeagueHandicap } from '@/lib/leagueHandicap';

type Admin = SupabaseClient;
const chunks = <T,>(xs: T[], n = 150) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** The holes a player finished: all 18, else a full front or back 9; null if neither. */
export function finishedHoles(tee: HoleInfo[], gross: Map<number, number>): HoleInfo[] | null {
  const all = [...tee].sort((a, b) => a.number - b.number);
  const done = (hs: HoleInfo[]) => hs.length > 0 && hs.every((h) => gross.has(h.number));
  if (done(all)) return all;
  if (all.length <= 9) return null;
  const front = all.filter((h) => h.number <= 9);
  const back = all.filter((h) => h.number >= 10);
  return done(front) ? front : done(back) ? back : null;
}

/**
 * Every finished round of one player that counts: tour stroke rounds and own-ball match-play rounds with a full card
 * (signed or locked cards; not scramble/alternate shot or shamble; Ryder Cup out) and finished everyday rounds. Service-role client.
 */
export async function handicapRounds(admin: Admin, playerId: string, opts: { practice?: boolean } = {}): Promise<HcpRound[]> {
  const tees = new Map<string, Promise<TeeInfo | null>>();
  const teeOf = (id: string) => {
    if (!tees.has(id)) tees.set(id, getTeeInfo(id, admin).catch(() => null));
    return tees.get(id)!;
  };
  const names = new Map<string, Promise<string | undefined>>();
  const nameOf = (id: string) => {
    if (!names.has(id)) names.set(id, Promise.resolve(admin.from('tees').select('name').eq('id', id).maybeSingle()).then((r) => (r.data as { name?: string } | null)?.name, () => undefined));
    return names.get(id)!;
  };
  /** The tee as the handicap uses it; 72.0/113 is the placeholder an import left on unrated tees. */
  const hcpTee = async (id: string, tee: TeeInfo): Promise<HcpRound['tee']> => ({
    rating: tee.rating, slope: tee.slope, par: tee.par, holeCount: tee.holes.length, name: await nameOf(id), unrated: isPlaceholderRating(tee),
  });

  // Speed (Stephen, Dec 2026): tour and everyday rounds are read at the same time, and every tee they need is looked up
  // at once before the loops (the loops used to wait for one tee after another).
  const warm = (ids: string[]) => Promise.all([...new Set(ids)].flatMap((id) => [teeOf(id), nameOf(id)]));

  const tourRounds = async (): Promise<HcpRound[]> => {
  const out: HcpRound[] = [];
  // Tour rounds.
  const { data: gp } = await admin.from('group_players').select('group_id, withdrawn').eq('player_id', playerId);
  const groupIds = ((gp ?? []) as { group_id: string; withdrawn: boolean | null }[]).filter((g) => !g.withdrawn).map((g) => g.group_id);
  type G = { id: string; created_at: string; play_date: string | null; signed_at: string | null; locked: boolean; rounds: { play_date: string | null; tee_id: string; kind: string; events: { name: string; format: string; scoring: string | null; status: string; mg_format: string | null; mg_match_holes: unknown; team_match: string | null } | null } | null };
  // The groups and my scores in them at the same time; scores for groups that don't count are dropped below.
  const [groups, scoreRows] = await Promise.all([
    Promise.all(chunks(groupIds).map((ids) => admin.from('groups').select('id, created_at, play_date, signed_at, locked, rounds(play_date, tee_id, kind, events(name, format, scoring, status, mg_format, mg_match_holes, team_match))').in('id', ids)
      .then(({ data }) => (data ?? []) as unknown as G[]))).then((x) => x.flat()),
    Promise.all(chunks(groupIds).map((ids) => admin.from('scores').select('group_id, hole, gross').eq('player_id', playerId).in('group_id', ids).lte('hole', 18)
      .then(({ data }) => (data ?? []) as { group_id: string; hole: number; gross: number | null }[]))).then((x) => x.flat()),
  ]);
  const counting = groups.filter((g) => {
    const r = g.rounds, e = r?.events;
    if (!r || !e || e.status === 'draft') return false;
    // Match play counts too (Stephen, 2026-12-13: "full cards only"): own ball only (singles or best ball, not scramble or
    // alternate shot), and only with every hole scored (below), so a match that ended 4&3 doesn't count.
    const matchOwnBall = e.format === 'match_play' && (!e.team_match || e.team_match === 'best_ball');
    if (!(matchOwnBall || (e.format === 'stroke' && r.kind === 'stroke'))) return false;
    if (e.scoring === 'shamble' || (e.mg_match_holes && e.mg_format !== 'four_ball')) return false;
    return !!g.signed_at || g.locked || e.status === 'final';
  });
  const scores = new Map<string, Map<number, number>>();
  const countingIds = new Set(counting.map((g) => g.id));
  for (const s of scoreRows) {
    if (s.gross == null || !countingIds.has(s.group_id)) continue;
    if (!scores.has(s.group_id)) scores.set(s.group_id, new Map());
    scores.get(s.group_id)!.set(s.hole, s.gross);
  }
  await warm(counting.map((g) => g.rounds!.tee_id));
  for (const g of counting) {
    const tee = await teeOf(g.rounds!.tee_id);
    const gross = scores.get(g.id);
    const date = g.play_date ?? g.rounds!.play_date ?? g.created_at.slice(0, 10);
    if (!tee || !gross) continue;
    const played = finishedHoles(tee.holes, gross);
    if (!played) continue;
    // A match that ended early (4&3) doesn't count, even with a full front nine: match play needs every hole.
    if (g.rounds!.events!.format === 'match_play' && played.length !== tee.holes.length) continue;
    out.push({
      key: `tour:${g.id}`, date, order: Date.parse(g.created_at), label: g.rounds!.events!.name, holes: played,
      gross: played.map((h) => gross.get(h.number)!), tee: await hcpTee(g.rounds!.tee_id, tee),
    });
  }

  return out;
  };

  const everydayRounds = async (): Promise<HcpRound[]> => {
  const out: HcpRound[] = [];
  // Everyday rounds.
  // My own tee in each round (0090; null = the round's tee).
  const ask = (extra: string) => admin.from('casual_round_players').select(`id, round_id${extra}` as string).eq('player_id', playerId);
  let mine = await ask(', tee_id, left_after_hole');
  if (mine.error) mine = await ask(', tee_id'); // before 0120
  if (mine.error) mine = await ask('');
  // Left early (0120): not a full round, even if late scores fill the card.
  const rows = ((mine.data ?? []) as unknown as { id: string; round_id: string; tee_id?: string | null; left_after_hole?: number | null }[]).filter((x) => x.left_after_hole == null);
  const myTee = new Map(rows.map((r) => [r.round_id, r.tee_id ?? null]));
  type C = { id: string; created_at: string; play_date: string; holes: 9 | 18; start_hole: 1 | 10; tee_id: string; practice?: boolean; tees: { courses: { name: string } | null } | null };
  const cols: string = 'id, created_at, play_date, holes, start_hole, tee_id, tees(courses(name))';
  // The finished rounds and my scores at the same time; scores of rounds not finished are simply not used.
  const [casual, csRows] = await Promise.all([
    Promise.all(chunks(rows.map((r) => r.round_id)).map(async (ids) => {
      const withPractice: string = `${cols}, practice`;
      let { data, error } = await admin.from('casual_rounds').select(withPractice).in('id', ids).not('finished_at', 'is', null);
      if (error) ({ data, error } = await admin.from('casual_rounds').select(cols).in('id', ids).not('finished_at', 'is', null)); // before 0077
      // Practice rounds (0077) count for stats only.
      return ((data ?? []) as unknown as C[]).filter((c) => opts.practice || !c.practice);
    })).then((x) => x.flat()),
    Promise.all(chunks(rows.map((r) => r.id)).map((ids) => admin.from('casual_scores').select('round_player_id, hole, gross').in('round_player_id', ids)
      .then(({ data }) => (data ?? []) as { round_player_id: string; hole: number; gross: number }[]))).then((x) => x.flat()),
  ]);
  const rowOf = new Map(rows.map((r) => [r.round_id, r.id]));
  const cs = new Map<string, Map<number, number>>();
  for (const s of csRows) {
    if (!cs.has(s.round_player_id)) cs.set(s.round_player_id, new Map());
    cs.get(s.round_player_id)!.set(s.hole, s.gross);
  }
  await warm(casual.map((c) => myTee.get(c.id) ?? c.tee_id));
  for (const c of casual) {
    const teeId = myTee.get(c.id) ?? c.tee_id;
    const tee = await teeOf(teeId);
    const gross = cs.get(rowOf.get(c.id)!);
    if (!tee || !gross) continue;
    const played = roundHoles(tee.holes, c.holes, c.start_hole);
    if (!played.length || !played.every((h) => gross.has(h.number))) continue;
    out.push({
      key: `everyday:${c.id}`, practice: !!c.practice, date: c.play_date, order: Date.parse(c.created_at), label: c.tees?.courses?.name ?? 'Everyday round', holes: played,
      gross: played.map((h) => gross.get(h.number)!), tee: await hcpTee(teeId, tee),
    });
  }
  return out;
  };

  const [tour, everyday] = await Promise.all([tourRounds(), everydayRounds()]);
  return [...tour, ...everyday];
}

/** A player's league handicap, or null for GHIN players (they keep their index). */
export async function playerLeagueHandicap(admin: Admin, player: { id: string; handicap_source: string | null }): Promise<LeagueHandicap | null> {
  if (player.handicap_source === 'GHIN') return null;
  return leagueHandicap(await handicapRounds(admin, player.id));
}
