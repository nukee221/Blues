import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { localSupabase } from './supabaseEnv';

const h = vi.hoisted(() => ({ admin: null as unknown, me: { id: '', is_commissioner: false }, commish: '' as string }));
vi.mock('next/navigation', () => ({ redirect: (u: string) => { throw new Error(`NEXT_REDIRECT:${u}`); } }));
vi.mock('@/lib/auth', () => ({
  requireUser: async () => ({ userId: 'u', player: h.me }),
  requireCommissioner: async () => ({ userId: 'c', player: { id: h.commish, is_commissioner: true } }),
}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => h.admin }));
vi.mock('@/lib/supabase/server', () => ({ createServerClient: async () => h.admin }));

import { drawPods, getPodsView, setPodResult, setPodTieOrder } from '@/actions/pods';
import { closePlayIn, drawPodKnockout, getBracketView } from '@/actions/bracket';
import type { ActionResult } from '@/lib/actionResult';

function data<T>(r: ActionResult<T>): T {
  if (!r.ok) throw new Error(`expected ok, got ${r.code}: ${r.error}`);
  return r.data;
}

const env = localSupabase();
const admin = createClient(env.url, env.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
h.admin = admin;
const stamp = Date.now();
let eventId: string;
let players: string[] = [];

beforeAll(async () => {
  const { data: season } = await admin.from('seasons').select('id').limit(1).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: ev, error } = await admin
    .from('events')
    .insert({ season_id: season!.id, name: `INT pods ${stamp}`, event_type: 'match_play', format: 'match_play', status: 'in_progress', handicap_mode: 'net', bracket_type: 'pods', pod_advance: 7 })
    .select('id')
    .single();
  if (error) throw error;
  eventId = ev!.id;
  await admin.from('rounds').insert({ event_id: eventId, round_number: 1, tee_id: tee!.id, kind: 'stroke' });
  const { data: ps } = await admin.from('players').select('id, is_commissioner').like('email', 'player%@example.test').order('email');
  players = ps!.slice(0, 10).map((p) => p.id);
  h.commish = ps!.find((p) => p.is_commissioner)!.id;
  h.me = { id: players[0]!, is_commissioner: false };
  await admin.from('registrations').insert(players.map((player_id) => ({ event_id: eventId, player_id })));
});

afterAll(async () => {
  await admin.from('events').delete().eq('id', eventId);
});

describe('pods', () => {
  it('a pods event has no play-in', async () => {
    const r = await closePlayIn(eventId);
    expect(r.ok).toBe(false);
  });

  it('draws 10 players into 3 pods with every round-robin match', async () => {
    expect(data(await drawPods(eventId, 3, 'balanced'))).toEqual({ pods: 3 });
    const v = data(await getPodsView(eventId));
    expect(v.pods.map((p) => p.members.length).sort()).toEqual([3, 3, 4]);
    expect(v.pods.map((p) => p.matches.length).sort()).toEqual([3, 3, 6]);
    expect(v.advance).toBe(7);
    // redraw is fine before any result
    data(await drawPods(eventId, 2, 'random'));
    expect(data(await getPodsView(eventId)).pods).toHaveLength(2);
  });

  it('results make the standings; once results are in the pods cannot be redrawn', async () => {
    data(await drawPods(eventId, 5, 'balanced')); // 5 pods of 2: one match each
    const v = data(await getPodsView(eventId));
    const pod = v.pods[0]!;
    const m = pod.matches[0]!;
    data(await setPodResult(eventId, m.id, m.b, '2&1'));
    const after = data(await getPodsView(eventId)).pods.find((p) => p.id === pod.id)!;
    expect(after.standings[0]).toMatchObject({ playerId: m.b, points: 1, position: 1, needsDecision: false });
    const redraw = await drawPods(eventId, 2, 'balanced');
    expect(redraw.ok ? null : redraw.code).toBe('scores_entered');
    const bad = await setPodResult(eventId, m.id, players[9]!, null);
    expect(bad.ok ? null : bad.code).toBe('invalid');
  });

  it('a halved match leaves a tie for the commissioner to order', async () => {
    const v = data(await getPodsView(eventId));
    const pod = v.pods[1]!;
    const m = pod.matches[0]!;
    data(await setPodResult(eventId, m.id, 'halved', null));
    let p = data(await getPodsView(eventId)).pods.find((x) => x.id === pod.id)!;
    expect(p.standings.every((r) => r.needsDecision && r.points === 0.5)).toBe(true);
    data(await setPodTieOrder(eventId, pod.id, [m.b, m.a]));
    p = data(await getPodsView(eventId)).pods.find((x) => x.id === pod.id)!;
    expect(p.standings.map((r) => [r.playerId, r.position, r.needsDecision])).toEqual([[m.b, 1, false], [m.a, 2, false]]);
  });

  it('the knockout: suggested seeds (pod winners by points first), top seed gets the bye; the pods then lock', async () => {
    let v = data(await getPodsView(eventId));
    const early = await drawPodKnockout(eventId, v.seeds);
    expect(early.ok ? null : early.code).toBe('not_playable'); // pod results missing
    for (const p of v.pods) for (const m of p.matches) if (!m.winner && !m.halved) data(await setPodResult(eventId, m.id, m.a, '1 UP'));
    v = data(await getPodsView(eventId));
    expect(v.podsDone).toBe(true);
    expect(v.seeds).toHaveLength(7);
    // 5 pods of 2: the 5 winners are seeds 1-5 (each has 1 point; the halved pod's winner by tie order has ½)
    const winners = v.pods.map((p) => p.standings[0]!.playerId);
    expect(v.seeds.slice(0, 4).every((s) => winners.includes(s))).toBe(true);
    const wrong = await drawPodKnockout(eventId, v.seeds.slice(0, 6));
    expect(wrong.ok ? null : wrong.code).toBe('invalid');
    const b = data(await drawPodKnockout(eventId, v.seeds));
    expect(b.size).toBe(8);
    const r1m1 = b.matches.find((m) => m.id === 'R1M1')!;
    expect([r1m1.a, r1m1.isBye]).toEqual([v.seeds[0], true]);
    const bv = data(await getBracketView(eventId));
    expect(bv.pods).toBe(true);
    expect(bv.seeds[v.seeds[0]!]).toBe(1);
    const locked = await setPodResult(eventId, v.pods[0]!.matches[0]!.id, 'halved', null);
    expect(locked.ok ? null : locked.code).toBe('wrong_status');
  });
});
