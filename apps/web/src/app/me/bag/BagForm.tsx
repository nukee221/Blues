'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { saveBag } from '@/actions/rounds';
import { CLUBS, MAX_CLUBS, type Club } from '@/lib/bag';

const GROUPS: { name: string; test: (k: string) => boolean }[] = [
  { name: 'Woods', test: (k) => k === 'D' || k === 'MD' || (k.endsWith('W') && !['PW', 'GW', 'SW', 'LW'].includes(k)) },
  { name: 'Hybrids', test: (k) => k.endsWith('H') },
  { name: 'Irons', test: (k) => k.endsWith('i') },
  { name: 'Wedges, chipper and putter', test: (k) => ['PW', 'GW', 'SW', 'LW', 'Ch', 'Pu'].includes(k) },
];

export default function BagForm({ initial }: { initial: Club[] }) {
  const [bag, setBag] = useState<Set<string>>(new Set(initial));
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
      <p className={`font-semibold ${over ? 'text-red-300' : 'text-silver-300'}`} data-testid="bag-count">{bag.size} club{bag.size === 1 ? '' : 's'}{over ? ` · the rules allow ${MAX_CLUBS}` : ''}</p>
      <button type="button" disabled={pending || over || bag.size === 0} className="btn-gold min-h-[56px] w-full disabled:opacity-50" onClick={() => start(async () => {
        const r = await saveBag([...bag]);
        setMsg(r.ok ? { ok: true, text: 'Bag saved' } : { ok: false, text: r.error });
        if (r.ok) router.refresh();
      })}>Save my bag</button>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`font-semibold ${msg.ok ? 'text-gold-400' : 'text-red-300'}`}>{msg.text}</p>}
    </div>
  );
}
