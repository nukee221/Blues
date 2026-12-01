import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { localSupabase } from './supabaseEnv';
import { computeAwards, loadPointsEvent } from '@/lib/pointsCore';

// Finalizing a Stableford event places players by most points, not fewest strokes.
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
    .insert({ season_id: season!.id, name: `INT stableford ${stamp}`, event_type: 'regular', status: 'in_progress', handicap_mode: 'gross', scoring: 'stableford' })
    .select('id')
    .single();
  if (error) throw error;
  eventId = ev!.id;
  const { data: r } = await admin.from('rounds').insert({ event_id: eventId, round_number: 1, tee_id: tee!.id, play_date: '2098-05-01', kind: 'stroke' }).select('id').single();
  const { data: ps } = await admin.from('players').select('id').order('email').limit(2);
  players = ps!.map((p) => p.id);
  await admin.from('registrations').insert(players.map((player_id) => ({ event_id: eventId, player_id })));
  const { data: g } = await admin.from('groups').insert({ round_id: r!.id, code: `SF${stamp % 10000}` }).select('id').single();
  await admin.from('group_players').insert(players.map((player_id) => ({ group_id: g!.id, player_id, playing_handicap: 0 })));
  // A: one eagle (+4 over par) and pars elsewhere minus... simpler: A makes 2 birdies and 2 triple bogeys = even strokes +2,
  // B makes pars all round. Strokes: A 74 (worse), B 72. Points: A 4+4+0+0+14*2 = 36, B 36. Make A also birdie a third hole:
  // A: 3 birdies, 2 triples -> strokes +3 (75), points 3*4 + 0 + 0 + 13*2 = 38 > B 36.
  const a = pars.map((p, i) => (i < 3 ? p - 1 : i < 5 ? p + 3 : p));
  const b = pars.map((p) => p);
  const rows = [
    ...a.map((gross, i) => ({ group_id: g!.id, player_id: players[0], hole: i + 1, gross })),
    ...b.map((gross, i) => ({ group_id: g!.id, player_id: players[1], hole: i + 1, gross })),
  ];
  const { error: sErr } = await admin.from('scores').insert(rows);
  if (sErr) throw sErr;
  await admin.from('groups').update({ locked: true, signed_at: new Date().toISOString() }).eq('id', g!.id);
});

afterAll(async () => {
  await admin.from('events').delete().eq('id', eventId);
});

describe('finalizing a Stableford event', () => {
  it('most points wins, even with more strokes', async () => {
    const ev = await loadPointsEvent(admin, eventId);
    const { awards } = await computeAwards(admin, ev);
    const pts = (id: string) => awards.find((x) => x.playerId === id)!.points;
    expect(pts(players[0]!)).toBeGreaterThan(pts(players[1]!));
  });
});
