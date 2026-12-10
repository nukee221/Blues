'use client';
import { useState, useTransition } from 'react';
import { savePayHandles } from '@/actions/rounds';

const field = 'min-h-[48px] w-full rounded-lg border-2 border-white/20 bg-navy-950 px-3 text-base text-white placeholder:text-silver-400 focus:border-gold-400 focus:outline-none';

export default function PayForm({ venmo, cashapp }: { venmo: string; cashapp: string }) {
  const [v, setV] = useState(venmo);
  const [c, setC] = useState(cashapp);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form className="row-card space-y-4 p-4" onSubmit={(e) => {
      e.preventDefault();
      start(async () => {
        const r = await savePayHandles(v, c);
        if (!r.ok) return setMsg({ ok: false, text: r.error });
        setV(r.data.venmo ?? '');
        setC(r.data.cashapp ?? '');
        setMsg({ ok: true, text: 'Saved' });
      });
    }}>
      <label className="block space-y-1">
        <span className="font-semibold">Venmo username</span>
        <input value={v} onChange={(e) => { setV(e.target.value); setMsg(null); }} placeholder="@your-name" autoCapitalize="none" autoCorrect="off" spellCheck={false} className={field} />
      </label>
      <label className="block space-y-1">
        <span className="font-semibold">Cash App $cashtag</span>
        <input value={c} onChange={(e) => { setC(e.target.value); setMsg(null); }} placeholder="$YourName" autoCapitalize="none" autoCorrect="off" spellCheck={false} className={field} />
      </label>
      <p className="text-sm text-silver-300">Leave one empty if you don’t use it.</p>
      <button type="submit" disabled={pending} className="btn-gold min-h-[52px] w-full disabled:opacity-50">{pending ? 'Saving…' : 'Save'}</button>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'font-semibold text-gold-400' : 'font-semibold text-red-200'}>{msg.text}</p>}
    </form>
  );
}
