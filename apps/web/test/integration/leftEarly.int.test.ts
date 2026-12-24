import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { localSupabase } from './supabaseEnv';

/**
 * HQ #34, Left early: the REAL actions against the REAL local database (disposable, made-up players). Only sign-in and
 * "after the reply" work are stubbed; everything expected is read back from the database.
 */
const h = vi.hoisted(() => ({ admin: null as unknown, me: { id: '', on_tour: true }, jobs: [] as (() => Promise<unknown>)[], noColumn: false }));
vi.mock('next/server', () => ({ after: () => {} }));
vi.mock('@/lib/notify', async (load) => ({ ...(await load<typeof import('@/lib/notify')>()), afterReply: (f: () => Promise<unknown>) => { h.jobs.push(f); } }));
vi.mock('@/lib/auth', () => ({ requireUser: async () => ({ userId: 'u', player: { ...h.me } }) }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => h.admin }));

import { saveBestBall, saveNassau, saveScramble, saveScrambleScore, saveShamble, saveSkins, saveStableford, saveVegas, saveWolf } from '@/actions/games';
import { endRoundHere, finishRound, saveRoundScores, startClock } from '@/actions/rounds';
import { markLeftEarly, undoLeftEarly } from '@/actions/roundPlayers';
import { casualRoundView, roundForMe } from '@/lib/casualRoundServer';
import { roundsInPlay } from '@/lib/inPlayServer';
import { handicapRounds } from '@/lib/leagueHandicapServer';
import { notifyRoundFinished } from '@/lib/notifyMoments';
import { latestHole, otherGroups } from '@/lib/otherGroupsServer';
import { weekView, type WeeklyGame } from '@/lib/weeklyGameServer';
import { centralToday } from '@/lib/home';
import { roundCompletion } from '@/lib/roundCompletion';
import { clockState } from '@/lib/roundClock';

const env = localSupabase();
/** Before the database update: any question that names the new column is refused, in the database's own words. */
const beforeUpdate: typeof fetch = async (url, init) => (h.noColumn && /left_after_hole/.test(`${decodeURIComponent(String(url))} ${String(init?.body ?? '')}`)
  ? new Response(JSON.stringify({ code: '42703', message: 'column casual_round_players.left_after_hole does not exist' }), { status: 400, headers: { 'content-type': 'application/json' } })
  : fetch(url, init));
const admin = createClient(env.url, env.serviceKey, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: beforeUpdate } });
h.admin = admin;

const stamp = Date.now();
const NAMES = ['Owner Oz', 'Pat Early', 'Sam Plays'];
const people: string[] = [];
let teeId = '';
let round = '';
/** Row ids: owner, Pat, Sam and a guest. */
let O = '', P = '', S = '', G = '';
const all = () => [O, P, S, G];
const as = (i: 0 | 1 | 2) => { h.me = { id: people[i]!, on_tour: true }; };
const T0 = Date.now() - 5 * 3600_000;
const when = (hole: number) => new Date(T0 + hole * 14 * 60_000).toISOString();
const fill = async (rp: string, from: number, to: number, skip: number[] = []) => {
  const rows = Array.from({ length: to - from + 1 }, (_, i) => from + i).filter((x) => !skip.includes(x)).map((hole) => ({ round_player_id: rp, hole, gross: 4, putts: 2, client_ts: when(hole) }));
  const { error } = await admin.from('casual_scores').insert(rows);
  if (error) throw error;
};
const scoresOf = async (rp: string) => (await admin.from('casual_scores').select('*').eq('round_player_id', rp).order('hole')).data;
const row = async (rp: string) => (await admin.from('casual_round_players').select('left_after_hole, left_at, left_by').eq('id', rp).single()).data as { left_after_hole: number | null; left_at: string | null; left_by: string | null };
const finishedAt = async () => (await admin.from('casual_rounds').select('finished_at').eq('id', round).single()).data!.finished_at as string | null;
const view = async (i: 0 | 1 | 2 = 0) => casualRoundView(admin, (await roundForMe(admin, round, people[i]!))!, people[i]);
const said = (r: { ok: boolean; error?: string }) => (r.ok ? 'ok' : r.error);
const zero = { percent: 100, offLow: false, strokes: {}, counts: 'gross' as const };
const teams = () => ({ [O]: 'A', [P]: 'A', [S]: 'B', [G]: 'B' });
const points = { albatross: 5, eagle: 4, birdie: 3, par: 2, bogey: 1, double: 0, worse: 0 };
const kinds: Record<string, () => Promise<{ ok: boolean; error?: string }>> = {
  Skins: () => saveSkins(round, { ...zero, carryover: true, money: 'per_skin' }, 100),
  Nassau: () => saveNassau(round, { ...zero, format: 'match', presses: false }, 100),
  'Best ball': () => saveBestBall(round, { ...zero, teams: teams(), balls: 1, format: 'match' }, 100),
  Vegas: () => saveVegas(round, { ...zero, teams: teams(), switch: 'none', flip: 'none', big: 'cap9' }, 100),
  Wolf: () => saveWolf(round, { ...zero, order: all(), blind: false, lastPlaceWolf: false }, 100),
};
const scramble = (keys: string[]) => saveScramble(round, { teams: [{ name: 'Reds', members: keys.map((key) => ({ key, name: 'x', hcp: 0 })) }], handicap: 'gross', percents: [], minDrives: 0, format: 'total' }, 100);

beforeAll(async () => {
  const { data: ps, error } = await admin.from('players').insert(NAMES.map((name, i) => ({ name, email: `zleft${i}x${stamp}@example.test`, on_tour: true }))).select('id, name');
  if (error) throw error;
  people.push(...NAMES.map((n) => ps!.find((p) => p.name === n)!.id as string));
  teeId = (await admin.from('tees').select('id').eq('name', 'Blue').eq('rating', 71.8).limit(1).single()).data!.id;
});
beforeEach(async () => {
  h.noColumn = false;
  h.jobs.length = 0;
  as(0);
  round = (await admin.from('casual_rounds').insert({ created_by: people[0], tee_id: teeId, play_date: centralToday(), holes: 18 }).select('id').single()).data!.id;
  const { data } = await admin.from('casual_round_players').insert([...people.map((p, position) => ({ round_id: round, player_id: p, guest_name: null, position })), { round_id: round, player_id: null, guest_name: 'Gus Guest', position: 3 }]).select('id, position');
  [O, P, S, G] = [0, 1, 2, 3].map((n) => data!.find((x) => x.position === n)!.id as string) as [string, string, string, string];
});
afterEach(async () => { h.noColumn = false; await admin.from('casual_rounds').delete().eq('id', round); });
afterAll(async () => { await admin.from('players').delete().in('id', people); });

describe('marking and undoing', () => {
  it('mark, undo and mark again leave every score, stat and time exactly as it was', async () => {
    await Promise.all([fill(P, 1, 12), fill(O, 1, 14)]);
    const before = [await scoresOf(P), await scoresOf(O)];
    expect(said(await markLeftEarly(round, P, 12))).toBe('ok');
    expect(await row(P)).toMatchObject({ left_after_hole: 12, left_by: people[0] });
    expect(Math.abs(Date.parse((await row(P)).left_at!) - Date.now())).toBeLessThan(60_000);
    expect(said(await undoLeftEarly(round, P))).toBe('ok');
    expect(await row(P)).toEqual({ left_after_hole: null, left_at: null, left_by: null });
    expect(said(await markLeftEarly(round, P, 12))).toBe('ok');
    expect([await scoresOf(P), await scoresOf(O)]).toEqual(before);
    expect((await view()).players.map((p) => p.leftAfter)).toEqual([null, 12, null, null]);
  });
  it('only the player who started the round can mark or undo, not even the player who left', async () => {
    await fill(P, 1, 12);
    for (const i of [1, 2] as const) {
      as(i);
      expect(said(await markLeftEarly(round, P, 12))).toBe('Only the person who started the round can do this');
    }
    as(0);
    await markLeftEarly(round, P, 12);
    as(1);
    expect(said(await undoLeftEarly(round, P))).toBe('Only the person who started the round can do this');
    expect((await row(P)).left_after_hole).toBe(12);
  });
  it('an owner who left can still mark, undo and keep the round', async () => {
    await Promise.all([fill(O, 1, 9), fill(P, 1, 12)]);
    expect(said(await markLeftEarly(round, O, 9))).toBe('ok');
    expect(said(await markLeftEarly(round, P, 12))).toBe('ok');
    expect(said(await undoLeftEarly(round, P))).toBe('ok');
    expect(said(await undoLeftEarly(round, O))).toBe('ok');
  });
  it('a guest can be marked; the last hole can be changed', async () => {
    await fill(G, 1, 6);
    expect(said(await markLeftEarly(round, G, 6))).toBe('ok');
    expect(said(await markLeftEarly(round, G, 7))).toBe('ok');
    expect((await row(G)).left_after_hole).toBe(7);
  });
  it('refuses a score after the hole, a hole not in the round, no scores, the last hole, a stranger and a finished round', async () => {
    await fill(P, 1, 14);
    expect(said(await markLeftEarly(round, P, 12))).toBe('Pat Early has a score on 14. Choose 14 or later');
    for (const bad of [0, 19, 2.5]) expect((await markLeftEarly(round, P, bad)).ok).toBe(false);
    expect(said(await markLeftEarly(round, P, 18))).toBe('After the last hole, the round is over. Choose an earlier hole');
    expect(said(await markLeftEarly(round, S, 3))).toBe('Sam Plays has no scores yet. Use Remove instead');
    expect(said(await markLeftEarly(round, people[1]!, 14))).toBe('Not in this group');
    await admin.from('casual_rounds').update({ finished_at: new Date().toISOString() }).eq('id', round);
    expect(said(await markLeftEarly(round, P, 14))).toMatch(/finished/);
    expect((await row(P)).left_after_hole).toBeNull();
  });
  it('nine holes from 10: hole 5 is not in the round', async () => {
    await admin.from('casual_rounds').update({ holes: 9, start_hole: 10 }).eq('id', round);
    await fill(P, 10, 12);
    expect(said(await markLeftEarly(round, P, 5))).toBe('That hole isn’t in this round');
    expect(said(await markLeftEarly(round, P, 12))).toBe('ok');
  });
  it('before the database update: a plain message, and the round still opens and saves', async () => {
    await fill(P, 1, 12);
    h.noColumn = true;
    expect(said(await markLeftEarly(round, P, 12))).toBe('Left early isn’t switched on yet (database update 0120)');
    const v = await view();
    expect(v.players.map((p) => p.leftAfter)).toEqual([null, null, null, null]);
    expect(v.leftEarlyReady).toBe(false);
    expect(await latestHole(admin, round)).toBeNull();
    expect((await roundsInPlay(admin, people[1]!)).length).toBeGreaterThan(0);
    expect(said(await finishRound(round, true))).toMatch(/Still needed/);
  });
});

describe('side games', () => {
  it.each(Object.keys(kinds))('%s with no strokes saved: nobody can be marked', async (name) => {
    await fill(P, 1, 12);
    expect(said(await kinds[name]!())).toBe('ok');
    expect(said(await markLeftEarly(round, P, 12))).toBe(`Pat Early is in the ${name} game. Change or end that game first`);
    expect((await row(P)).left_after_hole).toBeNull();
  });
  it('a scramble holds only its own players; once someone left, only a scramble without them can be set up', async () => {
    await Promise.all([fill(P, 1, 12), fill(S, 1, 12)]);
    expect(said(await scramble([O, S]))).toBe('ok');
    expect(said(await markLeftEarly(round, S, 12))).toBe('Sam Plays is in the Scramble game. Change or end that game first');
    expect(said(await markLeftEarly(round, P, 12))).toBe('ok');
    const blocked = 'Someone in this group left early, so a game for the whole group can’t be set up or changed';
    for (const [name, start] of Object.entries(kinds)) expect([name, said(await start())]).toEqual([name, blocked]);
    expect(said(await saveStableford(round, { ...zero, points }, 100))).toBe(blocked);
    expect(said(await saveShamble(round, { ...zero, mode: 'one', teams: {}, scoring: 'stroke', balls: 1, points, drives: 'off', minDrives: 0, fourClub: false, money: 'player' }, 100))).toBe(blocked);
    expect(said(await scramble([O, S]))).toBe('ok');
    expect(said(await scramble([O, P]))).toBe('A player who left early can’t be on a scramble team');
    expect(said(await undoLeftEarly(round, P))).toBe('ok');
    expect(said(await kinds.Skins!())).toBe('ok');
  });
});

describe('finishing', () => {
  it('names the player and hole still missing, then finishes on the players still playing', async () => {
    await Promise.all([fill(O, 1, 18), fill(S, 1, 18, [16]), fill(G, 1, 18), fill(P, 1, 12)]);
    expect(said(await finishRound(round, true))).toBe('Not finished. Still needed: Pat Early: 13–18 · Sam Plays: 16');
    await markLeftEarly(round, P, 12);
    expect(said(await finishRound(round, true))).toBe('Not finished. Still needed: Sam Plays: 16');
    expect(said(await endRoundHere(round))).toBe('Not finished. Still needed: Sam Plays: 16'); // ending partial is only for a round everyone left
    expect(await finishedAt()).toBeNull();
    await fill(S, 16, 16);
    expect(said(await finishRound(round, true))).toBe('ok');
    expect(await finishedAt()).not.toBeNull();
    expect(h.jobs).toHaveLength(1);
  });
  it('everyone left: only the separate choice closes it, with no alert and no full round for anyone', async () => {
    await Promise.all(all().map((rp) => fill(rp, 1, 12)));
    for (const rp of all()) expect(said(await markLeftEarly(round, rp, 12))).toBe('ok');
    expect(said(await finishRound(round, true))).toMatch(/Nobody is still playing/);
    expect(await finishedAt()).toBeNull();
    expect(said(await endRoundHere(round))).toBe('ok');
    expect(await finishedAt()).not.toBeNull();
    expect(h.jobs).toHaveLength(0);
  });
  it('a complete scramble finishes without player scores; one team hole missing does not', async () => {
    await scramble([O, S]);
    for (let hole = 1; hole <= 17; hole++) await saveScrambleScore(round, 0, hole, 4, null);
    expect((await finishRound(round, true)).ok).toBe(false);
    await saveScrambleScore(round, 0, 18, 4, null);
    expect(said(await finishRound(round, true))).toBe('ok');
  });
  it('a finished round with blanks (from before) reopens, and a mark can then be undone', async () => {
    await Promise.all([fill(O, 1, 18), fill(S, 1, 18), fill(G, 1, 18), fill(P, 1, 12)]);
    await markLeftEarly(round, P, 12);
    await finishRound(round, true);
    expect(said(await finishRound(round, false))).toBe('ok');
    expect(said(await undoLeftEarly(round, P))).toBe('ok');
    expect(said(await finishRound(round, true))).toMatch(/Pat Early: 13–18/);
  });
});

describe('results, alerts and pace', () => {
  const save = (i: 0 | 1 | 2, rp: string, hole: number, gross: number, at = new Date().toISOString()) => { as(i); return saveRoundScores(round, [{ playerId: rp, hole, gross, clientTs: at }]); };

  it('three full results and one partial: Pat is in no handicap round and no alert, even if late scores fill the card', async () => {
    await Promise.all([fill(O, 1, 18), fill(S, 1, 18), fill(G, 1, 18), fill(P, 1, 12)]);
    await markLeftEarly(round, P, 12);
    for (let hole = 13; hole <= 18; hole++) expect((await save(1, P, hole, 5)).ok).toBe(true);
    as(0);
    expect(said(await finishRound(round, true))).toBe('ok');
    const full = async (i: number) => (await handicapRounds(admin, people[i]!, { practice: true })).map((r) => r.key);
    expect(await full(0)).toContain(`everyday:${round}`);
    expect(await full(2)).toContain(`everyday:${round}`);
    expect(await full(1)).not.toContain(`everyday:${round}`);

    const { data: fan } = await admin.from('players').insert({ name: 'Fan Follows', email: `zleftfan${Date.now()}@example.test`, on_tour: true }).select('id').single();
    await admin.from('follows').insert([{ follower_id: fan!.id, followee_id: people[1] }, { follower_id: fan!.id, followee_id: people[2] }]);
    await admin.from('push_devices').insert({ player_id: fan!.id, token: `made-up-${stamp}`, platform: 'ios' });
    const sent: string[] = [];
    await notifyRoundFinished(admin, { send: async (ms) => { sent.push(...ms.map((m) => `${m.title} ${m.body}`)); return ms.map((m) => ({ token: m.token, ok: true, dead: false })); } }, round);
    await admin.from('players').delete().eq('id', fan!.id);
    expect(sent.join('\n')).toMatch(/Sam/);
    expect(sent.join('\n')).not.toMatch(/Pat/);
  });

  it('pace: 13 with the blank, 15 once marked, 13 after undo; the start never moves, and a late score on 13 changes nothing', async () => {
    await Promise.all([fill(P, 1, 12), ...[O, S, G].map((rp) => fill(rp, 1, 14))]);
    await startClock(round, 240);
    const on = async (i: 0 | 1 | 2 = 0) => { const v = await view(i); return { hole: clockState({ ...v.clock!, order: v.order, now: Date.now() }).hole, started: v.clock!.startedAt, at: v.clock!.doneAt }; };
    const a = await on();
    expect(a.hole).toBe(13);
    await markLeftEarly(round, P, 12);
    const b = await on();
    expect(b).toMatchObject({ hole: 15, started: a.started });
    expect(await on(2)).toEqual(b); // the other phone
    expect(await latestHole(admin, round)).toBe(14);

    expect((await save(1, P, 13, 6)).ok).toBe(true); // an offline phone's score, after Pat was marked
    expect((await scoresOf(P))!.at(-1)).toMatchObject({ hole: 13, gross: 6 });
    expect(await on()).toEqual(b);
    const v = await view();
    expect(roundCompletion({ holes: v.holes.map((x) => x.number), order: v.order, players: v.players, scores: v.scores }).late).toEqual([{ id: P, name: 'Pat Early', hole: 13 }]);
    as(0);
    expect(said(await markLeftEarly(round, P, 12))).toBe('Pat Early has a score on 13. Choose 13 or later');
    await undoLeftEarly(round, P);
    expect((await on()).hole).toBe(14);
  });

  it('older scores for a corrected hole still lose to the newer one', async () => {
    await fill(P, 1, 12);
    await markLeftEarly(round, P, 12);
    const r = await save(1, P, 12, 9, new Date(T0 - 3600_000).toISOString());
    expect(r).toMatchObject({ ok: true, data: { rejected: [{ hole: 12, reason: 'stale' }] } });
    expect((await scoresOf(P))!.at(-1)).toMatchObject({ hole: 12, gross: 4 });
  });

  it('weekly club game: no place money for Pat even with every hole filled; the holes he played still count for skins', async () => {
    await Promise.all([fill(O, 1, 18), fill(S, 1, 18), fill(P, 1, 11)]);
    await admin.from('casual_scores').insert({ round_player_id: P, hole: 12, gross: 2 }); // a skin on 12
    const { data: tee } = await admin.from('tees').select('course_id').eq('id', teeId).single();
    const { data: club, error } = await admin.from('clubs').insert({ name: `Made-up club ${stamp}`, status: 'active', created_by: people[0] }).select('id').single();
    if (error) throw error;
    const money = { payout: 'both' as const, places: [100], counts: 'gross' as const, percent: 100 };
    const { data: g, error: e2 } = await admin.from('club_weekly_games').insert({ ...money, club_id: club!.id, created_by: people[0], name: 'Made-up', weekday: 2, course_id: tee!.course_id, buy_in_cents: 1000, skins_share: 50, off_low: false }).select('id').single();
    if (e2) throw e2;
    await admin.from('club_weekly_signups').insert(people.map((player_id) => ({ game_id: g!.id, play_date: centralToday(), player_id })));
    const game: WeeklyGame = { ...money, id: g!.id, clubId: club!.id, createdBy: null, name: 'Made-up', weekday: 2, courseId: tee!.course_id, courseName: '', active: true, buyInCents: 1000, skinsShare: 50, offLow: false };
    await markLeftEarly(round, P, 12);
    for (let hole = 13; hole <= 18; hole++) await save(1, P, hole, 1); // late: would win both the round and six skins
    const { result } = await weekView(admin as never, game, centralToday());
    await admin.from('clubs').delete().eq('id', club!.id);
    expect(result.lines.find((l) => l.id === people[1])).toMatchObject({ position: null, skins: 1, thru: 12 });
    expect(result.lines.filter((l) => l.position === 1).map((l) => l.id).sort()).toEqual([people[0], people[2]].sort());
    expect(result.done).toBe(true);
  });

  it('weekly club game, teeing off on 10: left after 12 means holes 13 to 18 and 1 to 9 don’t count', async () => {
    await admin.from('casual_rounds').update({ start_hole: 10 }).eq('id', round);
    await Promise.all([fill(O, 1, 18), fill(S, 1, 18), fill(P, 10, 12)]);
    const { data: tee } = await admin.from('tees').select('course_id').eq('id', teeId).single();
    const { data: club, error } = await admin.from('clubs').insert({ name: `Made-up club ten ${stamp}`, status: 'active', created_by: people[0] }).select('id').single();
    if (error) throw error;
    const money = { payout: 'both' as const, places: [100], counts: 'gross' as const, percent: 100 };
    const { data: g, error: e2 } = await admin.from('club_weekly_games').insert({ ...money, club_id: club!.id, created_by: people[0], name: 'Made-up', weekday: 2, course_id: tee!.course_id, buy_in_cents: 1000, skins_share: 50, off_low: false }).select('id').single();
    if (e2) throw e2;
    await admin.from('club_weekly_signups').insert(people.map((player_id) => ({ game_id: g!.id, play_date: centralToday(), player_id })));
    const game: WeeklyGame = { ...money, id: g!.id, clubId: club!.id, createdBy: null, name: 'Made-up', weekday: 2, courseId: tee!.course_id, courseName: '', active: true, buyInCents: 1000, skinsShare: 50, offLow: false };
    expect(said(await markLeftEarly(round, P, 12))).toBe('ok');
    await save(1, P, 1, 1); // late: hole 1 is their tenth
    const { result } = await weekView(admin as never, game, centralToday());
    await admin.from('clubs').delete().eq('id', club!.id);
    expect(result.lines.find((l) => l.id === people[1])).toMatchObject({ skins: 0, thru: 3 });
  });

  it('other groups see the hole the players still playing are through', async () => {
    await Promise.all([fill(P, 1, 12), ...[O, S, G].map((rp) => fill(rp, 1, 14))]);
    const two = (await admin.from('casual_rounds').insert({ created_by: people[0], tee_id: teeId, play_date: centralToday(), holes: 18 }).select('id').single()).data!.id as string;
    const { data: me } = await admin.from('casual_round_players').insert({ round_id: two, player_id: people[0], position: 0 }).select('id').single();
    await scramble([O, S]);
    await admin.from('casual_round_games').insert({ round_id: two, kind: 'skins', settings: { ...zero, carryover: true, money: 'per_skin', strokes: {} }, stake_cents: 0, created_by: people[0] });
    const thru = async () => (await otherGroups(admin, two)).find((x) => x.id === round)?.thru;
    expect(me).not.toBeNull();
    expect(await thru()).toBe(12);
    await markLeftEarly(round, P, 12);
    expect(await thru()).toBe(14);
    await admin.from('casual_rounds').delete().eq('id', two);
  });

  it('no round in progress for the one who left; the others still have it', async () => {
    await fill(P, 1, 12);
    const has = async (i: number) => (await roundsInPlay(admin, people[i]!)).some((x) => x.href === `/rounds/${round}`);
    expect(await has(1)).toBe(true);
    await markLeftEarly(round, P, 12);
    expect([await has(0), await has(1), await has(2)]).toEqual([true, false, true]);
  });
});
