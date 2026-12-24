'use client';
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { courseForecast, startRound } from '@/actions/rounds';
import CourseFinder, { type Which } from '@/components/CourseFinder';
import { recommendTee } from '@/lib/courseFinder';
import type { FinderCourseRow } from '@/lib/courseFinderServer';
import { useT } from '@/components/LangProvider';

const field = 'min-h-[48px] w-full rounded-lg border-2 border-white/25 bg-navy-900 px-3 text-lg text-white';

export default function StartRoundForm({ courses, people, today, handicap }: { courses: FinderCourseRow[]; people: { id: string; name: string }[]; today: string; handicap: number | null }) {
  const t = useT();
  const router = useRouter();
  const [courseId, setCourseId] = useState('');
  const course = courses.find((c) => c.id === courseId);
  const [teeId, setTeeId] = useState('');
  const recId = course ? recommendTee(course.tees, handicap)?.teeId : undefined;
  const tee = course?.tees.find((t) => t.id === teeId) ?? course?.tees.find((t) => t.id === recId) ?? course?.tees[0];
  const [date, setDate] = useState(today);
  const [which, setWhich] = useState<Which>('18');
  const [first, setFirst] = useState<1 | 10>(1);
  const full18 = which === '18' && (tee?.holes.length ?? 0) > 9;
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

  return (
    <div className="space-y-4">
      <CourseFinder courses={courses} handicap={handicap} courseId={courseId} teeId={tee?.id ?? ''} which={which}
        onChange={(v) => { setCourseId(v.courseId); setTeeId(v.teeId); setWhich(v.which); }} />
      {full18 && (
        <fieldset className="min-w-0 space-y-2">
          <legend className="eyebrow text-silver-300">{t("First hole")}</legend>
          <div className="grid grid-cols-2 gap-2">
            {([1, 10] as const).map((h) => (
              <button key={h} type="button" aria-pressed={first === h} onClick={() => setFirst(h)}
                className={`min-h-[48px] rounded-lg border-2 font-semibold ${first === h ? 'border-gold-400 bg-gold-400 text-navy-950' : 'border-white/30 text-white'}`}>{first === h ? '✓ ' : ''}{t('Hole {n}', { n: h })}</button>
            ))}
          </div>
          {first === 10 && <p className="text-sm text-silver-300">{t("You’ll play 10 to 18, then 1 to 9. Games count the holes in that order.")}</p>}
        </fieldset>
      )}
      <label className="block space-y-1">
        <span className="eyebrow text-silver-300">{t("Date")}</span>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={field} />
      </label>
      {forecast && (
        <p className="rounded-lg border border-white/15 bg-navy-900/60 p-3 text-sm text-silver-300" data-testid="round-forecast">
          <span className="eyebrow block text-[10px] text-gold-400">{t('Forecast')}{date === today ? t(", next few hours") : ', 8 am – 1 pm'}</span>
          <span className="block font-semibold text-white">{forecast.text}</span>
          <span className="block text-xs">National Weather Service{forecast.exact ? '' : ' · Huntsville (this course has no map location)'}</span>
        </p>
      )}
      <section className="space-y-2" aria-label={t("Players")}>
        <p className="eyebrow text-silver-300">{t("Playing with (up to 4)")}</p>
        <ul className="space-y-1">
          {[...ids.map((id) => ({ key: id, name: nameOf(id), drop: () => setIds(ids.filter((x) => x !== id)) })),
            ...guests.map((g, i) => ({ key: `g${i}`, name: `${g} (guest)`, drop: () => setGuests(guests.filter((_, k) => k !== i)) }))].map((x) => (
            <li key={x.key} className="flex min-h-[48px] items-center justify-between rounded-lg bg-navy-800 px-3">
              <span className="font-semibold">{x.name}</span>
              <button type="button" onClick={x.drop} aria-label={t('Remove {name}', { name: x.name })} className="min-h-[44px] px-2 text-silver-300">{t("Remove")}</button>
            </li>
          ))}
        </ul>
        {!full && (
          <>
            {people.length > 0 && <div className="flex gap-2">
              <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label={t("Tour player")} className={`${field} min-w-0 flex-1`}>
                <option value="">Tour player…</option>
                {people.filter((p) => !ids.includes(p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <button type="button" disabled={!pick} onClick={() => { setIds([...ids, pick]); setPick(''); }} className="min-h-[48px] rounded-lg border-2 border-white/25 px-4 font-semibold disabled:opacity-40">{t("Add")}</button>
            </div>}
            <div className="flex gap-2">
              <input value={guest} onChange={(e) => setGuest(e.target.value)} placeholder={people.length ? t("Guest’s name") : t("Friend’s name")} aria-label={t("Guest’s name")} maxLength={60} className={`${field} min-w-0 flex-1`} />
              <button type="button" disabled={!guest.trim()} onClick={() => { setGuests([...guests, guest.trim()]); setGuest(''); }} className="min-h-[48px] rounded-lg border-2 border-white/25 px-4 font-semibold disabled:opacity-40">{t("Add")}</button>
            </div>
          </>
        )}
      </section>
      <fieldset className="min-w-0 space-y-2">
        <legend className="eyebrow text-silver-300">{t("Practice round")}</legend>
        <p className="text-sm text-silver-300">{practice ? t("Counts for your stats only: not your handicap, trophies or the feed.") : t("Counts like any round.")}</p>
        <div className="grid grid-cols-2 gap-2">
          {([[false, 'Counts'], [true, 'Practice']] as const).map(([v, label]) => (
            <button key={label} type="button" aria-pressed={practice === v} onClick={() => setPractice(v)}
              className={`min-h-[48px] rounded-lg border-2 font-semibold ${practice === v ? 'border-gold-400 bg-gold-400 text-navy-950' : 'border-white/30 text-white'}`}>{label}</button>
          ))}
        </div>
      </fieldset>
      <fieldset className="min-w-0 space-y-2">
        <legend className="eyebrow text-silver-300">{t("Entering scores")}</legend>
        <p className="text-sm text-silver-300">{whole || past ? t("The whole card on one page: type every hole at once (good for a round already played).") : t("One hole at a time as you play.")}</p>
        <div className="grid grid-cols-2 gap-2">
          {([[false, t("Hole by hole")], [true, t("Whole card")]] as const).map(([v, label]) => (
            <button key={label} type="button" aria-pressed={(whole || past) === v} disabled={past && !v} onClick={() => setWhole(v)}
              className={`min-h-[48px] rounded-lg border-2 font-semibold disabled:opacity-40 ${(whole || past) === v ? 'border-gold-400 bg-gold-400 text-navy-950' : 'border-white/30 text-white'}`}>{label}</button>
          ))}
        </div>
      </fieldset>
      <button type="button" disabled={pending || !tee} className="btn-gold min-h-[56px] w-full disabled:opacity-50" onClick={() => start(async () => {
        const nine = (tee?.holes.length ?? 18) > 9 && which !== '18';
        const r = await startRound({ teeId: tee!.id, playDate: date, holes: nine ? 9 : 18, startHole: which === 'back' ? 10 : full18 ? first : 1, playerIds: ids, guests, practice });
        if (!r.ok) return setErr(r.error);
        router.push(whole || past ? `/rounds/${r.data.id}/card` : `/rounds/${r.data.id}`);
      })}>{whole || past ? t("Enter scores") : t("Tee off")}</button>
      {err && <p role="alert" className="font-semibold text-red-400">{err}</p>}
    </div>
  );
}
