/**
 * Offline-first score queue for the group scorecard. Entries persist in `storage`
 * (localStorage in the browser) under `hgt_queue_<code>`, so a reload or a dead
 * signal loses nothing. If the phone refuses to save, entries stay in memory and are still sent. One entry per (playerId, hole): the newest clientTs wins.
 */
import type { HoleStats } from '@/lib/golfStats';

/** `stats`: everyday rounds only, the player's own hole stats (0063). `baseRevision`: the server revision the phone
 *  saw for this hole when the score was entered (0097; 0 = none yet). */
export type ScoreEntry = { playerId: string; hole: number; gross: number; clientTs: string; stats?: HoleStats; baseRevision?: number };
export type FailedScore = { entry: ScoreEntry; reason: string };
export type QueueState = {
  pending: number;
  sending: boolean;
  /** Last send failure (display text) and its stable code, if the error carried one. */
  error: string | null;
  errorCode: string | null;
  /** Scores the server refused one by one (bad value, player, hole): kept and listed until dismissed. */
  dropped: number;
  /** Pending scores held only in memory because the phone refused to save them: warn the golfer. */
  notOnPhone: number;
  /** Scores the server confirmed since this page opened. */
  synced: number;
};
/**
 * Sends a batch. Resolving means the server handled every entry: written, skipped as
 * older, or listed in `rejected` (dropped from the queue, never resent). Rejecting
 * (offline, card signed, not the scorer) keeps the whole batch for a later flush.
 */
export type SendScores = (
  entries: ScoreEntry[],
) => Promise<{ accepted: number; rejected?: { playerId: string; hole: number; reason: string }[] }>;

export const queueKey = (code: string) => `hgt_queue_${code}`;

const sameSlot = (a: ScoreEntry, b: ScoreEntry) => a.playerId === b.playerId && a.hole === b.hole;
const sameEntry = (a: ScoreEntry, b: ScoreEntry) => sameSlot(a, b) && a.gross === b.gross && a.clientTs === b.clientTs;
const isEntry = (e: unknown): e is ScoreEntry => {
  const x = e as ScoreEntry;
  return !!x && typeof x.playerId === 'string' && typeof x.hole === 'number' && typeof x.gross === 'number' && typeof x.clientTs === 'string';
};
const isFailed = (f: unknown): f is FailedScore => {
  const x = f as FailedScore;
  return !!x && isEntry(x.entry) && typeof x.reason === 'string';
};

export function createScoreQueue(
  storage: Storage,
  send: SendScores,
  opts: {
    code?: string;
    onChange?: (s: QueueState) => void;
    /** In the store apps: a second copy in the app's own storage (ScoreVault), which the phone doesn't clear. */
    mirror?: (key: string, json: string) => void;
  } = {},
) {
  const key = opts.code ? queueKey(opts.code) : 'hgt_queue';
  const failedKey = `${key}_failed`;
  let inFlight: Promise<void> | null = null;
  let again = false;
  let error: string | null = null;
  let errorCode: string | null = null;
  let synced = 0;

  /**
   * A saved list. `readable` false: the phone refused the read (reviewer 2026-12-16, finding 1), so what is saved is
   * unknown and must not be overwritten until it has been read and merged. `damaged`: it was read but is not a list;
   * the raw text is kept aside (`<key>_unreadable`) before anything replaces it.
   */
  function load<T>(k: string, ok: (x: unknown) => x is T): { items: T[]; readable: boolean; damaged: string | null } {
    let raw: string | null;
    try {
      raw = storage.getItem(k);
    } catch {
      return { items: [], readable: false, damaged: null };
    }
    if (!raw) return { items: [], readable: true, damaged: null };
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) return { items: parsed.filter(ok), readable: true, damaged: null };
    } catch {
      /* falls through: damaged */
    }
    return { items: [], readable: true, damaged: raw };
  }
  // Memory is the working copy and storage the backup (reviewer, 2026-12-15): when the phone refuses to save,
  // nothing is lost while the page is open, the golfer is warned, and every flush tries to save again.
  const first = load(key, isEntry);
  const firstFailed = load(failedKey, isFailed);
  let list: ScoreEntry[] = first.items;
  let failed: FailedScore[] = firstFailed.items;
  let listUnread = !first.readable;
  let failedUnread = !firstFailed.readable;
  const damaged: [string, string][] = [];
  if (first.damaged) damaged.push([key, first.damaged]);
  if (firstFailed.damaged) damaged.push([failedKey, firstFailed.damaged]);
  let onPhone = !listUnread && !failedUnread;

  const newer = (a: ScoreEntry, b: ScoreEntry) => Date.parse(a.clientTs) > Date.parse(b.clientTs);
  /** Read again what could not be read at start, and merge it in: newest score per hole wins. */
  function reconcile(): boolean {
    if (listUnread) {
      const l = load(key, isEntry);
      if (l.readable) {
        for (const e of l.items) {
          const have = list.find((x) => sameSlot(x, e));
          if (!have || newer(e, have)) list = [...list.filter((x) => !sameSlot(x, e)), e];
        }
        if (l.damaged) damaged.push([key, l.damaged]);
        listUnread = false;
      }
    }
    if (failedUnread) {
      const f = load(failedKey, isFailed);
      if (f.readable) {
        for (const r of f.items) {
          if (failed.some((x) => sameSlot(x.entry, r.entry))) continue;
          const queued = list.find((x) => sameSlot(x, r.entry));
          if (queued && !newer(r.entry, queued)) continue; // re-entered since it was refused
          failed = [...failed, r];
        }
        if (f.damaged) damaged.push([failedKey, f.damaged]);
        failedUnread = false;
      }
    }
    return !listUnread && !failedUnread;
  }

  function persist() {
    if (!reconcile()) {
      onPhone = false; // what is saved can't be read yet: write nothing over it; kept in memory and retried
      return;
    }
    try {
      opts.mirror?.(key, JSON.stringify(list));
    } catch {
      /* the app copy is extra; the web copy below still counts */
    }
    try {
      while (damaged.length) {
        const [k, raw] = damaged[0]!;
        if (storage.getItem(`${k}_unreadable`) === null) storage.setItem(`${k}_unreadable`, raw);
        damaged.shift();
      }
      if (list.length) storage.setItem(key, JSON.stringify(list));
      else storage.removeItem(key);
      if (failed.length) storage.setItem(failedKey, JSON.stringify(failed));
      else storage.removeItem(failedKey);
      onPhone = true;
    } catch {
      onPhone = false; // full, private mode or blocked: kept in memory, retried on every flush
    }
  }
  function write(next: ScoreEntry[]) {
    list = next;
    persist();
  }
  const read = () => list.slice();
  const notify = () =>
    opts.onChange?.({
      pending: list.length,
      sending: inFlight !== null,
      error,
      errorCode,
      dropped: failed.length,
      notOnPhone: onPhone ? 0 : list.length,
      synced,
    });

  async function run(): Promise<void> {
    if (!onPhone) persist();
    const batch = read();
    if (batch.length === 0) return;
    let res: Awaited<ReturnType<SendScores>>;
    try {
      res = await send(batch);
      error = null;
      errorCode = null;
    } catch (e) {
      error = e instanceof Error ? e.message : 'Could not save scores';
      const c = (e as { code?: unknown } | null)?.code;
      errorCode = typeof c === 'string' ? c : null;
      again = false;
      throw e;
    }
    // Refused entries cannot be fixed by resending: they move to the failed list (kept until dismissed).
    const refused = (res?.rejected ?? []).flatMap((r) => {
      const e = batch.find((b) => b.playerId === r.playerId && b.hole === r.hole);
      return e ? [{ entry: e, reason: r.reason }] : [];
    });
    failed = [...failed.filter((f) => !refused.some((r) => sameSlot(r.entry, f.entry))), ...refused];
    synced += batch.length - refused.length;
    // Remove exactly what was sent; anything enqueued (or re-scored) meanwhile stays.
    write(read().filter((e) => !batch.some((b) => sameEntry(b, e))));
  }

  function flush(): Promise<void> {
    if (inFlight) {
      again = true;
      return inFlight;
    }
    const p = run().finally(() => {
      inFlight = null;
      notify();
      if (again) {
        again = false;
        if (list.length) void flush().catch(() => {});
      }
    });
    inFlight = p;
    notify();
    return p;
  }

  function enqueue(entry: ScoreEntry) {
    const t = Date.parse(entry.clientTs);
    const existing = list.find((e) => sameSlot(e, entry));
    if (existing && Date.parse(existing.clientTs) > t) return; // a newer value is already queued
    // A new value for a refused slot replaces the refusal.
    failed = failed.filter((f) => !sameSlot(f.entry, entry));
    write([...list.filter((e) => !sameSlot(e, entry)), entry]);
    notify();
    void flush().catch(() => {}); // errors surface through onChange / the next explicit flush
  }

  /** Forget every unsent entry (the scorer chose to re-enter them after a hand-off). */
  function clear() {
    write([]);
    error = null;
    errorCode = null;
    notify();
  }

  /** Scores from the app's own copy that this queue lacks (the phone cleared the web storage); newest per hole wins. */
  function restore(from: unknown[]) {
    let changed = false;
    for (const e of from) {
      if (!isEntry(e)) continue;
      const have = list.find((x) => sameSlot(x, e));
      if (have && Date.parse(have.clientTs) >= Date.parse(e.clientTs)) continue;
      list = [...list.filter((x) => !sameSlot(x, e)), e];
      changed = true;
    }
    if (!changed) return;
    persist();
    notify();
    void flush().catch(() => {});
  }

  /** The golfer has seen the refused scores. */
  function dismissFailed() {
    failed = [];
    persist();
    notify();
  }

  return {
    enqueue,
    flush,
    clear,
    dismissFailed,
    restore,
    pending: () => list.length,
    entries: read,
    failed: () => failed.slice(),
    dropped: () => failed.length,
    notOnPhone: () => (onPhone ? 0 : list.length),
  };
}

export type ScoreQueue = ReturnType<typeof createScoreQueue>;
