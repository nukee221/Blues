import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { localSupabase } from './supabaseEnv';
import { computeAwards, loadPointsEvent } from '@/lib/pointsCore';

// Finalizing a quota event: the best points − quota wins, not the most raw points.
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
    .insert({ season_id: season!.id, name: `INT quota ${stamp}`, event_type: 'regular', status: 'in_progress', handicap_mode: 'net', scoring: 'quota' })
    .select('id')
    .single();
  if (error) throw error;
  eventId = ev!.id;
  const { data: r } = await admin.from('rounds').insert({ event_id: eventId, round_number: 1, tee_id: tee!.id, play_date: '2098-06-01', kind: 'stroke' }).select('id').single();
  const { data: ps } = await admin.from('players').select('id').order('email').limit(2);
  players = ps!.map((p) => p.id);
  await admin.from('registrations').insert(players.map((player_id) => ({ event_id: eventId, player_id })));
  const { data: g } = await admin.from('groups').insert({ round_id: r!.id, code: `QT${stamp % 10000}` }).select('id').single();
  // A: scratch, all pars = 36 pts vs quota 36 -> 0. B: 18 handicap, all bogeys = 18 pts vs quota 18, plus 2 pars -> 20 -> +2.
  await admin.from('group_players').insert([
    { group_id: g!.id, player_id: players[0], playing_handicap: 0 },
    { group_id: g!.id, player_id: players[1], playing_handicap: 18 },
  ]);
  const rows = [
    ...pars.map((p, i) => ({ group_id: g!.id, player_id: players[0], hole: i + 1, gross: p })),
    ...pars.map((p, i) => ({ group_id: g!.id, player_id: players[1], hole: i + 1, gross: i < 2 ? p : p + 1 })),
  ];
  const { error: sErr } = await admin.from('scores').insert(rows);
  if (sErr) throw sErr;
  await admin.from('groups').update({ locked: true, signed_at: new Date().toISOString() }).eq('id', g!.id);
});

afterAll(async () => {
  await admin.from('events').delete().eq('id', eventId);
});

describe('finalizing a quota event', () => {
  it('beating your quota wins, even with fewer points', async () => {
    const { awards } = await computeAwards(admin, await loadPointsEvent(admin, eventId));
    const pts = (id: string) => awards.find((x) => x.playerId === id)!.points;
    expect(pts(players[1]!)).toBeGreaterThan(pts(players[0]!));
  });
});
