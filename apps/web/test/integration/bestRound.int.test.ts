import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { localSupabase } from './supabaseEnv';

// Best round only (0050): season-points placings use each player's better finished round.
const h = vi.hoisted(() => ({ admin: null as unknown, commish: '' }));
vi.mock('next/navigation', () => ({ redirect: (u: string) => { throw new Error(`NEXT_REDIRECT:${u}`); } }));
vi.mock('@/lib/auth', () => ({
  requireUser: async () => ({ userId: 'u', player: { id: h.commish, is_commissioner: true } }),
  requireCommissioner: async () => ({ userId: 'c', player: { id: h.commish, is_commissioner: true } }),
}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => h.admin }));
vi.mock('@/lib/supabase/server', () => ({ createServerClient: async () => h.admin }));

import { loadPointsEvent, strokePlacings } from '@/lib/pointsCore';
import { setBestRoundOnly } from '@/actions/bestRound';

const env = localSupabase();
const admin = createClient(env.url, env.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
h.admin = admin;
const stamp = Date.now();
let seasonId: string;
let eventId: string;
let ps: string[] = [];

beforeAll(async () => {
  const { data: season, error } = await admin.from('seasons').insert({ year: 2095 }).select('id').single();
  if (error) throw error;
  seasonId = season!.id;
  const { data: players } = await admin.from('players').select('id, is_commissioner').like('email', 'player%@example.test').order('email');
  h.commish = players!.find((p) => p.is_commissioner)!.id;
  ps = players!.slice(1, 4).map((p) => p.id);
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').limit(1).single();
  const par = new Map((tee!.holes as { number: number; par: number }[]).map((x) => [x.number, x.par]));
  const { data: ev } = await admin.from('events').insert({ season_id: seasonId, name: `INT best round ${stamp}`, event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'gross' }).select('id').single();
  eventId = ev!.id;
  const card = async (round: number, who: string[], over: (p: number, hole: number) => number) => {
    const { data: rd } = await admin.from('rounds').insert({ event_id: eventId, round_number: round, tee_id: tee!.id, play_date: `2095-02-0${round}`, kind: 'stroke' }).select('id').single();
    const { data: g } = await admin.from('groups').insert({ round_id: rd!.id, code: round === 1 ? 'BRA234' : 'BRB234', tee_time: '08:00' }).select('id').single();
    await admin.from('group_players').insert(who.map((p) => ({ group_id: g!.id, player_id: p, playing_handicap: 0 })));
    const { error: sErr } = await admin.from('scores').insert(who.flatMap((p) => [...par.entries()].map(([hole, pr]) => ({ group_id: g!.id, player_id: p, hole, gross: pr + over(ps.indexOf(p), hole) }))));
    if (sErr) throw sErr;
    await admin.from('groups').update({ locked: true }).eq('id', g!.id);
  };
  // A: E then +18. B: +18 then -1. C: +1, no round 2.
  await card(1, ps, (p, hole) => (p === 0 ? 0 : p === 1 ? 1 : hole === 1 ? 1 : 0));
  await card(2, ps.slice(0, 2), (p, hole) => (p === 0 ? 1 : hole === 1 ? -1 : 0));
});

afterAll(async () => {
  await admin.from('events').delete().eq('id', eventId);
  await admin.from('seasons').delete().eq('id', seasonId);
});

describe('best round only', () => {
  it('rounds add up by default: a player missing a round is not placed', async () => {
    const pl = await strokePlacings(admin, await loadPointsEvent(admin, eventId));
    expect(pl.map((p) => [ps.indexOf(p.playerId), p.position])).toEqual([[1, 1], [0, 2]]);
  });

  it('with best round only, each player’s better round counts and one finished round is enough', async () => {
    const r = await setBestRoundOnly(eventId, true);
    expect(r.ok).toBe(true);
    const pl = await strokePlacings(admin, await loadPointsEvent(admin, eventId));
    expect(pl.map((p) => [ps.indexOf(p.playerId), p.position])).toEqual([[1, 1], [0, 2], [2, 3]]);
    const { data: log } = await admin.from('audit_log').select('after').eq('entity_id', eventId);
    expect(log!.some((l) => (l.after as { best_round_only?: boolean }).best_round_only === true)).toBe(true);
  });
  it('on a final imported event, toggling recalculates season points from the cards', async () => {
    const off = await setBestRoundOnly(eventId, false);
    expect(off.ok).toBe(true);
    const { error: evErr } = await admin.from('events').update({ status: 'final', source: 'squabbit' }).eq('id', eventId);
    if (evErr) throw evErr;
    await admin.from('points_awards').delete().eq('event_id', eventId);
    const { error: insErr } = await admin.from('points_awards').insert({ event_id: eventId, player_id: ps[0], points: 1, override: false });
    if (insErr) throw insErr;
    const r = await setBestRoundOnly(eventId, true);
    expect(r.ok).toBe(true);
    const { data: awards } = await admin.from('points_awards').select('player_id, points, override').eq('event_id', eventId);
    expect(awards!.map((a) => a.player_id).sort()).toEqual([...ps].sort());
    expect(awards!.find((a) => a.player_id === ps[0])!.points).not.toBe(1);
    expect(awards!.every((a) => a.override === false)).toBe(true);
  });
});
