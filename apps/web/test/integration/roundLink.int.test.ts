import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { localSupabase } from './supabaseEnv';

/** Follow a live round by link (0121): the real actions on the real local database. Only sign-in is stubbed. */
const h = vi.hoisted(() => ({ admin: null as unknown, me: { id: '', on_tour: true }, noTable: false }));
vi.mock('next/server', () => ({ after: () => {} }));
vi.mock('@/lib/notify', async (load) => ({ ...(await load<typeof import('@/lib/notify')>()), afterReply: () => {} }));
vi.mock('@/lib/auth', () => ({ requireUser: async () => ({ userId: '00000000-0000-4000-8000-0000000000aa', player: { ...h.me } }) }));
vi.mock('@/lib/supabase/server', () => ({ createServerClient: async () => ({ auth: { signOut: async () => {} } }) }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => h.admin }));

import { followedRound, setRoundLink } from '@/actions/roundLink';
import { deleteMyAccount } from '@/actions/account';
import { roundLatest } from '@/actions/rounds';
import { centralToday } from '@/lib/home';

const env = localSupabase();
/** Before the database update: the table isn't there, in the database's own words. */
const net: typeof fetch = async (url, init) => (h.noTable && /round_links/.test(String(url))
  ? new Response(JSON.stringify({ code: 'PGRST205', message: "Could not find the table 'public.round_links' in the schema cache" }), { status: 404, headers: { 'content-type': 'application/json' } })
  : fetch(url, init));
const admin = createClient(env.url, env.serviceKey, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: net } });
h.admin = admin;

const stamp = Date.now();
const people: string[] = [];
let teeId = '', round = '', O = '', P = '', G = '';
const as = (i: 0 | 1 | 2) => { h.me = { id: people[i]!, on_tour: true }; };
const on = async () => { as(0); const r = await setRoundLink(round, true); if (!r.ok) throw new Error(r.error); return r.data.token!; };
const link = async () => { const r = await roundLatest(round); if (!r.ok) throw new Error(r.error); return r.data.followLink; };
const works = async (token: string) => (await followedRound(token)).ok;

beforeAll(async () => {
  for (const [i, name] of ['Link Owner', 'Link Mate', 'Link Stranger'].entries()) {
    const { data, error } = await admin.from('players').insert({ name, email: `rl${i}-${stamp}@example.test`, venmo: `venmo-secret-${i}`, handicap_index: 12.3 }).select('id').single();
    if (error) throw error;
    people.push(data.id as string);
  }
  teeId = (await admin.from('tees').select('id').eq('name', 'Blue').eq('rating', 71.8).limit(1).single()).data!.id as string;
});
beforeEach(async () => {
  round = (await admin.from('casual_rounds').insert({ created_by: people[0], tee_id: teeId, play_date: centralToday(), holes: 18 }).select('id').single()).data!.id as string;
  const { data, error } = await admin.from('casual_round_players').insert([
    { round_id: round, player_id: people[0], guest_name: null, position: 0, course_handicap: 13 },
    { round_id: round, player_id: people[1], guest_name: null, position: 1, course_handicap: 13 },
    { round_id: round, player_id: null, guest_name: 'Link Guest', position: 2, course_handicap: null },
  ]).select('id, position');
  if (error) throw error;
  [O, P, G] = [0, 1, 2].map((n) => data!.find((x) => x.position === n)!.id as string) as [string, string, string];
  await admin.from('casual_scores').insert([O, P, G].map((rp) => ({ round_player_id: rp, hole: 1, gross: 5, putts: 2, client_ts: new Date().toISOString() })));
});
afterEach(async () => { h.noTable = false; await admin.from('casual_rounds').delete().eq('id', round); });
afterAll(async () => { await admin.from('players').delete().in('id', people); });

describe('follow a live round by link', () => {
  it('is off until the player who started the round turns it on; the group sees that it is on', async () => {
    as(0);
    expect(await link()).toEqual({ token: null, canTurnOn: true });
    as(1);
    expect(await link()).toEqual({ token: null, canTurnOn: false });
    expect((await setRoundLink(round, true)).ok).toBe(false);
    as(2);
    expect((await setRoundLink(round, true)).ok).toBe(false);
    expect((await admin.from('round_links').select('round_id').eq('round_id', round)).data).toEqual([]);
    const token = await on();
    expect(token).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(await on()).toBe(token); // tapped twice: the link already sent still works
    as(1);
    expect((await link())!.token).toBe(token);
  });

  it('sends names, scores and the hole, and nothing else', async () => {
    await admin.from('casual_round_games').insert({ round_id: round, kind: 'skins', settings: { secret: 'bet-secret' }, stake_cents: 12345 });
    const r = await followedRound(await on());
    if (!r.ok) throw new Error(r.error);
    expect(Object.keys(r.data).sort()).toEqual(['course', 'date', 'finished', 'hole', 'holes', 'lines']);
    expect(r.data.hole).toBe(2);
    expect(r.data.holes[0]).toEqual({ number: 1, par: expect.any(Number) });
    expect(r.data.lines.map((l) => l.name)).toEqual(['Link Owner', 'Link Mate', 'Link Guest']);
    for (const l of r.data.lines) expect(Object.keys(l).sort()).toEqual(['gross', 'leftAfter', 'name', 'scores', 'thru', 'toPar']);
    const sent = JSON.stringify(r.data);
    for (const no of ['secret', '12345', 'example.test', 'putts', 'lat', round, O, P, G, ...people]) expect(sent).not.toContain(no);
  });

  it('anyone in the group can turn it off, the old link stays dead, and a stranger can’t', async () => {
    const token = await on();
    as(2);
    expect((await setRoundLink(round, false)).ok).toBe(false);
    expect(await works(token)).toBe(true);
    as(1);
    expect((await setRoundLink(round, false)).ok).toBe(true);
    expect(await works(token)).toBe(false);
    expect(await on()).not.toBe(token);
    expect(await works(token)).toBe(false);
  });

  it('shows the final scores, then stops the day after', async () => {
    const token = await on();
    await admin.from('casual_rounds').update({ finished_at: new Date().toISOString() }).eq('id', round);
    const r = await followedRound(token);
    expect(r.ok && r.data.finished && r.data.hole === null).toBe(true);
    as(0);
    expect((await link())!.canTurnOn).toBe(false);
    const yesterday = centralToday(new Date(Date.now() - 24 * 3600_000));
    await admin.from('casual_rounds').update({ play_date: yesterday, finished_at: null }).eq('id', round);
    expect(await works(token)).toBe(false);
    expect(await link()).toEqual({ token: null, canTurnOn: false });
    expect((await setRoundLink(round, true)).ok).toBe(false);
  });

  it('a wrong link, and a deleted round’s link, show nothing', async () => {
    const token = await on();
    for (const bad of ['', 'x', 'a'.repeat(32), `${token}'`, token.slice(1)]) expect(await works(bad)).toBe(false);
    await admin.from('casual_rounds').delete().eq('id', round);
    expect(await works(token)).toBe(false);
  });

  it('before the database update the card works and the link isn’t offered', async () => {
    h.noTable = true;
    as(0);
    expect(await link()).toBeNull();
    expect(await setRoundLink(round, true).then((r) => r.ok, () => false)).toBe(false);
  });

  it('a scramble sends the teams’ scores', async () => {
    const teams = [{ name: 'Team 1', members: [{ key: O, name: 'Link Owner', hcp: 13 }, { key: P, name: 'Link Mate', hcp: 13 }] }];
    const { data: g } = await admin.from('casual_round_games').insert({ round_id: round, kind: 'scramble', settings: { teams, handicap: 'gross', percents: [], minDrives: 0 }, stake_cents: 500 }).select('id').single();
    await admin.from('casual_scores').delete().in('round_player_id', [O, P, G]);
    const { error } = await admin.from('casual_game_scores').insert([1, 2].map((hole) => ({ game_id: g!.id, team: 0, hole, score: 3, drive: O })));
    expect(error).toBeNull();
    const r = await followedRound(await on());
    expect(r.ok && r.data.lines.map((l) => [l.name, l.gross, l.thru])).toEqual([['Link Owner & Link Mate', 6, 2]]);
    expect(r.ok && r.data.hole).toBe(3);
    expect(JSON.stringify(r)).not.toContain(O);
  });

  it('stops when the player who turned it on deletes their account, and the round stays', async () => {
    const { data: gone } = await admin.from('players').insert({ name: 'Link Leaver', email: `rlx-${stamp}@example.test` }).select('id').single();
    people.push(gone!.id as string);
    await admin.from('casual_rounds').update({ created_by: gone!.id }).eq('id', round);
    await admin.from('casual_round_players').update({ player_id: gone!.id }).eq('id', O);
    h.me = { id: gone!.id as string, on_tour: true };
    const made = await setRoundLink(round, true);
    const token = made.ok ? made.data.token! : '';
    expect(await works(token)).toBe(true);
    expect((await deleteMyAccount('DELETE')).ok).toBe(true);
    expect(await works(token)).toBe(false);
    expect((await admin.from('casual_rounds').select('id').eq('id', round)).data).toHaveLength(1);
  });
});
