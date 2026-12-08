'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { forceLockCard } from '@/actions/signing';
import { endEventAnyway } from '@/actions/points';
import { holesText, type MissingRow } from '@/lib/forceLock';

export type ForceCard = { groupId: string; label: string; kind: 'stroke' | 'match'; holeCount: number; missing: MissingRow[] };

const btn = 'min-h-[44px] rounded px-4 font-semibold disabled:opacity-50';
const field = 'block min-h-[44px] w-full rounded border px-2 text-base';

/**
 * Commissioner override: lock one card (mode "card") or every unsigned card and finalize (mode "event") without
 * signatures. A reason is required. For each player with missing holes the commissioner decides: mark WD or count as is.
 */
export default function ForceLock({ mode, eventId, cards }: { mode: 'card' | 'event'; eventId?: string; cards: ForceCard[] }) {
  const router = useRouter();
  const [reason, setReason] = useState('');
  const [pick, setPick] = useState<Record<string, 'wd' | 'asis'>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const key = (g: string, p: string) => `${g}:${p}`;
  const undecided = cards.some((c) => c.kind === 'stroke' && c.missing.some((m) => !pick[key(c.groupId, m.playerId)]));
  const withdraw = Object.fromEntries(cards.map((c) => [c.groupId, c.missing.filter((m) => pick[key(c.groupId, m.playerId)] === 'wd').map((m) => m.playerId)]));
  const go = () => {
    const n = cards.length;
    const ask = mode === 'card' ? 'Lock this card without signatures?' : `Lock ${n} unsigned card${n === 1 ? '' : 's'} and finalize the event? Points are awarded.`;
    if (!window.confirm(ask)) return;
    setError(null);
    start(async () => {
      const r = mode === 'card' ? await forceLockCard(cards[0]!.groupId, reason, withdraw[cards[0]!.groupId] ?? []) : await endEventAnyway(eventId!, reason, withdraw);
      if (!r.ok) { setError(r.error); router.refresh(); return; }
      router.refresh();
    });
  };
  const anyMissing = cards.some((c) => c.missing.length);
  return (
    <section className="space-y-3 rounded border-2 border-red-700 p-3" aria-label={mode === 'card' ? 'Lock without signatures' : 'End event anyway'}>
      <h2 className="text-lg font-semibold">{mode === 'card' ? 'Lock without signatures' : 'End event anyway'}</h2>
      <p className="text-sm text-gray-700">
        {mode === 'card'
          ? 'For a card the players can’t sign (they left, a phone died). The card shows “Locked by commissioner”.'
          : 'Locks every unsigned card without signatures, then finalizes and awards points. Each card shows “Locked by commissioner”.'}
      </p>
      {anyMissing && (
        <div className="space-y-2">
          <p className="font-semibold">Missing holes: you decide</p>
          <ul className="space-y-2">
            {cards.flatMap((c) => c.missing.map((m) => {
              const k = key(c.groupId, m.playerId);
              return (
                <li key={k} className="rounded bg-yellow-50 p-2" data-testid="missing-row">
                  <p><span className="font-semibold">{m.name}</span>{mode === 'event' ? ` · ${c.label}` : ''} · {holesText(m.holes, c.holeCount)} missing</p>
                  {c.kind === 'stroke' ? (
                    <div className="mt-1 grid grid-cols-2 gap-2" role="group" aria-label={`${m.name} missing holes`}>
                      {(['wd', 'asis'] as const).map((v) => (
                        <button key={v} type="button" aria-pressed={pick[k] === v} onClick={() => setPick({ ...pick, [k]: v })}
                          className={`${btn} border ${pick[k] === v ? 'border-green-800 bg-green-700 text-white' : 'border-gray-400 text-gray-900'}`}>
                          {v === 'wd' ? 'Mark WD' : 'Count as is'}
                        </button>
                      ))}
                    </div>
                  ) : <p className="text-sm text-gray-700">Match play: locked as is. Award a forfeit in the bracket if needed.</p>}
                </li>
              );
            }))}
          </ul>
          <p className="text-xs text-gray-600">Mark WD: shows WD on the leaderboard. Count as is: their scores stay on the leaderboard as played. Either way, a player missing holes gets no points. To give points, type the missing scores in on the card first.</p>
        </div>
      )}
      <label className="block text-sm">
        Reason (saved in the history)
        <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} className={field} placeholder="Players left before signing" />
      </label>
      <button type="button" disabled={pending || reason.trim().length < 3 || undecided} onClick={go} className={`${btn} w-full bg-red-700 text-white`}>
        {mode === 'card' ? 'Lock without signatures' : 'End event anyway'}
      </button>
      {error && <p role="alert" className="text-red-700">{error}</p>}
    </section>
  );
}
