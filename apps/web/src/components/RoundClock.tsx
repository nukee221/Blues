'use client';
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { nudgeGroup, startClock } from '@/actions/rounds';
import { DEFAULT_PACE, PACE_CHOICES, clockState, clockText, type ClockState } from '@/lib/roundClock';
import { hm } from '@/lib/pace';
import type { RoundClockView } from '@/lib/casualRoundServer';
import { useT } from '@/components/LangProvider';

const TONE = { on_pace: 'border-emerald-400 bg-emerald-500/15', behind: 'border-amber-400 bg-amber-400/15', slow: 'border-brandred-500 bg-brandred-600/25' } as const;

/**
 * Hole timer + Nudge on the everyday card (0089): time on this hole against the group's target, the round against its
 * pace (green on pace, amber 5+ minutes behind, red 15+), and a Nudge that pops up on everyone's phone in the round.
 *
 * It shows in four places (HQ #48, phone layout): a nudge from someone else and "Tee off" at the top of the card, one
 * line on the hole bar, and the full timer lower down. They share one clock: useRoundClock in the card.
 */
export type SharedClock = {
  startedAt: string | null; paceMinutes: number; doneAt: Record<number, string>; order: number[];
  /** Started on this phone, before the server's copy says so (Stephen, Dec 2026: show it at once); null takes it back. */
  startHere: (v: { at: string; pace: number } | null) => void;
};

/** `done` adds holes finished on this phone that the server hasn't seen yet. */
export function useRoundClock(clock: RoundClockView | null, order: number[], done: number[]): SharedClock | null {
  // Holes this phone saw finished, with when; the server's times win once they arrive.
  const [local, setLocal] = useState<Record<number, string>>({});
  const [here, startHere] = useState<{ at: string; pace: number } | null>(null);
  useEffect(() => {
    if (!clock) return;
    const fresh = done.filter((h) => !clock.doneAt[h] && !local[h]);
    if (fresh.length) setLocal((l) => ({ ...l, ...Object.fromEntries(fresh.map((h) => [h, new Date().toISOString()])) }));
  }, [done, clock, local]);
  if (!clock) return null;
  return {
    startedAt: clock.startedAt ?? here?.at ?? null,
    paceMinutes: clock.startedAt ? clock.paceMinutes : (here?.pace ?? clock.paceMinutes),
    doneAt: { ...Object.fromEntries(done.map((h) => [h, local[h]]).filter(([, v]) => v)), ...clock.doneAt },
    order, startHere,
  };
}

const stateNow = (c: SharedClock, now: number) => clockState({ startedAt: c.startedAt, paceMinutes: c.paceMinutes, doneAt: c.doneAt, order: c.order, now });
type Playing = ClockState & { pace: NonNullable<ClockState['pace']>; hole: number; holeSinceMs: number };
/** The clock while a hole is being played, or null: not started, or every hole done. */
const playing = (st: ClockState): st is Playing => !!st.pace && st.pace.status !== 'done' && st.hole !== null;

/** Is a hole being played on the clock now? */
export const clockPlaying = (c: SharedClock) => playing(stateNow(c, Date.now()));

/** The time now, once a second. */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

/** A nudge from someone else that this phone hasn't seen: show it (and buzz) until OK. */
export function NudgeAlert({ roundId, clock }: { roundId: string; clock: RoundClockView }) {
  const t = useT();
  const seenKey = `hgt_nudge_${roundId}`;
  const [seen, setSeen] = useState<string | null>(null);
  useEffect(() => setSeen(window.localStorage.getItem(seenKey)), [seenKey]);
  const fresh = !!clock.nudgedAt && !clock.nudgedByMe && seen !== clock.nudgedAt && Date.now() - Date.parse(clock.nudgedAt) < 30 * 60000;
  useEffect(() => {
    if (fresh) navigator.vibrate?.([200, 100, 200]);
  }, [fresh]);
  if (!fresh) return null;
  return (
    <div role="alert" data-testid="nudge" className="flex items-center gap-3 rounded-xl border-2 border-amber-400 bg-amber-400/20 p-3">
      <span className="text-2xl" aria-hidden>⏱</span>
      <p className="flex-1 font-semibold text-white">{clock.nudgedBy} nudged the group: pick up the pace</p>
      <button type="button" className="min-h-[44px] rounded-lg border-2 border-white/40 px-3 font-semibold" onClick={() => {
        window.localStorage.setItem(seenKey, clock.nudgedAt!);
        setSeen(clock.nudgedAt);
      }}>{t("OK")}</button>
    </div>
  );
}

/** Before the clock starts: the target and "Tee off", at the top of the card. */
export function TeeOff({ roundId, clock }: { roundId: string; clock: SharedClock }) {
  const t = useT();
  const router = useRouter();
  const [pace, setPace] = useState(clock.paceMinutes || DEFAULT_PACE);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (stateNow(clock, Date.now()).running) return null;
  return (
    <section aria-label={t("Hole timer")} className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border-2 border-white/20 p-3">
        <label className="flex items-center gap-2 text-sm font-semibold text-silver-300">
          {t("Target")}
          <select value={pace} onChange={(e) => setPace(Number(e.target.value))} className="min-h-[44px] rounded-lg border-2 border-white/25 bg-navy-900 px-2 text-white">
            {PACE_CHOICES.map((p) => <option key={p} value={p}>{t('{time} for 18', { time: hm(p) })}</option>)}
          </select>
        </label>
        <button type="button" disabled={pending} className="btn-gold min-h-[44px] flex-1 px-3" onClick={() => {
          clock.startHere({ at: new Date().toISOString(), pace });
          setMsg(null);
          start(async () => {
            const r = await startClock(roundId, pace).catch(() => null);
            if (!r?.ok) { clock.startHere(null); return setMsg(r && !r.ok ? r.error : t("Not started: check your connection")); }
            router.refresh();
          });
        }}>{t("Tee off: start the clock")}</button>
      </div>
      {msg && <p role="status" className="text-sm font-semibold text-gold-400">{msg}</p>}
    </section>
  );
}

/** On the hole bar: the time on the hole and the pace, in words. A tap goes to the full timer. */
export function PaceLine({ clock, shown }: { clock: SharedClock; shown: number }) {
  const t = useT();
  const now = useNow();
  const st = stateNow(clock, now);
  if (!playing(st)) return null;
  return (
    <button type="button" data-testid="pace-line" className="min-h-[44px] text-right text-sm font-semibold leading-tight text-white" onClick={() => {
      const timer = document.getElementById('hole-timer');
      timer?.scrollIntoView({ block: 'center' });
      timer?.focus({ preventScroll: true });
    }}>
      <span className="block tabular-nums" suppressHydrationWarning><span aria-hidden>⏱</span> {st.hole !== shown ? `${t('Hole {n}', { n: st.hole })}: ` : ''}{clockText(now - st.holeSinceMs)}</span>
      <span className="block underline decoration-white/40 underline-offset-2">{st.pace.status === 'on_pace' ? t('on pace') : t('{n} min behind', { n: st.pace.behind })}</span>
    </button>
  );
}

/** The full timer with Nudge. */
export default function RoundClock({ roundId, clock }: { roundId: string; clock: SharedClock }) {
  const t = useT();
  const router = useRouter();
  const now = useNow();
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const st = stateNow(clock, now);
  if (!playing(st)) return null;
  return (
    <section id="hole-timer" tabIndex={-1} aria-label={t("Hole timer")} className="space-y-2 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-gold-400">
      <div className={`rounded-xl border-2 p-3 ${TONE[st.pace.status as keyof typeof TONE] ?? TONE.on_pace}`} data-testid="hole-timer" data-status={st.pace.status}>
        <div className="flex items-baseline justify-between gap-2">
          <p className="font-semibold text-white">Hole {st.hole}: <span className="display text-3xl tabular-nums" data-testid="hole-time" suppressHydrationWarning>{clockText(now - st.holeSinceMs)}</span></p>
          <p className="text-sm text-silver-300">target {Math.round(st.perHole)} min a hole</p>
        </div>
        <p className="text-sm font-semibold text-white" data-testid="round-pace">
          {t('Round')} {st.pace.elapsed !== null ? hm(Math.max(0, st.pace.elapsed)) : '0:00'} · {st.pace.status === 'on_pace' ? t('on pace') : t('{n} min behind', { n: st.pace.behind })} ({t('{time} for 18', { time: hm(clock.paceMinutes) })})
        </p>
        <button type="button" disabled={pending} className="mt-2 min-h-[44px] w-full rounded-lg border-2 border-white/40 font-semibold text-white" onClick={() => {
          setMsg(t("Sending…"));
          start(async () => {
            const r = await nudgeGroup(roundId).catch(() => null);
            if (!r?.ok) return setMsg(r && !r.ok ? t(r.error) : t("Nudge not sent: check your connection"));
            // Saved is all this phone can know: the others look for it every 30 seconds while the round is open.
            setMsg(t("Nudge saved. Phones with the round open show it within about 30 seconds."));
            router.refresh();
          });
        }}>Nudge the group ⏱</button>
      </div>
      {msg && <p role="status" className="text-sm font-semibold text-gold-400">{msg}</p>}
    </section>
  );
}
