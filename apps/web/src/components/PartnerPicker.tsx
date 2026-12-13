'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { setMyPartner } from '@/actions/teams';
import { useT } from '@/components/LangProvider';

/** Event page: a registered player chooses who they want as their partner (team events with picks on). */
export default function PartnerPicker({ eventId, current, options }: { eventId: string; current: string | null; options: { id: string; name: string }[] }) {
  const t = useT();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [value, setValue] = useState(current ?? '');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  function save(next: string) {
    setValue(next);
    setMsg(null);
    start(async () => {
      const r = await setMyPartner(eventId, next || null);
      if (!r.ok) {
        setMsg({ ok: false, text: r.error });
        setValue(current ?? '');
        return;
      }
      setMsg({ ok: true, text: next ? t("Partner saved") : t("Pick cleared") });
      router.refresh();
    });
  }

  return (
    <section className="card-dark space-y-2 p-4">
      <label htmlFor="partner" className="eyebrow block text-silver-300">{t("Your partner")}</label>
      <p className="text-sm text-silver-300">{t("Team event: choose who you want to play with. The commissioners make the final teams.")}</p>
      <select
        id="partner"
        value={value}
        disabled={pending}
        onChange={(e) => save(e.target.value)}
        className="min-h-[52px] w-full rounded-lg border-2 border-white/20 bg-navy-800/80 px-3 text-lg text-white focus:border-gold-400 focus:outline-none"
      >
        <option value="">{t("No preference")}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>{o.name}</option>
        ))}
      </select>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`text-sm ${msg.ok ? 'text-gold-400' : 'text-brandred-500'}`}>{msg.text}</p>}
    </section>
  );
}
