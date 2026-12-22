import { saveRoundScores } from '@/actions/rounds';
import { unwrap } from '@/lib/actionResult';
import type { SendScores, ScoreEntry } from '@/lib/scoreQueue';

/**
 * Sending everyday-round edits (HQ #38). The newest edit of a hole stands, so a phone whose clock is wrong would win
 * or lose unfairly: the server checks the phone's time first, and when it is off this corrects the edits' times by the
 * same amount (their order stays) and sends them again. Kept only while the page is open.
 */
let offset = 0;

const shift = (iso: string) => (offset ? new Date(Date.parse(iso) + offset).toISOString() : iso);
const corrected = (e: ScoreEntry): ScoreEntry => (offset ? { ...e, clientTs: shift(e.clientTs), ...(e.statsTs ? { statsTs: shift(e.statsTs) } : {}) } : e);

export async function sendEverydayScores(roundId: string, entries: ScoreEntry[]): ReturnType<SendScores> {
  const sent = Date.now();
  const first = unwrap(await saveRoundScores(roundId, entries.map(corrected), sent + offset));
  if (first.clock === undefined) return first;
  const off = first.clock - (sent + Date.now()) / 2;
  offset = Math.abs(off) > 1000 ? Math.round(off) : 0;
  // No time check on the second try: a very slow signal looks like a slow clock, and must not block saving for good.
  return unwrap(await saveRoundScores(roundId, entries.map(corrected)));
}

/** A time for an edit made now that must come after one the server already has. */
export function timeAfter(serverTime: string | null | undefined): string {
  const t = Date.parse(serverTime ?? '');
  return new Date(Math.max(Date.now(), Number.isNaN(t) ? 0 : t - offset + 1)).toISOString();
}
