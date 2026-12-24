import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { localSupabase } from './supabaseEnv';

const h = vi.hoisted(() => ({ admin: null as unknown, me: { id: '', on_tour: true } }));
vi.mock('server-only', () => ({}));
vi.mock('next/server', () => ({ after: () => {} }));
vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock('@/lib/auth', () => ({ requireUser: async () => ({ userId: 'u', player: h.me }) }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => h.admin }));
vi.mock('@/lib/supabase/server', () => ({ createServerClient: async () => h.admin }));

import { addRoundPlayer } from '@/actions/roundPlayers';
import { startRound } from '@/actions/rounds';
import { casualRoundView, roundForMe } from '@/lib/casualRoundServer';

const env = localSupabase();
const admin = createClient(env.url, env.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
h.admin = admin;
const stamp = Date.now();
let me = '', friend = '', nineCourse = '', nineTee = '', fullTee = '';

beforeAll(async () => {
  const { data: ps, error } = await admin.from('players').insert([['Ten', 10], ['Eighteen', 18]].map(([name, handicap_index]) => ({ name: `Start ${name}`, email: `start${name}${stamp}@example.test`, on_tour: true, handicap_index }))).select('id, handicap_index');
  if (error) throw error;
  me = ps!.find((p) => Number(p.handicap_index) === 10)!.id;
  friend = ps!.find((p) => Number(p.handicap_index) === 18)!.id;
  h.me.id = me;
  nineCourse = (await admin.from('courses').insert({ name: `Made-up Nine ${stamp}` }).select('id').single()).data!.id;
  nineTee = (await admin.from('tees').insert({ course_id: nineCourse, name: 'White', rating: 33.5, slope: 110, par: 36 }).select('id').single()).data!.id;
  await admin.from('holes').insert(Array.from({ length: 9 }, (_, i) => ({ tee_id: nineTee, number: i + 1, par: 4, stroke_index: i + 1 })));
  fullTee = (await admin.from('tees').select('id').eq('name', 'Blue').limit(1).single()).data!.id;
});
afterAll(async () => {
  await admin.from('players').delete().in('id', [me, friend]);
  await admin.from('courses').delete().eq('id', nineCourse);
});
const begin = async (teeId: string, startHole: 1 | 10, playerIds: string[] = []) => {
  const r = await startRound({ teeId, playDate: '2026-12-24', holes: 18, startHole, playerIds, guests: [] });
  if (!r.ok) throw new Error(r.error);
  return r.data.id;
};
const view = async (id: string) => casualRoundView(admin, (await roundForMe(admin, id, me))!, me);

describe('starting an everyday round', () => {
  it('a course with only 9 holes: handicaps by the USGA 9-hole rule, at the start and when someone is added', async () => {
    const id = await begin(nineTee, 1);
    expect((await addRoundPlayer(id, { playerId: friend })).ok).toBe(true);
    const v = await view(id);
    expect(v.holes.length).toBe(9);
    expect(v.players.map((p) => p.courseHandicap)).toEqual([2, 6]);
  });
  it('18 holes off the 10th tee: the card goes 10 to 18, then 1 to 9', async () => {
    const v = await view(await begin(fullTee, 10));
    expect(v.holes.map((x) => x.number)).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(v.order).toEqual(v.holes.map((x) => x.number));
  });
  it('18 holes off the 1st tee is as before', async () => {
    expect((await view(await begin(fullTee, 1))).holes.map((x) => x.number)).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
  });
});
