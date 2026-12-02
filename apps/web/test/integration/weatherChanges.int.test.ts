import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { localSupabase } from './supabaseEnv';

const h = vi.hoisted(() => ({ admin: null as unknown, commish: '', sent: [] as { to: string; subject: string; html: string }[] }));
vi.mock('next/navigation', () => ({ redirect: (u: string) => { throw new Error(`NEXT_REDIRECT:${u}`); } }));
vi.mock('@/lib/auth', () => ({
  requireUser: async () => ({ userId: 'c', player: { id: h.commish, is_commissioner: true } }),
  requireCommissioner: async () => ({ userId: 'c', player: { id: h.commish, is_commissioner: true } }),
}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => h.admin }));
vi.mock('@/lib/supabase/server', () => ({ createServerClient: async () => h.admin }));
vi.mock('@/lib/mailer', () => ({ getMailer: () => ({ send: async (m: never) => { h.sent.push(m); }, sendBatch: async (ms: never[]) => { h.sent.push(...ms); } }) }));

import { addMakeupGroup, replayRound, setPlaySuspended, shortenRound, withdrawPlayer } from '@/actions/weatherChanges';
import { loadPointsEvent, strokePlacings } from '@/lib/pointsCore';
import { getRoundLeaderboard } from '@/actions/leaderboard';

const env = localSupabase();
const admin = createClient(env.url, env.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
h.admin = admin;
const stamp = Date.now();
const events: string[] = [];
let ps: { id: string; name: string; email: string }[];
let seasonId: string;
let teeId: string;
let pars: { number: number; par: number }[];

/** A one-round gross stroke event, the four players in two groups of two. */
async function makeEvent(name: string) {
  const { data: ev } = await admin.from('events').insert({ season_id: seasonId, name: `INT ${name} ${stamp}`, event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'gross' }).select('id').single();
  events.push(ev!.id);
  const { data: r } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: teeId, play_date: '2027-05-01', kind: 'stroke' }).select('id').single();
  await admin.from('registrations').insert(ps.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  const groups: string[] = [];
  for (const pair of [ps.slice(0, 2), ps.slice(2, 4)]) {
    const { data: g } = await admin.from('groups').insert({ round_id: r!.id, tee_time: '09:30' }).select('id').single();
    await admin.from('group_players').insert(pair.map((p) => ({ group_id: g!.id, player_id: p.id, playing_handicap: 0 })));
    groups.push(g!.id);
  }
  return { eventId: ev!.id as string, roundId: r!.id as string, groups };
}
/** Player i scores par + i on hole 1, par elsewhere, on the given holes. */
const scoreRows = (gid: string, pi: number[], holes: number[]) => pi.flatMap((i) => holes.map((n) => ({ group_id: gid, player_id: ps[i]!.id, hole: n, gross: pars.find((x) => x.number === n)!.par + (n === 1 ? i : 0) })));

beforeAll(async () => {
  process.env.APP_URL = 'https://example.test';
  const { data: season } = await admin.from('seasons').select('id').limit(1).single();
  seasonId = season!.id;
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').limit(1).single();
  teeId = tee!.id;
  pars = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const { data: players } = await admin.from('players').select('id, name, email, is_commissioner').like('email', 'player%@example.test').order('email');
  h.commish = players!.find((p) => p.is_commissioner)!.id;
  ps = players!.slice(4, 8) as never;
});
afterAll(async () => {
  await admin.from('chat_messages').delete().in('event_id', events);
  await admin.from('events').delete().in('id', events);
});

const front9 = [1, 2, 3, 4, 5, 6, 7, 8, 9];

describe('weather and injuries', () => {
  it('suspend: no score goes in until play resumes; then the group carries on', async () => {
    const e = await makeEvent('suspend');
    expect((await setPlaySuspended(e.roundId, true, 'lightning', false)).ok).toBe(true);
    const { error } = await admin.from('scores').insert(scoreRows(e.groups[0]!, [0], [1]));
    expect(error?.code).toBe('HGSUS');
    const res = await setPlaySuspended(e.roundId, false, '', false, '2027-05-02');
    expect(res.ok).toBe(true);
    expect((await admin.from('scores').insert(scoreRows(e.groups[0]!, [0], [1]))).error).toBeNull();
    const { data: rd } = await admin.from('rounds').select('play_date, suspended_at, change_note').eq('id', e.roundId).single();
    expect(rd).toMatchObject({ play_date: '2027-05-02', suspended_at: null });
    expect(rd!.change_note).toMatch(/each group finishes from where it stopped/);
  });

  it('rain-shortened: only the counted holes count (hole 10 is ignored); cards lock; replay clears it all', async () => {
    const e = await makeEvent('shorten');
    await admin.from('scores').insert([...scoreRows(e.groups[0]!, [0, 1], front9), ...scoreRows(e.groups[1]!, [2, 3], front9)]);
    await admin.from('scores').insert({ group_id: e.groups[0]!, player_id: ps[0]!.id, hole: 10, gross: 12 });
    expect(await shortenRound(e.roundId, [...front9, 10], '', false)).toMatchObject({ ok: false }); // three players have no 10th
    h.sent = [];
    expect((await shortenRound(e.roundId, front9, 'rain')).ok).toBe(true);
    expect(h.sent.length).toBe(4);
    const { data: gs } = await admin.from('groups').select('locked').in('id', e.groups);
    expect(gs!.every((g) => g.locked)).toBe(true);
    const placings = await strokePlacings(admin as never, await loadPointsEvent(admin as never, e.eventId));
    expect(placings.map((p) => [p.playerId, p.position])).toEqual(ps.map((p, i) => [p.id, i + 1]));
    const board = await getRoundLeaderboard(e.roundId);
    if (!board.ok) throw new Error(board.error);
    expect(board.data.holesCounted).toEqual(front9);
    expect(board.data.rows.find((r) => r.playerId === ps[0]!.id)!.thru).toBe(9);

    expect((await replayRound(e.roundId, '2027-06-01', 'washed out', false)).ok).toBe(true);
    const { count } = await admin.from('scores').select('id', { count: 'exact', head: true }).in('group_id', e.groups);
    expect(count).toBe(0);
    const { data: rd } = await admin.from('rounds').select('play_date, holes_counted').eq('id', e.roundId).single();
    expect(rd).toEqual({ play_date: '2027-06-01', holes_counted: null });
    expect((await admin.from('groups').select('locked').in('id', e.groups)).data!.every((g) => !g.locked)).toBe(true);
  });

  it('injury: withdrawn with no points is not placed; with last-place points he is behind every finisher', async () => {
    const e = await makeEvent('injury');
    expect((await withdrawPlayer(e.eventId, ps[3]!.id, 'last', 'knee', true)).ok).toBe(true);
    expect((await withdrawPlayer(e.eventId, ps[2]!.id, 'none', '', false)).ok).toBe(true);
    const { data: gp } = await admin.from('group_players').select('player_id, withdrawn').eq('group_id', e.groups[1]!);
    expect(gp!.every((m) => m.withdrawn)).toBe(true);
    const all = pars.map((x) => x.number);
    await admin.from('scores').insert(scoreRows(e.groups[0]!, [0, 1], all));
    await admin.from('groups').update({ locked: true, signed_at: new Date().toISOString() }).eq('id', e.groups[0]!);
    const placings = await strokePlacings(admin as never, await loadPointsEvent(admin as never, e.eventId));
    expect(placings.map((p) => [p.playerId, p.position])).toEqual([[ps[0]!.id, 1], [ps[1]!.id, 2], [ps[3]!.id, 3]]);
    // Even if the withdrawn players' cards get filled in later (put back in a group by hand), the choice stands.
    await admin.from('group_players').update({ withdrawn: false }).eq('group_id', e.groups[1]!);
    await admin.from('scores').insert(scoreRows(e.groups[1]!, [2, 3], all));
    await admin.from('groups').update({ locked: true, signed_at: new Date().toISOString() }).eq('id', e.groups[1]!);
    const again = await strokePlacings(admin as never, await loadPointsEvent(admin as never, e.eventId));
    expect(again.map((p) => [p.playerId, p.position])).toEqual([[ps[0]!.id, 1], [ps[1]!.id, 2], [ps[3]!.id, 3]]);
    const { data: chat } = await admin.from('chat_messages').select('body').eq('event_id', e.eventId);
    expect(chat!.some((c) => /withdrawn \(keeps last-place points\)/.test(c.body as string))).toBe(true);
  });

  it('make-up group: a player moves to his own group on another day with a new code; an emptied group goes', async () => {
    const e = await makeEvent('makeup');
    h.sent = [];
    const r = await addMakeupGroup(e.roundId, [ps[0]!.id], '2027-05-04', '08:00', 'work trip');
    if (!r.ok) throw new Error(r.error);
    const { data: g } = await admin.from('groups').select('play_date, tee_time, code').eq('id', r.data.groupId).single();
    expect(g!.play_date).toBe('2027-05-04');
    expect(String(g!.tee_time).slice(0, 5)).toBe('08:00');
    expect(g!.code).toBeTruthy();
    expect(h.sent.map((m) => m.to)).toEqual([ps[0]!.email]);
    expect(h.sent[0]!.html).toContain(`/c/${g!.code}`);
    expect((await addMakeupGroup(e.roundId, [ps[1]!.id], '2027-05-04', null, '', false)).ok).toBe(true);
    expect((await admin.from('groups').select('id').eq('id', e.groups[0]!)).data).toEqual([]);
    await admin.from('scores').insert(scoreRows(e.groups[1]!, [2], [1]));
    expect(await addMakeupGroup(e.roundId, [ps[2]!.id], '2027-05-04', null, '', false)).toMatchObject({ ok: false });
  });
});
