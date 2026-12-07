'use client';
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { courseForecast, startRound } from '@/actions/rounds';

type Course = { id: string; name: string; tees: { id: string; name: string; par: number; holes: number }[] };
const field = 'min-h-[48px] w-full rounded-lg border-2 border-white/25 bg-navy-900 px-3 text-lg text-white';

export default function StartRoundForm({ courses, people, today }: { courses: Course[]; people: { id: string; name: string }[]; today: string }) {
  const router = useRouter();
  const [courseId, setCourseId] = useState(courses[0]?.id ?? '');
  const course = courses.find((c) => c.id === courseId);
  const [teeId, setTeeId] = useState(course?.tees[0]?.id ?? '');
  const tee = course?.tees.find((t) => t.id === teeId) ?? course?.tees[0];
  const [date, setDate] = useState(today);
  const [which, setWhich] = useState<'18' | 'front' | 'back'>('18');
  const [ids, setIds] = useState<string[]>([]);
  const [guests, setGuests] = useState<string[]>([]);
  const [pick, setPick] = useState('');
  const [guest, setGuest] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [practice, setPractice] = useState(false);
  const [whole, setWhole] = useState(false);
  const past = date < today;
  const [forecast, setForecast] = useState<{ text: string; exact: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    setForecast(null);
    if (courseId && date) courseForecast(courseId, date).then((f) => live && setForecast(f)).catch(() => {});
    return () => { live = false; };
  }, [courseId, date]);
  const [pending, start] = useTransition();
  const full = ids.length + guests.length >= 4;
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? 'Player';

  if (!courses.length) return <p className="text-silver-300">No courses yet.</p>;
  return (
    <div className="space-y-4">
      <label className="block space-y-1">
        <span className="eyebrow text-silver-300">Course</span>
        <select value={courseId} onChange={(e) => { setCourseId(e.target.value); setTeeId(courses.find((c) => c.id === e.target.value)?.tees[0]?.id ?? ''); }} className={field}>
          {courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      <label className="block space-y-1">
        <span className="eyebrow text-silver-300">Tees</span>
        <select value={tee?.id ?? ''} onChange={(e) => setTeeId(e.target.value)} className={field}>
          {course?.tees.map((t) => <option key={t.id} value={t.id}>{t.name} (par {t.par})</option>)}
        </select>
      </label>
      <label className="block space-y-1">
        <span className="eyebrow text-silver-300">Date</span>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={field} />
      </label>
      {forecast && (
        <p className="rounded-lg border border-white/15 bg-navy-900/60 p-3 text-sm text-silver-300" data-testid="round-forecast">
          <span className="eyebrow block text-[10px] text-gold-400">Forecast{date === today ? ', next few hours' : ', 8 am – 1 pm'}</span>
          <span className="block font-semibold text-white">{forecast.text}</span>
          <span className="block text-xs">National Weather Service{forecast.exact ? '' : ' · Huntsville (this course has no map location)'}</span>
        </p>
      )}
      {(tee?.holes ?? 18) > 9 && (
        <fieldset className="space-y-1">
          <legend className="eyebrow text-silver-300">Holes</legend>
          <div className="grid grid-cols-3 gap-2">
            {([['18', '18 holes'], ['front', 'Front 9'], ['back', 'Back 9']] as const).map(([v, l]) => (
              <button key={v} type="button" aria-pressed={which === v} onClick={() => setWhich(v)}
                className={`min-h-[48px] rounded-lg border-2 font-semibold ${which === v ? 'border-gold-400 bg-gold-400 text-navy-950' : 'border-white/25'}`}>{l}</button>
            ))}
          </div>
        </fieldset>
      )}
      <section className="space-y-2" aria-label="Players">
        <p className="eyebrow text-silver-300">Playing with (up to 4)</p>
        <ul className="space-y-1">
          {[...ids.map((id) => ({ key: id, name: nameOf(id), drop: () => setIds(ids.filter((x) => x !== id)) })),
            ...guests.map((g, i) => ({ key: `g${i}`, name: `${g} (guest)`, drop: () => setGuests(guests.filter((_, k) => k !== i)) }))].map((x) => (
            <li key={x.key} className="flex min-h-[48px] items-center justify-between rounded-lg bg-navy-800 px-3">
              <span className="font-semibold">{x.name}</span>
              <button type="button" onClick={x.drop} aria-label={`Remove ${x.name}`} className="min-h-[44px] px-2 text-silver-300">Remove</button>
            </li>
          ))}
        </ul>
        {!full && (
          <>
            {people.length > 0 && <div className="flex gap-2">
              <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Tour player" className={`${field} min-w-0 flex-1`}>
                <option value="">Tour player…</option>
                {people.filter((p) => !ids.includes(p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <button type="button" disabled={!pick} onClick={() => { setIds([...ids, pick]); setPick(''); }} className="min-h-[48px] rounded-lg border-2 border-white/25 px-4 font-semibold disabled:opacity-40">Add</button>
            </div>}
            <div className="flex gap-2">
              <input value={guest} onChange={(e) => setGuest(e.target.value)} placeholder={people.length ? 'Guest’s name' : 'Friend’s name'} aria-label="Guest’s name" maxLength={60} className={`${field} min-w-0 flex-1`} />
              <button type="button" disabled={!guest.trim()} onClick={() => { setGuests([...guests, guest.trim()]); setGuest(''); }} className="min-h-[48px] rounded-lg border-2 border-white/25 px-4 font-semibold disabled:opacity-40">Add</button>
            </div>
          </>
        )}
      </section>
      <fieldset className="min-w-0 space-y-2">
        <legend className="eyebrow text-silver-300">Practice round</legend>
        <p className="text-sm text-silver-300">{practice ? 'Counts for your stats only: not your handicap, trophies or the feed.' : 'Counts like any round.'}</p>
        <div className="grid grid-cols-2 gap-2">
          {([[false, 'Counts'], [true, 'Practice']] as const).map(([v, label]) => (
            <button key={label} type="button" aria-pressed={practice === v} onClick={() => setPractice(v)}
              className={`min-h-[48px] rounded-lg border-2 font-semibold ${practice === v ? 'border-gold-400 bg-gold-400 text-navy-950' : 'border-white/30 text-white'}`}>{label}</button>
          ))}
        </div>
      </fieldset>
      <fieldset className="min-w-0 space-y-2">
        <legend className="eyebrow text-silver-300">Entering scores</legend>
        <p className="text-sm text-silver-300">{whole || past ? 'The whole card on one page: type every hole at once (good for a round already played).' : 'One hole at a time as you play.'}</p>
        <div className="grid grid-cols-2 gap-2">
          {([[false, 'Hole by hole'], [true, 'Whole card']] as const).map(([v, label]) => (
            <button key={label} type="button" aria-pressed={(whole || past) === v} disabled={past && !v} onClick={() => setWhole(v)}
              className={`min-h-[48px] rounded-lg border-2 font-semibold disabled:opacity-40 ${(whole || past) === v ? 'border-gold-400 bg-gold-400 text-navy-950' : 'border-white/30 text-white'}`}>{label}</button>
          ))}
        </div>
      </fieldset>
      <button type="button" disabled={pending || !tee} className="btn-gold min-h-[56px] w-full disabled:opacity-50" onClick={() => start(async () => {
        const nine = (tee?.holes ?? 18) > 9 && which !== '18';
        const r = await startRound({ teeId: tee!.id, playDate: date, holes: nine ? 9 : 18, startHole: which === 'back' ? 10 : 1, playerIds: ids, guests, practice });
        if (!r.ok) return setErr(r.error);
        router.push(whole || past ? `/rounds/${r.data.id}/card` : `/rounds/${r.data.id}`);
      })}>{whole || past ? 'Enter scores' : 'Tee off'}</button>
      {err && <p role="alert" className="font-semibold text-red-400">{err}</p>}
    </div>
  );
}
