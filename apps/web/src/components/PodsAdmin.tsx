'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { drawPods, setPodResult, setPodTieOrder, type PodMatchView, type PodView, type PodsView } from '@/actions/pods';
import { drawPodKnockout } from '@/actions/bracket';
import type { ActionResult } from '@/lib/actionResult';
import { formatPodPoints } from '@/lib/pods';

const btn = 'min-h-[44px] rounded px-4 font-semibold disabled:opacity-50';
const field = 'block min-h-[44px] w-full rounded border px-2 text-base';

/** Commissioner pod tools: draw the pods, enter results, order ties head to head cannot split. */
export default function PodsAdmin({ view }: { view: PodsView }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [count, setCount] = useState(String(Math.max(1, Math.round(view.registered / 4))));
  const [method, setMethod] = useState<'balanced' | 'random'>('balanced');
  const played = view.pods.some((p) => p.matches.some((m) => m.winner || m.halved));

  function run<T>(label: string, action: () => Promise<ActionResult<T>>) {
    setError(null);
    setNotice(null);
    start(async () => {
      try {
        const r = await action();
        if (r.ok) {
          setNotice(label);
          router.refresh();
        } else setError(r.error);
      } catch {
        setError('Could not reach the server. Try again.');
      }
    });
  }
  const size = Number(count) > 0 ? `${Math.floor(view.registered / Number(count))}–${Math.ceil(view.registered / Number(count))} players each` : '';

  return (
    <div className="space-y-6">
      {view.pods.length > 0 && <Knockout key={view.seeds.join(',') + view.knockoutDrawn} view={view} pending={pending} run={run} />}

      {!played && !view.knockoutDrawn && (
        <section className="space-y-3 rounded border p-3">
          <h2 className="text-lg font-semibold">{view.pods.length ? 'Redraw the pods' : 'Draw the pods'}</h2>
          <p className="text-sm text-gray-700">{view.registered} registered{size ? ` · ${size}` : ''}</p>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm">
              Number of pods
              <input className={field} inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} />
            </label>
            <label className="block text-sm">
              How
              <select className={field} value={method} onChange={(e) => setMethod(e.target.value === 'random' ? 'random' : 'balanced')}>
                <option value="balanced">Mixed handicaps</option>
                <option value="random">Random</option>
              </select>
            </label>
          </div>
          <button
            type="button"
            disabled={pending || !(Number(count) >= 1)}
            onClick={() => run('Pods drawn', () => drawPods(view.eventId, Number(count), method))}
            className={`${btn} bg-green-700 text-white`}
          >
            {view.pods.length ? 'Redraw pods' : 'Draw pods'}
          </button>
        </section>
      )}

      {view.pods.map((p) => (
        <PodAdmin key={p.id} view={view} pod={p} pending={pending} run={run} />
      ))}

      {error && <p role="alert" className="text-red-700">{error}</p>}
      {notice && <p role="status" className="text-green-800">{notice}</p>}
    </div>
  );
}

type Run = <T>(label: string, action: () => Promise<ActionResult<T>>) => void;

/** The knockout seeds (suggested: pod winners by points, then runners-up, ...), editable, then the draw. */
function Knockout({ view, pending, run }: { view: PodsView; pending: boolean; run: Run }) {
  const name = (id: string) => view.names[id] ?? 'Player';
  const [seeds, setSeeds] = useState<string[]>(view.seeds);
  const everyone = view.pods.flatMap((p) => p.standings.map((r) => r.playerId));
  const dupes = new Set(seeds).size !== seeds.length;
  if (view.knockoutDrawn) {
    return (
      <section className="space-y-2 rounded border-2 border-green-700 p-3">
        <h2 className="text-lg font-semibold">Knockout drawn</h2>
        <Link href={`/admin/events/${view.eventId}/bracket`} className="inline-flex min-h-[44px] items-center font-semibold text-green-800 underline">
          Go to the bracket
        </Link>
      </section>
    );
  }
  return (
    <section className="space-y-3 rounded border p-3">
      <h2 className="text-lg font-semibold">Knockout seeds ({view.advance ?? seeds.length} advance)</h2>
      <p className="text-sm text-gray-700">
        Suggested: pod winners by points, then runners-up by points, and so on. Change any seed if you need to. Top seeds get the byes.
      </p>
      <ol className="space-y-2">
        {seeds.map((s, i) => (
          <li key={i} className="flex items-center gap-2">
            <span className="w-8 font-semibold">{i + 1}</span>
            <select aria-label={`Seed ${i + 1}`} className={field} value={s} onChange={(e) => setSeeds(seeds.map((x, k) => (k === i ? e.target.value : x)))}>
              {everyone.map((id) => (
                <option key={id} value={id}>{name(id)}</option>
              ))}
            </select>
          </li>
        ))}
      </ol>
      {dupes && <p role="alert" className="text-sm font-semibold text-red-700">A player is seeded twice.</p>}
      {!view.podsDone && <p className="text-sm text-gray-700">Enter every pod result first.</p>}
      {view.podsDone && view.seedsBlocked && <p className="text-sm font-semibold text-amber-800">A tie in the pods needs your order first (below).</p>}
      <button
        type="button"
        disabled={pending || dupes || !view.podsDone || view.seedsBlocked}
        onClick={() => {
          if (window.confirm('Draw the knockout with these seeds? It cannot be redone, and the pods are then locked.')) run('Knockout drawn', () => drawPodKnockout(view.eventId, seeds));
        }}
        className={`${btn} bg-green-700 text-white`}
      >
        Draw knockout
      </button>
    </section>
  );
}

function PodAdmin({ view, pod, pending, run }: { view: PodsView; pod: PodView; pending: boolean; run: Run }) {
  const name = (id: string) => view.names[id] ?? 'Player';
  const tied = pod.standings.filter((r) => r.needsDecision);
  const [order, setOrder] = useState<Record<string, string>>({});
  return (
    <section className="space-y-3 rounded border p-3" aria-label={pod.name}>
      <h2 className="text-lg font-semibold">{pod.name}</h2>
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b">
            <th className="py-1">Pos</th>
            <th className="py-1">Player</th>
            <th className="py-1 text-right">W-H-L</th>
            <th className="py-1 text-right">Pts</th>
          </tr>
        </thead>
        <tbody>
          {pod.standings.map((r) => (
            <tr key={r.playerId} className="border-b last:border-0">
              <td className="py-2">{r.needsDecision ? `T${r.position}` : r.position}</td>
              <td className="py-2">{name(r.playerId)}</td>
              <td className="py-2 text-right tabular-nums">{r.won}-{r.halved}-{r.lost}</td>
              <td className="py-2 text-right font-semibold tabular-nums">{formatPodPoints(r.points)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {tied.length > 0 && pod.matches.every((m) => m.winner || m.halved) && (
        <div className="space-y-2 rounded border-2 border-amber-500 p-2">
          <p className="text-sm font-semibold">Tie to decide (playoff or horse race): set the order.</p>
          {tied.map((r) => (
            <label key={r.playerId} className="flex min-h-[44px] items-center justify-between gap-2 text-sm">
              {name(r.playerId)}
              <select aria-label={`${name(r.playerId)} place in tie`} className={`${field} w-24`} value={order[r.playerId] ?? ''} onChange={(e) => setOrder({ ...order, [r.playerId]: e.target.value })}>
                <option value="">–</option>
                {tied.map((_, k) => (
                  <option key={k} value={k + 1}>{k + 1}</option>
                ))}
              </select>
            </label>
          ))}
          <button
            type="button"
            disabled={pending || tied.some((r) => !order[r.playerId]) || new Set(tied.map((r) => order[r.playerId])).size !== tied.length}
            onClick={() => run('Tie order saved', () => setPodTieOrder(view.eventId, pod.id, [...tied].sort((a, b) => Number(order[a.playerId]) - Number(order[b.playerId])).map((r) => r.playerId)))}
            className={`${btn} bg-green-700 text-white`}
          >
            Save tie order
          </button>
        </div>
      )}
      <h3 className="font-semibold">Matches</h3>
      <ul className="space-y-2">
        {pod.matches.map((m) => (
          <MatchRow key={m.id} view={view} m={m} pending={pending} run={run} />
        ))}
      </ul>
    </section>
  );
}

function MatchRow({ view, m, pending, run }: { view: PodsView; m: PodMatchView; pending: boolean; run: Run }) {
  const name = (id: string) => view.names[id] ?? 'Player';
  const current = m.halved ? 'halved' : m.winner ?? '';
  const [outcome, setOutcome] = useState(current);
  const [score, setScore] = useState(m.score ?? '');
  const label = `${name(m.a)} v ${name(m.b)}`;
  return (
    <li className="space-y-2 rounded border p-2">
      <p className="font-semibold">{label}</p>
      <p className="text-sm text-gray-700">
        {m.halved ? `Halved${m.score ? ` · ${m.score}` : ''}` : m.winner ? `${name(m.winner)} won${m.score ? ` ${m.score}` : ''}` : 'Not played'}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-sm">
          Result
          <select aria-label={`${label} result`} className={field} value={outcome} onChange={(e) => setOutcome(e.target.value)}>
            <option value="">Not played</option>
            <option value={m.a}>{name(m.a)} won</option>
            <option value={m.b}>{name(m.b)} won</option>
            <option value="halved">Halved</option>
          </select>
        </label>
        <label className="text-sm">
          Score
          <input aria-label={`${label} score`} className={`${field} w-24`} placeholder="2&1" value={score} onChange={(e) => setScore(e.target.value)} />
        </label>
        <button
          type="button"
          disabled={pending || (outcome === current && score === (m.score ?? ''))}
          onClick={() => run('Result saved', () => setPodResult(view.eventId, m.id, outcome === '' ? null : outcome, score || null))}
          className={`${btn} bg-green-700 text-white`}
        >
          Save
        </button>
      </div>
    </li>
  );
}
