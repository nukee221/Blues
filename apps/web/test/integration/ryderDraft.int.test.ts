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

import { getDraftView, makePick, startDraft, undoLastPick } from '@/actions/ryderDraft';
import type { ActionResult } from '@/lib/actionResult';

function data<T>(r: ActionResult<T>): T {
  if (!r.ok) throw new Error(`expected ok, got ${r.code}: ${r.error}`);
  return r.data;
}
const code = (r: ActionResult<unknown>) => (r.ok ? null : r.code);

const env = localSupabase();
const admin = createClient(env.url, env.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
h.admin = admin;
const stamp = Date.now();
let eventId: string;
let p: string[] = [];

beforeAll(async () => {
  const { data: season } = await admin.from('seasons').select('id').limit(1).single();
  const { data: ps } = await admin.from('players').select('id, is_commissioner').like('email', 'player%@example.test').order('email');
  p = ps!.slice(1, 7).map((x) => x.id); // 6 players; p[0] Red captain, p[1] Blue captain
  h.commish = ps!.find((x) => x.is_commissioner)!.id;
  const { data: ev, error } = await admin.from('events').insert({
    season_id: season!.id, name: `INT ryder ${stamp}`, event_type: 'ryder_cup', format: 'ryder_cup', status: 'published', handicap_mode: 'gross',
    rc_red_captain: p[0], rc_blue_captain: p[1], rc_first_pick: 'blue', rc_points_per_point: 25, rc_winner_bonus: 50,
  }).select('id').single();
  if (error) throw error;
  eventId = ev!.id;
  await admin.from('registrations').insert(p.slice(0, 5).map((player_id) => ({ event_id: eventId, player_id })));
});

afterAll(async () => {
  await admin.from('events').delete().eq('id', eventId);
});

describe('Ryder Cup draft', () => {
  it('waits for registration to close and an even field', async () => {
    expect(code(await startDraft(eventId))).toBe('wrong_status');
    await admin.from('events').update({ status: 'registration_closed' }).eq('id', eventId);
    expect(code(await startDraft(eventId))).toBe('invalid'); // 5 registered
    await admin.from('registrations').insert({ event_id: eventId, player_id: p[5] });
    data(await startDraft(eventId));
    const v = data(await getDraftView(eventId));
    expect([v.red, v.blue, v.onClock, v.available.length]).toEqual([[p[0]], [p[1]], 'blue', 4]);
  });

  it('only the captain on the clock picks (or a commissioner); snake order Blue, Red, Red, Blue', async () => {
    h.me = { id: p[0]!, is_commissioner: false }; // Red captain, not their turn
    expect(code(await makePick(eventId, p[2]!))).toBe('invalid');
    h.me = { id: p[1]!, is_commissioner: false };
    expect(data(await makePick(eventId, p[2]!))).toEqual({ team: 'blue', pickNo: 1 });
    expect(code(await makePick(eventId, p[3]!))).toBe('invalid'); // now Red's turn
    h.me = { id: p[0]!, is_commissioner: false };
    data(await makePick(eventId, p[3]!));
    expect(code(await makePick(eventId, p[3]!))).toBe('invalid'); // already taken
    h.me = { id: h.commish, is_commissioner: true }; // commissioner picks for Red
    expect(data(await makePick(eventId, p[4]!))).toEqual({ team: 'red', pickNo: 3 });
  });

  it('undo returns the last pick; the last pick finishes even teams', async () => {
    data(await undoLastPick(eventId));
    let v = data(await getDraftView(eventId));
    expect(v.available.sort()).toEqual([p[4], p[5]].sort());
    expect(v.onClock).toBe('red');
    h.me = { id: p[0]!, is_commissioner: false };
    data(await makePick(eventId, p[5]!));
    h.me = { id: p[1]!, is_commissioner: false };
    data(await makePick(eventId, p[4]!));
    v = data(await getDraftView(eventId));
    expect([v.done, v.red.length, v.blue.length, v.onClock]).toEqual([true, 3, 3, null]);
  });
});
