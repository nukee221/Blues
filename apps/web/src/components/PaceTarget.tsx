'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { setPace } from '@/actions/pace';
import { useT } from '@/components/LangProvider';

/** Pace page, commissioner only: the target time for 18 holes. */
export default function PaceTarget({ eventId, minutes }: { eventId: string; minutes: number }) {
  const t = useT();
  const router = useRouter();
  const [h, setH] = useState(String(Math.floor(minutes / 60)));
  const [m, setM] = useState(String(minutes % 60).padStart(2, '0'));
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const field = 'h-11 w-14 rounded-lg border-2 border-white/25 bg-navy-900 px-2 text-center text-lg font-semibold text-white';
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl bg-navy-800 p-3">
      <span className="font-semibold">{t("Target for 18")}</span>
      <input inputMode="numeric" value={h} onChange={(e) => setH(e.target.value)} aria-label={t("Target hours")} className={field} />
      <span>h</span>
      <input inputMode="numeric" value={m} onChange={(e) => setM(e.target.value)} aria-label={t("Target minutes")} className={field} />
      <span>{t("min")}</span>
      <button type="button" disabled={pending} className="btn-gold ml-auto disabled:opacity-50" onClick={() => start(async () => {
        const total = Number(h) * 60 + Number(m);
        if (!Number.isFinite(total) || total < 120 || total > 420) return setMsg(t("Between 2:00 and 7:00"));
        const r = await setPace(eventId, total);
        setMsg(r.ok ? 'Saved' : r.error);
        if (r.ok) router.refresh();
      })}>{t("Save")}</button>
      {msg && <p role="status" className="w-full text-sm font-semibold text-gold-400">{msg}</p>}
    </div>
  );
}
