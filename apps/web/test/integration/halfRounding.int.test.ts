import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { localSupabase } from './supabaseEnv';

/** Course handicap of exactly 12.5 is 13 from now on; a round that already saved 12 keeps it and its net score. */
const h = vi.hoisted(() => ({ admin: null as unknown, me: { id: '', on_tour: true } }));
vi.mock('next/server', () => ({ after: () => {} }));
vi.mock('@/lib/notify', async (load) => ({ ...(await load<typeof import('@/lib/notify')>()), afterReply: () => {} }));
vi.mock('@/lib/auth', () => ({ requireUser: async () => ({ userId: 'u', player: h.me }) }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => h.admin }));
import { addRoundPlayer, setRoundPlayerTee } from '@/actions/roundPlayers';
import { finishRound, roundLatest, startRound } from '@/actions/rounds';
import { totals } from '@/lib/casualRound';
import { centralToday } from '@/lib/home';

const env = localSupabase();
const admin = createClient(env.url, env.serviceKey, { auth: { persistSession: false } });
h.admin = admin;
const people: string[] = [];
let course = '', tee = '', other = '';

beforeAll(async () => {
  const s = Date.now();
  const { data, error } = await admin.from('players').insert([0, 1, 2].map((i) => ({ name: `Half ${i} ${s}`, email: `half${i}-${s}@example.test`, handicap_index: 12.7, on_tour: true }))).select('id');
  if (error) throw error;
  people.push(...data!.map((p) => p.id as string));
  h.me.id = people[0]!;
  course = (await admin.from('courses').insert({ name: `Half ${s}` }).select('id').single()).data!.id as string;
  for (const [name, rating] of [['Half', 71.8], ['Low', 70.8]] as const) {
    const t = await admin.from('tees').insert({ course_id: course, name, rating, slope: 113, par: 72 }).select('id').single();
    if (t.error) throw t.error;
    if (name === 'Half') tee = t.data.id as string; else other = t.data.id as string;
    const hs = await admin.from('holes').insert(Array.from({ length: 18 }, (_, i) => ({ tee_id: t.data.id, number: i + 1, par: 4, stroke_index: i + 1 })));
    if (hs.error) throw hs.error;
  }
}, 30_000);
afterAll(async () => {
  await admin.from('casual_rounds').delete().in('created_by', people);
  await admin.from('courses').delete().eq('id', course);
  await admin.from('players').delete().in('id', people);
});
const rowOf = async (round: string, player: string) => (await admin.from('casual_round_players').select('id, course_handicap').eq('round_id', round).eq('player_id', player).single()).data! as { id: string; course_handicap: number };

it('a new round gives 13', async () => {
  const r = await startRound({ teeId: tee, holes: 18, startHole: 1, playDate: centralToday(), playerIds: [people[1]!], guests: [] });
  if (!r.ok) throw new Error(r.error);
  expect([(await rowOf(r.data.id, people[0]!)).course_handicap, (await rowOf(r.data.id, people[1]!)).course_handicap]).toEqual([13, 13]);
});

it('a round saved with 12 keeps 12 and its net score: opened, finished, reopened, and when others join', async () => {
  const id = (await admin.from('casual_rounds').insert({ created_by: people[0], tee_id: tee, play_date: centralToday(), holes: 18 }).select('id').single()).data!.id as string;
  await admin.from('casual_round_players').insert([0, 1].map((i) => ({ round_id: id, player_id: people[i], position: i, course_handicap: 12 })));
  const [a, b] = [await rowOf(id, people[0]!), await rowOf(id, people[1]!)];
  await admin.from('casual_scores').insert([a, b].flatMap((x) => Array.from({ length: 18 }, (_, i) => ({ round_player_id: x.id, hole: i + 1, gross: 5, client_ts: new Date().toISOString() }))));
  const net = async () => {
    const r = await roundLatest(id);
    if (!r.ok) throw new Error(r.error);
    const v = r.data;
    return v.players.slice(0, 2).map((p) => [p.courseHandicap, totals(v.holes, v.scores[p.id]!, p.courseHandicap).net]);
  };
  const was = [[12, 78], [12, 78]];
  expect(await net()).toEqual(was);
  expect((await addRoundPlayer(id, { playerId: people[2]! })).ok).toBe(true);
  const c = await rowOf(id, people[2]!);
  expect(c.course_handicap).toBe(13); // joins under the new rounding
  await admin.from('casual_scores').insert(Array.from({ length: 18 }, (_, i) => ({ round_player_id: c.id, hole: i + 1, gross: 4, client_ts: new Date().toISOString() })));
  expect(await net()).toEqual(was);
  expect((await finishRound(id, true)).ok).toBe(true);
  expect(await net()).toEqual(was);
  expect((await setRoundPlayerTee(id, b.id, other)).ok).toBe(false); // finished: no changes
  expect((await finishRound(id, false)).ok).toBe(true);
  expect(await net()).toEqual(was);
  // Only a tee change works it out again, for that player alone.
  expect((await setRoundPlayerTee(id, b.id, other)).ok).toBe(true); // 11.5
  expect((await rowOf(id, people[1]!)).course_handicap).toBe(12);
  expect((await setRoundPlayerTee(id, b.id, tee)).ok).toBe(true);
  expect((await rowOf(id, people[1]!)).course_handicap).toBe(13);
  expect((await rowOf(id, people[0]!)).course_handicap).toBe(12);
});
