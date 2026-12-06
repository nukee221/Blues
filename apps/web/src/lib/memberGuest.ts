import type { SupabaseClient } from '@supabase/supabase-js';
import { flightTable, fourBallMatch, segmentHoles, type FlightRow } from '@hgt/scoring';
import { sideGameRounds } from '@/lib/skins';

export type MgFormat = 'four_ball' | 'scramble' | 'alt_shot';
export type MgSettings = { holes: 6 | 9 | 18 | null; format: MgFormat; winnerTeamId: string | null };
export type MgTeam = { id: string; name: string; flight: string | null; playerIds: string[]; members: string[]; hcp: number | null };
export type MgMatch = { id: string; round: number; segment: number; a: string; b: string; holes: [number, number] | null; up: number; left: number; result: 1 | -1 | 0 | null; started: boolean };
export type MgView = MgSettings & { teams: MgTeam[]; matches: MgMatch[]; tables: { flight: string; rows: FlightRow[] }[] };

/** Member/guest is built on stroke-play best ball with teams of 2. */
export function mgEligible(e: { format: string | null; scoring: string | null; team_size?: number | null }): boolean {
  return e.format === 'stroke' && e.scoring === 'best_ball' && (e.team_size ?? 2) === 2;
}

export const flightKey = (f: string | null) => f ?? 'Open';

/** The event's member/guest settings, or null before 0056 is on the database. */
export async function mgSettings(client: SupabaseClient, eventId: string): Promise<MgSettings | null> {
  const { data, error } = await client.from('events').select('mg_match_holes, mg_format, mg_winner_team_id').eq('id', eventId).maybeSingle();
  if (error || !data) return null;
  return { holes: (data.mg_match_holes as 6 | 9 | 18 | null) ?? null, format: (data.mg_format as MgFormat) ?? 'four_ball', winnerTeamId: (data.mg_winner_team_id as string | null) ?? null };
}

/** The event's teams with names, flights and team handicap (the two indexes added up). */
export async function mgTeams(admin: SupabaseClient, eventId: string): Promise<MgTeam[]> {
  const { data, error } = await admin.from('teams').select('id, name, sort_order, flight, team_members(player_id)').eq('event_id', eventId).order('sort_order');
  if (error) throw new Error(error.message);
  const teams = (data ?? []) as { id: string; name: string; flight: string | null; team_members: { player_id: string }[] }[];
  const ids = teams.flatMap((t) => t.team_members.map((m) => m.player_id));
  const { data: ppl } = ids.length ? await admin.from('players').select('id, name, handicap_index').in('id', ids) : { data: [] };
  const of = new Map(((ppl ?? []) as { id: string; name: string; handicap_index: unknown }[]).map((p) => [p.id, p]));
  return teams.map((t) => {
    const ps = t.team_members.map((m) => of.get(m.player_id));
    const idx = ps.map((p) => (p?.handicap_index == null ? null : Number(p.handicap_index)));
    return {
      id: t.id,
      name: t.name,
      flight: t.flight ?? null,
      playerIds: t.team_members.map((m) => m.player_id),
      members: ps.map((p) => p?.name ?? 'Player'),
      hcp: idx.some((x) => x === null) ? null : Math.round(idx.reduce<number>((s, x) => s + (x ?? 0), 0) * 10) / 10,
    };
  });
}

/** Teams sorted by team handicap (lowest first; unknown last), dealt into `count` flights A, B… as evenly as possible. */
export function autoFlights(teams: { id: string; hcp: number | null }[], count: number): Record<string, string> {
  const sorted = [...teams].sort((a, b) => (a.hcp ?? 999) - (b.hcp ?? 999));
  const out: Record<string, string> = {};
  const per = Math.ceil(sorted.length / Math.max(1, count));
  sorted.forEach((t, i) => (out[t.id] = 'ABCD'[Math.min(count - 1, Math.floor(i / per))]!));
  return out;
}

/**
 * Everything the event and admin pages show (service role): teams, the schedule with each match worked out from
 * the cards (four-ball, the event's gross/net), and each flight's table.
 */
export async function eventMemberGuest(
  admin: SupabaseClient,
  ev: { id: string; status: string; handicap_mode: string | null },
  settings: MgSettings,
  rounds: { id: string; round_number: number; tee_id: string | null; holes_counted?: number[] | null; cancelled_at?: string | null }[],
): Promise<MgView> {
  const teams = await mgTeams(admin, ev.id);
  const { data: ms, error } = await admin.from('mg_matches').select('id, round_number, segment, team_a, team_b').eq('event_id', ev.id).order('round_number').order('segment');
  if (error) throw new Error(error.message);
  const rows = (ms ?? []) as { id: string; round_number: number; segment: number; team_a: string; team_b: string }[];
  const all = new Set(teams.flatMap((t) => t.playerIds));
  const played = rows.length && settings.holes ? await sideGameRounds(admin, ev.status, all, rounds) : [];
  const byRound = new Map(played.map((r) => [r.round, r]));
  const teamOf = new Map(teams.map((t) => [t.id, t]));
  const mode = ev.handicap_mode === 'gross' ? 'gross' : 'net';
  const matches: MgMatch[] = rows.map((m) => {
    const base = { id: m.id, round: m.round_number, segment: m.segment, a: m.team_a, b: m.team_b };
    const r = byRound.get(m.round_number);
    const holes = r && settings.holes ? segmentHoles(r.tee, settings.holes, m.segment) : [];
    if (!r || holes.length === 0) return { ...base, holes: null, up: 0, left: settings.holes ?? 0, result: null, started: false };
    const cards = (t: string) => r.cards.filter((c) => teamOf.get(t)?.playerIds.includes(c.playerId));
    const A = cards(m.team_a);
    const B = cards(m.team_b);
    const span: [number, number] = [holes[0]!, holes[holes.length - 1]!];
    if (!A.length || !B.length) return { ...base, holes: span, up: 0, left: holes.length, result: null, started: false };
    const res = fourBallMatch(A, B, r.tee, holes, mode, r.final);
    return { ...base, holes: span, up: res.up, left: res.left, result: res.result, started: res.played > 0 };
  });
  const flights = [...new Set(teams.map((t) => flightKey(t.flight)))].sort();
  const tables = flights.map((f) => ({
    flight: f,
    rows: flightTable(teams.filter((t) => flightKey(t.flight) === f).map((t) => t.id), matches.map((m) => ({ a: m.a, b: m.b, result: m.result, up: m.up }))),
  }));
  return { ...settings, teams, matches, tables };
}
