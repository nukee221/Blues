import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { localSupabase } from './supabaseEnv';

const h = vi.hoisted(() => ({ admin: null as unknown, commish: '' as string }));
vi.mock('next/navigation', () => ({ redirect: (u: string) => { throw new Error(`NEXT_REDIRECT:${u}`); } }));
vi.mock('@/lib/auth', () => ({
  requireUser: async () => ({ userId: 'c', player: { id: h.commish, is_commissioner: true } }),
  requireCommissioner: async () => ({ userId: 'c', player: { id: h.commish, is_commissioner: true } }),
}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => h.admin }));

import { setHandicapOverride } from '@/actions/handicapOverrides';
import { withEventIndexes } from '@/lib/handicapOverrides';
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
let me: { id: string; handicap_index: number | null };
let openGp: string;
let signedGp: string;

beforeAll(async () => {
  const { data: season } = await admin.from('seasons').select('id').limit(1).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: ps } = await admin.from('players').select('id, handicap_index, is_commissioner').like('email', 'player%@example.test').order('email');
  h.commish = ps!.find((p) => p.is_commissioner)!.id;
  me = { id: ps![2]!.id, handicap_index: ps![2]!.handicap_index == null ? null : Number(ps![2]!.handicap_index) };
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: `INT hcp ${stamp}`, event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'net', allowance_pct: 100 }).select('id').single();
  eventId = ev!.id;
  const { data: rounds } = await admin.from('rounds').insert([1, 2].map((n) => ({ event_id: eventId, round_number: n, tee_id: tee!.id, kind: 'stroke' }))).select('id, round_number');
  const r = (n: number) => rounds!.find((x) => x.round_number === n)!.id;
  // Round 1 card signed (locked), round 2 card out but not signed; both locked in at the player's own index.
  const { data: g1 } = await admin.from('groups').insert({ round_id: r(1), code: `HC${stamp % 10000}A`.slice(0, 6), locked: true, signed_at: new Date().toISOString() }).select('id').single();
  const { data: g2 } = await admin.from('groups').insert({ round_id: r(2), code: `HD${stamp % 10000}B`.slice(0, 6) }).select('id').single();
  const { data: gp } = await admin.from('group_players').insert([
    { group_id: g1!.id, player_id: me.id, index_snapshot: me.handicap_index, playing_handicap: 10 },
    { group_id: g2!.id, player_id: me.id, index_snapshot: me.handicap_index, playing_handicap: 10 },
  ]).select('id, group_id');
  signedGp = gp!.find((x) => x.group_id === g1!.id)!.id;
  openGp = gp!.find((x) => x.group_id === g2!.id)!.id;
});

afterAll(async () => {
  await admin.from('events').delete().eq('id', eventId);
});

describe('handicap override for one event', () => {
  it('needs a reason', async () => {
    const r = await setHandicapOverride(eventId, me.id, 20, ' ');
    expect(r.ok).toBe(false);
  });

  it('sets the index for this event: unsigned cards are recalculated, signed cards stay; logged', async () => {
    expect(data(await setHandicapOverride(eventId, me.id, 20.4, 'New GHIN not posted'))).toEqual({ cards: 1 });
    const { data: open } = await admin.from('group_players').select('index_snapshot, playing_handicap').eq('id', openGp).single();
    expect(Number(open!.index_snapshot)).toBe(20.4);
    expect(open!.playing_handicap).not.toBe(10);
    const { data: signed } = await admin.from('group_players').select('index_snapshot, playing_handicap').eq('id', signedGp).single();
    expect(signed!.playing_handicap).toBe(10);
    const [row] = await withEventIndexes(admin, eventId, [{ id: me.id, handicap_index: me.handicap_index }]);
    expect(row!.handicap_index).toBe(20.4);
    const { data: log } = await admin.from('audit_log').select('after').eq('entity', 'handicap_override').eq('entity_id', eventId);
    expect(log!.some((l) => (l.after as { reason: string }).reason === 'New GHIN not posted')).toBe(true);
  });

  it('clearing goes back to the player’s own index on unsigned cards', async () => {
    data(await setHandicapOverride(eventId, me.id, null, 'Override cleared'));
    const { data: open } = await admin.from('group_players').select('index_snapshot').eq('id', openGp).single();
    expect(open!.index_snapshot == null ? null : Number(open!.index_snapshot)).toBe(me.handicap_index);
    const [row] = await withEventIndexes(admin, eventId, [{ id: me.id, handicap_index: me.handicap_index }]);
    expect(row!.handicap_index).toBe(me.handicap_index);
  });
});
