'use client';
import { useEffect, useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { addCourseFromLookup, courseExtras, searchAllCourses, setFavorite, type CourseExtras, type FoundCourse } from '@/actions/courseFinder';
import { nines, recommendTee, sortCourses, type Nine } from '@/lib/courseFinder';
import type { FinderCourseRow } from '@/lib/courseFinderServer';
import type { LatLon } from '@/lib/geo';
import { formatShortDate } from '@/lib/time';
import { useT } from '@/components/LangProvider';

const field = 'min-h-[48px] w-full rounded-lg border-2 border-white/25 bg-navy-900 px-3 text-lg text-white placeholder:text-silver-400';
const chip = (on: boolean) => `rounded-lg border-2 px-3 text-left font-semibold ${on ? 'border-gold-400 bg-gold-400 text-navy-950' : 'border-white/25 text-white'}`;
const yd = (n: number | null) => (n === null ? '' : ` · ${n.toLocaleString('en-US')} yds`);
const where = (c: { city: string | null; state: string | null }) => [c.city, c.state].filter(Boolean).join(', ');
const LOC = 'hgt_finder_loc';

export type Which = '18' | 'front' | 'back';

/**
 * Start a round's course finder (Batch 7 step 8): my starred courses first, then nearest (once I share my location),
 * filter by name, or search every US course and add it. The chosen course shows its tees (one recommended for my
 * handicap), 18 / front / back with par and yards, and my history there.
 */
export default function CourseFinder({ courses, handicap, courseId, teeId, which, onChange }: {
  courses: FinderCourseRow[];
  handicap: number | null;
  courseId: string;
  teeId: string;
  which: Which;
  onChange: (v: { courseId: string; teeId: string; which: Which }) => void;
}) {
  const tr = useT();
  const router = useRouter();
  const [me, setMe] = useState<LatLon | null>(null);
  const [locMsg, setLocMsg] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [more, setMore] = useState(false);
  const [found, setFound] = useState<FoundCourse[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [favs, setFavs] = useState<Record<string, boolean>>({});
  const [pending, start] = useTransition();

  const locate = (quiet = false) => {
    if (!navigator.geolocation) return setLocMsg(tr("This phone can’t share its location."));
    if (!quiet) setLocMsg(tr("Finding you…"));
    navigator.geolocation.getCurrentPosition(
      (p) => { setMe({ lat: p.coords.latitude, lon: p.coords.longitude }); setLocMsg(null); try { localStorage.setItem(LOC, 'on'); } catch { /* private mode */ } },
      (e) => setLocMsg(quiet ? null : e.code === 1 ? tr("Location is blocked for this site. Allow it in your phone’s settings.") : tr("Couldn’t find you. Try again.")),
      { enableHighAccuracy: false, maximumAge: 10 * 60_000, timeout: 15_000 },
    );
  };
  // Nearest first without asking again, once I've shared my location here before.
  useEffect(() => { try { if (localStorage.getItem(LOC) === 'on') locate(true); } catch { /* private mode */ } }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const list = useMemo(() => sortCourses(courses.map((c) => ({ ...c, favorite: favs[c.id] ?? c.favorite })), me), [courses, favs, me]);
  const needle = q.trim().toLowerCase();
  const shown = needle ? list.filter((c) => `${c.name} ${c.city ?? ''} ${c.state ?? ''}`.toLowerCase().includes(needle)) : list;
  const chosen = list.find((c) => c.id === courseId) ?? null;

  const pick = (id: string) => {
    const c = courses.find((x) => x.id === id);
    if (!c) return;
    const rec = recommendTee(c.tees, handicap);
    onChange({ courseId: id, teeId: rec?.teeId ?? c.tees[0]!.id, which: '18' });
    setQ('');
    setFound(null);
    setMsg(null);
  };
  const star = (id: string, on: boolean) => {
    setFavs((f) => ({ ...f, [id]: on }));
    void setFavorite(id, on).then((r) => { if (!r.ok) { setFavs((f) => ({ ...f, [id]: !on })); setMsg(tr(r.error)); } });
  };
  const search = () => start(async () => {
    setMsg(null);
    const r = await searchAllCourses(q);
    if (!r.ok) return setMsg(tr(r.error));
    setFound(r.data);
    if (!r.data.length) setMsg(tr("No courses found by that name."));
  });
  const add = (f: FoundCourse) => start(async () => {
    if (f.inApp) return pick(f.inApp);
    setMsg(tr('Adding {name}…', { name: f.name }));
    const r = await addCourseFromLookup(f.gcapiId);
    if (!r.ok) return setMsg(tr(r.error));
    setMsg(tr('{name} added for everyone.', { name: f.name }));
    setFound(null);
    setQ('');
    router.refresh();
    onChange({ courseId: r.data.id, teeId: '', which: '18' });
  });

  if (chosen) {
    return <ChosenCourse course={chosen} miles={chosen.miles} handicap={handicap} teeId={teeId} which={which} favorite={chosen.favorite}
      onStar={(on) => star(chosen.id, on)} onTee={(t) => onChange({ courseId, teeId: t, which })} onWhich={(w) => onChange({ courseId, teeId, which: w })}
      onChangeCourse={() => onChange({ courseId: '', teeId: '', which: '18' })} />;
  }

  return (
    <section aria-label={tr("Course")} className="space-y-2">
      <div className="flex items-end justify-between gap-2">
        <p className="eyebrow text-silver-300">{tr("Course")}</p>
        {!me && <button type="button" onClick={() => locate()} className="min-h-[44px] text-sm font-semibold text-gold-400 underline">📍 Nearest first</button>}
      </div>
      {locMsg && <p className="text-sm text-silver-300" role="status">{locMsg}</p>}
      <input value={q} onChange={(e) => { setQ(e.target.value); setFound(null); }} placeholder={tr("Find a course")} aria-label={tr("Find a course")} maxLength={100} className={field} />
      <ul className="space-y-1.5" aria-label={tr("Courses")}>
        {(more || needle ? shown : shown.slice(0, 8)).map((c) => (
          <li key={c.id} className="flex items-stretch gap-1 rounded-lg bg-navy-800">
            <button type="button" onClick={() => pick(c.id)} className="min-h-[56px] min-w-0 flex-1 px-3 py-2 text-left" aria-label={c.name}>
              <span className="block truncate font-semibold text-white">{c.name}</span>
              <span className="block truncate text-sm text-silver-300">
                {[c.miles !== null ? `${c.miles} mi` : null, where(c) || null, c.history ? `${tr('Played {n}', { n: c.history.played })}${c.history.best18 ? ` · ${tr('best')} ${c.history.best18.gross}` : ''}` : null].filter(Boolean).join(' · ') || tr("Tap to choose")}
              </span>
            </button>
            <button type="button" aria-pressed={c.favorite} aria-label={c.favorite ? tr('Unstar {name}', { name: c.name }) : tr('Star {name}', { name: c.name })} onClick={() => star(c.id, !c.favorite)}
              className={`min-h-[56px] min-w-[52px] text-2xl ${c.favorite ? 'text-gold-400' : 'text-silver-400'}`}>{c.favorite ? '★' : '☆'}</button>
          </li>
        ))}
      </ul>
      {!more && !needle && shown.length > 8 && <button type="button" onClick={() => setMore(true)} className="min-h-[44px] text-sm font-semibold text-gold-400 underline">Show all {shown.length} courses</button>}
      {needle && !shown.length && <p className="text-sm text-silver-300">None of our courses match “{q.trim()}”.</p>}
      {needle.length >= 3 && (
        <button type="button" disabled={pending} onClick={search} className="min-h-[48px] w-full rounded-lg border-2 border-gold-400/60 font-semibold text-gold-400 disabled:opacity-50">
          {pending && !found ? tr("Searching…") : tr('Search all US courses for “{q}”', { q: q.trim() })}
        </button>
      )}
      {found && found.length > 0 && (
        <ul className="space-y-1.5" aria-label={tr("Search results")}>
          {found.map((f) => (
            <li key={f.gcapiId} className="flex min-h-[56px] items-center gap-2 rounded-lg border border-white/15 px-3 py-2">
              <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{f.name}</span><span className="block text-sm text-silver-300">{f.place}</span></span>
              <button type="button" disabled={pending} onClick={() => add(f)} className="min-h-[44px] shrink-0 rounded-lg bg-gold-400 px-3 text-sm font-bold text-navy-950 disabled:opacity-50">
                {f.inApp ? 'Choose' : 'Add'}
              </button>
            </li>
          ))}
        </ul>
      )}
      {found && found.length > 0 && <p className="text-xs text-silver-400">{tr("Course data: GolfCourseAPI. Added courses are shared with everyone.")}</p>}
      {msg && <p role="status" className="text-sm font-semibold text-white">{msg}</p>}
    </section>
  );
}

function NineButton({ label, n, on, onClick }: { label: string; n: Nine; on: boolean; onClick: () => void }) {
  const tr = useT();
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={`${chip(on)} min-h-[64px] text-center`}>
      <span className="block">{label}</span>
      <span className={`block text-xs font-normal ${on ? 'text-navy-950' : 'text-silver-300'}`}>{tr('Par')} {n.par}{n.yards !== null ? ` · ${n.yards.toLocaleString('en-US')}` : ''}</span>
    </button>
  );
}

function ChosenCourse({ course, miles, handicap, teeId, which, favorite, onStar, onTee, onWhich, onChangeCourse }: {
  course: FinderCourseRow; miles: number | null; handicap: number | null; teeId: string; which: Which; favorite: boolean;
  onStar: (on: boolean) => void; onTee: (id: string) => void; onWhich: (w: Which) => void; onChangeCourse: () => void;
}) {
  const tr = useT();
  const rec = recommendTee(course.tees, handicap);
  const tee = course.tees.find((t) => t.id === teeId) ?? course.tees.find((t) => t.id === rec?.teeId) ?? course.tees[0]!;
  const n = nines(tee);
  const h = course.history;
  const [extras, setExtras] = useState<CourseExtras | null>(null);
  useEffect(() => {
    let live = true;
    setExtras(null);
    void courseExtras(course.id).then((r) => { if (live && r.ok) setExtras(r.data); });
    return () => { live = false; };
  }, [course.id]);

  return (
    <div className="space-y-4">
      <section aria-label={tr("Course")} className="rounded-xl border-2 border-gold-400/60 bg-navy-800 p-3" data-testid="chosen-course">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="eyebrow text-[11px] text-gold-400">{tr("Course")}</p>
            <h2 className="text-xl font-bold leading-tight text-white">{course.name}</h2>
            {(where(course) || miles !== null) && <p className="text-sm text-silver-300">{[miles !== null ? `${miles} mi away` : null, where(course) || null].filter(Boolean).join(' · ')}</p>}
          </div>
          <button type="button" aria-pressed={favorite} aria-label={favorite ? tr('Unstar {name}', { name: course.name }) : tr('Star {name}', { name: course.name })} onClick={() => onStar(!favorite)}
            className={`min-h-[48px] min-w-[48px] text-2xl ${favorite ? 'text-gold-400' : 'text-silver-400'}`}>{favorite ? '★' : '☆'}</button>
        </div>
        <button type="button" onClick={onChangeCourse} className="min-h-[44px] text-sm font-semibold text-gold-400 underline">{tr("Change course")}</button>
      </section>

      <fieldset className="min-w-0 space-y-1.5">
        <legend className="eyebrow text-silver-300">{tr("Tees")}</legend>
        {rec && <p className="text-sm text-silver-300" data-testid="tee-why">★ Recommended: {rec.why}</p>}
        {handicap === null && <p className="text-sm text-silver-300">{tr("Set your handicap on your profile to get a recommended tee.")}</p>}
        <div className="grid grid-cols-1 gap-1.5">
          {course.tees.map((t) => {
            const on = t.id === tee.id;
            const all = nines(t).all;
            return (
              <button key={t.id} type="button" aria-pressed={on} onClick={() => onTee(t.id)} className={`${chip(on)} flex min-h-[52px] items-center justify-between gap-2`}>
                <span>{t.name}{t.id === rec?.teeId ? <span className={`ml-2 rounded px-1.5 py-0.5 text-[11px] font-bold uppercase ${on ? 'bg-navy-950 text-gold-400' : 'bg-gold-400 text-navy-950'}`}>{tr("Recommended")}</span> : null}</span>
                <span className={`text-sm font-normal ${on ? 'text-navy-950' : 'text-silver-300'}`}>Par {all.par}{yd(all.yards)} · {t.rating.toFixed(1)}/{t.slope}</span>
              </button>
            );
          })}
        </div>
      </fieldset>

      {n.front && n.back && (
        <fieldset className="space-y-1">
          <legend className="eyebrow text-silver-300">{tr("Holes")}</legend>
          <div className="grid grid-cols-3 gap-2">
            <NineButton label="18 holes" n={n.all} on={which === '18'} onClick={() => onWhich('18')} />
            <NineButton label={tr("Front 9")} n={n.front} on={which === 'front'} onClick={() => onWhich('front')} />
            <NineButton label={tr("Back 9")} n={n.back} on={which === 'back'} onClick={() => onWhich('back')} />
          </div>
        </fieldset>
      )}

      {course.golfcoreUrl && (
        <p className="text-xs text-silver-400" data-testid="golfcore-credit">
          {tr("Course data from")} <a href={course.golfcoreUrl} target="_blank" rel="noopener noreferrer" className="underline">{tr("GolfCore")}</a>
        </p>
      )}

      <details className="rounded-xl bg-navy-800 px-3" data-testid="course-history">
        <summary className="min-h-[48px] cursor-pointer py-3 font-semibold text-gold-400">
          {tr('My history here')}{h ? ` · ${tr('played {n}', { n: h.played })}` : ''}
        </summary>
        <div className="space-y-3 pb-3">
          {h ? (
            <dl className="grid grid-cols-2 gap-2 text-center">
              {([
                [tr("Best 18"), h.best18 ? `${h.best18.gross}` : '—', h.best18 ? formatShortDate(h.best18.date) : ''],
                [tr("Average 18"), h.avg18 !== null ? `${h.avg18}` : '—', ''],
                [tr("Best 9"), h.best9 ? `${h.best9.gross}` : '—', h.best9 ? formatShortDate(h.best9.date) : ''],
                [tr("Last played"), h.last ? formatShortDate(h.last) : '—', ''],
              ] as const).map(([k, v, s]) => (
                <div key={k} className="rounded-lg bg-navy-950/60 p-2"><dt className="text-[11px] uppercase tracking-wider text-silver-300">{k}</dt><dd className="display text-2xl leading-tight text-white">{v}</dd>{s && <dd className="text-xs text-silver-400">{s}</dd>}</div>
              ))}
            </dl>
          ) : <p className="text-sm text-silver-300">{tr("You haven’t finished a round here yet.")}</p>}
          {h && h.holes.length > 0 && (
            <div>
              <p className="mb-1 text-sm font-semibold text-white">{tr("My average on each hole")}</p>
              <ol className="grid grid-cols-6 gap-1 text-center" aria-label={tr("My average on each hole")}>
                {h.holes.map((x) => {
                  const over = x.avg - x.par;
                  return (
                    <li key={x.number} className="rounded bg-navy-950/60 py-1">
                      <span className="block text-[10px] text-silver-400">{x.number} · P{x.par}</span>
                      <span className={`block font-bold ${over <= 0 ? 'text-green-300' : over < 1 ? 'text-white' : 'text-red-300'}`}>{x.avg.toFixed(1)}</span>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}
          {extras && extras.notes.length > 0 && (
            <div>
              <p className="mb-1 text-sm font-semibold text-white">{tr("My notes")}</p>
              <ul className="space-y-1 text-sm text-silver-300">{extras.notes.map((x) => <li key={x.hole}><strong className="text-white">Hole {x.hole}:</strong> {x.body}</li>)}</ul>
            </div>
          )}
          {extras && extras.friends.length > 0 && (
            <div>
              <p className="mb-1 text-sm font-semibold text-white">{tr("Best 18 of people I follow")}</p>
              <ul className="space-y-1 text-sm" aria-label={tr("Friends’ best here")}>{extras.friends.map((f) => <li key={f.name} className="flex justify-between gap-2"><span className="text-white">{f.name}</span><span className="text-silver-300"><strong className="text-white">{f.gross}</strong> · {f.date}</span></li>)}</ul>
            </div>
          )}
        </div>
      </details>
    </div>
  );
}
