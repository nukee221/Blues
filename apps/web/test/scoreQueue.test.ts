import { describe, expect, it, vi } from 'vitest';
import { createScoreQueue, queueKey, type ScoreEntry } from '@/lib/scoreQueue';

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
    expect(send).toHaveBeenCalledWith([entry(P1, 1, 4, '00:00')]);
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
    expect(send).toHaveBeenCalledWith([entry(P1, 1, 4, '00:00')]);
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


describe('createScoreQueue with the app\'s own storage (ScoreVault) as a second copy', () => {
  it('mirrors every change of the queue to the app', async () => {
    const mirror = vi.fn();
    const q = createScoreQueue(memoryStorage(), failing(), { code: CODE, mirror });
    q.enqueue(entry(P1, 1, 4, '00:00'));
    await settle();
    expect(mirror).toHaveBeenLastCalledWith(queueKey(CODE), JSON.stringify([entry(P1, 1, 4, '00:00')]));
    q.clear();
    expect(mirror).toHaveBeenLastCalledWith(queueKey(CODE), '[]');
  });

  it('mirrors even when the web storage refuses to save', async () => {
    const mirror = vi.fn();
    const q = createScoreQueue(brokenStorage(), failing(), { code: CODE, mirror });
    q.enqueue(entry(P1, 1, 4, '00:00'));
    await settle();
    expect(mirror).toHaveBeenCalledWith(queueKey(CODE), JSON.stringify([entry(P1, 1, 4, '00:00')]));
  });

  it('restores scores the web storage lost (the phone cleared it), keeping the newest per hole', async () => {
    const send = vi.fn(async (es: ScoreEntry[]) => ({ accepted: es.length }));
    const storage = memoryStorage();
    const q = createScoreQueue(storage, failing(), { code: CODE });
    q.enqueue(entry(P1, 2, 6, '00:05'));
    await settle();
    q.restore([entry(P1, 1, 4, '00:00'), entry(P1, 2, 5, '00:01'), { bad: true } as unknown as ScoreEntry]);
    expect(q.entries()).toEqual([entry(P1, 2, 6, '00:05'), entry(P1, 1, 4, '00:00')]);
    // and they are on the phone and sent
    expect(createScoreQueue(storage, send, { code: CODE }).pending()).toBe(2);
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
