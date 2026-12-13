'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { saveBag } from '@/actions/rounds';
import { CLUBS, MAX_CLUBS, NO_YARDS, SWINGS, WEDGES, swingGuess, swingKey, type Club } from '@/lib/bag';

const GROUPS: { name: string; test: (k: string) => boolean }[] = [
  { name: 'Woods', test: (k) => k === 'D' || k === 'MD' || (k.endsWith('W') && !['PW', 'GW', 'SW', 'LW'].includes(k)) },
  { name: 'Hybrids', test: (k) => k.endsWith('H') },
  { name: 'Irons', test: (k) => k.endsWith('i') },
  { name: 'Wedges, chipper and putter', test: (k) => ['PW', 'GW', 'SW', 'LW', 'Ch', 'Pu'].includes(k) },
];

export default function BagForm({ initial, initialYards = {}, guess = {}, yardsOn = false }: { initial: Club[]; initialYards?: Record<string, number>; guess?: Record<string, number>; yardsOn?: boolean }) {
  const [bag, setBag] = useState<Set<string>>(new Set(initial));
  const [yards, setYards] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(initialYards).map(([k, v]) => [k, String(v)])));
  const yardClubs = CLUBS.filter((c) => bag.has(c.key) && !NO_YARDS.includes(c.key));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const toggle = (k: string) => {
    const next = new Set(bag);
    if (next.has(k)) next.delete(k);
    else next.add(k);
    setBag(next);
    setMsg(null);
  };
  const over = bag.size > MAX_CLUBS;
  return (
    <div className="space-y-4">
      {GROUPS.map((g) => (
        <fieldset key={g.name} className="space-y-2">
          <legend className="eyebrow text-silver-300">{g.name}</legend>
          <div className="flex flex-wrap gap-2">
            {CLUBS.filter((c) => g.test(c.key)).map((c) => (
              <button key={c.key} type="button" aria-pressed={bag.has(c.key)} onClick={() => toggle(c.key)}
                className={`min-h-[48px] rounded-lg px-3 font-bold ${bag.has(c.key) ? 'bg-gold-400 text-navy-950' : 'border-2 border-white/25 text-white'}`}>
                {c.label}
              </button>
            ))}
          </div>
        </fieldset>
      ))}
      {yardsOn && yardClubs.length > 0 && (
        <fieldset className="space-y-2" aria-describedby="yards-help">
          <legend className="eyebrow text-silver-300">How far I hit them</legend>
          <p id="yards-help" className="text-sm text-silver-300">Your usual carry in yards. Wedges also have a 10:30 and a 9:00 swing. Leave a box empty and the app uses the guess shown in it (from your handicap).</p>
          <ul className="grid grid-cols-2 gap-2">
            {yardClubs.map((c) => {
              const box = (key: string, label: string, hint: number | undefined) => (
                <input id={`yd-${key}`} aria-label={label} type="number" inputMode="numeric" min={10} max={400} value={yards[key] ?? ''} placeholder={hint !== undefined ? String(hint) : ''}
                  onChange={(e) => { setYards({ ...yards, [key]: e.target.value }); setMsg(null); }}
                  className="min-h-[44px] w-20 rounded-lg border-2 border-white/20 bg-navy-800/80 px-2 text-center text-lg text-white placeholder:text-silver-400 focus:border-gold-400 focus:outline-none" />
              );
              if (!WEDGES.includes(c.key as Club)) {
                return (
                  <li key={c.key} className="flex min-h-[48px] items-center justify-between gap-2 rounded-lg border border-white/15 px-3">
                    <label htmlFor={`yd-${c.key}`} className="font-semibold">{c.label}</label>
                    {box(c.key, c.label, guess[c.key])}
                  </li>
                );
              }
              // Wedges: a full swing, a 10:30 and a 9:00 (Stephen, Dec 2026); swing hints follow the full yards.
              const full = Number(yards[c.key]) || guess[c.key];
              return (
                <li key={c.key} className="col-span-2 space-y-1 rounded-lg border border-white/15 px-3 py-2" data-testid={`wedge-${c.key}`}>
                  <p className="font-semibold">{c.label}</p>
                  <div className="grid grid-cols-3 gap-2 text-center text-xs text-silver-300">
                    <span className="flex flex-col items-center gap-1">Full {box(c.key, `${c.label} full swing`, guess[c.key])}</span>
                    {SWINGS.map((w) => (
                      <span key={w.key} className="flex flex-col items-center gap-1">{w.label} {box(swingKey(c.key as Club, w.key), `${c.label} ${w.label} swing`, full ? swingGuess(full, w.key) : undefined)}</span>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        </fieldset>
      )}
      <p className={`font-semibold ${over ? 'text-red-300' : 'text-silver-300'}`} data-testid="bag-count">{bag.size} club{bag.size === 1 ? '' : 's'}{over ? ` · the rules allow ${MAX_CLUBS}` : ''}</p>
      <button type="button" disabled={pending || over || bag.size === 0} className="btn-gold min-h-[56px] w-full disabled:opacity-50" onClick={() => start(async () => {
        const keys = yardClubs.flatMap((c) => [c.key, ...(WEDGES.includes(c.key as Club) ? SWINGS.map((w) => swingKey(c.key as Club, w.key)) : [])]);
        const y = Object.fromEntries(keys.map((k) => [k, yards[k]?.trim() ? Math.round(Number(yards[k])) : null]));
        const r = await saveBag([...bag], yardsOn ? y : undefined);
        setMsg(r.ok ? { ok: true, text: 'Bag saved' } : { ok: false, text: r.error });
        if (r.ok) router.refresh();
      })}>Save my bag</button>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`font-semibold ${msg.ok ? 'text-gold-400' : 'text-red-300'}`}>{msg.text}</p>}
    </div>
  );
}
