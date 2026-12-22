import { saveRoundScores } from '@/actions/rounds';
import { unwrap } from '@/lib/actionResult';
import { UNKNOWN_TIME, type SendScores, type ScoreEntry } from '@/lib/scoreQueue';

/**
 * Sending everyday-round edits. The newest edit of a hole stands (HQ #38), so each edit needs the time it was made on
 * the server's clock, and that time must never move later (HQ #48): not on a retry, not after a reload, not on a slow
 * or uneven signal. So the server is asked its time first, each edit's time is worked out once, and it is kept on the
 * phone before the first try that can save it. Every later try sends the same time.
 */
let clock: { offset: number; base: number } | null = null;

/** Moves only when the phone's clock is changed (or the phone slept): then the server is asked again. */
export const phoneClockBase = () => Date.now() - performance.now();

async function checkClock(roundId: string) {
  if (clock && Math.abs(phoneClockBase() - clock.base) < 2000) return;
  const { clock: server } = unwrap(await saveRoundScores(roundId, [], Date.now()));
  if (server === undefined) return;
  // The answer was written at some moment before now, so this can make an edit look older than it was (by the time the
  // answer took), never newer. Half the round trip would be closer on average, and too late on an uneven signal.
  clock = { offset: server - Date.now(), base: phoneClockBase() };
}

/** When the clock was put back after the edit, its real time is unknown: it goes in only where nothing is saved yet. */
function serverTime(phoneTime: string, after: string | undefined, clockBase = 0): string {
  const t = Date.parse(phoneTime);
  const at = t > Date.now() + 1000 || phoneClockBase() < clockBase - 1000 ? Date.parse(UNKNOWN_TIME) : t + (clock?.offset ?? 0);
  return new Date(Math.max(at, after ? Date.parse(after) + 1 : 0)).toISOString();
}

const timed = (e: ScoreEntry): ScoreEntry => {
  const sentTs = e.sentTs ?? serverTime(e.clientTs, e.afterTs, e.clockBase);
  return { ...e, sentTs, ...(e.statsTs ? { sentStatsTs: e.sentStatsTs ?? serverTime(e.statsTs, sentTs, e.clockBase) } : {}) };
};
const toSend = ({ sentTs, sentStatsTs, afterTs: _, clockBase: __, ...e }: ScoreEntry): ScoreEntry => ({ ...e, clientTs: sentTs!, ...(e.statsTs ? { statsTs: sentStatsTs } : {}) });

export async function sendEverydayScores(roundId: string, entries: ScoreEntry[], keep: Parameters<SendScores>[1]): ReturnType<SendScores> {
  if (entries.some((e) => !e.sentTs)) await checkClock(roundId);
  const ready = entries.map(timed);
  keep(ready);
  return unwrap(await saveRoundScores(roundId, ready.map(toSend)));
}
