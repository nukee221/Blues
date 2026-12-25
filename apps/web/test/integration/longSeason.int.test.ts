import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { localSupabase } from './supabaseEnv';

// A long season: 16 finished events x 72 players is 1,152 points rows, over the 1,000 rows one request returns.
const h = vi.hoisted(() => ({ admin: null as unknown, me: '', events: [] as { id: string; awards: unknown[] }[], teamPlayers: [] as { id: string; points: number | null }[] }));
vi.mock('server-only', () => ({}));
vi.mock('next/link', () => ({ default: () => null }));
vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock('@/components/PointsAdmin', () => ({ default: (p: { events: typeof h.events }) => { h.events = p.events; return null; } }));
vi.mock('@/components/TeamsEditor', () => ({ default: (p: { players: typeof h.teamPlayers }) => { h.teamPlayers = p.players; return null; } }));
vi.mock('@/lib/auth', () => ({
  requireUser: async () => ({ userId: 'u', player: { id: h.me } }),
  requireCommissioner: async () => ({ userId: 'u', player: { id: h.me, is_commissioner: true } }),
}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => h.admin }));
vi.mock('@/lib/supabase/server', () => ({ createServerClient: async () => h.admin }));

import { getStandings } from '@/actions/points';
import TeamsPage from '@/app/admin/events/[id]/teams/page';
import SeasonPointsPage from '@/app/admin/seasons/[id]/points/page';
import { championshipQualifiers } from '@/lib/championship';
import { trophyExtras } from '@/lib/trophiesServer';

const env = localSupabase();
const admin = createClient(env.url, env.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
h.admin = admin;
vi.stubGlobal('React', React); // the pages' JSX
const ok = <T,>(r: { data: T; error: unknown }) => { if (r.error) throw r.error; return r.data as NonNullable<T>; };
const EVENTS = 16, FIELD = 72, stamp = Date.now();
let seasonId = '';
let players: string[] = [];
let events: string[] = [];
let nextEvent = '';
const total = new Map<string, number>();
// The real top 8 score 100 in every event: 1,600. The next eight score 1,590, all of it in two events each. So whichever
// rows a short read leaves out, someone from the next eight passes the top 8.
const pointsFor = (e: number, p: number) => (p < 8 ? 100 : p < 16 ? (Math.floor(e / 2) === p - 8 ? 795 : 0) : 1);

beforeAll(async () => {
  seasonId = ok(await admin.from('seasons').insert({ year: 2098 }).select('id').single()).id;
  players = ok(await admin.from('players').insert(Array.from({ length: FIELD }, (_, i) => ({ name: `Long ${String(i).padStart(2, '0')}`, email: `long${i}x${stamp}@example.test`, on_tour: true }))).select('id')).map((p) => p.id as string);
  h.me = players[0]!;
  for (let e = 0; e < EVENTS; e++) {
    const id = ok(await admin.from('events').insert({ season_id: seasonId, name: `Long ${e}`, event_type: 'regular', format: 'stroke', status: 'final' }).select('id').single()).id as string;
    events.push(id);
    ok(await admin.from('points_awards').insert(players.map((player_id, p) => ({ event_id: id, player_id, points: pointsFor(e, p) }))).select('id'));
    players.forEach((p, i) => total.set(p, (total.get(p) ?? 0) + pointsFor(e, i)));
  }
  nextEvent = ok(await admin.from('events').insert({ season_id: seasonId, name: 'Long next', event_type: 'regular', format: 'stroke', status: 'published' }).select('id').single()).id;
  ok(await admin.from('registrations').insert(players.map((player_id) => ({ event_id: nextEvent, player_id }))).select('id'));
}, 60_000);
afterAll(async () => {
  await admin.from('events').delete().in('id', [...events, nextEvent]);
  await admin.from('seasons').delete().eq('id', seasonId);
  await admin.from('players').delete().in('id', players);
});

describe('a season with more than 1,000 points rows', () => {
  it('every player has every event in the standings', async () => {
    const r = await getStandings(seasonId);
    if (!r.ok) throw new Error(r.error);
    expect(r.data.filter((x) => x.total !== total.get(x.playerId) || x.eventsPlayed !== EVENTS)).toEqual([]);
    expect(r.data).toHaveLength(FIELD);
  });
  it('the Championship places go to the real top 8', async () => {
    expect([...(await championshipQualifiers(admin, seasonId))].sort()).toEqual(players.slice(0, 8).sort());
  });
  it('trophies see every finish', async () => {
    const { places } = await trophyExtras(admin, players[0]!);
    const mine = new Map(places.map((p) => [p.eventId, p.place]));
    expect(events.map((e) => mine.get(e))).toEqual(events.map(() => 2));
  });
  it('the commissioner points page lists every award', async () => {
    renderToStaticMarkup(await SeasonPointsPage({ params: Promise.resolve({ id: seasonId }) }));
    expect(events.map((e) => h.events.find((x) => x.id === e)?.awards.length)).toEqual(events.map(() => FIELD));
  });
  it('teams by season standings use every point', async () => {
    renderToStaticMarkup(await TeamsPage({ params: Promise.resolve({ id: nextEvent }) }));
    expect(h.teamPlayers.filter((p) => p.points !== total.get(p.id))).toEqual([]);
    expect(h.teamPlayers).toHaveLength(FIELD);
  });
});
