import { describe, expect, it, vi } from 'vitest';
import { createScoreQueue, queueKey, type RejectedScore, type ScoreEntry } from '@/lib/scoreQueue';
import { EMPTY_STATS, type HoleStats } from '@/lib/golfStats';

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}

const P1 = '44444444-4444-4444-8444-000000000001';
const P2 = '44444444-4444-4444-8444-000000000002';
const entry = (playerId: string, hole: number, gross: number, ts: string): ScoreEntry => ({
  playerId,
  hole,
  gross,
  clientTs: `2026-11-01T15:${ts}.000Z`,
});
const failing = () => vi.fn(async () => Promise.reject(new Error('offline')));
const settle = () => new Promise((r) => setTimeout(r, 0));
const CODE = 'ABC234';

describe('createScoreQueue', () => {
  it('offline queue survives reload and flushes once', async () => {
    const storage = memoryStorage();
    const q1 = createScoreQueue(storage, failing(), { code: CODE });
    q1.enqueue(entry(P1, 1, 4, '00:00'));
    q1.enqueue(entry(P2, 1, 5, '00:01'));
    q1.enqueue(entry(P1, 2, 3, '00:02'));
    await settle();
    expect(q1.pending()).toBe(3);

    const send = vi.fn(async (es: ScoreEntry[]) => ({ accepted: es.length }));
    const q2 = createScoreQueue(storage, send, { code: CODE }); // "reload"
    expect(q2.pending()).toBe(3);
    await q2.flush();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0]).toHaveLength(3);
    expect(q2.pending()).toBe(0);
    await q2.flush();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('stores entries per group code under hgt_queue_<code>', async () => {
    const storage = memoryStorage();
    const a = createScoreQueue(storage, failing(), { code: 'ABC234' });
    const b = createScoreQueue(storage, failing(), { code: 'XYZ789' });
    a.enqueue(entry(P1, 1, 4, '00:00'));
    await settle();
    expect(queueKey('ABC234')).toBe('hgt_queue_ABC234');
    expect(JSON.parse(storage.getItem('hgt_queue_ABC234')!)).toHaveLength(1);
    expect(storage.getItem('hgt_queue_XYZ789')).toBeNull();
    expect(b.pending()).toBe(0);
  });

  it('dedupes by (playerId, hole) keeping the newest clientTs', async () => {
    const storage = memoryStorage();
    const q = createScoreQueue(storage, failing(), { code: CODE });
    q.enqueue(entry(P1, 1, 4, '00:05'));
    q.enqueue(entry(P1, 1, 6, '00:01')); // older: ignored
    q.enqueue(entry(P2, 1, 5, '00:00'));
    q.enqueue(entry(P2, 1, 7, '00:09')); // newer: replaces
    await settle();
    expect(q.pending()).toBe(2);
    const send = vi.fn(async (es: ScoreEntry[]) => ({ accepted: es.length }));
    await createScoreQueue(storage, send, { code: CODE }).flush();
    const sent = send.mock.calls[0]![0];
    expect(sent.find((e) => e.playerId === P1)!.gross).toBe(4);
    expect(sent.find((e) => e.playerId === P2)!.gross).toBe(7);
  });

  it('does not start a second flush while one is in flight', async () => {
    const storage = memoryStorage();
    createScoreQueue(storage, failing(), { code: CODE }).enqueue(entry(P1, 1, 4, '00:00'));
    await settle();
    const d = deferred<{ accepted: number }>();
    const send = vi.fn(() => d.promise);
    const q = createScoreQueue(storage, send, { code: CODE });
    const f1 = q.flush();
    const f2 = q.flush();
    expect(send).toHaveBeenCalledTimes(1);
    d.resolve({ accepted: 1 });
    await Promise.all([f1, f2]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(q.pending()).toBe(0);
  });

  it('removes exactly the sent entries: ones added (or re-scored) during the flight stay', async () => {
    const storage = memoryStorage();
    const seedQ = createScoreQueue(storage, failing(), { code: CODE });
    seedQ.enqueue(entry(P1, 1, 4, '00:00'));
    seedQ.enqueue(entry(P2, 1, 5, '00:00'));
    await settle();

    const first = deferred<{ accepted: number }>();
    const second = deferred<{ accepted: number }>();
    const send = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const q = createScoreQueue(storage, send, { code: CODE });
    const flight = q.flush();
    expect(send.mock.calls[0]![0]).toHaveLength(2);
    q.enqueue(entry(P1, 2, 3, '00:10')); // new hole during flight
    q.enqueue(entry(P2, 1, 6, '00:11')); // re-scored a hole that is in flight
    expect(q.pending()).toBe(3);
    first.resolve({ accepted: 2 });
    await flight;
    await settle();
    // The two queued during the flight survive and go out in a follow-up flush.
    expect(q.pending()).toBe(2);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]![0]).toEqual(
      expect.arrayContaining([entry(P1, 2, 3, '00:10'), entry(P2, 1, 6, '00:11')]),
    );
    second.resolve({ accepted: 2 });
    await settle();
    expect(q.pending()).toBe(0);
  });

  it('keeps entries when send fails, and flush rejects with the error', async () => {
    const storage = memoryStorage();
    const q = createScoreQueue(storage, failing(), { code: CODE });
    q.enqueue(entry(P1, 1, 4, '00:00'));
    await settle();
    await expect(q.flush()).rejects.toThrow('offline');
    expect(q.pending()).toBe(1);
  });

  it('notifies onChange with pending count and last error', async () => {
    const storage = memoryStorage();
    const onChange = vi.fn();
    const q = createScoreQueue(storage, failing(), { code: CODE, onChange });
    q.enqueue(entry(P1, 1, 4, '00:00'));
    await settle();
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ pending: 1, error: 'offline', errorCode: null, sending: false }));
  });

  it('drops entries the server rejected (never resends them) and counts them', async () => {
    const storage = memoryStorage();
    const seedQ = createScoreQueue(storage, failing(), { code: CODE });
    seedQ.enqueue(entry(P1, 1, 4, '00:00'));
    seedQ.enqueue(entry(P2, 1, 5, '00:00'));
    await settle();
    const onChange = vi.fn();
    const send = vi.fn(async () => ({ accepted: 1, rejected: [{ playerId: P2, hole: 1, reason: 'not_in_group' }] }));
    const q = createScoreQueue(storage, send, { code: CODE, onChange });
    await q.flush();
    expect(q.pending()).toBe(0);
    expect(q.dropped()).toBe(1);
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ pending: 0, dropped: 1, error: null }));
    await q.flush();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('records the code of a failed send (for the UI to branch on) and keeps the batch', async () => {
    const storage = memoryStorage();
    const onChange = vi.fn();
    const send = vi.fn(async () => Promise.reject(Object.assign(new Error('x'), { code: 'locked' })));
    const q = createScoreQueue(storage, send, { code: CODE, onChange });
    q.enqueue(entry(P1, 1, 4, '00:00'));
    await settle();
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ pending: 1, errorCode: 'locked' }));
    // a plain network failure has no code
    send.mockImplementationOnce(async () => Promise.reject(new TypeError('Failed to fetch')));
    await expect(q.flush()).rejects.toThrow();
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ pending: 1, errorCode: null }));
  });

  it('treats corrupt storage as an empty queue', () => {
    const storage = memoryStorage();
    storage.setItem(queueKey(CODE), '{not json');
    expect(createScoreQueue(storage, failing(), { code: CODE }).pending()).toBe(0);
  });
});

/** Storage that refuses every write (full, private mode, blocked), as the reviewer reproduced (2026-12-15). */
function brokenStorage(): Storage & { fixed: boolean } {
  const inner = memoryStorage();
  const s = {
    fixed: false,
    get length() {
      return inner.length;
    },
    clear: () => inner.clear(),
    getItem: (k: string) => inner.getItem(k),
    key: (i: number) => inner.key(i),
    removeItem: (k: string) => inner.removeItem(k),
    setItem: (k: string, v: string) => {
      if (!s.fixed) throw new DOMException('QuotaExceededError', 'QuotaExceededError');
      inner.setItem(k, v);
    },
  };
  return s;
}

describe('createScoreQueue when the phone cannot save (storage write fails)', () => {
  it('keeps the score in memory: it is still pending, never silently lost', async () => {
    const q = createScoreQueue(brokenStorage(), failing(), { code: CODE });
    q.enqueue(entry(P1, 1, 4, '00:00'));
    await settle();
    expect(q.pending()).toBe(1);
    expect(q.entries()).toEqual([entry(P1, 1, 4, '00:00')]);
  });

  it('still uploads it', async () => {
    const send = vi.fn(async (es: ScoreEntry[]) => ({ accepted: es.length }));
    const q = createScoreQueue(brokenStorage(), send, { code: CODE });
    q.enqueue(entry(P1, 1, 4, '00:00'));
    await settle();
    expect(send).toHaveBeenCalledWith([entry(P1, 1, 4, '00:00')], expect.any(Function));
    expect(q.pending()).toBe(0);
  });

  it('reports the scores that are only in memory, so the golfer can be warned', async () => {
    const onChange = vi.fn();
    const q = createScoreQueue(brokenStorage(), failing(), { code: CODE, onChange });
    q.enqueue(entry(P1, 1, 4, '00:00'));
    q.enqueue(entry(P1, 2, 5, '00:01'));
    await settle();
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ pending: 2, notOnPhone: 2, error: 'offline' }));
  });

  it('retries saving on the next flush and clears the warning once storage works', async () => {
    const storage = brokenStorage();
    const onChange = vi.fn();
    const q = createScoreQueue(storage, failing(), { code: CODE, onChange });
    q.enqueue(entry(P1, 1, 4, '00:00'));
    await settle();
    storage.fixed = true;
    await q.flush().catch(() => {});
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ pending: 1, notOnPhone: 0 }));
    // now on the phone: a reload finds it
    expect(createScoreQueue(storage, failing(), { code: CODE }).entries()).toEqual([entry(P1, 1, 4, '00:00')]);
  });

  it('works when storage cannot even be read (blocked)', async () => {
    const storage = brokenStorage();
    storage.getItem = () => {
      throw new DOMException('SecurityError', 'SecurityError');
    };
    const send = vi.fn(async (es: ScoreEntry[]) => ({ accepted: es.length }));
    const q = createScoreQueue(storage, send, { code: CODE });
    q.enqueue(entry(P1, 1, 4, '00:00'));
    await settle();
    expect(send).toHaveBeenCalledWith([entry(P1, 1, 4, '00:00')], expect.any(Function));
  });
});

describe('createScoreQueue score states', () => {
  it('counts scores the server confirmed (synced)', async () => {
    const onChange = vi.fn();
    const send = vi.fn(async (es: ScoreEntry[]) => ({ accepted: es.length }));
    const q = createScoreQueue(memoryStorage(), send, { code: CODE, onChange });
    q.enqueue(entry(P1, 1, 4, '00:00'));
    await settle();
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ pending: 0, synced: 1, notOnPhone: 0 }));
  });

  it('keeps refused scores listed with the reason (also after a reload) until dismissed', async () => {
    const storage = memoryStorage();
    const send = vi.fn(async () => ({ accepted: 0, rejected: [{ playerId: P2, hole: 1, reason: 'not_in_group' }] }));
    const q = createScoreQueue(storage, send, { code: CODE });
    q.enqueue(entry(P2, 1, 5, '00:00'));
    await settle();
    expect(q.failed()).toEqual([{ entry: entry(P2, 1, 5, '00:00'), reason: 'not_in_group' }]);
    const again = createScoreQueue(storage, failing(), { code: CODE });
    expect(again.failed()).toHaveLength(1);
    expect(again.dropped()).toBe(1);
    again.dismissFailed();
    expect(again.failed()).toEqual([]);
    expect(createScoreQueue(storage, failing(), { code: CODE }).failed()).toEqual([]);
  });
});


/** Storage whose reads fail for a while (reviewer 2026-12-16, finding 1); writes work. */
function unreadableStorage(): Storage & { readable: boolean; inner: Storage } {
  const inner = memoryStorage();
  const s = {
    readable: false,
    inner,
    get length() {
      return inner.length;
    },
    clear: () => inner.clear(),
    getItem: (k: string) => {
      if (!s.readable) throw new DOMException('The operation is insecure.', 'SecurityError');
      return inner.getItem(k);
    },
    key: (i: number) => inner.key(i),
    removeItem: (k: string) => inner.removeItem(k),
    setItem: (k: string, v: string) => inner.setItem(k, v),
  };
  return s;
}

describe('createScoreQueue when the saved scores cannot be read at start (reviewer finding 1)', () => {
  it('a new score does not overwrite offline scores it could not read; both are kept once reading works', async () => {
    const storage = unreadableStorage();
    storage.inner.setItem(queueKey(CODE), JSON.stringify([entry(P1, 1, 4, '00:00')]));
    const q = createScoreQueue(storage, failing(), { code: CODE });
    q.enqueue(entry(P1, 2, 5, '01:00'));
    await settle();
    // Still unreadable: the old copy is untouched.
    expect(JSON.parse(storage.inner.getItem(queueKey(CODE))!)).toEqual([entry(P1, 1, 4, '00:00')]);
    storage.readable = true;
    await settle(); // the send started by enqueue finishes
    await q.flush().catch(() => {});
    const saved = JSON.parse(storage.inner.getItem(queueKey(CODE))!) as ScoreEntry[];
    expect(saved).toHaveLength(2);
    expect(q.entries()).toHaveLength(2);
    expect(saved).toContainEqual(entry(P1, 1, 4, '00:00'));
    expect(saved).toContainEqual(entry(P1, 2, 5, '01:00'));
  });

  it('when both have the same hole, the newer score wins', async () => {
    const storage = unreadableStorage();
    storage.inner.setItem(queueKey(CODE), JSON.stringify([entry(P1, 1, 4, '05:00')]));
    const q = createScoreQueue(storage, failing(), { code: CODE });
    q.enqueue(entry(P1, 1, 6, '01:00'));
    storage.readable = true;
    await settle(); // the send started by enqueue finishes
    await q.flush().catch(() => {});
    expect(q.entries()).toEqual([entry(P1, 1, 4, '05:00')]);
  });

  it('the golfer is warned while the saved scores cannot be read', () => {
    const onChange = vi.fn();
    const q = createScoreQueue(unreadableStorage(), failing(), { code: CODE, onChange });
    q.enqueue(entry(P1, 2, 5, '01:00'));
    expect(onChange.mock.calls.at(-1)![0].notOnPhone).toBe(1);
  });

  it('a damaged saved copy is kept aside, not overwritten', async () => {
    const storage = memoryStorage();
    storage.setItem(queueKey(CODE), '[{"playerId":');
    const q = createScoreQueue(storage, failing(), { code: CODE });
    q.enqueue(entry(P1, 2, 5, '01:00'));
    await settle();
    expect(storage.getItem(`${queueKey(CODE)}_unreadable`)).toBe('[{"playerId":');
    expect(JSON.parse(storage.getItem(queueKey(CODE))!)).toEqual([entry(P1, 2, 5, '01:00')]);
  });

  it('refused scores it could not read are kept too', async () => {
    const storage = unreadableStorage();
    const refused = [{ entry: entry(P2, 3, 9, '00:00'), reason: 'locked' }];
    storage.inner.setItem(`${queueKey(CODE)}_failed`, JSON.stringify(refused));
    const q = createScoreQueue(storage, failing(), { code: CODE });
    q.enqueue(entry(P1, 2, 5, '01:00'));
    storage.readable = true;
    await settle(); // the send started by enqueue finishes
    await q.flush().catch(() => {});
    expect(q.failed()).toEqual(refused);
    expect(JSON.parse(storage.inner.getItem(`${queueKey(CODE)}_failed`)!)).toEqual(refused);
  });
});

/**
 * HQ #24 (round before Monday): what the golfer and the server end up with. A fake server keeps one value per
 * player and hole, skips a value older than or equal to what it has (the existing contract), and counts changes.
 */
function fakeServer() {
  const stored = new Map<string, { gross: number; clientTs: string }>();
  let changes = 0;
  let online = false;
  const refuse = new Set<string>();
  const send = vi.fn(async (es: ScoreEntry[]) => {
    if (!online) throw new Error('offline');
    const rejected: { playerId: string; hole: number; reason: string }[] = [];
    for (const e of es) {
      const k = `${e.playerId}:${e.hole}`;
      if (refuse.has(`${k}:${e.gross}`)) { rejected.push({ playerId: e.playerId, hole: e.hole, reason: 'invalid' }); continue; }
      const have = stored.get(k);
      if (have && Date.parse(have.clientTs) >= Date.parse(e.clientTs)) continue;
      stored.set(k, { gross: e.gross, clientTs: e.clientTs });
      changes++;
    }
    return { accepted: es.length - rejected.length, rejected };
  });
  const result = () => Object.fromEntries([...stored].map(([k, v]) => [k, v.gross]));
  return { send, result, changes: () => changes, setOnline: (v: boolean) => (online = v), refuse: (p: string, h: number, g: number) => refuse.add(`${p}:${h}:${g}`) };
}

describe('HQ #24: scores reach the server, none lost, none written twice', () => {
  it('offline holes, then reconnect with a new edit: every earlier hole and the new one arrive, each written once', async () => {
    const srv = fakeServer();
    const storage = memoryStorage();
    const q = createScoreQueue(storage, srv.send, { code: CODE });
    q.enqueue(entry(P1, 1, 4, '00:00'));
    q.enqueue(entry(P2, 1, 5, '00:01'));
    q.enqueue(entry(P1, 2, 3, '00:02'));
    await settle();
    expect(q.pending()).toBe(3);
    srv.setOnline(true);
    q.enqueue(entry(P2, 2, 6, '00:03')); // the edit made as signal returns
    await settle();
    await q.flush();
    expect(q.pending()).toBe(0);
    expect(srv.result()).toEqual({ [`${P1}:1`]: 4, [`${P2}:1`]: 5, [`${P1}:2`]: 3, [`${P2}:2`]: 6 });
    expect(srv.changes()).toBe(4);
    expect(storage.getItem(queueKey(CODE))).toBeNull();
  });

  it('phone storage full the whole time: warned, still sent on reconnect, results match, warning clears', async () => {
    const srv = fakeServer();
    const storage = brokenStorage();
    const onChange = vi.fn();
    const q = createScoreQueue(storage, srv.send, { code: CODE, onChange });
    q.enqueue(entry(P1, 1, 4, '00:00'));
    q.enqueue(entry(P1, 2, 5, '00:01'));
    await settle();
    expect(onChange.mock.calls.at(-1)![0].notOnPhone).toBe(2);
    srv.setOnline(true);
    await q.flush();
    expect(srv.result()).toEqual({ [`${P1}:1`]: 4, [`${P1}:2`]: 5 });
    expect(onChange.mock.calls.at(-1)![0]).toMatchObject({ pending: 0, notOnPhone: 0, synced: 2 });
  });

  it('a lost reply after the server saved: the retry sends again, the server keeps one value per hole', async () => {
    const srv = fakeServer();
    srv.setOnline(true);
    let lose = true;
    const send = vi.fn(async (es: ScoreEntry[]) => {
      const r = await srv.send(es);
      if (lose) { lose = false; throw new Error('connection lost'); }
      return r;
    });
    const q = createScoreQueue(memoryStorage(), send, { code: CODE });
    q.enqueue(entry(P1, 1, 4, '00:00'));
    await settle();
    expect(q.pending()).toBe(1); // not marked saved: the reply never came
    await q.flush();
    expect(q.pending()).toBe(0);
    expect(srv.result()).toEqual({ [`${P1}:1`]: 4 });
    expect(srv.changes()).toBe(1);
  });

  it('a refused score is listed (not shown as saved), the others save; re-entered, it saves and the warning goes', async () => {
    const srv = fakeServer();
    srv.setOnline(true);
    srv.refuse(P1, 2, 99);
    const storage = memoryStorage();
    const onChange = vi.fn();
    const q = createScoreQueue(storage, srv.send, { code: CODE, onChange });
    q.enqueue(entry(P1, 1, 4, '00:00'));
    q.enqueue(entry(P1, 2, 99, '00:01'));
    await settle();
    await q.flush();
    expect(q.failed().map((f) => f.entry)).toEqual([entry(P1, 2, 99, '00:01')]);
    expect(onChange.mock.calls.at(-1)![0].dropped).toBe(1);
    expect(srv.result()).toEqual({ [`${P1}:1`]: 4 });
    // After a reload the refusal is still listed.
    expect(createScoreQueue(storage, srv.send, { code: CODE }).failed()).toHaveLength(1);
    q.enqueue(entry(P1, 2, 5, '00:02'));
    await settle();
    await q.flush();
    expect(q.failed()).toEqual([]);
    expect(srv.result()).toEqual({ [`${P1}:1`]: 4, [`${P1}:2`]: 5 });
  });

  it('unreadable saved scores from before a reload: kept, merged with new edits, all sent on reconnect', async () => {
    const srv = fakeServer();
    const storage = unreadableStorage();
    storage.inner.setItem(queueKey(CODE), JSON.stringify([entry(P1, 1, 4, '00:00'), entry(P1, 2, 5, '00:01')]));
    const q = createScoreQueue(storage, srv.send, { code: CODE });
    q.enqueue(entry(P1, 3, 3, '00:02'));
    await settle();
    storage.readable = true;
    srv.setOnline(true);
    await q.flush();
    await settle();
    if (q.pending()) await q.flush();
    expect(srv.result()).toEqual({ [`${P1}:1`]: 4, [`${P1}:2`]: 5, [`${P1}:3`]: 3 });
    expect(q.pending()).toBe(0);
  });
});

describe('HQ #26: unread earlier scores with no new entry', () => {
  it('says at once that saved scores are unknown, before any new score', () => {
    const storage = unreadableStorage();
    storage.inner.setItem(queueKey(CODE), JSON.stringify([entry(P1, 1, 4, '00:00')]));
    const states: { pending: number; unread: boolean }[] = [];
    const q = createScoreQueue(storage, vi.fn(), { code: CODE, onChange: (s) => states.push(s) });
    expect(states.at(-1)).toMatchObject({ pending: 0, unread: true, notOnPhone: 0 });
    expect(q.unread()).toBe(true);
    expect(storage.inner.getItem(queueKey(CODE))).toContain('"gross":4'); // nothing cleared
  });

  it('a flush while still unreadable sends nothing and stays unknown', async () => {
    const srv = fakeServer();
    srv.setOnline(true);
    const storage = unreadableStorage();
    storage.inner.setItem(queueKey(CODE), JSON.stringify([entry(P1, 1, 4, '00:00')]));
    const q = createScoreQueue(storage, srv.send, { code: CODE });
    await q.flush();
    expect(srv.send).not.toHaveBeenCalled();
    expect(q.unread()).toBe(true);
  });

  it('recovers by itself once the phone can read: the earlier hole is sent once and the warning clears', async () => {
    const srv = fakeServer();
    srv.setOnline(true);
    const storage = unreadableStorage();
    storage.inner.setItem(queueKey(CODE), JSON.stringify([entry(P1, 1, 4, '00:00')]));
    const states: { pending: number; unread: boolean; synced: number }[] = [];
    const q = createScoreQueue(storage, srv.send, { code: CODE, onChange: (s) => states.push(s) });
    storage.readable = true;
    await q.flush(); // the card's 15 s / reconnect flush, no new tap
    await q.flush();
    expect(srv.result()).toEqual({ [`${P1}:1`]: 4 });
    expect(srv.changes()).toBe(1);
    expect(q.unread()).toBe(false);
    expect(q.pending()).toBe(0);
    expect(states.at(-1)).toMatchObject({ pending: 0, unread: false, synced: 1 });
    expect(storage.inner.getItem(queueKey(CODE))).toBeNull();
  });

  it('a new edit made while unreadable is kept, merged with the earlier hole, and both are sent once', async () => {
    const srv = fakeServer();
    const storage = unreadableStorage();
    storage.inner.setItem(queueKey(CODE), JSON.stringify([entry(P1, 1, 9, '00:00'), entry(P1, 2, 5, '00:00')]));
    const q = createScoreQueue(storage, srv.send, { code: CODE });
    q.enqueue(entry(P1, 1, 4, '00:05')); // newer than the saved 9
    await settle();
    expect(q.unread()).toBe(true);
    storage.readable = true;
    srv.setOnline(true);
    await q.flush();
    await q.flush();
    expect(srv.result()).toEqual({ [`${P1}:1`]: 4, [`${P1}:2`]: 5 });
    expect(srv.changes()).toBe(2);
    expect(q.unread()).toBe(false);
  });
});

describe('edits that lost to a newer one (HQ #38)', () => {
  const now = Date.parse('2026-12-22T18:00:00Z');
  const at = (s: number) => new Date(now + s * 1000).toISOString();
  const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } as unknown as Storage; };
  const st = (p: Partial<HoleStats>) => ({ ...EMPTY_STATS, ...p });
  const e = (gross: number, s: number, more: Partial<ScoreEntry> = {}): ScoreEntry => ({ playerId: 'a', hole: 1, gross, clientTs: at(s), ...more });
  const stale = { playerId: 'a', hole: 1, reason: 'stale', part: 'score' as const, current: { gross: 6, at: at(50) } };

  it('is kept on the phone with the score that beat it, through a reload, until the golfer answers', async () => {
    const s = store();
    const q = createScoreQueue(s, async () => ({ accepted: 0, rejected: [stale] }), { code: 'x' });
    q.enqueue(e(4, 1));
    await vi.waitFor(() => expect(q.pending()).toBe(0));
    expect(createScoreQueue(s, async () => ({ accepted: 0 }), { code: 'x' }).failed()).toEqual([{ entry: e(4, 1), reason: 'stale', part: 'score', current: { gross: 6, at: at(50) } }]);
  });

  it('is settled by a score entered here while it was being sent', async () => {
    let answer!: (r: { accepted: number; rejected: (typeof stale)[] }) => void;
    const sent: ScoreEntry[][] = [];
    const q = createScoreQueue(store(), (b) => { sent.push(b); return sent.length === 1 ? new Promise((r) => (answer = r)) : Promise.resolve({ accepted: 1 }); }, { code: 'x' });
    q.enqueue(e(4, 1));
    q.enqueue(e(5, 60));
    answer({ accepted: 0, rejected: [stale] });
    await vi.waitFor(() => expect(q.pending()).toBe(0));
    expect(sent[1]).toEqual([e(5, 60)]);
    expect(q.failed()).toEqual([]);
  });

  it('a putts edit leaves a refused score listed; a new score replaces it', async () => {
    let first = true;
    const q = createScoreQueue(store(), async () => (first ? ((first = false), { accepted: 0, rejected: [stale] }) : { accepted: 1 }), { code: 'x' });
    q.enqueue(e(4, 1));
    await vi.waitFor(() => expect(q.dropped()).toBe(1));
    q.enqueue(e(6, 60, { stats: st({ putts: 2 }), fields: ['putts'], statsOnly: true }));
    expect(q.dropped()).toBe(1);
    q.enqueue(e(5, 70));
    expect(q.dropped()).toBe(0);
  });

  it('stats edited while the score is on its way are sent on their own afterwards', async () => {
    let answer!: (r: { accepted: number }) => void;
    const sent: ScoreEntry[][] = [];
    const q = createScoreQueue(store(), (b) => { sent.push(b); return sent.length === 1 ? new Promise((r) => (answer = r)) : Promise.resolve({ accepted: 1 }); }, { code: 'x' });
    q.enqueue(e(4, 1));
    q.enqueue(e(4, 5, { stats: st({ putts: 2 }), fields: ['putts'], statsOnly: true }));
    answer({ accepted: 1 });
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toEqual([e(4, 5, { stats: st({ putts: 2 }), fields: ['putts'], statsOnly: true })]);
  });

  /** Answers each send in turn; the last answer repeats; 'offline' fails. */
  const scripted = (...answers: (RejectedScore[] | 'offline')[]) => {
    let k = 0;
    return createScoreQueue(store(), async () => { const a = answers[Math.min(k++, answers.length - 1)]!; if (a === 'offline') throw new Error('offline'); return { accepted: 0, rejected: a }; }, { code: 'x' });
  };
  const putts = (n: number, s: number) => e(6, s, { stats: st({ putts: n }), fields: ['putts'], statsOnly: true });
  const settled = (q: ReturnType<typeof scripted>, n: number) => vi.waitFor(() => { expect(q.pending()).toBe(0); expect(q.dropped()).toBe(n); });

  it('"Use mine" still goes in when a putts change of the same hole is waiting', async () => {
    const q = scripted([stale], 'offline');
    q.enqueue(e(4, 1));
    await settled(q, 1);
    q.enqueue(putts(2, 60));
    q.useMine('a', 1, at(70));
    expect(q.entries()).toEqual([e(4, 70, { stats: st({ putts: 2 }), fields: ['putts'] })]);
    expect(q.dropped()).toBe(0);
  });

  it('a new score does not hide that the putts were refused', async () => {
    const q = scripted([{ ...stale, part: 'all' }], []);
    q.enqueue(e(4, 1, { stats: st({ putts: 2 }), fields: ['putts'] }));
    await settled(q, 1);
    q.enqueue(e(5, 60));
    await settled(q, 1);
    expect(q.failed()[0]!.entry).toMatchObject({ statsOnly: true, stats: { putts: 2 }, fields: ['putts'] });
  });

  it('refused putts and then a refused score on one hole are both listed', async () => {
    const q = scripted([{ ...stale, part: 'stats' }], [stale]);
    q.enqueue(putts(2, 1));
    await settled(q, 1);
    q.enqueue(e(5, 40));
    await settled(q, 1);
    expect(q.failed()[0]!.entry).toMatchObject({ gross: 5, stats: { putts: 2 }, fields: ['putts'] });
    expect(q.failed()[0]!.entry.statsOnly).toBeUndefined();
  });
});

describe('the league card queue (no clockBase) is as before', () => {
  it('an edit older than the waiting one is ignored, and nothing about clocks is stored', async () => {
    const storage = memoryStorage();
    const q = createScoreQueue(storage, failing(), { code: CODE });
    const ahead = { ...entry(P1, 1, 4, '00:00'), clientTs: new Date(Date.now() + 60_000).toISOString() };
    q.enqueue(ahead);
    q.enqueue({ ...ahead, gross: 5, clientTs: new Date().toISOString() });
    await settle();
    expect(q.entries()).toEqual([ahead]);
    expect(JSON.parse(storage.getItem(queueKey(CODE))!)).toEqual([ahead]);
  });
});
