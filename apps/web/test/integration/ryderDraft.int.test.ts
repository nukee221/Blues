import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { localSupabase } from './supabaseEnv';

const h = vi.hoisted(() => ({ admin: null as unknown, me: { id: '', is_commissioner: false }, commish: '' as string }));
vi.mock('next/navigation', () => ({ redirect: (u: string) => { throw new Error(`NEXT_REDIRECT:${u}`); } }));
vi.mock('@/lib/auth', () => ({
  requireUser: async () => ({ userId: 'u', player: h.me }),
  requireCommissioner: async () => ({ userId: 'c', player: { id: h.commish, is_commissioner: true } }),
}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => h.admin }));
vi.mock('@/lib/supabase/server', () => ({ createServerClient: async () => h.admin }));

import { getDraftView, makePick, startDraft, undoLastPick } from '@/actions/ryderDraft';
import { getLineupView, makeRyderGroups, submitLineup, undoLineup } from '@/actions/ryderLineups';
import type { ActionResult } from '@/lib/actionResult';
import { loadCard } from '@/lib/cardData';
import { cardCompletion } from '@/lib/cardCompletion';
import { computeAwards, loadPointsEvent } from '@/lib/pointsCore';
import { getRyderBoardView, setPlayoffWinner } from '@/actions/ryderBoard';

function data<T>(r: ActionResult<T>): T {
  if (!r.ok) throw new Error(`expected ok, got ${r.code}: ${r.error}`);
  return r.data;
}
const code = (r: ActionResult<unknown>) => (r.ok ? null : r.code);

const env = localSupabase();
const admin = createClient(env.url, env.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
h.admin = admin;
const stamp = Date.now();
let eventId: string;
let p: string[] = [];

beforeAll(async () => {
  const { data: season } = await admin.from('seasons').select('id').limit(1).single();
  const { data: ps } = await admin.from('players').select('id, is_commissioner').like('email', 'player%@example.test').order('email');
  p = ps!.slice(1, 9).map((x) => x.id); // 8 players; p[0] Red captain, p[1] Blue captain
  h.commish = ps!.find((x) => x.is_commissioner)!.id;
  const { data: ev, error } = await admin.from('events').insert({
    season_id: season!.id, name: `INT ryder ${stamp}`, event_type: 'ryder_cup', format: 'ryder_cup', status: 'published', handicap_mode: 'gross',
    rc_red_captain: p[0], rc_blue_captain: p[1], rc_first_pick: 'blue', rc_points_per_point: 25, rc_winner_bonus: 50,
  }).select('id').single();
  if (error) throw error;
  eventId = ev!.id;
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  await admin.from('rounds').insert({ event_id: eventId, round_number: 1, tee_id: tee!.id, kind: 'stroke' });
  await admin.from('registrations').insert(p.slice(0, 7).map((player_id) => ({ event_id: eventId, player_id })));
});

afterAll(async () => {
  await admin.from('events').delete().eq('id', eventId);
});

describe('Ryder Cup draft', () => {
  it('waits for registration to close and an even field', async () => {
    expect(code(await startDraft(eventId))).toBe('wrong_status');
    await admin.from('events').update({ status: 'registration_closed' }).eq('id', eventId);
    expect(code(await startDraft(eventId))).toBe('invalid'); // 7 registered: not a multiple of 4
    await admin.from('registrations').insert({ event_id: eventId, player_id: p[7] });
    data(await startDraft(eventId));
    const v = data(await getDraftView(eventId));
    expect([v.red, v.blue, v.onClock, v.available.length]).toEqual([[p[0]], [p[1]], 'blue', 6]);
  });

  it('only the captain on the clock picks (or a commissioner); snake order Blue, Red, Red, Blue', async () => {
    h.me = { id: p[0]!, is_commissioner: false }; // Red captain, not their turn
    expect(code(await makePick(eventId, p[2]!))).toBe('invalid');
    h.me = { id: p[1]!, is_commissioner: false };
    expect(data(await makePick(eventId, p[2]!))).toEqual({ team: 'blue', pickNo: 1 });
    expect(code(await makePick(eventId, p[3]!))).toBe('invalid'); // now Red's turn
    h.me = { id: p[0]!, is_commissioner: false };
    data(await makePick(eventId, p[3]!));
    expect(code(await makePick(eventId, p[3]!))).toBe('invalid'); // already taken
    h.me = { id: h.commish, is_commissioner: true }; // commissioner picks for Red
    expect(data(await makePick(eventId, p[4]!))).toEqual({ team: 'red', pickNo: 3 });
  });

  it('undo returns the last pick; the last pick finishes even teams', async () => {
    data(await undoLastPick(eventId));
    let v = data(await getDraftView(eventId));
    expect(v.available.sort()).toEqual([p[4], p[5], p[6], p[7]].sort());
    expect(v.onClock).toBe('red');
    // Picks 3–6: Red, Blue, Blue, Red.
    h.me = { id: p[0]!, is_commissioner: false };
    data(await makePick(eventId, p[5]!));
    h.me = { id: p[1]!, is_commissioner: false };
    data(await makePick(eventId, p[4]!));
    data(await makePick(eventId, p[6]!));
    h.me = { id: p[0]!, is_commissioner: false };
    data(await makePick(eventId, p[7]!));
    v = data(await getDraftView(eventId));
    expect([v.done, v.red.length, v.blue.length, v.onClock]).toEqual([true, 4, 4, null]);
  });

  it('lineups: Blue (first pick) sends a pair, Red answers with the singles; then the groups are made', async () => {
    let v = data(await getLineupView(eventId));
    expect([v.state!.slots, v.state!.turn, v.first]).toEqual([2, 'first', 'blue']);
    const blue = v.teams!.first;
    const red = v.teams!.second;
    h.me = { id: p[0]!, is_commissioner: false }; // Red captain: not Red's turn
    expect(code(await submitLineup(eventId, red[0]!, red[1]!))).toBe('invalid');
    h.me = { id: p[1]!, is_commissioner: false };
    expect(code(await submitLineup(eventId, blue[0]!, blue[0]!))).toBe('same_player');
    data(await submitLineup(eventId, blue[0]!, blue[1]!));
    h.me = { id: p[0]!, is_commissioner: false };
    data(await submitLineup(eventId, red[2]!, red[3]!));
    h.me = { id: h.commish, is_commissioner: true };
    data(await undoLineup(eventId)); // Red's answer taken back
    v = data(await getLineupView(eventId));
    expect([v.state!.slot, v.state!.turn]).toEqual([1, 'second']);
    h.me = { id: p[0]!, is_commissioner: false };
    data(await submitLineup(eventId, red[2]!, red[3]!));
    h.me = { id: p[1]!, is_commissioner: false };
    data(await submitLineup(eventId, blue[2]!, blue[3]!));
    h.me = { id: p[0]!, is_commissioner: false };
    expect(code(await submitLineup(eventId, red[2]!, red[3]!))).toBe('invalid'); // already out
    data(await submitLineup(eventId, red[0]!, red[1]!));
    v = data(await getLineupView(eventId));
    expect(v.state!.done).toBe(true);
    expect(data(await makeRyderGroups(eventId))).toEqual({ groups: 2 });
    const { data: lineups } = await admin.from('ryder_lineups').select('slot, group_id').eq('event_id', eventId).order('slot');
    const { data: gp } = await admin.from('group_players').select('player_id').eq('group_id', lineups![0]!.group_id);
    expect(gp!.map((x) => x.player_id).sort()).toEqual([blue[0], blue[1], red[2], red[3]].sort());
    expect(code(await undoLineup(eventId))).toBe('wrong_status');
  });

  it('the 6-6-6 card: Red and Blue from the lineup; it can be signed once all four matches are decided', async () => {
    const { data: lineups } = await admin.from('ryder_lineups').select('group_id, first_a, first_b, second_a, second_b').eq('event_id', eventId).eq('slot', 1).single();
    const { data: group } = await admin.from('groups').select('id, round_id').eq('id', lineups!.group_id).single();
    let card = await loadCard(admin, group!);
    // Blue picked first: first_a/b are Blue, second_a/b Red; Red's pair is listed first on the card.
    expect(card.event.ryder!.blue).toEqual([lineups!.first_a, lineups!.first_b]);
    expect(card.event.ryder!.red).toEqual([lineups!.second_a, lineups!.second_b]);
    expect(card.event.ryder!.singles[0]).toEqual([lineups!.second_a, lineups!.first_a]);
    expect(card.players.slice(0, 2).map((p) => p.id)).toEqual([lineups!.second_a, lineups!.second_b]);
    const { data: holes } = await admin.from('holes').select('number, par').eq('tee_id', (await admin.from('rounds').select('tee_id').eq('id', group!.round_id).single()).data!.tee_id);
    // Every hole par except Red's second_a birdies 1–4 (best ball 4&2): holes 5–6 left blank on purpose.
    const ids = [lineups!.first_a, lineups!.first_b, lineups!.second_a, lineups!.second_b] as string[];
    const rows = (holes ?? []).filter((x) => x.number < 5 || x.number > 6).flatMap((x) => ids.map((pid) => ({ group_id: group!.id, player_id: pid, hole: x.number, gross: x.par - (pid === lineups!.second_a && x.number <= 4 ? 1 : 0) })));
    await admin.from('scores').insert(rows);
    card = await loadCard(admin, group!);
    expect(cardCompletion({ kind: card.round.kind, players: card.players, holes: card.holes, scores: card.scores, startHole: 1, matchStrokes: 'full', ryder: card.event.ryder })).toEqual({ complete: true });
  });

  it('the board totals every tee time; finalize gives points per match point plus the winners’ bonus', async () => {
    // Tee time 1 (scored above): Red wins the best ball 4&2; alt shot and both singles all par = halved -> Red 2½, Blue 1½.
    let v = data(await getRyderBoardView(eventId));
    expect([v.red, v.blue, v.complete]).toEqual([2.5, 1.5, false]);
    // Tee time 2: every hole par -> four halves.
    const { data: l2 } = await admin.from('ryder_lineups').select('group_id, first_a, first_b, second_a, second_b').eq('event_id', eventId).eq('slot', 2).single();
    const { data: g2 } = await admin.from('groups').select('round_id').eq('id', l2!.group_id).single();
    const { data: holes } = await admin.from('holes').select('number, par').eq('tee_id', (await admin.from('rounds').select('tee_id').eq('id', g2!.round_id).single()).data!.tee_id);
    const ids2 = [l2!.first_a, l2!.first_b, l2!.second_a, l2!.second_b] as string[];
    await admin.from('scores').insert((holes ?? []).flatMap((x) => ids2.map((pid) => ({ group_id: l2!.group_id, player_id: pid, hole: x.number, gross: x.par }))));
    v = data(await getRyderBoardView(eventId));
    expect([v.red, v.blue, v.complete, v.winner, v.tied]).toEqual([4.5, 3.5, true, 'red', false]);
    expect(code(await setPlayoffWinner(eventId, 'blue'))).toBe('invalid'); // not tied
    const ev = await loadPointsEvent(admin, eventId);
    await expect(computeAwards(admin, ev)).rejects.toThrow(/signed/); // cards not signed yet
    await admin.from('groups').update({ locked: true, signed_at: new Date().toISOString() }).in('id', v.teeTimes.map((t) => t.groupId!));
    const { awards } = await computeAwards(admin, ev);
    const pts = (id: string) => awards.find((a) => a.playerId === id)!.points;
    const { data: l1 } = await admin.from('ryder_lineups').select('first_a, second_a').eq('event_id', eventId).eq('slot', 1).single();
    // second_a (Red): best ball 1 + alt ½ + singles ½ = 2 -> 2 × 25 + 50 bonus = 100. first_a (Blue): ½ + ½ = 1 -> 25.
    expect(pts(l1!.second_a!)).toBe(100);
    expect(pts(l1!.first_a!)).toBe(25);
    expect(awards).toHaveLength(8);
  });
});
