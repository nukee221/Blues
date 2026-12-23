import { spawn } from 'node:child_process';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { localSupabase } from './supabaseEnv';

/**
 * HQ #38: the REAL everyday save action writing to the REAL local database (disposable, synthetic data). Only sign-in
 * is stubbed: two players, each on their own phone, call the same action. Nothing here decides which score wins;
 * every result is read back from casual_scores.
 */
const clock = vi.hoisted(() => ({ now: null as null | (() => number) }));
/** Phone and server share this process: while the action runs, Date.now() is the server's clock, not the phone's. */
vi.mock('@/actions/rounds', async (load) => {
  const real = await load<typeof import('@/actions/rounds')>();
  const onServerTime = <A extends unknown[], R>(action: (...a: A) => Promise<R>) => async (...a: A) => {
    if (!clock.now) return action(...a);
    const phone = Date.now();
    vi.setSystemTime(clock.now());
    try { return await action(...a); } finally { vi.setSystemTime(phone); }
  };
  return { ...real, saveRoundScores: onServerTime(real.saveRoundScores), serverClock: onServerTime(real.serverClock) };
});
const h = vi.hoisted(() => ({ admin: null as unknown, me: { id: '', on_tour: true } }));
vi.mock('next/server', () => ({ after: () => {} }));
vi.mock('@/lib/notify', () => ({ afterReply: () => {} }));
vi.mock('@/lib/auth', () => ({ requireUser: async () => ({ userId: 'u', player: { ...h.me } }) }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => h.admin }));

import { saveRoundScores, serverClock } from '@/actions/rounds';
import { createScoreQueue } from '@/lib/scoreQueue';
import { sendEverydayScores } from '@/lib/everydaySave';
import { EMPTY_STATS } from '@/lib/golfStats';

const env = localSupabase();
const admin = createClient(env.url, env.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
h.admin = admin;

const stamp = Date.now();
const people: string[] = [];
let teeId = '';
let round = '';
let A = ''; // Ann's row
let B = ''; // Ben's row

/** Minutes ago, as a phone's edit time. */
const ago = (min: number, ms = 0) => new Date(Date.now() - min * 60_000 + ms).toISOString();
type Entry = Record<string, unknown>;
/** One phone's save: signed in as that player. The signed-in player is read before anything waits. */
const save = (who: 0 | 1, entries: Entry[]) => {
  h.me = { id: people[who]!, on_tour: true };
  return saveRoundScores(round, entries);
};
const ok = async (p: ReturnType<typeof save>) => {
  const r = await p;
  if (!r.ok) throw new Error(`${r.code}: ${r.error}`);
  return r.data as { accepted: number; rejected: { playerId: string; hole: number; reason: string; part?: string; current?: { gross: number } }[]};
};
const rows = async (rp: string, hole: number) =>
  (await admin.from('casual_scores').select('gross, client_ts, putts, fairway, green').eq('round_player_id', rp).eq('hole', hole)).data as { gross: number; client_ts: string; putts: number | null; fairway: string | null; green: string | null }[];
const one = async (rp: string, hole: number) => {
  const r = await rows(rp, hole);
  expect(r).toHaveLength(1); // one row per player and hole
  return r[0]!;
};

beforeAll(async () => {
  const { data: ps, error } = await admin.from('players')
    .insert(['Ann', 'Ben'].map((n) => ({ name: `${n} Saves`, email: `z${n.toLowerCase()}saves${stamp}@example.test`, on_tour: true }))).select('id, name');
  if (error) throw error;
  people.push(...ps!.sort((a, b) => a.name.localeCompare(b.name)).map((p) => p.id as string));
  teeId = (await admin.from('tees').select('id').eq('name', 'Blue').eq('rating', 71.8).limit(1).single()).data!.id;
});
beforeEach(async () => {
  round = (await admin.from('casual_rounds').insert({ created_by: people[0], tee_id: teeId, play_date: '2026-12-22', holes: 18 }).select('id').single()).data!.id;
  const { data } = await admin.from('casual_round_players').insert(people.map((p, position) => ({ round_id: round, player_id: p, position }))).select('id, player_id');
  A = data!.find((x) => x.player_id === people[0])!.id;
  B = data!.find((x) => x.player_id === people[1])!.id;
});
afterAll(async () => { await admin.from('players').delete().in('id', people); });

describe('which score stands', () => {
  it('older then newer: the newer one is stored', async () => {
    await ok(save(0, [{ playerId: A, hole: 1, gross: 4, clientTs: ago(10) }]));
    const r = await ok(save(1, [{ playerId: A, hole: 1, gross: 5, clientTs: ago(5) }]));
    expect(r.rejected).toEqual([]);
    expect((await one(A, 1)).gross).toBe(5);
  });

  it('newer then a delayed older one: the newer one stays, and the older phone is told', async () => {
    await ok(save(1, [{ playerId: A, hole: 1, gross: 5, clientTs: ago(5) }]));
    const r = await ok(save(0, [{ playerId: A, hole: 1, gross: 4, clientTs: ago(10) }]));
    expect((await one(A, 1)).gross).toBe(5);
    expect(r).toMatchObject({ accepted: 0, rejected: [{ playerId: A, hole: 1, reason: 'stale', part: 'score', current: { gross: 5 } }] });
  });

  it('the same save sent again changes nothing and is not refused', async () => {
    const e = { playerId: A, hole: 2, gross: 4, clientTs: ago(3) };
    await ok(save(0, [e]));
    const first = await one(A, 2);
    expect(await ok(save(0, [e]))).toEqual({ accepted: 1, rejected: [] });
    expect(await one(A, 2)).toEqual(first);
  });

  it('a retry after someone corrected the score does not undo the correction', async () => {
    const e = { playerId: A, hole: 2, gross: 4, clientTs: ago(3) };
    await ok(save(0, [e]));
    await ok(save(1, [{ playerId: A, hole: 2, gross: 6, clientTs: ago(2) }]));
    const r = await ok(save(0, [e]));
    expect((await one(A, 2)).gross).toBe(6);
    expect(r.rejected).toHaveLength(1);
  });

  it('same time, different scores: the first one stored stays, the other is refused, whichever order they are retried', async () => {
    const t = ago(4);
    await ok(save(0, [{ playerId: A, hole: 3, gross: 4, clientTs: t }]));
    const r = await ok(save(1, [{ playerId: A, hole: 3, gross: 5, clientTs: t }]));
    expect((await one(A, 3)).gross).toBe(4);
    expect(r.rejected).toHaveLength(1);
    expect((await ok(save(0, [{ playerId: A, hole: 3, gross: 4, clientTs: t }]))).rejected).toEqual([]);
    expect((await one(A, 3)).gross).toBe(4);
  });

  it('several holes, one of them out of date: the others are saved, only that one is refused', async () => {
    await ok(save(1, [{ playerId: A, hole: 5, gross: 7, clientTs: ago(2) }]));
    const r = await ok(save(0, [4, 5, 6].map((hole) => ({ playerId: A, hole, gross: 4, clientTs: ago(10) }))));
    expect([(await one(A, 4)).gross, (await one(A, 5)).gross, (await one(A, 6)).gross]).toEqual([4, 7, 4]);
    expect(r.accepted).toBe(2);
    expect(r.rejected.map((x) => x.hole)).toEqual([5]);
  });

  it('a stored score with no time (before client_ts) can be corrected', async () => {
    await admin.from('casual_scores').insert({ round_player_id: A, hole: 7, gross: 4 });
    await ok(save(0, [{ playerId: A, hole: 7, gross: 5, clientTs: ago(1) }]));
    expect((await one(A, 7)).gross).toBe(5);
  });
});

describe('two phones saving at the same moment', () => {
  it('40 new holes scored by both at once, in both orders: always the newer score, one row each', async () => {
    for (let k = 0; k < 40; k++) {
      const rp = k % 2 ? A : B;
      const hole = (k % 18) + 1;
      const older = { playerId: rp, hole, gross: 4, clientTs: ago(100 - k) };
      const newer = { playerId: rp, hole, gross: 5 + (k % 3), clientTs: ago(100 - k, 1000) };
      const sent = k % 4 < 2 ? [save(0, [older]), save(1, [newer])] : [save(1, [newer]), save(0, [older])];
      await Promise.all(sent.map(ok));
      expect((await one(rp, hole)).gross, `pair ${k}`).toBe(newer.gross);
    }
  });

  it('the older save is already waiting on the row when the newer one commits: it still loses', async () => {
    await ok(save(0, [{ playerId: A, hole: 9, gross: 3, clientTs: ago(30) }]));
    // A second database session holds the row with the newer score, not committed yet.
    const psql = spawn('docker', ['exec', '-i', 'supabase_db_hgt', 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAt']);
    let out = '';
    psql.stdout.on('data', (d: Buffer) => (out += d.toString()));
    const closed = new Promise<number | null>((res) => psql.on('close', res));
    psql.stdin.write(`begin; update public.casual_scores set gross = 6, client_ts = '${ago(5)}' where round_player_id = '${A}' and hole = 9; select 'held';\n`);
    await vi.waitFor(() => expect(out).toContain('held'), { timeout: 10_000 });
    let settled = false;
    const late = ok(save(1, [{ playerId: A, hole: 9, gross: 4, clientTs: ago(20) }])).finally(() => { settled = true; });
    // It really is waiting on that lock, in the database.
    await vi.waitFor(async () => {
      const w = spawn('docker', ['exec', 'supabase_db_hgt', 'psql', '-U', 'postgres', '-qAt', '-c', "select count(*) from pg_stat_activity where wait_event_type = 'Lock' and query ilike '%casual_scores%'"]);
      let n = '';
      w.stdout.on('data', (d: Buffer) => (n += d.toString()));
      await new Promise((res) => w.on('close', res));
      expect(Number(n)).toBeGreaterThan(0);
    }, { timeout: 10_000 });
    expect(settled).toBe(false);
    psql.stdin.end('commit;\n');
    expect(await closed).toBe(0);
    const r = await late;
    expect((await one(A, 9)).gross).toBe(6);
    expect(r.rejected).toMatchObject([{ hole: 9, reason: 'stale' }]);
  });
});

describe("a player's own hole stats", () => {
  const stats = (p: Partial<typeof EMPTY_STATS>) => ({ ...EMPTY_STATS, ...p });

  it("a newer score from another phone keeps them; an older upload can't undo them", async () => {
    await ok(save(0, [{ playerId: A, hole: 1, gross: 4, clientTs: ago(10), stats: stats({ putts: 2, fairway: 'hit' }) }]));
    await ok(save(1, [{ playerId: A, hole: 1, gross: 5, clientTs: ago(5) }]));
    expect(await one(A, 1)).toMatchObject({ gross: 5, putts: 2, fairway: 'hit' });
    const r = await ok(save(0, [{ playerId: A, hole: 1, gross: 4, clientTs: ago(8), stats: stats({ putts: 3 }) }]));
    expect(await one(A, 1)).toMatchObject({ gross: 5, putts: 2, fairway: 'hit' });
    expect(r.rejected).toMatchObject([{ hole: 1, reason: 'stale', part: 'all' }]);
  });

  it("a putt-only edit from an out-of-date card keeps the other phone's newer score and the other stats", async () => {
    await ok(save(0, [{ playerId: A, hole: 1, gross: 4, clientTs: ago(10), stats: stats({ putts: 2, fairway: 'left' }) }]));
    await ok(save(1, [{ playerId: A, hole: 1, gross: 5, clientTs: ago(5) }]));
    const r = await ok(save(0, [{ playerId: A, hole: 1, gross: 4, clientTs: ago(1), stats: stats({ putts: 1 }), fields: ['putts'], statsOnly: true }]));
    expect(r.rejected).toEqual([]);
    expect(await one(A, 1)).toMatchObject({ gross: 5, putts: 1, fairway: 'left' });
  });

  it('an older score with newer putts: the score is refused, the putts are saved', async () => {
    await ok(save(1, [{ playerId: A, hole: 2, gross: 6, clientTs: ago(5) }]));
    const r = await ok(save(0, [{ playerId: A, hole: 2, gross: 4, clientTs: ago(9), statsTs: ago(1), stats: stats({ putts: 2 }), fields: ['putts'] }]));
    expect(await one(A, 2)).toMatchObject({ gross: 6, putts: 2 });
    expect(r.rejected).toMatchObject([{ hole: 2, part: 'score', current: { gross: 6 } }]);
  });

  it("nobody can write another player's stats", async () => {
    await ok(save(0, [{ playerId: A, hole: 3, gross: 4, clientTs: ago(9), stats: stats({ putts: 2 }) }]));
    const r = await ok(save(1, [{ playerId: A, hole: 3, gross: 4, clientTs: ago(1), stats: stats({ putts: 5 }), fields: ['putts'], statsOnly: true }]));
    expect(await one(A, 3)).toMatchObject({ gross: 4, putts: 2 });
    expect(r.rejected).toHaveLength(1);
  });
});

describe('asking the server its time', () => {
  it('answers with the time and saves nothing; not for a finished round or someone else', async () => {
    h.me = { id: people[0]!, on_tour: true };
    const before = Date.now();
    const r = await serverClock(round);
    expect(r.ok && r.data.clock >= before && r.data.clock <= Date.now()).toBe(true);
    expect(await rows(A, 1)).toEqual([]);
    h.me = { id: '00000000-0000-4000-8000-000000000000', on_tour: true };
    expect((await serverClock(round)).ok).toBe(false);
    h.me = { id: people[0]!, on_tour: true };
    await admin.from('casual_rounds').update({ finished_at: new Date().toISOString() }).eq('id', round);
    try { expect((await serverClock(round)).ok).toBe(false); } finally { await admin.from('casual_rounds').update({ finished_at: null }).eq('id', round); }
  });
});

describe('the phone side: score queue and clock correction, sending to the real action and database', () => {
  afterEach(() => { vi.useRealTimers(); });
  const memory = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 } as Storage;
  };
  const phone = (who: 0 | 1) => createScoreQueue(memory(), (e, keep) => { h.me = { id: people[who]!, on_tour: true }; return sendEverydayScores(round, e, keep); }, { code: `round_${round}` });
  const drain = async (q: ReturnType<typeof phone>) => { while (q.pending()) await q.flush(); };

  it.each([['fast', 10], ['slow', -10]])('a phone 10 minutes %s: its older edit still loses, its newer edit still wins', async (_, min) => {
    const skew = Number(min) * 60_000;
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + skew });
    const local = (secondsAgo: number) => new Date(Date.now() - secondsAgo * 1000).toISOString();
    const trueAgo = (secondsAgo: number) => new Date(Date.now() - skew - secondsAgo * 1000).toISOString();
    await admin.from('casual_scores').insert([1, 2].map((hole) => ({ round_player_id: A, hole, gross: 6, client_ts: trueAgo(60) })));
    // The action runs in this process, so give the server its true time: only the phone's clock is wrong.
    const server = Date.now() - skew;
    const older = { playerId: A, hole: 1, gross: 3, clientTs: local(120) };
    const newer = { playerId: A, hole: 2, gross: 4, clientTs: local(30) };
    const q = phone(0);
    clock.now = () => server;
    try {
      q.enqueue(older);
      q.enqueue(newer);
      await drain(q);
    } finally { clock.now = null; }
    expect((await one(A, 1)).gross).toBe(6);
    expect((await one(A, 2)).gross).toBe(4);
    expect(q.failed()).toMatchObject([{ reason: 'stale', entry: { hole: 1, gross: 3 }, current: { gross: 6 } }]);
  });

  it('"Use mine" sends the refused score again as the newest change', async () => {
    await ok(save(1, [{ playerId: A, hole: 1, gross: 6, clientTs: ago(1) }]));
    const q = phone(0);
    q.enqueue({ playerId: A, hole: 1, gross: 4, clientTs: ago(5) });
    await drain(q);
    expect((await one(A, 1)).gross).toBe(6);
    q.useMine(A, 1, new Date().toISOString(), q.failed()[0]!.current!.at);
    await drain(q);
    expect((await one(A, 1)).gross).toBe(4);
    expect(q.failed()).toEqual([]);
  });

  it('putts added to an unsent score do not carry that old score past a newer one', async () => {
    let online = false;
    const q = createScoreQueue(memory(), async (e, keep) => { if (!online) throw new Error('offline'); h.me = { id: people[0]!, on_tour: true }; return sendEverydayScores(round, e, keep); }, { code: `round_${round}` });
    q.enqueue({ playerId: A, hole: 1, gross: 4, clientTs: ago(10) });
    await q.flush().catch(() => {});
    q.enqueue({ playerId: A, hole: 1, gross: 4, clientTs: ago(1), stats: { ...EMPTY_STATS, putts: 1 }, fields: ['putts'], statsOnly: true });
    await ok(save(1, [{ playerId: A, hole: 1, gross: 6, clientTs: ago(5) }]));
    online = true;
    await drain(q);
    expect(await one(A, 1)).toMatchObject({ gross: 6, putts: 1 });
    expect(q.failed()).toMatchObject([{ entry: { hole: 1, gross: 4 }, part: 'score', current: { gross: 6 } }]);
  });
});
