'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { applyGolfCore } from '@/actions/golfCore';
import type { StoredTee, TeeDiff } from '@/lib/golfCoreParse';

export type ReviewTee = { stored: StoredTee; diff: TeeDiff | null };
export type ReviewAdd = { key: string; label: string; rating: number | null; slope: number | null; yards: number | null; holes: number; problem: string | null; renames: string | null; renamedTo?: string | null };
type Pick = { rating: boolean; slope: boolean; yards: boolean; fillYards: boolean; changeYards: boolean; parSi: boolean };
const none: Pick = { rating: false, slope: false, yards: false, fillYards: false, changeYards: false, parSi: false };
const v = (x: number | null | undefined) => (x === null || x === undefined ? '—' : String(x));

function Tick({ label, on, onChange, testid }: { label: React.ReactNode; on: boolean; onChange: (v: boolean) => void; testid?: string }) {
  return (
    <label className="flex min-h-[44px] items-center gap-3" data-testid={testid}>
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5" />
      <span>{label}</span>
    </label>
  );
}

/** Stored vs GolfCore for every tee; the commissioner ticks what to apply, then Save. */
export default function GolfCoreReview({ courseId, slug, linked, tees, adds }: { courseId: string; slug: string; linked: boolean; tees: ReviewTee[]; adds: ReviewAdd[] }) {
  const router = useRouter();
  const [picks, setPicks] = useState<Record<string, Pick>>({});
  const [add, setAdd] = useState<Record<string, boolean>>({});
  const [link, setLink] = useState(!linked);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const pick = (id: string) => picks[id] ?? none;
  const set = (id: string, k: keyof Pick, val: boolean) => setPicks({ ...picks, [id]: { ...pick(id), [k]: val } });
  const updates = tees.filter((t) => t.diff && Object.values(pick(t.stored.id)).some(Boolean)).map((t) => ({ teeId: t.stored.id, gcKey: t.diff!.gc.key, ...pick(t.stored.id) }));
  const adding = adds.filter((a) => add[a.key]).map((a) => ({ gcKey: a.key }));
  const anything = updates.length > 0 || adding.length > 0 || link;

  const save = () => start(async () => {
    setMsg(null);
    const r = await applyGolfCore({ courseId, slug, link, updates, adds: adding });
    if (!r.ok) return setMsg({ ok: false, text: r.error });
    setMsg({ ok: true, text: `Saved: ${r.data.changed} tee${r.data.changed === 1 ? '' : 's'} changed${link ? ', linked to GolfCore' : ''}` });
    setPicks({}); setAdd({}); setLink(false);
    router.refresh();
  });

  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-700">Nothing changes until you tick it and press Save. Every save goes in the history.</p>
      {tees.map(({ stored: st, diff: d }) => {
        const p = pick(st.id);
        return (
          <section key={st.id} aria-label={`Tee ${st.name}`} className="space-y-2 rounded border p-3" data-testid="gc-tee">
            <h2 className="text-lg font-semibold">{st.name}</h2>
            <p className="text-sm">Stored: {st.rating.toFixed(1)}/{st.slope} · par {st.par} · {v(st.yards)} yds
              {d && <> · GolfCore {d.gc.name}{d.gc.gender ? ` (${d.gc.gender === 'F' ? 'women' : 'men'})` : ''}: {v(d.gc.rating)}/{v(d.gc.slope)} · {v(d.gc.yards)} yds</>}
            </p>
            {st.protectedBy && (
              <p className="rounded bg-slate-100 p-2 text-sm" data-testid="gc-protected">
                🔒 Protected: {st.protectedBy}. Its rating, slope, par and stroke index can’t change, or past results would change. Missing yards can be filled. To use GolfCore’s numbers from now on, add GolfCore’s tee below as a new tee.
              </p>
            )}
            {!d ? <p className="text-sm text-gray-600">No GolfCore tee with this name.</p> : (
              <>
                {d.parSi.length > 0 && (
                  <p className="rounded border-2 border-red-700 p-2 text-sm font-semibold text-red-800" data-testid="gc-parsi">
                    Par or stroke index differs on hole{d.parSi.length === 1 ? '' : 's'} {d.parSi.join(', ')}. Not changed unless you tick it{st.protectedBy ? ' (not allowed on a protected tee)' : ''}.
                  </p>
                )}
                <div>
                  {!st.protectedBy && d.rating && <Tick label={<>Rating {st.rating.toFixed(1)} → <strong>{d.gc.rating}</strong></>} on={p.rating} onChange={(x) => set(st.id, 'rating', x)} />}
                  {!st.protectedBy && d.slope && <Tick label={<>Slope {st.slope} → <strong>{d.gc.slope}</strong></>} on={p.slope} onChange={(x) => set(st.id, 'slope', x)} />}
                  {d.yards && (st.yards === null || !st.protectedBy) && <Tick label={<>Total yards {v(st.yards)} → <strong>{d.gc.yards}</strong></>} on={p.yards} onChange={(x) => set(st.id, 'yards', x)} />}
                  {d.fillYards.length > 0 && <Tick testid="gc-fill" label={<>Fill missing yards on {d.fillYards.length} hole{d.fillYards.length === 1 ? '' : 's'}</>} on={p.fillYards} onChange={(x) => set(st.id, 'fillYards', x)} />}
                  {!st.protectedBy && d.changeYards.length > 0 && <Tick label={<>Change yards on hole{d.changeYards.length === 1 ? '' : 's'} {d.changeYards.join(', ')}</>} on={p.changeYards} onChange={(x) => set(st.id, 'changeYards', x)} />}
                  {!st.protectedBy && d.parSi.length > 0 && <Tick label={<>Use GolfCore’s par and stroke index on holes {d.parSi.join(', ')}</>} on={p.parSi} onChange={(x) => set(st.id, 'parSi', x)} />}
                  {!d.rating && !d.slope && !d.yards && !d.fillYards.length && !d.changeYards.length && !d.parSi.length && <p className="text-sm text-green-800">Matches GolfCore.</p>}
                </div>
                <details>
                  <summary className="min-h-[44px] cursor-pointer py-2 text-sm font-semibold text-green-800">Hole by hole</summary>
                  <div className="overflow-x-auto">
                    <table className="text-center text-sm">
                      <thead><tr><th className="px-1 text-left">Hole</th><th className="px-1">Par</th><th className="px-1">SI</th><th className="px-1">Yards</th></tr></thead>
                      <tbody>
                        {d.holes.map((h) => {
                          const cell = ([a, b]: [number | null, number | null]) => (b === null || a === b ? v(a) : `${v(a)} → ${b}`);
                          const bad = d.parSi.includes(h.number);
                          return (
                            <tr key={h.number} className={bad ? 'bg-red-50 font-semibold text-red-800' : ''}>
                              <td className="px-1 text-left">{h.number}</td><td className="px-1">{cell(h.par)}</td><td className="px-1">{cell(h.si)}</td><td className="px-1">{cell(h.yards)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </details>
              </>
            )}
          </section>
        );
      })}

      <section aria-label="Add GolfCore tees" className="space-y-1 rounded border p-3">
        <h2 className="text-lg font-semibold">Add GolfCore tees as new tees</h2>
        <p className="text-sm text-gray-700">For future rounds. Past rounds keep their own tee.</p>
        {adds.map((a) => (
          a.problem ? (
            <p key={a.key} className="min-h-[44px] py-2 text-sm text-gray-500">{a.label}: can’t add ({a.problem})</p>
          ) : (
            <Tick key={a.key} testid="gc-add" on={!!add[a.key]} onChange={(x) => setAdd({ ...add, [a.key]: x })}
              label={<>{a.label} · {a.rating}/{a.slope} · {v(a.yards)} yds{a.renames ? <span className="block text-xs text-gray-600">The old “{a.renames}” becomes “{a.renamedTo ?? `${a.renames} (old import)`}” and keeps its past rounds.</span> : null}</>} />
          )
        ))}
      </section>

      {!linked && <Tick label="Link this course to GolfCore (shows “Course data from GolfCore”)" on={link} onChange={setLink} />}
      <button type="button" disabled={pending || !anything} onClick={save} className="min-h-[48px] w-full rounded bg-green-700 px-4 font-semibold text-white disabled:opacity-50">Save ticked changes</button>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'text-green-800' : 'font-semibold text-red-700'}>{msg.text}</p>}
    </div>
  );
}
