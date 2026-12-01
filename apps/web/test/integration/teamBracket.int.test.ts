import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { localSupabase } from './supabaseEnv';

// Team match play: the bracket is drawn from the saved teams (no play-in), results are entered by
// the commissioner, and each player gets season points from the team's finish.
const h = vi.hoisted(() => ({ admin: null as unknown, me: { id: '', is_commissioner: false }, commish: '' as string }));
vi.mock('next/navigation', () => ({ redirect: (u: string) => { throw new Error(`NEXT_REDIRECT:${u}`); } }));
vi.mock('@/lib/auth', () => ({
  requireUser: async () => ({ userId: 'u', player: h.me }),
  requireCommissioner: async () => ({ userId: 'c', player: { id: h.commish, is_commissioner: true } }),
}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => h.admin }));
vi.mock('@/lib/supabase/server', () => ({ createServerClient: async () => h.admin }));

import { closePlayIn, createMatchCard, drawTeamBracket, enterMatchResult, getBracketView } from '@/actions/bracket';
import { computeAwards, loadPointsEvent } from '@/lib/pointsCore';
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
let players: string[] = [];
const teamIds: string[] = [];

beforeAll(async () => {
  const { data: season } = await admin.from('seasons').select('id').limit(1).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: ev, error } = await admin
    .from('events')
    .insert({ season_id: season!.id, name: `INT team bracket ${stamp}`, event_type: 'match_play', format: 'match_play', status: 'in_progress', handicap_mode: 'net', team_match: 'best_ball', team_points: 'average' })
    .select('id')
    .single();
  if (error) throw error;
  eventId = ev!.id;
  await admin.from('rounds').insert({ event_id: eventId, round_number: 1, tee_id: tee!.id, kind: 'stroke' });
  const { data: ps } = await admin.from('players').select('id, is_commissioner').like('email', 'player%@example.test').order('email');
  players = ps!.slice(0, 6).map((p) => p.id);
  h.commish = ps!.find((p) => p.is_commissioner)!.id;
  for (let t = 0; t < 3; t++) {
    const { data: team } = await admin.from('teams').insert({ event_id: eventId, name: `Team ${t + 1}`, sort_order: t }).select('id').single();
    teamIds.push(team!.id);
    await admin.from('team_members').insert([0, 1].map((k) => ({ team_id: team!.id, event_id: eventId, player_id: players[t * 2 + k] })));
  }
});

afterAll(async () => {
  await admin.from('events').delete().eq('id', eventId);
});

describe('team match play bracket', () => {
  it('has no play-in and no match cards yet', async () => {
    const close = await closePlayIn(eventId);
    expect(close.ok ? null : close.code).toBe('team_event');
  });

  it('draws the teams into a bracket: 3 teams -> 4 spots, one bye', async () => {
    const b = data(await drawTeamBracket(eventId));
    expect(b.size).toBe(4);
    expect(b.matches.filter((m) => m.round === 1 && m.isBye)).toHaveLength(1);
    const again = await drawTeamBracket(eventId);
    expect(again.ok ? null : again.code).toBe('already_drawn');
  });

  it('the bracket page shows team names and members; a member sees the team’s match as theirs', async () => {
    h.me = { id: players[0]!, is_commissioner: false };
    const v = data(await getBracketView(eventId));
    expect(v.teamMatch).toBe('best_ball');
    expect(v.names[teamIds[0]!]).toBe('Team 1');
    expect(v.teamMembers[teamIds[0]!]).toHaveLength(2);
    const mine = v.matches.filter((m) => m.round === 1 && m.mine);
    expect(mine).toHaveLength(1);
    const played = v.matches.find((m) => m.round === 1 && !m.isBye)!;
    const card = await createMatchCard(eventId, played.key, null, null);
    expect(card.ok ? null : card.code).toBe('team_event');
  });

  it('entered results decide the bracket; average points: winners share 1st and 2nd', async () => {
    let v = data(await getBracketView(eventId));
    const semi = v.matches.find((m) => m.round === 1 && !m.isBye)!;
    data(await enterMatchResult(eventId, semi.key, semi.a!.id, '3&2'));
    v = data(await getBracketView(eventId));
    expect(v.matches.find((m) => m.key === semi.key)!.status).toBe('3&2');
    const final = v.matches.find((m) => m.round === 2)!;
    data(await enterMatchResult(eventId, final.key, final.b!.id, '1 UP'));

    const ev = await loadPointsEvent(admin, eventId);
    const { awards, table } = await computeAwards(admin, ev);
    expect(awards).toHaveLength(6);
    const avg = (a: number, b: number) => Math.round(((a + b) / 2) * 100) / 100;
    const winners = final.b!.id;
    const t = teamIds.indexOf(winners);
    for (const k of [0, 1]) expect(awards.find((x) => x.playerId === players[t * 2 + k])!.points).toBe(avg(table[0]!, table[1]!));
  });

  it('a result needs a score', async () => {
    const r = await enterMatchResult(eventId, 'R1M1', teamIds[0]!, '  ');
    expect(r.ok ? null : r.code).toBe('invalid');
  });
});
