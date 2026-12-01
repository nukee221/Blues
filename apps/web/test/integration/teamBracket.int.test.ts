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
vi.mock('@/lib/mailer', () => ({ getMailer: () => ({ send: async () => {}, sendBatch: async () => {} }) }));

import { closePlayIn, createMatchCard, drawTeamBracket, enterMatchResult, getBracketView } from '@/actions/bracket';
import { adminSignCard } from '@/actions/signing';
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
  process.env.APP_URL = 'https://tour.example.test';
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
  it('has no play-in', async () => {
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
  });

  it('a best-ball match card holds both teams; signing it records the winning team', async () => {
    const v = data(await getBracketView(eventId));
    const semi = v.matches.find((m) => m.round === 1 && !m.isBye)!;
    const teamA = teamIds.indexOf(semi.a!.id);
    const teamB = teamIds.indexOf(semi.b!.id);
    const [a1, a2, b1, b2] = [players[teamA * 2]!, players[teamA * 2 + 1]!, players[teamB * 2]!, players[teamB * 2 + 1]!];
    h.me = { id: a2, is_commissioner: false }; // any team member can start the card
    data(await createMatchCard(eventId, semi.key, null, '2027-06-02'));
    const { data: bm } = await admin.from('bracket_matches').select('group_id').eq('match_key', semi.key).eq('bracket_id', (await admin.from('brackets').select('id').eq('event_id', eventId).single()).data!.id).single();
    const gid = bm!.group_id as string;
    const { data: gps } = await admin.from('group_players').select('player_id').eq('group_id', gid);
    expect(gps!.map((g) => g.player_id).sort()).toEqual([a1, a2, b1, b2].sort());
    // Scratch: team A's a1 birdies holes 1-3, everyone else pars -> A wins 3&2 on the best ball.
    await admin.from('group_players').update({ playing_handicap: 0 }).eq('group_id', gid);
    const { data: tee } = await admin.from('rounds').select('tee_id').eq('event_id', eventId).eq('round_number', 1).single();
    const { data: holes } = await admin.from('holes').select('number, par').eq('tee_id', tee!.tee_id);
    const rows = (holes ?? []).flatMap((x) => [a1, a2, b1, b2].map((p) => ({ group_id: gid, player_id: p, hole: x.number, gross: x.par - (p === a1 && x.number <= 3 ? 1 : 0) })));
    await admin.from('scores').insert(rows);
    await admin.from('groups').update({ scorer_player_id: a1 }).eq('id', gid);
    data(await adminSignCard(gid, a1, 'scorer'));
    const teammate = await adminSignCard(gid, a2, 'attest');
    expect(teammate.ok ? null : teammate.code).toBe('not_opponent');
    expect(data(await adminSignCard(gid, b2, 'attest'))).toEqual({ locked: true });
    const after = data(await getBracketView(eventId));
    const decided = after.matches.find((m) => m.key === semi.key)!;
    expect([decided.winnerId, decided.status]).toEqual([semi.a!.id, '3&2']);
  });

  it('an entered result decides the final; average points: winners share 1st and 2nd', async () => {
    const v = data(await getBracketView(eventId));
    const final = v.matches.find((m) => m.round === 2)!;
    // Someone outside the event follows a player on the team about to win.
    const winTeam = teamIds.indexOf(final.b!.id);
    const { data: outsiders } = await admin.from('players').select('id').like('email', 'player%@example.test').order('email').range(10, 10);
    const fan = outsiders![0]!.id; // not in this event (players 1–6 are), so never the winner themself
    await admin.from('follows').upsert({ follower_id: fan, followee_id: players[winTeam * 2]! });
    data(await enterMatchResult(eventId, final.key, final.b!.id, '1 UP'));
    const { data: note } = await admin.from('chat_messages').select('body').eq('kind', 'follow').eq('for_player_id', fan).eq('event_id', eventId);
    expect(note!.map((n) => n.body)).toEqual([expect.stringMatching(/won with their team 1 UP/)]);
    await admin.from('follows').delete().eq('follower_id', fan).eq('followee_id', players[winTeam * 2]!);
    await admin.from('chat_messages').delete().eq('event_id', eventId);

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

describe('scramble team match card', () => {
  let ev2: string;
  const teams2: string[] = [];
  beforeAll(async () => {
    const { data: season } = await admin.from('seasons').select('id').limit(1).single();
    const { data: tee } = await admin.from('tees').select('id').limit(1).single();
    const { data: ev } = await admin
      .from('events')
      .insert({ season_id: season!.id, name: `INT scramble ${stamp}`, event_type: 'match_play', format: 'match_play', status: 'in_progress', handicap_mode: 'net', match_strokes: 'offLow', team_match: 'scramble' })
      .select('id')
      .single();
    ev2 = ev!.id;
    await admin.from('rounds').insert({ event_id: ev2, round_number: 1, tee_id: tee!.id, kind: 'stroke' });
    for (let t = 0; t < 2; t++) {
      const { data: team } = await admin.from('teams').insert({ event_id: ev2, name: `Scr ${t + 1}`, sort_order: t }).select('id').single();
      teams2.push(team!.id);
      await admin.from('team_members').insert([0, 1].map((k) => ({ team_id: team!.id, event_id: ev2, player_id: players[t * 2 + k] })));
    }
  });
  afterAll(async () => {
    await admin.from('events').delete().eq('id', ev2);
  });

  it('one score per team off the team handicap; signing records the winning team', async () => {
    data(await drawTeamBracket(ev2));
    h.me = { id: players[0]!, is_commissioner: false };
    const final = data(await getBracketView(ev2)).matches.find((m) => m.round === 1)!;
    data(await createMatchCard(ev2, final.key, null, null));
    const { data: br } = await admin.from('brackets').select('id').eq('event_id', ev2).single();
    const { data: bm } = await admin.from('bracket_matches').select('group_id').eq('bracket_id', br!.id).eq('match_key', final.key).single();
    const gid = bm!.group_id as string;
    // Team handicaps: 35% low + 15% high. Team A (10, 20) -> 3.5 + 3 = 6.5 -> 7. Team B (0, 0) -> 0.
    const hcp = new Map([[players[0], 10], [players[1], 20], [players[2], 0], [players[3], 0]]);
    for (const [pid, ph] of hcp) await admin.from('group_players').update({ playing_handicap: ph }).eq('group_id', gid).eq('player_id', pid);
    const { data: card } = await admin.from('group_players').select('player_id').eq('group_id', gid);
    expect(card).toHaveLength(4);
    // Scores go on each team's first player (by name). Both teams make par everywhere: team A's 7 strokes
    // (off the low: 7 vs 0) win the 7 hardest holes -> A wins.
    const { data: names } = await admin.from('players').select('id, name').in('id', players.slice(0, 4));
    const first = (ids: string[]) => [...ids].sort((x, y) => names!.find((n) => n.id === x)!.name.localeCompare(names!.find((n) => n.id === y)!.name))[0]!;
    const aRow = first(players.slice(0, 2));
    const bRow = first(players.slice(2, 4));
    const { data: tee } = await admin.from('rounds').select('tee_id').eq('event_id', ev2).eq('round_number', 1).single();
    const { data: holes } = await admin.from('holes').select('number, par').eq('tee_id', tee!.tee_id);
    await admin.from('scores').insert((holes ?? []).flatMap((x) => [aRow, bRow].map((p) => ({ group_id: gid, player_id: p, hole: x.number, gross: x.par }))));
    await admin.from('groups').update({ scorer_player_id: aRow }).eq('id', gid);
    data(await adminSignCard(gid, aRow, 'scorer'));
    expect(data(await adminSignCard(gid, bRow, 'attest'))).toEqual({ locked: true });
    const decided = data(await getBracketView(ev2)).matches.find((m) => m.key === final.key)!;
    expect(decided.winnerId).toBe(teams2[0]);
  });
});
