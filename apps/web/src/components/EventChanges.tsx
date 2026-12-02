'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { changeRoundCourse, moveRound, moveTeeTimes, setEventCancelled, setEventNotice, setRoundCancelled } from '@/actions/eventChanges';

export type ChangeRound = {
  id: string;
  number: number;
  date: string | null;
  dateLabel: string;
  course: string;
  cancelled: boolean;
  note: string | null;
  groups: { id: string; time: string | null; players: string }[];
};
type Tee = { id: string; label: string };
type Open = { round: string; kind: 'date' | 'course' | 'times' | 'cancel' } | { round: null; kind: 'notice' | 'event' } | null;

const shift = (t: string | null, minutes: number) => {
  if (!t) return t;
  const [h, m] = t.split(':').map(Number);
  const x = (((h! * 60 + m! + minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
};

/** Admin event page: postpone or move rounds, change course or tee times, cancel, the notice banner — each told to the players. */
export default function EventChanges({ eventId, rounds, tees, cancelled, cancelReason, notice }: { eventId: string; rounds: ChangeRound[]; tees: Tee[]; cancelled: boolean; cancelReason: string | null; notice: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState<Open>(null);
  const [reason, setReason] = useState('');
  const [notify, setNotify] = useState(true);
  const [date, setDate] = useState('');
  const [tee, setTee] = useState('');
  const [times, setTimes] = useState<Record<string, string>>({});
  const [text, setText] = useState(notice ?? '');
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const show = (o: Open, r?: ChangeRound) => {
    setOpen(o); setReason(''); setNotify(true); setMsg(null);
    if (r) { setDate(r.date ?? ''); setTee(''); setTimes(Object.fromEntries(r.groups.map((g) => [g.id, g.time ?? '']))); }
  };
  const run = (f: () => Promise<{ ok: boolean; error?: string }>, done: string) => start(async () => {
    const r = await f();
    if (!r.ok) setMsg(r.error ?? 'Something went wrong');
    else { setMsg(done); setOpen(null); router.refresh(); }
  });
  const btn = 'min-h-[44px] rounded border px-3 text-sm font-semibold';
  const field = 'min-h-[44px] w-full rounded border px-3';
  const common = (
    <>
      <label className="block text-sm">Reason (optional, shown to players)
        <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="e.g. rain, course closed" className={field} aria-label="Reason" />
      </label>
      <label className="flex min-h-[40px] items-center gap-2 text-sm"><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} className="h-5 w-5" /> Tell the players (chat post and email)</label>
    </>
  );

  return (
    <section className="space-y-3 rounded border p-3" aria-labelledby="changes-h">
      <h2 id="changes-h" className="text-lg font-bold">Changes &amp; weather</h2>
      <p className="text-sm text-gray-600">Postpone or move a round, change its course or tee times, or cancel. Players see it on the event page and can be told by chat and email.</p>
      {cancelled && <p className="rounded bg-red-50 p-2 font-semibold text-red-800">This event is cancelled{cancelReason ? ` (${cancelReason})` : ''}.</p>}

      <ul className="divide-y">
        {rounds.map((r) => (
          <li key={r.id} className="space-y-2 py-3">
            <p className="font-semibold">Round {r.number}: {r.dateLabel} · {r.course}{r.cancelled && <span className="ml-2 rounded bg-red-700 px-1.5 text-xs text-white">Cancelled</span>}</p>
            {r.note && <p className="text-sm text-gray-600">{r.note}</p>}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btn} onClick={() => show({ round: r.id, kind: 'date' }, r)}>Move / postpone</button>
              <button type="button" className={btn} onClick={() => show({ round: r.id, kind: 'course' }, r)}>Change course</button>
              {r.groups.length > 0 && <button type="button" className={btn} onClick={() => show({ round: r.id, kind: 'times' }, r)}>Tee times</button>}
              <button type="button" className={`${btn} ${r.cancelled ? '' : 'text-red-700'}`} onClick={() => show({ round: r.id, kind: 'cancel' }, r)}>{r.cancelled ? 'Bring back' : 'Cancel round'}</button>
            </div>

            {open?.round === r.id && (
              <div className="space-y-2 rounded bg-gray-50 p-3" role="group" aria-label={`Round ${r.number} change`}>
                {open.kind === 'date' && (
                  <>
                    <label className="block text-sm">New date
                      <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={field} aria-label="New date" />
                    </label>
                    {common}
                    <div className="flex flex-wrap gap-2">
                      <button type="button" disabled={pending || !date} className={`${btn} bg-green-700 text-white`} onClick={() => run(() => moveRound(r.id, date, reason, notify), `Round ${r.number} moved`)}>Move to this date</button>
                      <button type="button" disabled={pending} className={btn} onClick={() => run(() => moveRound(r.id, null, reason, notify), `Round ${r.number} postponed`)}>Postpone: date to be announced</button>
                    </div>
                  </>
                )}
                {open.kind === 'course' && (
                  <>
                    <label className="block text-sm">New course and tees
                      <select value={tee} onChange={(e) => setTee(e.target.value)} className={field} aria-label="New course">
                        <option value="">Choose…</option>
                        {tees.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                      </select>
                    </label>
                    {common}
                    <button type="button" disabled={pending || !tee} className={`${btn} bg-green-700 text-white`} onClick={() => run(() => changeRoundCourse(r.id, tee, reason, notify), `Round ${r.number} course changed`)}>Change course</button>
                  </>
                )}
                {open.kind === 'times' && (
                  <>
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span>Move every group:</span>
                      {[-120, -60, -30, 30, 60, 120].map((m) => (
                        <button key={m} type="button" className={btn} onClick={() => setTimes((t) => Object.fromEntries(Object.entries(t).map(([g, v]) => [g, shift(v, m) ?? ''])))}>{m > 0 ? '+' : '−'}{Math.abs(m) >= 60 ? `${Math.abs(m) / 60} h` : `${Math.abs(m)} min`}</button>
                      ))}
                    </div>
                    <ul className="space-y-1">
                      {r.groups.map((g) => (
                        <li key={g.id} className="flex items-center gap-2 text-sm">
                          <input type="time" value={times[g.id] ?? ''} onChange={(e) => setTimes((t) => ({ ...t, [g.id]: e.target.value }))} className="min-h-[44px] rounded border px-2" aria-label={`Tee time for ${g.players}`} />
                          <span className="min-w-0 truncate text-gray-700">{g.players}{g.time && times[g.id] !== g.time ? ` (was ${g.time})` : ''}</span>
                        </li>
                      ))}
                    </ul>
                    {common}
                    <button type="button" disabled={pending} className={`${btn} bg-green-700 text-white`} onClick={() => run(() => moveTeeTimes(r.id, Object.fromEntries(Object.entries(times).filter(([, v]) => v)), reason, notify), 'Tee times saved')}>Save tee times</button>
                  </>
                )}
                {open.kind === 'cancel' && (
                  <>
                    <p className="text-sm">{r.cancelled ? 'Round back on: it counts again.' : 'The round stays on record (any scores too) but no longer counts toward the event.'}</p>
                    {common}
                    <button type="button" disabled={pending} className={`${btn} ${r.cancelled ? 'bg-green-700 text-white' : 'bg-red-700 text-white'}`} onClick={() => run(() => setRoundCancelled(r.id, !r.cancelled, reason, notify), r.cancelled ? `Round ${r.number} is back` : `Round ${r.number} cancelled`)}>{r.cancelled ? 'Bring the round back' : 'Cancel this round'}</button>
                  </>
                )}
                <button type="button" className="text-sm font-semibold text-gray-700" onClick={() => setOpen(null)}>Close</button>
              </div>
            )}
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap gap-2">
        <button type="button" className={btn} onClick={() => show({ round: null, kind: 'notice' })}>{notice ? 'Edit notice' : 'Post a notice'}</button>
        <button type="button" className={`${btn} ${cancelled ? '' : 'text-red-700'}`} onClick={() => show({ round: null, kind: 'event' })}>{cancelled ? 'Bring the event back' : 'Cancel the event'}</button>
      </div>
      {open?.kind === 'notice' && (
        <div className="space-y-2 rounded bg-gray-50 p-3" role="group" aria-label="Notice">
          <label className="block text-sm">Notice at the top of the event page
            <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={300} rows={3} placeholder="e.g. Course is wet: cart path only. Range opens at 7." className="w-full rounded border p-2" aria-label="Notice text" />
          </label>
          <label className="flex min-h-[40px] items-center gap-2 text-sm"><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} className="h-5 w-5" /> Also tell the players (chat post and email)</label>
          <div className="flex gap-2">
            <button type="button" disabled={pending || !text.trim()} className={`${btn} bg-green-700 text-white`} onClick={() => run(() => setEventNotice(eventId, text, notify), 'Notice posted')}>Post notice</button>
            {notice && <button type="button" disabled={pending} className={btn} onClick={() => run(() => setEventNotice(eventId, null), 'Notice removed')}>Remove</button>}
          </div>
        </div>
      )}
      {open?.kind === 'event' && (
        <div className="space-y-2 rounded bg-gray-50 p-3" role="group" aria-label="Cancel event">
          <p className="text-sm">{cancelled ? 'The event comes back as it was.' : 'Registration closes and the event will not count for points. You can bring it back.'}</p>
          {common}
          <button type="button" disabled={pending} className={`${btn} ${cancelled ? 'bg-green-700' : 'bg-red-700'} text-white`} onClick={() => run(() => setEventCancelled(eventId, !cancelled, reason, notify), cancelled ? 'Event is back' : 'Event cancelled')}>{cancelled ? 'Bring the event back' : 'Cancel the event'}</button>
        </div>
      )}
      {msg && <p role="status" className="text-sm font-semibold">{msg}</p>}
    </section>
  );
}
