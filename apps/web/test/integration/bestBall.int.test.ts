import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { localSupabase } from './supabaseEnv';
import { computeAwards, loadPointsEvent } from '@/lib/pointsCore';

// Finalizing a best-ball event ranks teams by their best score per hole and gives each player
// season points from the team's finish (average of the places covered, or the team place's points).
const env = localSupabase();
const admin = createClient(env.url, env.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const stamp = Date.now();
let eventId: string;
let players: string[];

beforeAll(async () => {
  const { data: season } = await admin.from('seasons').select('id').limit(1).single();
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').limit(1).single();
  const pars = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number).map((h) => h.par);
  const { data: ev, error } = await admin
    .from('events')
    .insert({ season_id: season!.id, name: `INT best ball ${stamp}`, event_type: 'regular', status: 'in_progress', handicap_mode: 'gross', scoring: 'best_ball', scores_per_hole: 1, team_points: 'average' })
    .select('id')
    .single();
  if (error) throw error;
  eventId = ev!.id;
  const { data: r } = await admin.from('rounds').insert({ event_id: eventId, round_number: 1, tee_id: tee!.id, play_date: '2098-05-01', kind: 'stroke' }).select('id').single();
  const { data: ps } = await admin.from('players').select('id').order('email').limit(4);
  players = ps!.map((p) => p.id);
  await admin.from('registrations').insert(players.map((player_id) => ({ event_id: eventId, player_id })));
  const { data: teams } = await admin.from('teams').insert([{ event_id: eventId, name: 'A', sort_order: 0 }, { event_id: eventId, name: 'B', sort_order: 1 }]).select('id, name');
  const team = (n: string) => teams!.find((t) => t.name === n)!.id;
  await admin.from('team_members').insert([
    { team_id: team('A'), event_id: eventId, player_id: players[0] }, { team_id: team('A'), event_id: eventId, player_id: players[1] },
    { team_id: team('B'), event_id: eventId, player_id: players[2] }, { team_id: team('B'), event_id: eventId, player_id: players[3] },
  ]);
  const { data: g } = await admin.from('groups').insert({ round_id: r!.id, code: `BB${stamp % 10000}` }).select('id').single();
  await admin.from('group_players').insert(players.map((player_id) => ({ group_id: g!.id, player_id, playing_handicap: 0 })));
  // Team A: player 0 birdies the front nine and bogeys the back, player 1 the other way round -> 18 birdies.
  // Team B: player 2 makes pars, player 3 bogeys -> all pars. A beats B, though each A player alone is +0.
  const card = (fn: (p: number, i: number) => number) => pars.map(fn);
  const cards = [
    card((p, i) => (i < 9 ? p - 1 : p + 1)),
    card((p, i) => (i < 9 ? p + 1 : p - 1)),
    card((p) => p),
    card((p) => p + 1),
  ];
  const rows = cards.flatMap((c, k) => c.map((gross, i) => ({ group_id: g!.id, player_id: players[k], hole: i + 1, gross })));
  const { error: sErr } = await admin.from('scores').insert(rows);
  if (sErr) throw sErr;
  await admin.from('groups').update({ locked: true, signed_at: new Date().toISOString() }).eq('id', g!.id);
});

afterAll(async () => {
  await admin.from('events').delete().eq('id', eventId);
});

describe('finalizing a best-ball event', () => {
  it('average: the winning pair shares 1st and 2nd, the other pair 3rd and 4th', async () => {
    const ev = await loadPointsEvent(admin, eventId);
    const { awards, table } = await computeAwards(admin, ev);
    const pts = (id: string) => awards.find((x) => x.playerId === id)!.points;
    const avg = (a: number, b: number) => Math.round(((a + b) / 2) * 100) / 100;
    expect([pts(players[0]!), pts(players[1]!)]).toEqual([avg(table[0]!, table[1]!), avg(table[0]!, table[1]!)]);
    expect(pts(players[3]!)).toBe(avg(table[2]!, table[3]!));
  });
  it('full: both winners get 1st-place points', async () => {
    await admin.from('events').update({ team_points: 'full' }).eq('id', eventId);
    const ev = await loadPointsEvent(admin, eventId);
    const { awards, table } = await computeAwards(admin, ev);
    expect(awards.find((x) => x.playerId === players[1])!.points).toBe(table[0]);
    expect(awards.find((x) => x.playerId === players[2])!.points).toBe(table[1]);
  });
  it('shamble: the same cards scored by Stableford points; the birdie pair still wins', async () => {
    await admin.from('events').update({ scoring: 'shamble', team_points: 'average' }).eq('id', eventId);
    const ev = await loadPointsEvent(admin, eventId);
    const { awards, table } = await computeAwards(admin, ev);
    const avg = (a: number, b: number) => Math.round(((a + b) / 2) * 100) / 100;
    expect(awards.find((x) => x.playerId === players[0])!.points).toBe(avg(table[0]!, table[1]!));
    expect(awards.find((x) => x.playerId === players[3])!.points).toBe(avg(table[2]!, table[3]!));
  });
});
