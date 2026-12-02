import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { localSupabase } from './supabaseEnv';

// Season Championship: only the top 8 sign themselves up; a tie for 1st needs the playoff winner.
const h = vi.hoisted(() => ({ admin: null as unknown, me: { id: '', name: '', is_commissioner: false }, commish: '' }));
vi.mock('next/navigation', () => ({ redirect: (u: string) => { throw new Error(`NEXT_REDIRECT:${u}`); } }));
vi.mock('@/lib/auth', () => ({
  requireUser: async () => ({ userId: 'u', player: h.me }),
  requireCommissioner: async () => ({ userId: 'c', player: { id: h.commish, is_commissioner: true } }),
}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => h.admin }));
vi.mock('@/lib/supabase/server', () => ({ createServerClient: async () => h.admin }));
vi.mock('@/lib/mailer', () => ({ getMailer: () => ({ send: async () => {}, sendBatch: async () => {} }) }));

import { register, withdraw, adminSetRegistration } from '@/actions/registration';
import { setChampionshipPlayoff } from '@/actions/championship';
import { finalizeEvent } from '@/actions/points';

const env = localSupabase();
const admin = createClient(env.url, env.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
h.admin = admin;
const stamp = Date.now();
let seasonId: string;
let regularId: string;
let champId: string;
let ps: { id: string; name: string }[] = [];
const as = (i: number) => { h.me = { id: ps[i]!.id, name: ps[i]!.name, is_commissioner: false }; };

beforeAll(async () => {
  const { data: season, error } = await admin.from('seasons').insert({ year: 2096 }).select('id').single();
  if (error) throw error;
  seasonId = season!.id;
  const { data: players } = await admin.from('players').select('id, name, is_commissioner').like('email', 'player%@example.test').order('email');
  ps = players!.slice(0, 11);
  h.commish = players!.find((p) => p.is_commissioner)!.id;
  // A final regular event: players 0-9 earn 100, 90, ... 10 points (8th = 30). Player 10 has none.
  const { data: reg } = await admin.from('events').insert({ season_id: seasonId, name: `INT champ regular ${stamp}`, event_type: 'regular', format: 'stroke', status: 'final', handicap_mode: 'net' }).select('id').single();
  regularId = reg!.id;
  await admin.from('points_awards').insert(ps.slice(0, 10).map((p, i) => ({ event_id: regularId, player_id: p.id, points: 100 - i * 10 })));
  const { data: ch } = await admin.from('events').insert({ season_id: seasonId, name: `INT Championship ${stamp}`, event_type: 'championship', format: 'stroke', status: 'published', handicap_mode: 'net', registration_deadline: new Date(Date.now() + 86400_000).toISOString() }).select('id').single();
  champId = ch!.id;
});

afterAll(async () => {
  await admin.from('audit_log').delete().in('entity_id', [champId, regularId]);
  await admin.from('events').delete().in('id', [champId, regularId]);
  await admin.from('seasons').delete().eq('id', seasonId);
});

describe('Season Championship', () => {
  it('the top 8 sign themselves up; 9th and below cannot; the commissioner adds anyone', async () => {
    as(1);
    expect(await register(champId)).toMatchObject({ ok: true, data: { status: 'registered' } });
    as(7); // 8th in points
    expect(await register(champId)).toMatchObject({ ok: true, data: { status: 'registered' } });
    as(8); // 9th
    const r = await register(champId);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/top 8/);
    as(10); // no points at all
    expect((await register(champId)).ok).toBe(false);
    // A qualifier can withdraw.
    as(7);
    expect(await withdraw(champId)).toMatchObject({ ok: true, data: { status: 'withdrawn' } });
    // The commissioner adds a non-qualifier.
    expect((await adminSetRegistration(champId, ps[8]!.id, 'registered')).ok).toBe(true);
    const { data: field } = await admin.from('registrations').select('player_id').eq('event_id', champId).eq('status', 'registered');
    expect(new Set(field!.map((f) => f.player_id))).toEqual(new Set([ps[1]!.id, ps[8]!.id]));
  });

  it('a tie for 1st: finalize waits for the playoff winner; the winner is 1st alone, the other 2nd', async () => {
    const { data: tee } = await admin.from('tees').select('id, holes(number, par)').limit(1).single();
    const pars = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
    await admin.from('events').update({ status: 'in_progress' }).eq('id', champId);
    const { data: round } = await admin.from('rounds').insert({ event_id: champId, round_number: 1, tee_id: tee!.id, kind: 'stroke', play_date: '2096-10-01' }).select('id').single();
    const { data: g } = await admin.from('groups').insert({ round_id: round!.id }).select('id').single();
    const three = [ps[0]!.id, ps[1]!.id, ps[2]!.id];
    await admin.from('group_players').insert(three.map((player_id) => ({ group_id: g!.id, player_id, playing_handicap: 0 })));
    // Players 0 and 1 shoot par (tied 1st), player 2 one over.
    await admin.from('scores').insert(three.flatMap((player_id, k) => pars.map((x) => ({ group_id: g!.id, player_id, hole: x.number, gross: x.par + (k === 2 && x.number === 1 ? 1 : 0) }))));
    await admin.from('groups').update({ locked: true, signed_at: new Date().toISOString() }).eq('id', g!.id);

    const before = await finalizeEvent(champId);
    expect(before.ok).toBe(false);
    if (!before.ok) expect(before.error).toMatch(/playoff winner/);
    expect((await setChampionshipPlayoff(champId, ps[2]!.id)).ok).toBe(false); // not tied for 1st
    expect((await setChampionshipPlayoff(champId, ps[1]!.id)).ok).toBe(true);
    expect((await finalizeEvent(champId)).ok).toBe(true);
    const { data: awards } = await admin.from('points_awards').select('player_id, points').eq('event_id', champId);
    const pts = new Map(awards!.map((a) => [a.player_id, Number(a.points)]));
    expect(pts.get(ps[1]!.id)!).toBeGreaterThan(pts.get(ps[0]!.id)!);
    expect(pts.get(ps[0]!.id)!).toBeGreaterThan(pts.get(ps[2]!.id)!);
    // Final: the winner can no longer be changed.
    expect((await setChampionshipPlayoff(champId, ps[0]!.id)).ok).toBe(false);
  });
});
