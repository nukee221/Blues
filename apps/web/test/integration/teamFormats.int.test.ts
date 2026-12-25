import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { localSupabase } from './supabaseEnv';

// Teams playing one ball, and member/guest matches: team handicaps rounded once, shotgun starts and rain.
vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined, set: () => {} }) }));

import { loadCard } from '@/lib/cardData';
import { eventMemberGuest, mgSettings } from '@/lib/memberGuest';

const env = localSupabase();
const admin = createClient(env.url, env.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const ok = <T,>(r: { data: T; error: unknown }) => { if (r.error) throw r.error; return r.data as NonNullable<T>; };
const stamp = Date.now();
let seasonId = '';
let tee: { id: string; holes: { number: number; par: number }[] };
let players: string[] = [];
const events: string[] = [];

/** A stroke-play member/guest with two teams of two, on one card. */
async function memberGuest(format: string, o: { indexes: number[]; playDate?: string; startHole?: number; holes?: number; event?: object }) {
  const ev = ok(await admin.from('events').insert({ season_id: seasonId, name: `INT teams ${stamp} ${events.length}`, event_type: 'regular', format: 'stroke', scoring: 'best_ball', team_size: 2, status: 'in_progress', handicap_mode: 'net', mg_match_holes: o.holes ?? 18, mg_format: format, ...o.event }).select('*').single());
  events.push(ev.id);
  const rd = ok(await admin.from('rounds').insert({ event_id: ev.id, round_number: 1, tee_id: tee.id, kind: 'stroke', play_date: o.playDate ?? '2098-06-01' }).select('*').single());
  const g = ok(await admin.from('groups').insert({ round_id: rd.id, code: `F${events.length}${stamp % 10000}`, start_hole: o.startHole ?? 1 }).select('id, round_id').single());
  ok(await admin.from('group_players').insert(o.indexes.map((x, i) => ({ group_id: g.id, player_id: players[i]!, index_snapshot: x, playing_handicap: Math.floor(x + 0.5) }))).select('id'));
  const teams: string[] = [];
  for (const t of [0, 1]) {
    const row = ok(await admin.from('teams').insert({ event_id: ev.id, name: `T${t}`, sort_order: t }).select('id').single());
    teams.push(row.id);
    ok(await admin.from('team_members').insert([2 * t, 2 * t + 1].map((i) => ({ team_id: row.id, event_id: ev.id, player_id: players[i]! }))).select('player_id'));
  }
  ok(await admin.from('mg_matches').insert(Array.from({ length: 18 / (o.holes ?? 18) }, (_, segment) => ({ event_id: ev.id, round_number: 1, segment, team_a: teams[0], team_b: teams[1] }))).select('id'));
  const view = async () => {
    const { data: rounds } = await admin.from('rounds').select('id, round_number, tee_id, holes_counted, cancelled_at').eq('event_id', ev.id);
    return eventMemberGuest(admin, ev, (await mgSettings(admin, ev.id))!, rounds!);
  };
  return { ev, rd, g, teams, view };
}
const score = async (g: { id: string }, who: number[], gross: (hole: number, par: number, i: number) => number | null) =>
  ok(await admin.from('scores').insert(tee.holes.flatMap((x) => who.map((i) => ({ group_id: g.id, player_id: players[i]!, hole: x.number, gross: gross(x.number, x.par, i) })))
    .filter((r) => r.gross !== null)).select('id'));

beforeAll(async () => {
  seasonId = ok(await admin.from('seasons').select('id').limit(1).single()).id;
  tee = ok(await admin.from('tees').select('id, holes(number, par)').eq('name', 'Blue').limit(1).single()) as typeof tee;
  tee.holes.sort((a, b) => a.number - b.number);
  players = ok(await admin.from('players').insert([0, 1, 2, 3].map((i) => ({ name: `Teams ${i}`, email: `teams${i}x${stamp}@example.test`, on_tour: true }))).select('id, name')).sort((a, b) => a.name.localeCompare(b.name)).map((p) => p.id as string);
});
afterAll(async () => {
  await admin.from('events').delete().in('id', events);
  await admin.from('players').delete().in('id', players);
});

describe('a team’s handicap is rounded once, at the end', () => {
  // 8.5 and 11.5: half of 20 is 10. Rounding each player first (9 and 12) made it 11.
  const indexes = [8.5, 11.5, 0, 0];
  it('on the card and in the match', async () => {
    const m = await memberGuest('alt_shot', { indexes });
    expect((await loadCard(admin, m.g)).event.sides!.map((s) => s.teamHandicap)).toEqual([10, 0]);
    // Team 1 bogeys every hole, Team 2 pars every hole: 10 holes halved, 8 lost.
    await score(m.g, [0, 2], (_, par, i) => par + (i === 0 ? 1 : 0));
    expect((await m.view()).matches[0]!.up).toBe(-8);
  });
  it('a round played before 2027 keeps the strokes it was played with', async () => {
    const m = await memberGuest('alt_shot', { indexes, playDate: '2026-12-20' });
    expect((await loadCard(admin, m.g)).event.sides!.map((s) => s.teamHandicap)).toEqual([11, 0]);
    await score(m.g, [0, 2], (_, par, i) => par + (i === 0 ? 1 : 0));
    expect((await m.view()).matches[0]!.up).toBe(-7);
  });
});

it('a match on a card that started on 10 shows from the first hole played', async () => {
  const m = await memberGuest('four_ball', { indexes: [0, 0, 0, 0], startHole: 10 });
  await score(m.g, [0, 1, 2, 3], (hole, par, i) => (hole >= 10 && hole <= 14 ? par + (i > 1 ? 1 : 0) : null));
  expect((await m.view()).matches[0]).toMatchObject({ up: 5, left: 13, started: true, result: null });
});

it('a back-nine match the rain cut gives nobody points', async () => {
  const m = await memberGuest('four_ball', { indexes: [0, 0, 0, 0], holes: 9 });
  await score(m.g, [0, 1, 2, 3], (hole, par, i) => (hole <= 9 ? par + (i > 1 ? 1 : 0) : null));
  await admin.from('rounds').update({ holes_counted: [1, 2, 3, 4, 5, 6, 7, 8, 9] }).eq('id', m.rd.id);
  await admin.from('groups').update({ locked: true, signed_at: new Date().toISOString() }).eq('id', m.g.id);
  const v = await m.view();
  expect(v.matches.map((x) => x.result)).toEqual([1, null]);
  expect(v.tables[0]!.rows.map((r) => [r.points, r.played])).toEqual([[1, 1], [0, 1]]);
});
