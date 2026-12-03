'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { setSkins } from '@/actions/skins';
import type { SkinsMode } from '@/lib/skins';

type Props = {
  eventId: string;
  mode: SkinsMode;
  carry: boolean;
  buyInCents: number;
  players: { id: string; name: string; inSkins: boolean }[];
};

const MODES: { value: SkinsMode; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'gross', label: 'Gross' },
  { value: 'net', label: 'Net' },
  { value: 'both', label: 'Both' },
];

/** Admin event page: the skins game and who is in it. Players can also tick themselves in while sign-up is open. */
export default function SkinsAdmin({ eventId, mode: m0, carry: c0, buyInCents, players }: Props) {
  const router = useRouter();
  const [mode, setMode] = useState<SkinsMode>(m0);
  const [carry, setCarry] = useState(c0);
  const [buyIn, setBuyIn] = useState(buyInCents ? String(buyInCents / 100) : '');
  const [inSet, setInSet] = useState(() => new Set(players.filter((p) => p.inSkins).map((p) => p.id)));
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
    if (!Number.isFinite(dollarsIn) || dollarsIn < 0 || dollarsIn > 1000) return setMsg('Buy-in must be $0–$1000');
    start(async () => {
      const r = await setSkins(eventId, { mode, carry, buyInCents: Math.round(dollarsIn * 100), players: [...inSet] });
      setMsg(r.ok ? 'Saved' : r.error);
      if (r.ok) router.refresh();
    });
  };
  const btn = (on: boolean) => `h-11 rounded border font-bold ${on ? 'border-green-800 bg-green-700 text-white' : 'border-gray-300 text-gray-800'}`;
  return (
    <section className="space-y-3 rounded border p-3" aria-labelledby="skins-h">
      <h2 id="skins-h" className="text-lg font-bold">Skins</h2>
      <p className="text-sm text-gray-600">The one low score on a hole wins a skin. The pot is the buy-in times the players in, split equally per skin won. Each round is its own game. Money is paid outside the app.</p>
      <div className="grid grid-cols-4 gap-1" role="group" aria-label="Skins game">
        {MODES.map((x) => (
          <button key={x.value} type="button" aria-pressed={mode === x.value} onClick={() => setMode(x.value)} className={btn(mode === x.value)}>{x.label}</button>
        ))}
      </div>
      {mode === 'both' && <p className="text-sm text-gray-600">Both: two games, gross and net, each with its own pot (the buy-in is per game).</p>}
      {mode !== 'off' && (
        <>
          <div className="grid grid-cols-2 gap-1" role="group" aria-label="Tied holes">
            <button type="button" aria-pressed={carry} onClick={() => setCarry(true)} className={btn(carry)}>Ties carry over</button>
            <button type="button" aria-pressed={!carry} onClick={() => setCarry(false)} className={btn(!carry)}>Ties win nothing</button>
          </div>
          <label className="flex items-center gap-2">
            <span className="font-semibold">Buy-in $</span>
            <input inputMode="decimal" value={buyIn} onChange={(e) => setBuyIn(e.target.value)} placeholder="0"
              className="h-11 w-24 rounded border border-gray-300 px-2 text-lg" aria-label="Buy-in in dollars, per player, per round" />
            <span className="text-sm text-gray-600">per player, per round</span>
          </label>
          <p className="text-sm font-semibold text-gray-800">In the skins: {inSet.size} of {players.length}</p>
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
        <button type="button" disabled={pending} onClick={save} className="min-h-[44px] rounded bg-green-700 px-4 font-semibold text-white disabled:opacity-50">Save skins</button>
        {msg && <p role="status" className="text-sm font-semibold text-gray-800">{msg}</p>}
      </div>
    </section>
  );
}
