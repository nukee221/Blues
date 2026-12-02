import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { localSupabase } from './supabaseEnv';

const h = vi.hoisted(() => ({ admin: null as unknown, commish: '', me: { id: '', name: '', is_commissioner: false }, sent: [] as { to: string; subject: string; html: string }[] }));
vi.mock('next/navigation', () => ({ redirect: (u: string) => { throw new Error(`NEXT_REDIRECT:${u}`); } }));
vi.mock('@/lib/auth', () => ({
  requireUser: async () => ({ userId: 'u', player: h.me }),
  requireCommissioner: async () => ({ userId: 'c', player: { id: h.commish, is_commissioner: true } }),
}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => h.admin }));
vi.mock('@/lib/supabase/server', () => ({ createServerClient: async () => h.admin }));
vi.mock('@/lib/mailer', () => ({ getMailer: () => ({ send: async (m: never) => { h.sent.push(m); }, sendBatch: async (ms: never[]) => { h.sent.push(...ms); } }) }));

import { moveRound, moveTeeTimes, setEventCancelled, setEventNotice, setRoundCancelled } from '@/actions/eventChanges';
import { register } from '@/actions/registration';
import { finalizeEvent } from '@/actions/points';
import { loadPointsEvent, strokePlacings } from '@/lib/pointsCore';

const env = localSupabase();
const admin = createClient(env.url, env.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
h.admin = admin;
const stamp = Date.now();
let eventId: string;
let r1: string;
let r2: string;
let g1: string;
let g2: string;
let ps: { id: string; name: string; email: string }[];

beforeAll(async () => {
  process.env.APP_URL = 'https://example.test';
  const { data: season } = await admin.from('seasons').select('id').limit(1).single();
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').limit(1).single();
  const pars = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const { data: players } = await admin.from('players').select('id, name, email, is_commissioner').like('email', 'player%@example.test').order('email');
  h.commish = players!.find((p) => p.is_commissioner)!.id;
  ps = players!.slice(4, 8) as never;
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: `INT changes ${stamp}`, event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'gross' }).select('id').single();
  eventId = ev!.id;
  const { data: rs } = await admin.from('rounds').insert([1, 2].map((n) => ({ event_id: eventId, round_number: n, tee_id: tee!.id, play_date: `2027-05-0${n}`, kind: 'stroke' }))).select('id, round_number');
  r1 = rs!.find((r) => r.round_number === 1)!.id;
  r2 = rs!.find((r) => r.round_number === 2)!.id;
  await admin.from('registrations').insert(ps.map((p) => ({ event_id: eventId, player_id: p.id })));
  // Round 1 played and signed (two groups of two); round 2 has groups but no scores yet.
  for (const [k, pair] of [[0, ps.slice(0, 2)], [1, ps.slice(2, 4)]] as const) {
    const { data: g } = await admin.from('groups').insert({ round_id: r1, tee_time: `09:${k}0` }).select('id').single();
    await admin.from('group_players').insert(pair.map((p) => ({ group_id: g!.id, player_id: p.id, playing_handicap: 0 })));
    await admin.from('scores').insert(pair.flatMap((p, i) => pars.map((x) => ({ group_id: g!.id, player_id: p.id, hole: x.number, gross: x.par + (x.number === 1 ? k * 2 + i : 0) }))));
    await admin.from('groups').update({ locked: true, signed_at: new Date().toISOString() }).eq('id', g!.id);
  }
  const { data: a } = await admin.from('groups').insert({ round_id: r2, tee_time: '09:30' }).select('id').single();
  const { data: b } = await admin.from('groups').insert({ round_id: r2, tee_time: '09:40' }).select('id').single();
  g1 = a!.id; g2 = b!.id;
  await admin.from('group_players').insert([...ps.slice(0, 2).map((p) => ({ group_id: g1, player_id: p.id, playing_handicap: 0 })), ...ps.slice(2, 4).map((p) => ({ group_id: g2, player_id: p.id, playing_handicap: 0 }))]);
});
afterAll(async () => {
  await admin.from('audit_log').delete().in('entity_id', [eventId, r1, r2]);
  await admin.from('chat_messages').delete().eq('event_id', eventId);
  await admin.from('events').delete().eq('id', eventId);
});

describe('real-world changes', () => {
  it('tee times move up: each player is emailed his own new time; the chat says it once', async () => {
    h.sent = [];
    const r = await moveTeeTimes(r2, { [g1]: '07:30', [g2]: '07:40' }, 'heat');
    expect(r).toEqual({ ok: true, data: { moved: 2 } });
    const { data: gs } = await admin.from('groups').select('id, tee_time').in('id', [g1, g2]);
    expect(gs!.map((g) => String(g.tee_time).slice(0, 5)).sort()).toEqual(['07:30', '07:40']);
    expect(h.sent.map((m) => m.to).sort()).toEqual(ps.map((p) => p.email).sort());
    const first = h.sent.find((m) => m.to === ps[0]!.email)!;
    expect(first.html).toContain('Your new tee time: 7:30');
    expect(first.html).toContain('was 9:30');
    expect(first.html).toContain('Why: heat');
    const { data: chat } = await admin.from('chat_messages').select('body').eq('event_id', eventId);
    expect(chat!.some((c) => /tee times changed/.test(c.body as string))).toBe(true);
  });

  it('postpone: no date, a note players see; then moved to a new date', async () => {
    expect((await moveRound(r2, null, 'course closed', false)).ok).toBe(true);
    let { data: rd } = await admin.from('rounds').select('play_date, change_note').eq('id', r2).single();
    expect(rd).toEqual({ play_date: null, change_note: 'Postponed: new date to be announced (course closed)' });
    h.sent = [];
    expect((await moveRound(r2, '2027-05-09')).ok).toBe(true);
    ({ data: rd } = await admin.from('rounds').select('play_date, change_note').eq('id', r2).single());
    expect(rd!.play_date).toBe('2027-05-09');
    expect(rd!.change_note).toMatch(/^Moved from/);
    expect(h.sent.length).toBe(4); // every registered player
  });

  it('a cancelled round does not count: the event finishes on round 1 alone', async () => {
    expect((await setRoundCancelled(r2, true, 'rain', false)).ok).toBe(true);
    const placings = await strokePlacings(admin as never, await loadPointsEvent(admin as never, eventId));
    expect(placings.length).toBe(4);
    expect((await setRoundCancelled(r1, true)).ok).toBe(false); // the only round left
    expect((await setRoundCancelled(r2, false, '', false)).ok).toBe(true);
  });

  it('a cancelled event: no sign-ups, no finalize; bringing it back undoes that', async () => {
    expect((await setEventCancelled(eventId, true, 'storm', false)).ok).toBe(true);
    expect(await finalizeEvent(eventId)).toMatchObject({ ok: false, code: 'wrong_status' });
    await admin.from('events').update({ status: 'published', registration_deadline: new Date(Date.now() + 86400_000).toISOString() }).eq('id', eventId);
    const { data: other } = await admin.from('players').select('id, name').like('email', 'player%@example.test').order('email').range(10, 10).single();
    h.me = { id: other!.id, name: other!.name, is_commissioner: false };
    expect(await register(eventId)).toMatchObject({ ok: false });
    expect((await setEventCancelled(eventId, false, '', false)).ok).toBe(true);
    expect((await register(eventId)).ok).toBe(true);
  });

  it('notice banner: set and cleared', async () => {
    expect((await setEventNotice(eventId, 'Cart path only today')).ok).toBe(true);
    expect((await admin.from('events').select('notice').eq('id', eventId).single()).data!.notice).toBe('Cart path only today');
    expect((await setEventNotice(eventId, null)).ok).toBe(true);
    expect((await admin.from('events').select('notice').eq('id', eventId).single()).data!.notice).toBeNull();
  });
});
