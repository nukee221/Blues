'use client';
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { nudgeGroup, startClock } from '@/actions/rounds';
import { DEFAULT_PACE, PACE_CHOICES, clockState, clockText } from '@/lib/roundClock';
import { hm } from '@/lib/pace';
import type { RoundClockView } from '@/lib/casualRoundServer';
import { useT } from '@/components/LangProvider';

const TONE = { on_pace: 'border-emerald-400 bg-emerald-500/15', behind: 'border-amber-400 bg-amber-400/15', slow: 'border-brandred-500 bg-brandred-600/25' } as const;

/**
 * Hole timer + Nudge on the everyday card (0089): time on this hole against the group's target, the round against its
 * pace (green on pace, amber 5+ minutes behind, red 15+), and a Nudge that pops up on everyone's phone in the round.
 * `done` adds holes finished on this phone that the server hasn't seen yet.
 */
export default function RoundClock({ roundId, clock, order, done }: { roundId: string; clock: RoundClockView; order: number[]; done: number[] }) {
  const t = useT();
  const router = useRouter();
  const [now, setNow] = useState(() => Date.now());
  const [pace, setPace] = useState(clock.paceMinutes || DEFAULT_PACE);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // Holes this phone saw finished, with when; the server's times win once they arrive.
  const [local, setLocal] = useState<Record<number, string>>({});
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  useEffect(() => {
    const fresh = done.filter((h) => !clock.doneAt[h] && !local[h]);
    if (fresh.length) setLocal((l) => ({ ...l, ...Object.fromEntries(fresh.map((h) => [h, new Date().toISOString()])) }));
  }, [done, clock.doneAt, local]);
  // A nudge from someone else that this phone hasn't seen: show it (and buzz).
  const seenKey = `hgt_nudge_${roundId}`;
  const [seen, setSeen] = useState<string | null>(null);
  useEffect(() => setSeen(window.localStorage.getItem(seenKey)), [seenKey]);
  const fresh = !!clock.nudgedAt && !clock.nudgedByMe && seen !== clock.nudgedAt && Date.now() - Date.parse(clock.nudgedAt) < 30 * 60000;
  useEffect(() => {
    if (fresh) navigator.vibrate?.([200, 100, 200]);
  }, [fresh]);

  // Started on this phone, before the server's copy says so (Stephen, Dec 2026: show it at once).
  const [startedHere, setStartedHere] = useState<{ at: string; pace: number } | null>(null);
  const startedAt = clock.startedAt ?? startedHere?.at ?? null;
  const paceMinutes = clock.startedAt ? clock.paceMinutes : (startedHere?.pace ?? clock.paceMinutes);
  const doneAt = { ...Object.fromEntries(done.map((h) => [h, local[h]]).filter(([, v]) => v)), ...clock.doneAt };
  const st = clockState({ startedAt, paceMinutes, doneAt, order, now });

  return (
    <section aria-label={t("Hole timer")} className="space-y-2">
      {fresh && (
        <div role="alert" data-testid="nudge" className="flex items-center gap-3 rounded-xl border-2 border-amber-400 bg-amber-400/20 p-3">
          <span className="text-2xl" aria-hidden>⏱</span>
          <p className="flex-1 font-semibold text-white">{clock.nudgedBy} nudged the group: pick up the pace</p>
          <button type="button" className="min-h-[44px] rounded-lg border-2 border-white/40 px-3 font-semibold" onClick={() => {
            window.localStorage.setItem(seenKey, clock.nudgedAt!);
            setSeen(clock.nudgedAt);
          }}>{t("OK")}</button>
        </div>
      )}
      {!st.running ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border-2 border-white/20 p-3">
          <label className="flex items-center gap-2 text-sm font-semibold text-silver-300">
            {t("Target")}
            <select value={pace} onChange={(e) => setPace(Number(e.target.value))} className="min-h-[44px] rounded-lg border-2 border-white/25 bg-navy-900 px-2 text-white">
              {PACE_CHOICES.map((p) => <option key={p} value={p}>{t('{time} for 18', { time: hm(p) })}</option>)}
            </select>
          </label>
          <button type="button" disabled={pending} className="btn-gold min-h-[44px] flex-1 px-3" onClick={() => {
            setStartedHere({ at: new Date().toISOString(), pace });
            setMsg(null);
            start(async () => {
              const r = await startClock(roundId, pace).catch(() => null);
              if (!r?.ok) { setStartedHere(null); return setMsg(r && !r.ok ? r.error : t("Not started: check your connection")); }
              router.refresh();
            });
          }}>{t("Tee off: start the clock")}</button>
        </div>
      ) : st.pace && st.pace.status !== 'done' && st.hole !== null ? (
        <div className={`rounded-xl border-2 p-3 ${TONE[st.pace.status as keyof typeof TONE] ?? TONE.on_pace}`} data-testid="hole-timer" data-status={st.pace.status}>
          <div className="flex items-baseline justify-between gap-2">
            <p className="font-semibold text-white">Hole {st.hole}: <span className="display text-3xl tabular-nums" data-testid="hole-time">{clockText(now - st.holeSinceMs!)}</span></p>
            <p className="text-sm text-silver-300">target {Math.round(st.perHole)} min a hole</p>
          </div>
          <p className="text-sm font-semibold text-white" data-testid="round-pace">
            {t('Round')} {st.pace.elapsed !== null ? hm(Math.max(0, st.pace.elapsed)) : '0:00'} · {st.pace.status === 'on_pace' ? t('on pace') : t('{n} min behind', { n: st.pace.behind })} ({t('{time} for 18', { time: hm(paceMinutes) })})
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
      ) : null}
      {msg && <p role="status" className="text-sm font-semibold text-gold-400">{msg}</p>}
    </section>
  );
}
