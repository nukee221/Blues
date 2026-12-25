import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { localSupabase } from './supabaseEnv';

// Tour events that start on another hole, are cut short, or are played as the evening starts.
const h = vi.hoisted(() => ({ admin: null as unknown, me: '' }));
vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined, set: () => {} }) }));
vi.mock('@/lib/auth', () => ({ requireUser: async () => ({ userId: 'u', player: { id: h.me, on_tour: true, home_club: null } }) }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => h.admin }));
vi.mock('@/lib/supabase/server', () => ({ createServerClient: async () => h.admin }));

import { getMyFollows } from '@/actions/follows';
import { getRoundLeaderboard } from '@/actions/leaderboard';
import { loadCard } from '@/lib/cardData';
import { eventNassau } from '@/lib/nassau';
import { computeAwards, loadPointsEvent } from '@/lib/pointsCore';

const env = localSupabase();
const admin = createClient(env.url, env.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
h.admin = admin;
const ok = <T,>(r: { data: T; error: unknown }) => { if (r.error) throw r.error; return r.data as NonNullable<T>; };
const stamp = Date.now();
let seasonId = '';
let tee: { id: string; holes: { number: number; par: number; stroke_index: number }[] };
let players: string[] = [];
const events: string[] = [];

async function event(fields: object, hcps: number[], startHole = 1) {
  const ev = ok(await admin.from('events').insert({ season_id: seasonId, name: `INT tour ${stamp} ${events.length}`, event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'gross', ...fields }).select('*').single());
  events.push(ev.id);
  const rd = ok(await admin.from('rounds').insert({ event_id: ev.id, round_number: 1, tee_id: tee.id, kind: 'stroke', play_date: '2098-06-01' }).select('*').single());
  await admin.from('registrations').insert(hcps.map((_, i) => ({ event_id: ev.id, player_id: players[i]!, in_nassau: true })));
  const g = ok(await admin.from('groups').insert({ round_id: rd.id, code: `T${events.length}${stamp % 10000}`, start_hole: startHole }).select('id, round_id').single());
  ok(await admin.from('group_players').insert(hcps.map((playing_handicap, i) => ({ group_id: g.id, player_id: players[i]!, playing_handicap }))).select('id'));
  return { ev, rd, g };
}

beforeAll(async () => {
  seasonId = ok(await admin.from('seasons').select('id').limit(1).single()).id;
  tee = ok(await admin.from('tees').select('id, holes(number, par, stroke_index)').eq('name', 'Blue').limit(1).single()) as typeof tee;
  tee.holes.sort((a, b) => a.number - b.number);
  players = ok(await admin.from('players').insert([0, 1, 2, 3].map((i) => ({ name: `Tour ${i}`, email: `tour${i}x${stamp}@example.test`, on_tour: true }))).select('id, name')).sort((a, b) => a.name.localeCompare(b.name)).map((p) => p.id as string);
  h.me = players[0]!;
});
afterAll(async () => {
  await admin.from('events').delete().in('id', events);
  await admin.from('players').delete().in('id', players);
});

it('a Nassau for a group that starts on 10 shows the back nine as it is played', async () => {
  const { ev, rd, g } = await event({ nassau_mode: 'gross', nassau_type: 'match', nassau_cents: 500 }, [0, 0], 10);
  ok(await admin.from('scores').insert(tee.holes.filter((x) => x.number >= 10).flatMap((x) => [0, 1].map((i) => ({ group_id: g.id, player_id: players[i]!, hole: x.number, gross: x.par + i })))).select('id'));
  const r = await eventNassau(admin, ev, [rd]);
  const back = r.rounds[0]!.games[0]!.matches[0]!.bets.find((b) => b.segment === 'back' && b.press === 0)!;
  expect([back.up, back.left, back.result]).toEqual([9, 0, 1]);
});

describe('a quota event cut to the front nine', () => {
  const hcps = [2, 12, 20, 28];
  const nine = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  let made: Awaited<ReturnType<typeof event>>;
  const strokes = (hcp: number, si: number) => Math.trunc(hcp / 18) + (si <= hcp % 18 ? 1 : 0);
  beforeAll(async () => {
    made = await event({ scoring: 'quota' }, hcps);
    // Everyone plays every hole exactly to handicap; the group got as far as hole 11.
    ok(await admin.from('scores').insert(tee.holes.filter((x) => x.number <= 11).flatMap((x) => hcps.map((c, i) => ({ group_id: made.g.id, player_id: players[i]!, hole: x.number, gross: x.par + strokes(c, x.stroke_index) })))).select('id'));
    await admin.from('rounds').update({ holes_counted: nine }).eq('id', made.rd.id);
    await admin.from('groups').update({ locked: true, signed_at: new Date().toISOString() }).eq('id', made.g.id);
  });
  const quotaOf = (hcp: number) => tee.holes.slice(0, 9).reduce((q, x) => q + 2 - strokes(hcp, x.stroke_index), 0);

  it('the leaderboard measures each player against the nine holes that count', async () => {
    const b = await getRoundLeaderboard(made.rd.id);
    if (!b.ok) throw new Error(b.error);
    expect(players.map((p) => b.data.rows.find((r) => r.playerId === p)!.quota)).toEqual(hcps.map(quotaOf));
  });
  it('season points use the same quota', async () => {
    const b = await getRoundLeaderboard(made.rd.id);
    if (!b.ok) throw new Error(b.error);
    const { awards } = await computeAwards(admin, await loadPointsEvent(admin, made.ev.id));
    const pts = new Map(awards.map((a) => [a.playerId, a.points]));
    const byBoard = [...b.data.rows].sort((x, y) => (y.points ?? 0) - (x.points ?? 0)).map((r) => r.playerId);
    expect(byBoard.map((p) => pts.get(p))).toEqual([...byBoard.map((p) => pts.get(p)!)].sort((x, y) => y - x));
    // 2 and 12: one point a stroke either way, so exactly to handicap is exactly quota for both.
    expect(pts.get(players[0]!)).toBe(pts.get(players[1]!));
  });
  it('the scorecard knows which holes count', async () => {
    expect((await loadCard(admin, made.g)).round.holes_counted).toEqual(nine);
  });
});

it('Following: tonight’s event is still the next one after 7 PM Central', async () => {
  const twoWeekends = await event({ status: 'in_progress' }, []);
  await admin.from('rounds').update({ play_date: '2097-05-11' }).eq('id', twoWeekends.rd.id);
  ok(await admin.from('rounds').insert({ event_id: twoWeekends.ev.id, round_number: 2, tee_id: tee.id, kind: 'stroke', play_date: '2097-05-25' }).select('id'));
  const nextWeek = await event({ status: 'published' }, []);
  await admin.from('rounds').update({ play_date: '2097-05-18' }).eq('id', nextWeek.rd.id);
  ok(await admin.from('registrations').insert([twoWeekends, nextWeek].map((x) => ({ event_id: x.ev.id, player_id: players[3]! }))).select('id'));
  ok(await admin.from('follows').insert({ follower_id: players[0]!, followee_id: players[3]! }).select('followee_id'));
  const at = async (iso: string) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(iso) });
    try {
      const r = await getMyFollows();
      if (!r.ok) throw new Error(r.error);
      return r.data.following[0]!.nextEvent!.id;
    } finally { vi.useRealTimers(); }
  };
  expect(await at('2097-05-11T23:00:00Z')).toBe(twoWeekends.ev.id); // 6:00 PM Central
  expect(await at('2097-05-12T00:30:00Z')).toBe(twoWeekends.ev.id); // 7:30 PM Central
});
