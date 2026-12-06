/** Live pace of play: where a group is and how far behind its target it is. Pure (tested). */

export type PaceStatus = 'waiting' | 'on_pace' | 'behind' | 'slow' | 'done';

export type PaceInput = {
  /** Tee time as an instant (ms), or null when the group has none. */
  teeMs: number | null;
  /** Hole numbers in playing order (from the start hole round). */
  order: number[];
  /** Target minutes for 18 holes (scaled to the round's hole count). */
  paceMinutes: number;
  /** When each finished hole's last score came in (ms). */
  doneAt: Map<number, number>;
  now: number;
};

export type PaceResult = {
  status: PaceStatus;
  /** Holes finished. */
  thru: number;
  /** The hole being played now (null when finished, or not started). */
  onHole: number | null;
  /** Minutes behind the target (0 or more; ahead counts as 0). */
  behind: number;
  /** Minutes the round has taken so far (or in all, when done). */
  elapsed: number | null;
};

/**
 * Expected: hole k (1-based in playing order) finished at tee + k × (pace ÷ 18). Behind is the larger of how late the
 * last finished hole came in and how overdue the next hole is now; under 5 minutes is on pace, 15 or more is slow.
 */
export function pacePosition(p: PaceInput): PaceResult {
  const per = (p.paceMinutes * 60000) / 18;
  const thru = p.order.filter((h) => p.doneAt.has(h)).length;
  const last = thru ? Math.max(...p.order.filter((h) => p.doneAt.has(h)).map((h) => p.doneAt.get(h)!)) : null;
  const finished = thru >= p.order.length && p.order.length > 0;
  const onHole = finished ? null : (p.order.find((h) => !p.doneAt.has(h)) ?? null);
  if (p.teeMs === null) return { status: finished ? 'done' : thru ? 'on_pace' : 'waiting', thru, onHole: thru ? onHole : null, behind: 0, elapsed: null };
  if (!thru && p.now < p.teeMs) return { status: 'waiting', thru, onHole: null, behind: 0, elapsed: null };
  const lateLast = last !== null ? last - (p.teeMs + thru * per) : 0;
  const overdue = finished ? 0 : p.now - (p.teeMs + (thru + 1) * per);
  const behind = Math.max(0, Math.round(Math.max(lateLast, overdue) / 60000));
  const elapsed = Math.round(((finished ? last! : p.now) - p.teeMs) / 60000);
  const status: PaceStatus = finished ? 'done' : behind >= 15 ? 'slow' : behind >= 5 ? 'behind' : 'on_pace';
  return { status, thru, onHole: thru ? onHole : (onHole ?? null), behind, elapsed };
}

/** "4:15" from minutes. */
export function hm(minutes: number): string {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}
