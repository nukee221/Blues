/** Hole timer for an everyday round (0089). Pure (tested); the pace itself is lib/pace.ts, as for tour events. */
import { pacePosition, type PaceResult } from '@/lib/pace';

export const PACE_CHOICES = [210, 225, 240, 255, 270] as const;
export const DEFAULT_PACE = 255;

export type ClockInput = {
  /** "Start the clock" time, or null: then the clock starts one hole's target before the first hole was finished. */
  startedAt: string | null;
  paceMinutes: number;
  /** Hole number → when its last score came in. */
  doneAt: Record<number, string>;
  /** Hole numbers in playing order. */
  order: number[];
  now: number;
};

export type ClockState = {
  running: boolean;
  /** Group tee-off time (ms), told or worked out. */
  teeMs: number | null;
  pace: PaceResult | null;
  /** The hole being played and when the group got to it (the last hole finished, or the tee-off). */
  hole: number | null;
  holeSinceMs: number | null;
  /** Target minutes a hole. */
  perHole: number;
};

export function clockState(c: ClockInput): ClockState {
  const perHole = c.paceMinutes / 18;
  const done = new Map(c.order.filter((h) => c.doneAt[h]).map((h) => [h, Date.parse(c.doneAt[h]!)]));
  const firstDone = c.order.find((h) => done.has(h));
  const teeMs = c.startedAt ? Date.parse(c.startedAt) : firstDone !== undefined ? done.get(firstDone)! - perHole * 60000 : null;
  if (teeMs === null) return { running: false, teeMs: null, pace: null, hole: null, holeSinceMs: null, perHole };
  const pace = pacePosition({ teeMs, order: c.order, paceMinutes: c.paceMinutes, doneAt: done, now: c.now });
  const hole = pace.status === 'done' ? null : (c.order.find((h) => !done.has(h)) ?? null);
  const finished = [...done.values()];
  const holeSinceMs = hole === null ? null : finished.length ? Math.max(...finished) : teeMs;
  return { running: true, teeMs, pace, hole, holeSinceMs, perHole };
}

/** "7:05" from milliseconds (minutes:seconds; hours:minutes:seconds past an hour). */
export function clockText(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}
