import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import * as React from 'react';
import { localSupabase } from './supabaseEnv';

// 72 players × 18 holes is 1,296 scores; Supabase returns at most 1,000 rows per request. Real tables; only who is signed in is stubbed.
const h = vi.hoisted(() => ({ admin: null as unknown, me: '' }));
vi.mock('server-only', () => ({}));
vi.mock('next/server', () => ({ after: () => {} }));
vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock('next/navigation', () => ({ redirect: () => { throw new Error('redirect'); }, notFound: () => { throw new Error('notFound'); }, useRouter: () => ({}) }));
vi.mock('@/lib/auth', () => ({
  requireUser: async () => ({ userId: 'u', player: { id: h.me } }),
  requireCommissioner: async () => ({ userId: 'u', player: { id: h.me, is_commissioner: true } }),
}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => h.admin }));
vi.mock('@/lib/supabase/server', () => ({ createServerClient: async () => h.admin }));

import { closePlayIn } from '@/actions/bracket';
import { getRoundLeaderboard } from '@/actions/leaderboard';
import { shortenRound } from '@/actions/weatherChanges';
import RoundScoresPage from '@/app/admin/events/[id]/rounds/[roundId]/scores/page';
import ScoreSheet, { type SheetGroup } from '@/components/ScoreSheet';
import { loadRyderBoard } from '@/lib/ryderBoard';
import { eventSkins } from '@/lib/skins';
import { weekView, type WeeklyGame } from '@/lib/weeklyGameServer';
import { centralToday } from '@/lib/home';

const env = localSupabase();
const admin = createClient(env.url, env.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
h.admin = admin;
vi.stubGlobal('React', React); // the page's JSX
const stamp = Date.now();
const FIELD = 72;
const players: string[] = [];
const events: string[] = [];
let tee: { id: string; holes: { number: number; par: number }[] };
let seasonId = '';

/** Player i is over par on the first `over(i)` holes and par on the rest, unless `gross` says otherwise. */
type Gross = (player: number, hole: number, par: number) => number;
async function field(name: string, extra: Record<string, unknown>, gross: Gross, locked = true) {
  const { data: ev, error } = await admin.from('events').insert({ season_id: seasonId, name: `BIG ${stamp} ${name}`, event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'gross', ...extra }).select('*').single();
  if (error) throw error;
  events.push(ev.id);
  const { data: rd, error: rErr } = await admin.from('rounds').insert({ event_id: ev.id, round_number: 1, tee_id: tee.id, kind: 'stroke' }).select('id, round_number, tee_id, cancelled_at, holes_counted').single();
  if (rErr) throw rErr;
  await admin.from('registrations').insert(players.map((player_id) => ({ event_id: ev.id, player_id, in_skins: true })));
  const groups: string[] = [];
  for (let i = 0; i < FIELD; i += 4) {
    const { data: g, error: gErr } = await admin.from('groups').insert({ round_id: rd.id }).select('id').single();
    if (gErr) throw gErr;
    groups.push(g.id);
    const four = players.slice(i, i + 4);
    await admin.from('group_players').insert(four.map((player_id) => ({ group_id: g.id, player_id, playing_handicap: 0 })));
    const { error: sErr } = await admin.from('scores').insert(four.flatMap((player_id, k) => tee.holes.map((x) => ({ group_id: g.id, player_id, hole: x.number, gross: gross(i + k, x.number, x.par) }))));
    if (sErr) throw sErr;
  }
  if (locked) await admin.from('groups').update({ locked: true, signed_at: new Date().toISOString() }).in('id', groups);
  return { ev, rd, groups };
}

beforeAll(async () => {
  const { data: t } = await admin.from('tees').select('id, holes(number, par)').eq('name', 'Blue').limit(1).single();
  tee = t as unknown as typeof tee;
  tee.holes.sort((a, b) => a.number - b.number);
  seasonId = (await admin.from('seasons').select('id').limit(1).single()).data!.id;
  const names = Array.from({ length: FIELD }, (_, i) => `Field ${String(i).padStart(2, '0')}`);
  const { data, error } = await admin.from('players').insert(names.map((name, i) => ({ name, email: `field${i}x${stamp}@example.test`, on_tour: true }))).select('id, name');
  if (error) throw error;
  players.push(...names.map((n) => data!.find((p) => p.name === n)!.id as string));
  h.me = players[0]!;
});
afterAll(async () => {
  await admin.from('audit_log').delete().in('actor_player_id', players);
  if (events.length) await admin.from('events').delete().in('id', events);
  await admin.from('players').delete().in('id', players);
});

describe('a 72-player field', () => {
  describe('a round everyone has finished', () => {
    let f: Awaited<ReturnType<typeof field>>;
    beforeAll(async () => { f = await field('board', {}, (_, __, par) => par, false); }, 60_000);

    it('the leaderboard shows all 18 holes for everyone', async () => {
      const board = await getRoundLeaderboard(f.rd.id);
      const rows = (board as { data: { rows: { thru: number }[] } }).data.rows;
      expect(rows.length).toBe(FIELD);
      expect(rows.filter((r) => r.thru !== 18).length).toBe(0);
    });
    it('the commissioner’s score sheet has no blanks', async () => {
      const sheet = findSheet(await RoundScoresPage({ params: Promise.resolve({ id: f.ev.id, roundId: f.rd.id }) }))!;
      expect(sheet.length).toBe(FIELD / 4);
      expect(sheet.flatMap((g) => g.players.flatMap((p) => Object.values(p.gross ?? {}))).filter((x) => x != null).length).toBe(FIELD * 18);
    });
    it('the round can be shortened: nobody is missing a score', async () => {
      expect(await shortenRound(f.rd.id, tee.holes.slice(9).map((x) => x.number), undefined, false)).toEqual({ ok: true, data: null });
    });
  });

  it('skins: whoever is alone in lowest wins, wherever they are in the field', async () => {
    const star = (hole: number) => (hole - 1) * 4 + 3; // the last player of each group in turn, to the end of the field
    const { ev, rd } = await field('skins', { status: 'final', skins_mode: 'gross', skins_buy_in_cents: 2000 }, (i, hole, par) => (i === star(hole) ? par - 1 : par + 1));
    const [round] = await eventSkins(admin, ev, [rd] as never);
    expect(round!.games[0]!.holes.map((x) => x.winnerId)).toEqual(tee.holes.map((x) => players[star(x.number)]));
  }, 60_000);

  it('match play: the play-in sends the lowest scores through', async () => {
    // The best scores are at the end of the field.
    const { ev } = await field('play-in', { event_type: 'match_play', format: 'match_play' }, (i, hole, par) => par + Math.floor((FIELD - 1 - i) / 18) + (hole <= (FIELD - 1 - i) % 18 ? 1 : 0));
    const r = await closePlayIn(ev.id);
    expect(r.ok).toBe(true);
    const { advanced } = (r as unknown as { data: { advanced: string[] } }).data;
    expect(advanced).toEqual([...players].reverse().slice(0, advanced.length));
  }, 60_000);

  it('Ryder Cup: every match on 18 tee times is decided', async () => {
    const { ev, groups } = await field('cup', { event_type: 'ryder_cup', format: 'ryder_cup', rc_first_pick: 'red' }, (i, _, par) => (i % 4 < 2 ? par : par + 1));
    const { error } = await admin.from('ryder_lineups').insert(groups.map((group_id, g) => ({ event_id: ev.id, slot: g + 1, group_id, first_a: players[g * 4], first_b: players[g * 4 + 1], second_a: players[g * 4 + 2], second_b: players[g * 4 + 3] })));
    if (error) throw error;
    const board = await loadRyderBoard(admin, ev.id);
    expect(board.teeTimes.length).toBe(groups.length);
    expect(board.complete).toBe(true);
  }, 60_000);

  it('club weekly game: every group’s scores count', async () => {
    const { data: t } = await admin.from('tees').select('course_id').eq('id', tee.id).single();
    const { data: club, error } = await admin.from('clubs').insert({ name: `Big club ${stamp}`, status: 'active', created_by: players[0] }).select('id').single();
    if (error) throw error;
    const money = { payout: 'places' as const, places: [100], counts: 'gross' as const, percent: 100 };
    const { data: g, error: e2 } = await admin.from('club_weekly_games').insert({ ...money, club_id: club!.id, created_by: players[0], name: 'Big', weekday: 2, course_id: t!.course_id, buy_in_cents: 1000, skins_share: 50, off_low: false }).select('id').single();
    if (e2) throw e2;
    await admin.from('club_weekly_signups').insert(players.map((player_id) => ({ game_id: g!.id, play_date: centralToday(), player_id })));
    const { data: rounds } = await admin.from('casual_rounds').insert(players.map((created_by) => ({ created_by, tee_id: tee.id, play_date: centralToday(), holes: 18 }))).select('id, created_by');
    const { data: rows } = await admin.from('casual_round_players').insert(rounds!.map((r) => ({ round_id: r.id, player_id: r.created_by, position: 0 }))).select('id');
    for (let i = 0; i < rows!.length; i += 40) {
      const { error: e3 } = await admin.from('casual_scores').insert(rows!.slice(i, i + 40).flatMap((r) => tee.holes.map((x) => ({ round_player_id: r.id, hole: x.number, gross: x.par }))));
      if (e3) throw e3;
    }
    const game: WeeklyGame = { ...money, id: g!.id, clubId: club!.id, createdBy: null, name: 'Big', weekday: 2, courseId: t!.course_id, courseName: '', active: true, buyInCents: 1000, skinsShare: 50, offLow: false };
    const { result, teedOff } = await weekView(admin as never, game, centralToday());
    await admin.from('clubs').delete().eq('id', club!.id);
    await admin.from('casual_rounds').delete().in('id', rounds!.map((r) => r.id));
    expect((teedOff as Set<string>).size).toBe(FIELD);
    expect(result.lines.filter((l) => l.thru !== 18).length).toBe(0);
  }, 60_000);
});

function findSheet(node: React.ReactNode): SheetGroup[] | null {
  if (Array.isArray(node)) { for (const n of node) { const f = findSheet(n); if (f) return f; } return null; }
  if (!React.isValidElement<{ children?: React.ReactNode; groups?: SheetGroup[] }>(node)) return null;
  if (node.type === ScoreSheet) return Object.values(node.props as Record<string, unknown>).find((v): v is SheetGroup[] => Array.isArray(v) && !!v[0]?.players) ?? null;
  return findSheet(node.props.children);
}
