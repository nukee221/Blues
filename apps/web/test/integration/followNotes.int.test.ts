import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { localSupabase } from './supabaseEnv';

const DEVICE = 'D'.repeat(43);
const CODE = 'FNTSA2';
const h = vi.hoisted(() => ({ admin: null as unknown, me: { id: '', name: '', is_commissioner: false }, commish: '' as string }));
vi.mock('next/navigation', () => ({ redirect: (u: string) => { throw new Error(`NEXT_REDIRECT:${u}`); } }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: 'D'.repeat(43) }), set: () => {} }), headers: async () => new Headers() }));
vi.mock('@/lib/auth', () => ({
  requireUser: async () => ({ userId: 'u', player: h.me }),
  requireCommissioner: async () => ({ userId: 'c', player: { id: h.commish, is_commissioner: true } }),
}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => h.admin }));
vi.mock('@/lib/supabase/server', () => ({ createServerClient: async () => h.admin }));
vi.mock('@/lib/mailer', () => ({ getMailer: () => ({ send: async () => {}, sendBatch: async () => {} }) }));

import { adminSignCard, reopenCard } from '@/actions/signing';
import { saveScores } from '@/actions/scorecard';
import { register } from '@/actions/registration';
import { toggleReaction } from '@/actions/chat';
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
let groupId: string;
let fan: string;
let star: { id: string; name: string };
let other: string;
let pars: { number: number; par: number }[];

const notes = async (forId: string) =>
  ((await admin.from('chat_messages').select('body').eq('kind', 'follow').eq('for_player_id', forId).eq('event_id', eventId)).data ?? []).map((m) => m.body as string);

beforeAll(async () => {
  const { data: season } = await admin.from('seasons').select('id').limit(1).single();
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').limit(1).single();
  pars = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const { data: ps } = await admin.from('players').select('id, name, is_commissioner').like('email', 'player%@example.test').order('email');
  h.commish = ps!.find((p) => p.is_commissioner)!.id;
  fan = ps![4]!.id;
  star = { id: ps![5]!.id, name: ps![5]!.name };
  other = ps![6]!.id;
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: `INT follow ${stamp}`, event_type: 'regular', format: 'stroke', status: 'published', handicap_mode: 'gross', registration_deadline: new Date(Date.now() + 86400_000).toISOString() }).select('id').single();
  eventId = ev!.id;
  const { data: round } = await admin.from('rounds').insert({ event_id: eventId, round_number: 1, tee_id: tee!.id, kind: 'stroke' }).select('id').single();
  await admin.from('follows').upsert({ follower_id: fan, followee_id: star.id });
  h.me = { id: star.id, name: star.name, is_commissioner: false };
  data(await register(eventId)); // sign-up note
  await admin.from('registrations').insert({ event_id: eventId, player_id: other });
  await admin.from('events').update({ status: 'in_progress' }).eq('id', eventId);
  const { data: g } = await admin.from('groups').insert({ round_id: round!.id, code: CODE, scorer_device_token: DEVICE, scorer_player_id: star.id }).select('id').single();
  groupId = g!.id;
  await admin.from('group_players').insert([star.id, other].map((player_id) => ({ group_id: groupId, player_id, playing_handicap: 0 })));
});

afterAll(async () => {
  await admin.from('follows').delete().eq('follower_id', fan).eq('followee_id', star.id);
  await admin.from('chat_messages').delete().eq('event_id', eventId);
  await admin.from('events').delete().eq('id', eventId);
});

describe('private notes about players you follow', () => {
  it('a sign-up, an eagle (once), and a finished round (once) — only for the follower', async () => {
    expect(await notes(fan)).toEqual([expect.stringMatching(/signed up for INT follow/)]);
    // Eagle on the first par-4 or par-5: gross par − 2.
    const hole = pars.find((x) => x.par >= 4)!;
    const ts = () => new Date().toISOString();
    const all = pars.flatMap((x) => [
      { playerId: star.id, hole: x.number, gross: x.number === hole.number ? x.par - 2 : x.par, clientTs: ts() },
      { playerId: other, hole: x.number, gross: x.par, clientTs: ts() },
    ]);
    data(await saveScores(CODE, all));
    data(await saveScores(CODE, [{ playerId: star.id, hole: hole.number, gross: hole.par - 2, clientTs: new Date(Date.now() + 1000).toISOString() }]));
    expect((await notes(fan)).filter((b) => /made an eagle on hole/.test(b))).toHaveLength(1);
    data(await adminSignCard(groupId, star.id, 'scorer'));
    data(await adminSignCard(groupId, other, 'attest'));
    const par = pars.reduce((a, x) => a + x.par, 0);
    expect((await notes(fan)).filter((b) => b.includes('finished round 1'))).toEqual([`★ ${star.name} finished round 1 of INT follow ${stamp}: ${par - 2} (−2).`]);
    // Reopen and sign again: no second note.
    h.me = { id: h.commish, name: 'C', is_commissioner: true };
    data(await reopenCard(groupId, 'test'));
    data(await adminSignCard(groupId, star.id, 'scorer'));
    data(await adminSignCard(groupId, other, 'attest'));
    expect((await notes(fan)).filter((b) => b.includes('finished round 1'))).toHaveLength(1);
    // Someone who does not follow gets nothing.
    expect(await notes(other)).toEqual([]);
  });

  it('only the follower can react to a private note', async () => {
    const { data: note } = await admin.from('chat_messages').select('id').eq('kind', 'follow').eq('for_player_id', fan).eq('event_id', eventId).limit(1).single();
    h.me = { id: other, name: 'Other', is_commissioner: false };
    const r = await toggleReaction(note!.id, '🔥');
    expect(r.ok).toBe(false);
    h.me = { id: fan, name: 'Fan', is_commissioner: false };
    expect((await toggleReaction(note!.id, '🔥')).ok).toBe(true);
  });
});
