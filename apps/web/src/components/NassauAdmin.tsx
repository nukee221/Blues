'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { setNassau } from '@/actions/nassau';
import type { NassauType } from '@/lib/nassau';
import type { SkinsMode } from '@/lib/skins';

type Props = {
  eventId: string;
  mode: SkinsMode;
  type: NassauType;
  cents: number;
  players: { id: string; name: string; inNassau: boolean }[];
};

const MODES: { value: SkinsMode; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'gross', label: 'Gross' },
  { value: 'net', label: 'Net' },
  { value: 'both', label: 'Both' },
];

/** Admin event page: the Nassau and who is in it. Players can also tick themselves in while sign-up is open. */
export default function NassauAdmin({ eventId, mode: m0, type: t0, cents, players }: Props) {
  const router = useRouter();
  const [mode, setMode] = useState<SkinsMode>(m0);
  const [type, setType] = useState<NassauType>(t0);
  const [buyIn, setBuyIn] = useState(cents ? String(cents / 100) : '');
  const [inSet, setInSet] = useState(() => new Set(players.filter((p) => p.inNassau).map((p) => p.id)));
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const sorted = [...players].sort((a, b) => a.name.localeCompare(b.name));
  const toggle = (id: string) => setInSet((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });
  const save = () => {
    setMsg(null);
    const dollarsIn = buyIn.trim() === '' ? 0 : Number(buyIn);
    if (!Number.isFinite(dollarsIn) || dollarsIn < 0 || dollarsIn > 1000) return setMsg('Amount must be $0–$1000');
    start(async () => {
      const r = await setNassau(eventId, { mode, type, cents: Math.round(dollarsIn * 100), players: [...inSet] });
      setMsg(r.ok ? 'Saved' : r.error);
      if (r.ok) router.refresh();
    });
  };
  const btn = (on: boolean) => `h-11 rounded border font-bold ${on ? 'border-green-800 bg-green-700 text-white' : 'border-gray-300 text-gray-800'}`;
  return (
    <section className="space-y-3 rounded border p-3" aria-labelledby="nassau-h">
      <h2 id="nassau-h" className="text-lg font-bold">Nassau</h2>
      <p className="text-sm text-gray-600">Three bets each round: front 9, back 9 and overall. Money is paid outside the app.</p>
      <div className="grid grid-cols-4 gap-1" role="group" aria-label="Nassau game">
        {MODES.map((x) => (
          <button key={x.value} type="button" aria-pressed={mode === x.value} onClick={() => setMode(x.value)} className={btn(mode === x.value)}>{x.label}</button>
        ))}
      </div>
      {mode === 'both' && <p className="text-sm text-gray-600">Both: two games, gross and net (the amount is per game).</p>}
      {mode !== 'off' && (
        <>
          <div className="grid grid-cols-2 gap-1" role="group" aria-label="Nassau type">
            <button type="button" aria-pressed={type === 'match'} onClick={() => setType('match')} className={btn(type === 'match')}>Head-to-head</button>
            <button type="button" aria-pressed={type === 'pool'} onClick={() => setType('pool')} className={btn(type === 'pool')}>Field pool</button>
          </div>
          <p className="text-sm text-gray-600">
            {type === 'match'
              ? 'Each player plays match play against every other player in their tee group who is in. Net: the higher handicap gets the difference. A new bet (press) starts automatically when someone goes 2 down.'
              : 'Everyone in pays the buy-in. Low front 9, low back 9 and low 18 each win a third of the pot; ties split it. Net uses full handicaps.'}
          </p>
          <label className="flex items-center gap-2">
            <span className="font-semibold">{type === 'match' ? 'Each bet $' : 'Buy-in $'}</span>
            <input inputMode="decimal" value={buyIn} onChange={(e) => setBuyIn(e.target.value)} placeholder="0"
              className="h-11 w-24 rounded border border-gray-300 px-2 text-lg" aria-label={type === 'match' ? 'Amount of each bet in dollars' : 'Buy-in in dollars, per player, per round'} />
            <span className="text-sm text-gray-600">{type === 'match' ? 'front, back, overall and each press' : 'per player, per round'}</span>
          </label>
          <p className="text-sm font-semibold text-gray-800">In the Nassau: {inSet.size} of {players.length}</p>
          {players.length === 0 ? (
            <p className="text-sm text-gray-600">Nobody is registered yet.</p>
          ) : (
            <ul className="divide-y">
              {sorted.map((p) => (
                <li key={p.id}>
                  <label className="flex min-h-[44px] items-center gap-3">
                    <input type="checkbox" checked={inSet.has(p.id)} onChange={() => toggle(p.id)} className="h-5 w-5" />
                    <span className="truncate font-semibold">{p.name}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <div className="flex items-center gap-3">
        <button type="button" disabled={pending} onClick={save} className="min-h-[44px] rounded bg-green-700 px-4 font-semibold text-white disabled:opacity-50">Save Nassau</button>
        {msg && <p role="status" className="text-sm font-semibold text-gray-800">{msg}</p>}
      </div>
    </section>
  );
}
