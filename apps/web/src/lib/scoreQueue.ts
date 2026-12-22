/**
 * Offline-first score queue for the group scorecard. Entries persist in `storage`
 * (localStorage in the browser) under `hgt_queue_<code>`, so a reload or a dead
 * signal loses nothing. If the phone refuses to save, entries stay in memory and are still sent. One entry per (playerId, hole): the newest clientTs wins.
 * HQ #48: only what a newer edit replaces goes; stats it leaves alone wait as their own entry, with their own time.
 */
import { overlayStats, STAT_KEYS, type HoleStats, type StatKey } from '@/lib/golfStats';

/**
 * `stats`: everyday rounds only, the player's own hole stats (0063). HQ #38: `fields` are the stats that were changed
 * (none listed: all of them); `statsOnly`, only stats were edited, so `gross` is just what the card showed and must
 * not be saved over another phone's score; `statsTs`, when the stats were edited, if after the score (`clientTs`).
 * HQ #48: `sentTs` / `sentStatsTs` are those times on the server's clock, fixed before the first try and never worked
 * out again; `afterTs`, a server time this edit is known to be later than; `clockBase`, how the phone's clock stood when
 * the edit was made (QueueOptions.clockBase).
 */
export type ScoreEntry = { playerId: string; hole: number; gross: number; clientTs: string; stats?: HoleStats; fields?: StatKey[]; statsOnly?: boolean; statsTs?: string; sentTs?: string; sentStatsTs?: string; afterTs?: string; clockBase?: number };
/** `stale`: a newer edit of the hole was already saved (`current`); `part` says what of ours was not used. */
export type RejectedScore = { playerId: string; hole: number; reason: string; part?: 'score' | 'stats' | 'all'; current?: { gross: number; at: string | null } };
export type FailedScore = { entry: ScoreEntry; reason: string; part?: RejectedScore['part']; current?: RejectedScore['current'] };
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
  /**
   * The phone refused to read the scores it saved earlier (HQ #26): how many there are is unknown. Warn at once, and
   * finishing or signing waits until a later flush has read them, merged them and sent them.
   */
  unread: boolean;
};
/**
 * Sends a batch. Resolving means the server handled every entry: written, skipped as
 * older, or listed in `rejected` (dropped from the queue, never resent). Rejecting
 * (offline, card signed, not the scorer) keeps the whole batch for a later flush.
 * `keep` puts the entries' fixed times on the phone; call it before the first try that can save them.
 */
export type SendScores = (
  entries: ScoreEntry[],
  keep: (timed: ScoreEntry[]) => void,
) => Promise<{ accepted: number; rejected?: RejectedScore[] }>;

/** Saved with an edit whose real time is unknown (the phone's clock was put back after it): older than any other edit. */
export const UNKNOWN_TIME = '2000-01-01T00:00:00.000Z';

export type QueueOptions = {
  code?: string;
  onChange?: (s: QueueState) => void;
  /**
   * Everyday rounds: a number that drops when the phone's clock is put back. With it, an edit made before that has an
   * unknown time (it can't replace a score another phone saved), and never hides one made after it.
   */
  clockBase?: () => number;
};
/** A smaller step of the phone's clock than this is not a change. */
const CLOCK_STEP_MS = 1000;

export const queueKey = (code: string) => `hgt_queue_${code}`;

const sameSlot = (a: ScoreEntry, b: ScoreEntry) => a.playerId === b.playerId && a.hole === b.hole;
const sameEntry = (a: ScoreEntry, b: ScoreEntry) => sameSlot(a, b) && a.gross === b.gross && a.clientTs === b.clientTs && a.statsTs === b.statsTs && !a.statsOnly === !b.statsOnly;
const editedAt = (e: ScoreEntry) => Math.max(Date.parse(e.clientTs), e.statsTs ? Date.parse(e.statsTs) : 0);
const isEntry = (e: unknown): e is ScoreEntry => {
  const x = e as ScoreEntry;
  return !!x && typeof x.playerId === 'string' && typeof x.hole === 'number' && typeof x.gross === 'number' && typeof x.clientTs === 'string';
};
const isFailed = (f: unknown): f is FailedScore => {
  const x = f as FailedScore;
  return !!x && isEntry(x.entry) && typeof x.reason === 'string';
};

/** Stats of an unsent entry with later ones on top; the changed fields of both (undefined: all of them). */
function mergeStatEdits(was: ScoreEntry, now: ScoreEntry): Pick<ScoreEntry, 'stats' | 'fields'> {
  if (!was.stats) return { stats: now.stats, fields: now.fields };
  if (!now.stats) return { stats: was.stats, fields: was.fields };
  if (!now.fields) return { stats: now.stats, fields: undefined };
  return { stats: overlayStats(was.stats, now.stats, now.fields), fields: was.fields ? [...new Set([...was.fields, ...now.fields])] : undefined };
}
/** Without undefined keys, so an entry looks the same before and after it is saved on the phone. */
const tidy = (e: ScoreEntry): ScoreEntry => Object.fromEntries(Object.entries(e).filter(([, v]) => v !== undefined)) as ScoreEntry;

/** Refused: the times it was sent with are used up. "Use mine" is a new edit. */
const tidyFailed = (f: FailedScore): FailedScore =>
  Object.fromEntries(Object.entries({ ...f, entry: tidy({ ...f.entry, sentTs: undefined, sentStatsTs: undefined, afterTs: undefined, clockBase: undefined }) }).filter(([, v]) => v !== undefined)) as FailedScore;

/** What of a waiting edit a newer one of the same hole does not replace. It keeps its own time (HQ #48). */
function leftOf(was: ScoreEntry, now: ScoreEntry): ScoreEntry[] {
  const fields = was.stats && now.stats ? (now.fields ? (was.fields ?? STAT_KEYS).filter((k) => !now.fields!.includes(k)) : []) : was.fields;
  const statsLeft = !!was.stats && (!fields || fields.length > 0);
  if (now.statsOnly && !was.statsOnly) return [tidy(statsLeft ? { ...was, fields } : { ...was, stats: undefined, fields: undefined, statsTs: undefined, sentStatsTs: undefined })];
  if (!statsLeft) return [];
  return [tidy({ ...was, gross: now.gross, fields, statsOnly: true, clientTs: was.statsTs ?? was.clientTs, sentTs: was.sentStatsTs ?? was.sentTs, statsTs: undefined, sentStatsTs: undefined })];
}

/** The waiting edits with a newer one added, oldest first within a hole. */
function place(list: ScoreEntry[], entry: ScoreEntry): ScoreEntry[] {
  const was = list.filter((e) => sameSlot(e, entry));
  const left = was.flatMap((e) => leftOf(e, entry));
  // Later than every edit it follows, even if the clock is measured again in between.
  const afterTs = [entry.afterTs, ...was.flatMap((e) => [e.sentTs, e.sentStatsTs, e.afterTs])].filter((t) => t !== undefined).sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1);
  const last = Math.max(0, ...left.map(editedAt));
  const clientTs = left.length && Date.parse(entry.clientTs) <= last ? new Date(last + 1).toISOString() : entry.clientTs;
  return [...list.filter((e) => !sameSlot(e, entry)), ...left, tidy({ ...entry, clientTs, afterTs })];
}

/** Made before the phone's clock was put back: its real time is unknown, only that it is later than `afterTs`. */
function timeUnknown(e: ScoreEntry): ScoreEntry {
  const sentTs = e.sentTs ?? new Date(Math.max(Date.parse(UNKNOWN_TIME), e.afterTs ? Date.parse(e.afterTs) + 1 : 0)).toISOString();
  return { ...e, sentTs, ...(e.statsTs ? { sentStatsTs: e.sentStatsTs ?? new Date(Date.parse(sentTs) + 1).toISOString() } : {}) };
}

/** What of a refused entry was not saved. */
function refusedEntry(e: ScoreEntry, part: RejectedScore['part']): ScoreEntry {
  if (part === 'score') return tidy({ ...e, stats: undefined, fields: undefined, statsTs: undefined });
  if (part === 'stats') return tidy({ ...e, statsOnly: true, clientTs: e.statsTs ?? e.clientTs, statsTs: undefined });
  return e;
}

/** Two refusals of one hole as one, so neither is lost: the later score, and the stats of both. */
function joinRefused(was: FailedScore | undefined, now: FailedScore): FailedScore {
  if (!was) return now;
  const entry = now.entry.statsOnly && !was.entry.statsOnly ? was.entry : now.entry;
  return tidyFailed({ ...now, entry: tidy({ ...entry, ...mergeStatEdits(was.entry, now.entry) }) });
}

/** What is left of a refusal once `entry` was entered for the same hole. */
function stillRefused(f: FailedScore, entry: ScoreEntry): FailedScore[] {
  const statsRedone = !f.entry.stats || (!!entry.stats && (!entry.fields || !!f.entry.fields?.every((k) => entry.fields!.includes(k))));
  if (entry.statsOnly && !f.entry.statsOnly) return [f];
  return statsRedone ? [] : [{ ...f, entry: tidy({ ...f.entry, statsOnly: true }) }];
}

export function createScoreQueue(
  storage: Storage,
  send: SendScores,
  opts: QueueOptions = {},
) {
  const key = opts.code ? queueKey(opts.code) : 'hgt_queue';
  const failedKey = `${key}_failed`;
  let inFlight: Promise<void> | null = null;
  let again = false;
  let error: string | null = null;
  let errorCode: string | null = null;
  let synced = 0;

  /**
   * A saved list. `readable` false: the phone refused the read, so what is saved is unknown and must not be
   * overwritten until it has been read and merged. `damaged`: it was read but is not a list; the raw text is kept
   * aside (`<key>_unreadable`) before anything replaces it. (From 5c13ac1, reviewer 2026-12-16 finding 1.)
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

  const newer = (a: ScoreEntry, b: ScoreEntry) => editedAt(a) > editedAt(b);
  /** Holes with something waiting (a hole can have a score and older stats). */
  const holes = () => new Set(list.map((e) => `${e.playerId}:${e.hole}`)).size;
  /** Read again what could not be read at start, and merge it in: newest score per hole wins. */
  function reconcile(): boolean {
    if (listUnread) {
      const l = load(key, isEntry);
      if (l.readable) {
        list = [...l.items, ...list].sort((a, b) => editedAt(a) - editedAt(b)).reduce(place, []);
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
      pending: holes(),
      sending: inFlight !== null,
      error,
      errorCode,
      dropped: failed.length,
      notOnPhone: onPhone ? 0 : holes(),
      synced,
      unread: listUnread || failedUnread,
    });

  /**
   * Notice, on every try (also without signal), that the phone's clock was put back since a waiting edit was made, and
   * keep that on the phone: once enough time has passed, or after a reload, it no longer shows.
   */
  function checkClock() {
    if (!opts.clockBase) return;
    const base = opts.clockBase();
    let changed = false;
    const next = list.map((e) => {
      if (e.sentTs && (!e.statsTs || e.sentStatsTs)) return e;
      const back = editedAt(e) > Date.now() + CLOCK_STEP_MS || (e.clockBase !== undefined && base < e.clockBase - CLOCK_STEP_MS);
      // The base also rises while the phone sleeps: follow it, so a later step back still shows.
      if (!back && !(e.clockBase !== undefined && base > e.clockBase + CLOCK_STEP_MS)) return e;
      changed = true;
      return back ? timeUnknown(e) : { ...e, clockBase: base };
    });
    if (changed) write(next);
  }

  async function run(): Promise<void> {
    if (!onPhone) persist();
    checkClock();
    const waiting = read();
    // One edit per hole at a time, oldest first: each is decided by its own time.
    while (waiting.some((e) => list.some((x) => sameEntry(x, e)))) await sendOldest();
  }

  async function sendOldest(): Promise<void> {
    const batch = list.filter((e, i) => list.findIndex((x) => sameSlot(x, e)) === i);
    const keep = (timed: ScoreEntry[]) => write(list.map((e) => {
      const t = timed.find((x) => sameEntry(x, e));
      return t ? tidy({ ...e, sentTs: t.sentTs, sentStatsTs: e.statsTs && t.sentStatsTs }) : e;
    }));
    let res: Awaited<ReturnType<SendScores>>;
    try {
      res = await send(batch, keep);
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
      if (!e) return [];
      const f = tidyFailed({ entry: refusedEntry(e, r.part), reason: r.reason, part: r.part, current: r.current });
      // Entered again here meanwhile: the new edit is on its way and settles what it replaces.
      return r.reason === 'stale' ? list.filter((x) => sameSlot(x, e) && !sameEntry(x, e)).reduce((fs, x) => fs.flatMap((y) => stillRefused(y, x)), [f]) : [f];
    });
    failed = [...failed.filter((f) => !refused.some((r) => sameSlot(r.entry, f.entry))), ...refused.map((r) => joinRefused(failed.find((f) => sameSlot(f.entry, r.entry)), r))];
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

  function enqueue(made: ScoreEntry) {
    const entry = opts.clockBase ? { ...made, clockBase: made.clockBase ?? opts.clockBase() } : made;
    checkClock();
    // The clock was put back while an edit of this hole waits: that one only looks newer. Put it just before this one.
    if (opts.clockBase && Date.parse(entry.clientTs) <= Date.now()) {
      const before = new Date(Date.parse(entry.clientTs) - 1).toISOString();
      list = list.map((e) => (sameSlot(e, entry) && newer(e, entry) && editedAt(e) > Date.now() ? tidy({ ...timeUnknown(e), clientTs: before, statsTs: e.statsTs && before }) : e));
    }
    if (list.some((e) => sameSlot(e, entry) && newer(e, entry))) return; // a newer value is already queued
    // A new value for a refused slot replaces the refusal; what was not entered again stays listed.
    failed = failed.flatMap((f) => (sameSlot(f.entry, entry) ? stillRefused(f, entry) : [f]));
    write(place(list, entry));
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

  /** The golfer wants their own edit after all: send it again as a new one, later than the score that beat it (`afterTs`). */
  function useMine(playerId: string, hole: number, clientTs: string, afterTs?: string | null) {
    const f = failed.find((x) => x.entry.playerId === playerId && x.entry.hole === hole);
    if (!f) return;
    failed = failed.filter((x) => x !== f);
    const entry = tidy({ ...f.entry, clientTs, statsTs: undefined, afterTs: afterTs ?? undefined });
    // What was entered since then is newer still, and stays.
    for (const waiting of list.filter((e) => sameSlot(e, entry))) {
      Object.assign(entry, mergeStatEdits(entry, waiting));
      if (!waiting.statsOnly) entry.gross = waiting.gross;
    }
    enqueue(tidy(entry));
  }

  /** The golfer has seen the refused scores. */
  function dismissFailed() {
    failed = [];
    persist();
    notify();
  }

  // Tell the card what is known straight away, so an unread saved list is warned about before any new score.
  notify();

  return {
    enqueue,
    flush,
    clear,
    dismissFailed,
    useMine,
    pending: holes,
    entries: read,
    failed: () => failed.slice(),
    dropped: () => failed.length,
    notOnPhone: () => (onPhone ? 0 : holes()),
    /** True while the scores saved earlier could not be read (see QueueState.unread). */
    unread: () => listUnread || failedUnread,
  };
}

export type ScoreQueue = ReturnType<typeof createScoreQueue>;
