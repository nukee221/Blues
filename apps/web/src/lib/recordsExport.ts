import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import { allRows } from '@/lib/allRows';
import { toCsv } from '@/lib/csv';

/**
 * The tour's records as spreadsheets (step 9, the switch-over backup): every season, every event. Read with the
 * service role; only the commissioner route calls these. Players' emails are in players.csv only.
 */
type Admin = ReturnType<typeof createAdminClient>;
export const EXPORTS = ['points', 'scores', 'matches', 'cups', 'players'] as const;
export type ExportKind = (typeof EXPORTS)[number];

type Ev = { id: string; name: string; event_type: string; format: string | null; status: string; source: string | null; played_on: string | null; season_id: string };

async function base(admin: Admin) {
  const [seasons, events, players, rounds] = await Promise.all([
    allRows<{ id: string; year: number }>((a, b) => admin.from('seasons').select('id, year').order('year').range(a, b)),
    allRows<Ev>((a, b) => admin.from('events').select('id, name, event_type, format, status, source, played_on, season_id').order('id').range(a, b)),
    allRows<{ id: string; name: string }>((a, b) => admin.from('players').select('id, name').order('id').range(a, b)),
    allRows<{ id: string; event_id: string; round_number: number; play_date: string | null; tee_id: string }>((a, b) => admin.from('rounds').select('id, event_id, round_number, play_date, tee_id').order('id').range(a, b)),
  ]);
  const year = new Map(seasons.map((s) => [s.id, s.year]));
  const ev = new Map(events.map((e) => [e.id, e]));
  const name = new Map(players.map((p) => [p.id, p.name]));
  const firstDay = new Map<string, string>();
  for (const r of rounds) if (r.play_date && (!firstDay.has(r.event_id) || r.play_date < firstDay.get(r.event_id)!)) firstDay.set(r.event_id, r.play_date);
  const dayOf = (e: Ev) => firstDay.get(e.id) ?? e.played_on ?? '';
  return { year, ev, name, rounds, dayOf, events };
}

export async function exportCsv(kind: ExportKind): Promise<string> {
  const admin = createAdminClient();
  const b = await base(admin);
  const evCols = (e: Ev | undefined) => [b.year.get(e?.season_id ?? '') ?? '', e?.name ?? '', e ? b.dayOf(e) : '', e?.event_type ?? '', e?.format ?? '', e?.status ?? '', e?.source ?? 'app'];
  const evHead = ['season', 'event', 'date', 'event_type', 'format', 'status', 'source'];

  if (kind === 'points') {
    const aw = await allRows<{ event_id: string; player_id: string; points: number; override: boolean }>((a, z) => admin.from('points_awards').select('event_id, player_id, points, override').order('id').range(a, z));
    const rows = aw.map((a) => [...evCols(b.ev.get(a.event_id)), b.name.get(a.player_id) ?? '', Number(a.points), a.override ? 'yes' : ''])
      .sort((x, y) => String(x[0]).localeCompare(String(y[0])) || String(x[2]).localeCompare(String(y[2])) || String(x[1]).localeCompare(String(y[1])) || Number(y[8]) - Number(x[8]));
    return toCsv([...evHead, 'player', 'points', 'set_by_hand'], rows);
  }
  if (kind === 'scores') {
    const [groups, members, scores, tees] = await Promise.all([
      allRows<{ id: string; round_id: string; tee_time: string | null; play_date: string | null }>((a, z) => admin.from('groups').select('id, round_id, tee_time, play_date').order('id').range(a, z)),
      allRows<{ group_id: string; player_id: string; playing_handicap: number | null; withdrawn: boolean }>((a, z) => admin.from('group_players').select('group_id, player_id, playing_handicap, withdrawn').order('id').range(a, z)),
      allRows<{ group_id: string; player_id: string; hole: number; gross: number | null }>((a, z) => admin.from('scores').select('group_id, player_id, hole, gross').order('id').range(a, z)),
      allRows<{ id: string; name: string; courses: unknown }>((a, z) => admin.from('tees').select('id, name, courses(name)').order('id').range(a, z)),
    ]);
    const roundOf = new Map(b.rounds.map((r) => [r.id, r]));
    const teeOf = new Map(tees.map((t) => [t.id, t]));
    const groupOf = new Map(groups.map((g) => [g.id, g]));
    const card = new Map<string, (number | null)[]>();
    for (const s of scores) {
      if (s.hole < 1 || s.hole > 18) continue;
      const k = `${s.group_id}|${s.player_id}`;
      const c = card.get(k) ?? Array.from({ length: 18 }, () => null as number | null);
      c[s.hole - 1] = s.gross;
      card.set(k, c);
    }
    const rows = members.map((m) => {
      const g = groupOf.get(m.group_id);
      const r = g ? roundOf.get(g.round_id) : undefined;
      const e = r ? b.ev.get(r.event_id) : undefined;
      const t = r ? teeOf.get(r.tee_id) : undefined;
      const c = card.get(`${m.group_id}|${m.player_id}`) ?? Array.from({ length: 18 }, () => null);
      const played = c.filter((x) => x != null) as number[];
      return [
        ...evCols(e), r?.round_number ?? '', g?.play_date ?? r?.play_date ?? '', (t?.courses as { name?: string } | null)?.name ?? '', t?.name ?? '', g?.tee_time ? String(g.tee_time).slice(0, 5) : '',
        b.name.get(m.player_id) ?? '', m.playing_handicap ?? '', m.withdrawn ? 'WD' : '', ...c, played.length ? played.reduce((x, y) => x + y, 0) : '', played.length,
      ];
    }).sort((x, y) => String(x[0]).localeCompare(String(y[0])) || String(x[2]).localeCompare(String(y[2])) || String(x[1]).localeCompare(String(y[1])) || Number(x[7]) - Number(y[7]) || String(x[11]).localeCompare(String(y[11])) || String(x[12]).localeCompare(String(y[12])));
    return toCsv([...evHead, 'round', 'round_date', 'course', 'tees', 'tee_time', 'player', 'playing_handicap', 'wd', ...Array.from({ length: 18 }, (_, i) => `hole_${i + 1}`), 'gross_total', 'holes_played'], rows);
  }
  if (kind === 'matches') {
    const ms = await allRows<{ event_id: string; round_number: number; stage: string; pod: number | null; player_a: string; player_b: string; winner: string | null; halved: boolean; forfeit: boolean; played_on: string | null; course: string | null }>((a, z) => admin.from('match_results').select('event_id, round_number, stage, pod, player_a, player_b, winner, halved, forfeit, played_on, course').order('id').range(a, z));
    const rows = ms.map((m) => [...evCols(b.ev.get(m.event_id)), m.round_number, m.stage, m.pod ?? '', b.name.get(m.player_a) ?? '', b.name.get(m.player_b) ?? '', m.halved ? 'halved' : m.winner ? (b.name.get(m.winner) ?? '') : '', m.forfeit ? 'yes' : '', m.played_on ?? '', m.course ?? ''])
      .sort((x, y) => String(x[0]).localeCompare(String(y[0])) || String(x[1]).localeCompare(String(y[1])) || Number(x[7]) - Number(y[7]));
    return toCsv([...evHead, 'round', 'stage', 'pod', 'player_a', 'player_b', 'winner', 'forfeit', 'played_on', 'course'], rows);
  }
  if (kind === 'cups') {
    const [teams, tm] = await Promise.all([
      allRows<{ id: string; event_id: string; name: string; score: number | null }>((a, z) => admin.from('teams').select('id, event_id, name, score').order('id').range(a, z)),
      allRows<{ team_id: string; player_id: string }>((a, z) => admin.from('team_members').select('team_id, player_id').order('team_id').range(a, z)),
    ]);
    const cups = new Set(b.events.filter((e) => e.format === 'ryder_cup').map((e) => e.id));
    const rows = teams.filter((t) => cups.has(t.event_id)).map((t) => [...evCols(b.ev.get(t.event_id)), t.name, t.score == null ? '' : Number(t.score), tm.filter((m) => m.team_id === t.id).map((m) => b.name.get(m.player_id) ?? '').sort().join('; ')])
      .sort((x, y) => String(x[0]).localeCompare(String(y[0])) || String(x[1]).localeCompare(String(y[1])));
    return toCsv([...evHead, 'team', 'score', 'players'], rows);
  }
  const ps = await allRows<{ name: string; email: string | null; handicap_index: number | null; handicap_source: string | null; home_club: string | null; is_commissioner: boolean }>((a, z) => admin.from('players').select('name, email, handicap_index, handicap_source, home_club, is_commissioner').eq('on_tour', true).order('name').range(a, z));
  return toCsv(['name', 'email', 'handicap_index', 'handicap_source', 'home_club', 'commissioner'], ps.map((p) => [p.name, p.email ?? '', p.handicap_index ?? '', p.handicap_source ?? '', p.home_club ?? '', p.is_commissioner ? 'yes' : '']));
}
