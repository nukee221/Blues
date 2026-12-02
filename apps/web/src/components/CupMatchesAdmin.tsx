'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { setCupMatches } from '@/actions/cupMatches';

/** Admin event page of a past team cup: paste its matches from the score sheet, one a line. */
export default function CupMatchesAdmin({ eventId, initial, teams }: { eventId: string; initial: string; teams: [string, string] }) {
  const router = useRouter();
  const [text, setText] = useState(initial);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const save = () => start(async () => {
    const r = await setCupMatches(eventId, text);
    if (!r.ok) return setMsg({ ok: false, text: r.error });
    setMsg({ ok: !r.data.warning, text: r.data.warning ?? `Saved ${r.data.saved} match${r.data.saved === 1 ? '' : 'es'}` });
    router.refresh();
  });
  return (
    <section aria-labelledby="cup-h" className="space-y-2 rounded border p-3">
      <h2 id="cup-h" className="text-lg font-bold">Cup matches</h2>
      <p className="text-sm text-gray-600">
        One match a line: tee time | Best ball, Alt shot or Singles | {teams[0]} players | {teams[1]} players | points
        ({teams[0]} first, ½ for a half). Example: <span className="font-mono">9:20 | Best ball | Shannon Hagarty &amp; Adam Kim | Stephen Bonuchi &amp; Tim Smith | 1-0</span>
      </p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={10} aria-label="Cup matches" className="w-full rounded border p-2 font-mono text-sm" />
      <button type="button" disabled={pending} onClick={save} className="min-h-[44px] rounded bg-green-700 px-4 font-semibold text-white disabled:opacity-50">Save matches</button>
      {msg && <p role="status" className={`text-sm font-semibold ${msg.ok ? 'text-green-800' : 'text-amber-800'}`}>{msg.text}</p>}
    </section>
  );
}
