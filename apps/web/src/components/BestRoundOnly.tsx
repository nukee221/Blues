'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { setBestRoundOnly } from '@/actions/bestRound';

/** Admin event page (2+ rounds): add the rounds up, or only each player's best round counts. */
export default function BestRoundOnly({ eventId, on: on0, rounds, alreadyFinal }: { eventId: string; on: boolean; rounds: number; alreadyFinal?: boolean }) {
  const router = useRouter();
  const [on, setOn] = useState(on0);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const pick = (v: boolean) => {
    if (v === on) return;
    setMsg(null);
    start(async () => {
      const r = await setBestRoundOnly(eventId, v);
      if (!r.ok) return setMsg(r.error);
      setOn(v);
      setMsg('Saved');
      router.refresh();
    });
  };
  const btn = (sel: boolean) => `min-h-[44px] rounded border px-2 font-bold ${sel ? 'border-green-800 bg-green-700 text-white' : 'border-gray-300 text-gray-800'}`;
  return (
    <section className="space-y-3 rounded border p-3" aria-labelledby="best-round-h">
      <h2 id="best-round-h" className="text-lg font-bold">Which rounds count</h2>
      <p className="text-sm text-gray-600">This event has {rounds} rounds. Add them all up, or only each player’s (or team’s) best round counts, as at the Season Kick-off. Used on the leaderboard and for season points.{alreadyFinal ? " Because this event is already final, saving also recalculates its season points from the cards (hand-set overrides are kept). Turning it back off does not restore originally imported places; it awards from the cards with all rounds added up." : ""}</p>
      <div className="grid grid-cols-2 gap-1" role="group" aria-label="Which rounds count">
        <button type="button" disabled={pending} aria-pressed={!on} onClick={() => pick(false)} className={btn(!on)}>All rounds add up</button>
        <button type="button" disabled={pending} aria-pressed={on} onClick={() => pick(true)} className={btn(on)}>Best round only</button>
      </div>
      {msg && <p role="status" className="text-sm font-semibold text-gray-800">{msg}</p>}
    </section>
  );
}
