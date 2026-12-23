import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { localSupabase } from './supabaseEnv';
import type { ScoreEntry, ScoreQueue } from '@/lib/scoreQueue';

/**
 * HQ #48 (Builder's HQ #47): a lost answer, a reload and an uneven signal must never make a waiting edit look newer
 * than it was. The real score queue, clock correction, save action and local database. Stand-ins: sign-in, background
 * notices, the phone's storage (a map that lives through a reload), and time: `T` is the true time, each phone's clock
 * is off by its `skew`, and `wire` sets each call's delay each way and whether its answer is lost ('save': wait for the
 * first call that saves, and lose that answer).
 */
const h = vi.hoisted(() => ({
  admin: null as unknown,
  me: { id: '', on_tour: true },
  T: 0,
  loadedAt: 0,
  skew: 0,
  wire: [] as { out?: number; back?: number; lose?: boolean | 'save' }[],
  calls: [] as { asksTime: boolean; entries: { clientTs: string }[]; answer?: unknown }[],
}));
vi.mock('next/server', () => ({ after: () => {} }));
vi.mock('@/lib/notify', () => ({ afterReply: () => {} }));
vi.mock('@/lib/auth', () => ({ requireUser: async () => ({ userId: 'u', player: { ...h.me } }) }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => h.admin }));
vi.mock('@/actions/rounds', async (load) => {
  const real = await load<typeof import('@/actions/rounds')>();
  /** `entries` null: only asks the server its time. */
  const wired = async (r: string, entries: unknown[] | null) => {
    const w = h.wire.shift() ?? {};
    const skew = h.skew;
    h.T += w.out ?? 5;
    vi.setSystemTime(h.T); // the server's clock is right
    const call = { asksTime: entries === null, entries: (entries ?? []) as { clientTs: string }[], answer: undefined as unknown };
    h.calls.push(call);
    const answer = entries === null ? await real.serverClock(r) : await real.saveRoundScores(r, entries);
    call.answer = answer;
    const saves = answer.ok && entries !== null;
    if (w.lose === 'save' && !saves) h.wire.unshift(w); // only asked the time
    h.T += w.back ?? 5;
    vi.setSystemTime(h.T + skew);
    if (w.lose === true || (w.lose === 'save' && saves)) throw new Error('answer lost');
    return call.answer;
  };
  return { ...real, saveRoundScores: (r: string, e: unknown[]) => wired(r, e), serverClock: (r: string) => wired(r, null) };
});

import { EMPTY_STATS, type HoleStats, type StatKey } from '@/lib/golfStats';

const env = localSupabase();
const admin = createClient(env.url, env.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
h.admin = admin;

const people: string[] = [];
let teeId = '';
let round = '';
let A = '';
let B = '';
let T0 = 0;

type Phone = { who: 0 | 1; skew: number; store: Map<string, string>; storage: Storage; q: ScoreQueue; refuseWrites: boolean; loadedAt: number };
/** Load (or reload) a phone's page: fresh code, the same storage. */
async function load(p: Phone) {
  vi.resetModules();
  const { createScoreQueue } = await import('@/lib/scoreQueue');
  const { sendEverydayScores, phoneClockBase } = (await import('@/lib/everydaySave'));
  p.loadedAt = h.T;
  const send = sendEverydayScores as (r: string, ...a: unknown[]) => ReturnType<typeof sendEverydayScores>;
  p.q = createScoreQueue(p.storage, (...a: unknown[]) => { h.me = { id: people[p.who]!, on_tour: true }; h.skew = p.skew; h.loadedAt = p.loadedAt; return send(round, ...a); }, { code: `round_${round}`, clockBase: phoneClockBase });
}
async function phone(who: 0 | 1, skew = 0): Promise<Phone> {
  const store = new Map<string, string>();
  const p = { who, skew, store, refuseWrites: false } as Phone;
  p.storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { if (p.refuseWrites) throw new Error('full'); store.set(k, v); },
    removeItem: (k: string) => void store.delete(k),
  } as unknown as Storage;
  await load(p);
  return p;
}
const clock = (p: Phone) => { h.skew = p.skew; h.loadedAt = p.loadedAt; vi.setSystemTime(h.T + p.skew); };
const at = (s: number) => { h.T = Math.max(h.T, T0 + s * 1000); };
const stats = (s: Partial<HoleStats>) => ({ stats: { ...EMPTY_STATS, ...s }, fields: Object.keys(s) as StatKey[] });
/** An edit on that phone now, sent at once. `wire`: one item per call this makes. */
async function edit(p: Phone, e: Omit<ScoreEntry, 'clientTs'>, ...wire: typeof h.wire) {
  clock(p);
  h.wire = wire;
  p.q.enqueue({ ...e, clientTs: new Date().toISOString() });
  await sent(p);
}
async function flush(p: Phone, ...wire: typeof h.wire) {
  clock(p);
  h.wire = wire;
  await sent(p);
}
/** Wait for the calls under way. The clock is not touched here: a call in progress is on the server's time. */
async function sent(p: Phone) {
  try { while (p.q.pending()) await p.q.flush(); } catch { /* the answer was lost: it stays queued */ }
}
const HOLE = 5;
const row = async (rp: string, hole = HOLE) => {
  const { data } = await admin.from('casual_scores').select('gross, client_ts, putts, fairway, green').eq('round_player_id', rp).eq('hole', hole);
  expect(data!.length).toBeLessThanOrEqual(1);
  return data![0] as { gross: number; client_ts: string; putts: number | null; fairway: string | null; green: string | null } | undefined;
};
const LOST = { lose: 'save' as const };

beforeAll(async () => {
  const stamp = Date.now();
  const { data: ps, error } = await admin.from('players').insert(['Ann', 'Ben'].map((n) => ({ name: `${n} Retry`, email: `z${n.toLowerCase()}retry${stamp}@example.test`, on_tour: true }))).select('id, name');
  if (error) throw error;
  people.push(...ps!.sort((a, b) => a.name.localeCompare(b.name)).map((p) => p.id as string));
  teeId = (await admin.from('tees').select('id').eq('name', 'Blue').eq('rating', 71.8).limit(1).single()).data!.id;
});
beforeEach(async () => {
  round = (await admin.from('casual_rounds').insert({ created_by: people[0], tee_id: teeId, play_date: '2026-12-22', holes: 18 }).select('id').single()).data!.id;
  const { data } = await admin.from('casual_round_players').insert(people.map((p, position) => ({ round_id: round, player_id: p, position }))).select('id, player_id');
  A = data!.find((x) => x.player_id === people[0])!.id;
  B = data!.find((x) => x.player_id === people[1])!.id;
  T0 = Date.now();
  h.T = T0;
  h.calls = [];
  h.loadedAt = T0;
  vi.useFakeTimers({ toFake: ['Date'], now: T0 });
  // Time since the page loaded: unlike the clock, nobody can set it.
  vi.spyOn(performance, 'now').mockImplementation(() => h.T - h.loadedAt);
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });
afterAll(async () => { await admin.from('players').delete().in('id', people); });

const OLD = stats({ putts: 1, fairway: 'hit', green: 'hit' });
const NEW = stats({ putts: 3, fairway: 'left', green: 'short' });

/** Builder's sequence: A (clock off by `skew`) saves 4, the answer is lost; B saves 6 at T+3; A reloads and sends again at T+20. */
async function lostThenReload(o: { skew: number; other: 0 | 1; out: number; back: number; retries?: number }) {
  const a = await phone(0, o.skew);
  // An ordinary save first, so the clock is already corrected; then the 4, whose answer is lost.
  await edit(a, { playerId: A, hole: 1, gross: 4 }, {}, {});
  at(1);
  await edit(a, { playerId: A, hole: HOLE, gross: 4, ...OLD }, LOST, LOST);
  expect(await row(A)).toMatchObject({ gross: 4, putts: 1 });
  at(4);
  const b = await phone(o.other);
  await edit(b, { playerId: A, hole: HOLE, gross: 6, ...(o.other === 0 ? NEW : {}) });
  const newer = await row(A);
  expect(newer).toMatchObject({ gross: 6, putts: o.other === 0 ? 3 : 1 });
  at(21);
  for (let k = 0; k < (o.retries ?? 0); k++) { await load(a); await flush(a, { out: o.out, back: o.back, lose: k % 2 === 0 || 'save' }, LOST); }
  await load(a);
  await flush(a, { out: o.out, back: o.back }, {});
  return { a, b, newer };
}

describe("Builder's HQ #47 sequence: answer lost, reload, uneven signal", () => {
  const delays: [string, number, number][] = [['10 s there, 0 s back', 10_000, 0], ['0 s there, 10 s back', 0, 10_000], ['5 ms each way', 5, 5], ['10 s each way', 10_000, 10_000], ['45 s there, 0 s back', 45_000, 0]];
  for (const other of [0, 1] as const) for (const skew of [60_000, -60_000, 0]) {
    it.each(delays)(`${other === 0 ? 'same player on two phones' : 'another player'}, clock ${skew / 1000} s off, %s: the newer score and stats stay and the phone says so`, async (_n, out, back) => {
      const { a, newer } = await lostThenReload({ skew, other, out, back });
      expect(await row(A)).toEqual(newer); // B's 6, its stats and its time: nothing written over them
      expect(a.q.pending()).toBe(0);
      expect(a.q.failed()).toMatchObject([{ reason: 'stale', entry: { hole: HOLE, gross: 4 }, current: { gross: 6 } }]);
    });
  }

  it.each([3_000, 60_000, -60_000, 0])('an edit that never got out before the reload (clock %i ms off) does not pass a later one', async (skew) => {
    const a = await phone(0, skew);
    a.q = (await import('@/lib/scoreQueue')).createScoreQueue(a.storage, async () => { throw new Error('offline'); }, { code: `round_${round}` });
    clock(a);
    a.q.enqueue({ playerId: A, hole: HOLE, gross: 4, clientTs: new Date().toISOString(), ...OLD });
    await sent(a);
    at(2);
    const b = await phone(0);
    await edit(b, { playerId: A, hole: HOLE, gross: 6, ...NEW });
    at(20);
    await load(a);
    await flush(a, { out: 20_000, back: 0 }, {});
    expect(await row(A)).toMatchObject({ gross: 6, putts: 3 });
    expect(a.q.failed()).toMatchObject([{ entry: { gross: 4, stats: { putts: 1 } }, current: { gross: 6 } }]);
  });

  it('several reloads, some with the answer lost again: still the newer score', async () => {
    const { a, newer } = await lostThenReload({ skew: 60_000, other: 0, out: 10_000, back: 0, retries: 4 });
    expect(await row(A)).toEqual(newer);
    expect(a.q.failed()).toHaveLength(1);
  });
});

describe('the time an edit is saved with', () => {
  it('is the same on every try, and is on the phone before the first one that can save it', async () => {
    const a = await phone(0, 60_000);
    await edit(a, { playerId: A, hole: HOLE, gross: 4 }, {}, LOST);
    const first = (await row(A))!.client_ts;
    const kept = JSON.parse(a.store.get(`hgt_queue_round_${round}`)!)[0];
    expect(Date.parse(kept.sentTs)).toBe(Date.parse(first));
    h.calls = [];
    for (const w of [{ out: 9000, back: 0 }, { out: 0, back: 9000 }, { out: 40_000, back: 40_000 }]) { await load(a); await flush(a, { ...w, ...LOST }); await load(a); await flush(a, { ...w, ...LOST }); }
    const wrote = h.calls.filter((c) => !c.asksTime);
    expect(wrote.length).toBeGreaterThanOrEqual(3);
    for (const c of wrote) expect(Date.parse(c.entries[0]!.clientTs)).toBe(Date.parse(first));
    expect((await row(A))!.client_ts).toBe(first);
  });

  it('a clock that puts itself right between the edit and the send: the retry is not newer than the first try', async () => {
    const a = await phone(0, 60_000);
    clock(a);
    h.wire = [{ out: 0, back: 0, lose: true }];
    a.skew = 0; // the phone got its time from the network before sending
    a.q.enqueue({ playerId: A, hole: HOLE, gross: 4, clientTs: new Date(T0 + 60_000).toISOString() });
    await sent(a);
    await flush(a, LOST);
    expect((await row(A))!.gross).toBe(4);
    at(5);
    const b = await phone(1);
    await edit(b, { playerId: A, hole: HOLE, gross: 6 });
    at(20);
    await load(a);
    await flush(a);
    expect((await row(A))!.gross).toBe(6);
    expect(a.q.failed()).toHaveLength(1);
  });

  it('the phone is too full to keep the time: after the reload the edit is still not newer than it was', async () => {
    const a = await phone(0, 60_000);
    await edit(a, { playerId: A, hole: 1, gross: 4 }, {}, {});
    clock(a);
    h.wire = [LOST];
    a.q.enqueue({ playerId: A, hole: HOLE, gross: 4, clientTs: new Date().toISOString() });
    a.refuseWrites = true; // the edit is on the phone, its time is not
    await sent(a);
    a.refuseWrites = false;
    a.store.set(`hgt_queue_round_${round}`, JSON.stringify([{ playerId: A, hole: HOLE, gross: 4, clientTs: new Date(T0 + 60_000).toISOString() }]));
    at(3);
    await edit(await phone(1), { playerId: A, hole: HOLE, gross: 6 });
    at(20);
    await load(a);
    await flush(a, { out: 10_000, back: 0 }, {});
    expect((await row(A))!.gross).toBe(6);
    expect(a.q.failed()).toHaveLength(1);
  });

  it('a time that is not known does not reach the pace clock', async () => {
    await admin.from('casual_scores').insert([A, B].map((rp) => ({ round_player_id: rp, hole: HOLE, gross: 4, client_ts: '2000-01-01T00:00:00Z' })));
    vi.useRealTimers();
    h.me = { id: people[0]!, on_tour: true };
    const v = await (await import('@/actions/rounds')).roundLatest(round);
    expect(v.ok && Date.parse(v.data.clock!.doneAt[HOLE]!)).toBeGreaterThan(T0 - 60_000);
  });

  it('an edit made after the other phone’s, on a phone 60 s off either way, still goes in', async () => {
    const b = await phone(1);
    await edit(b, { playerId: A, hole: HOLE, gross: 6 });
    for (const [k, skew] of [60_000, -60_000].entries()) {
      at(20 + 20 * k);
      const a = await phone(0, skew);
      await edit(a, { playerId: A, hole: HOLE, gross: 4 + k });
      expect((await row(A))!.gross).toBe(4 + k);
      expect(a.q.failed()).toEqual([]);
    }
  });

  it('a new score after the lost one and a reload goes in, even seconds later on a slow signal', async () => {
    const a = await phone(0, 60_000);
    await edit(a, { playerId: A, hole: HOLE, gross: 4 }, {}, LOST);
    at(3);
    await load(a);
    await edit(a, { playerId: A, hole: HOLE, gross: 5 }, { out: 0, back: 10_000 }, {});
    expect((await row(A))!.gross).toBe(5);
    expect(a.q.failed()).toEqual([]);
  });

  it('"Use mine" after the refusal goes in, and its own lost answer and reload are safe too', async () => {
    const { a, b } = await lostThenReload({ skew: 60_000, other: 1, out: 10_000, back: 0 });
    clock(a);
    h.wire = [LOST];
    const f = a.q.failed()[0]!;
    await useMine(a, f);
    await sent(a);
    expect((await row(A))!.gross).toBe(4);
    at(60);
    await edit(b, { playerId: A, hole: HOLE, gross: 7 });
    at(80);
    await load(a);
    await flush(a, { out: 10_000, back: 0 }, {});
    expect((await row(A))!.gross).toBe(7);
    expect(a.q.failed()).toMatchObject([{ entry: { gross: 4 }, current: { gross: 7 } }]);
  });
});

/** The card's "Use mine" button. */
async function useMine(p: Phone, f: { entry: ScoreEntry; current?: { at: string | null } }) {
  const m = (await import('@/lib/everydaySave')) as Record<string, unknown>;
  const q = p.q as unknown as { useMine: (...a: unknown[]) => void };
  q.useMine(f.entry.playerId, f.entry.hole, typeof m.timeAfter === 'function' ? (m.timeAfter as (t: unknown) => string)(f.current?.at) : new Date().toISOString(), f.current?.at);
}

describe('a waiting edit and a later one on the same hole', () => {
  it('adding a stat after the reload does not carry the old putts over the newer ones', async () => {
    const a = await phone(0);
    await edit(a, { playerId: A, hole: HOLE, gross: 4, ...stats({ putts: 1 }) }, LOST);
    at(3);
    const b = await phone(0);
    await edit(b, { playerId: A, hole: HOLE, gross: 4, ...stats({ putts: 3 }), statsOnly: true });
    at(20);
    await load(a);
    await edit(a, { playerId: A, hole: HOLE, gross: 4, ...stats({ fairway: 'hit' }), statsOnly: true });
    expect(await row(A)).toMatchObject({ putts: 3, fairway: 'hit' });
    expect(a.q.failed()).toHaveLength(1);
  });

  it('a new score after the reload does not carry the old putts over the newer ones', async () => {
    const a = await phone(0);
    await edit(a, { playerId: A, hole: HOLE, gross: 4, ...stats({ putts: 1 }) }, LOST);
    at(3);
    const b = await phone(0);
    await edit(b, { playerId: A, hole: HOLE, gross: 4, ...stats({ putts: 3 }), statsOnly: true });
    at(20);
    await load(a);
    await edit(a, { playerId: A, hole: HOLE, gross: 5 });
    expect(await row(A)).toMatchObject({ gross: 5, putts: 3 });
    expect(a.q.failed()).toHaveLength(1);
  });

  it('with no other phone, a lost answer then another stat then another score: all saved, nothing refused', async () => {
    const a = await phone(0, 60_000);
    await edit(a, { playerId: A, hole: HOLE, gross: 4, ...stats({ putts: 1 }) }, {}, LOST);
    at(2);
    await edit(a, { playerId: A, hole: HOLE, gross: 4, ...stats({ fairway: 'hit' }), statsOnly: true }, LOST);
    at(4);
    await load(a);
    await edit(a, { playerId: A, hole: HOLE, gross: 5 }, { out: 0, back: 8000 }, {});
    expect(await row(A)).toMatchObject({ gross: 5, putts: 1, fairway: 'hit' });
    expect(a.q.failed()).toEqual([]);
    expect(B).toBeTruthy();
  });
});

describe('the phone clock is put right while an edit waits (Builder, HQ #47: 3A-ii and 3B-iii)', () => {
  const OFF = { lose: true };
  /** Offline, 60 s fast: 4 on the hole. B saves 6 at T+3. Then A's clock is right again. */
  async function fastThenRight() {
    const a = await phone(0, 60_000);
    await edit(a, { playerId: A, hole: HOLE, gross: 4, ...OLD }, OFF);
    at(3);
    await edit(await phone(0), { playerId: A, hole: HOLE, gross: 6, ...NEW });
    at(10);
    a.skew = 0;
    return a;
  }
  const keepsSix = async (a: Phone) => {
    expect(await row(A)).toMatchObject({ gross: 6, putts: 3 });
    expect(a.q.pending()).toBe(0);
    expect(a.q.failed()).toMatchObject([{ reason: 'stale', entry: { gross: 4, stats: { putts: 1 } }, current: { gross: 6 } }]);
  };

  it('first send only after the error has passed: the newer score stays and the phone says so', async () => {
    const a = await fastThenRight();
    at(70);
    await flush(a);
    await keepsSix(a);
  });
  it('the same with a try without signal in between and then a reload', async () => {
    const a = await fastThenRight();
    at(15);
    await flush(a, OFF);
    at(70);
    await load(a);
    await flush(a);
    await keepsSix(a);
    await load(a); // still listed after another reload
    expect(a.q.failed()).toHaveLength(1);
  });
  it('the clock is put right while the first call is on its way', async () => {
    const a = await phone(0, 60_000);
    at(3);
    await edit(await phone(0), { playerId: A, hole: HOLE, gross: 6, ...NEW });
    h.T = T0;
    clock(a);
    h.wire = [{ out: 5, back: 70_000 }];
    a.q.enqueue({ playerId: A, hole: HOLE, gross: 4, clientTs: new Date().toISOString(), ...OLD });
    h.skew = 0; // read when the call goes out, used when its answer arrives
    await sent(a);
    await keepsSix(a);
  });
  it('the phone slept before its clock was put right', async () => {
    const a = await phone(0, 60_000);
    await edit(a, { playerId: A, hole: HOLE, gross: 4, ...OLD }, OFF);
    at(3);
    await edit(await phone(0), { playerId: A, hole: HOLE, gross: 6, ...NEW });
    at(300);
    a.loadedAt += 290_000; // the page's own time stood still meanwhile
    await flush(a, OFF);
    a.skew = 0;
    at(400);
    await flush(a);
    await keepsSix(a);
  });
  it('nothing saved by anyone else: the waiting score still goes in', async () => {
    const a = await phone(0, 60_000);
    await edit(a, { playerId: A, hole: HOLE, gross: 4, ...OLD }, OFF);
    a.skew = 0;
    at(70);
    await flush(a);
    expect(await row(A)).toMatchObject({ gross: 4, putts: 1 });
    expect(a.q.failed()).toEqual([]);
  });
  it.each([5, 70])('the golfer enters a newer score at T+%i s: that one is saved', async (s) => {
    const a = await phone(0, 60_000);
    await edit(a, { playerId: A, hole: HOLE, gross: 4 }, OFF);
    a.skew = 0;
    at(s);
    await edit(a, { playerId: A, hole: HOLE, gross: 5 });
    expect((await row(A))!.gross).toBe(5);
    expect(a.q.pending()).toBe(0);
    expect(a.q.failed()).toEqual([]);
  });
  it('the golfer adds putts instead: the waiting score and the putts are both saved', async () => {
    const a = await phone(0, 60_000);
    await edit(a, { playerId: A, hole: HOLE, gross: 4, ...stats({ fairway: 'hit' }) }, OFF);
    a.skew = 0;
    at(5);
    await edit(a, { playerId: A, hole: HOLE, gross: 4, ...stats({ putts: 2 }), statsOnly: true });
    expect(await row(A)).toMatchObject({ gross: 4, putts: 2, fairway: 'hit' });
    expect(a.q.failed()).toEqual([]);
  });
  it('an answer lost before the clock was put right, then a newer score: saved', async () => {
    const a = await phone(0, 60_000);
    await edit(a, { playerId: A, hole: HOLE, gross: 4 }, {}, LOST);
    a.skew = 0;
    at(5);
    await edit(a, { playerId: A, hole: HOLE, gross: 5 });
    expect((await row(A))!.gross).toBe(5);
    expect(a.q.failed()).toEqual([]);
  });
  it('a newer score does not pass one another phone saved after it', async () => {
    const a = await phone(0, 60_000);
    await edit(a, { playerId: A, hole: HOLE, gross: 4 }, OFF);
    a.skew = 0;
    at(5);
    await edit(a, { playerId: A, hole: HOLE, gross: 5 }, OFF);
    at(8);
    await edit(await phone(1), { playerId: A, hole: HOLE, gross: 6 });
    at(90);
    await load(a);
    await flush(a);
    expect((await row(A))!.gross).toBe(6);
    expect(a.q.failed()).toMatchObject([{ entry: { gross: 5 }, current: { gross: 6 } }]);
  });
});

it('80 random runs of skew, delay, lost answers and reloads: a later correction from a phone with the right time is never replaced', async () => {
  let seed = 48;
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let k = 0; k < 80; k++) {
    const hole = (k % 18) + 1;
    const rp = k % 36 < 18 ? A : B;
    if (k % 36 === 0 && k) await admin.from('casual_scores').delete().in('round_player_id', [A, B]);
    const w = () => ({ out: rnd(12_000), back: rnd(12_000), lose: rnd(3) > 0 });
    const a = await phone(0, [0, 3_000, -3_000, 20_000, -20_000, 60_000, -90_000][rnd(7)]!);
    // The first try is quick, so the other phone's edit comes within seconds of it; the retries are slow and uneven.
    const quick = () => ({ out: rnd(300), back: rnd(300), lose: rnd(3) > 0 });
    await edit(a, { playerId: rp, hole, gross: 4 }, quick(), quick());
    h.T += 1 + rnd(5000);
    const b = await phone(1);
    await edit(b, { playerId: rp, hole, gross: 6 }, { out: rnd(4000), back: 0 });
    expect(b.q.failed(), `run ${k}: the later edit goes in`).toEqual([]);
    for (let r = 0; r < 3; r++) { h.T += rnd(9000); await load(a); await flush(a, w(), w()); }
    await load(a);
    await flush(a);
    expect((await row(rp, hole))!.gross, `run ${k}`).toBe(6);
  }
}, 60_000);
