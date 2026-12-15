'use client';
import { deviceId } from '@/lib/deviceId';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { finishRound, saveRoundScores } from '@/actions/rounds';
import { toParText } from '@/lib/casualRound';
import { formatRoundDate } from '@/lib/time';
import { EMPTY_STATS } from '@/lib/golfStats';
import type { CasualRoundView } from '@/lib/casualRoundServer';

const cell = 'h-11 w-11 rounded-md border-2 border-white/20 bg-navy-800/80 text-center text-lg font-bold text-white focus:border-gold-400 focus:outline-none disabled:opacity-40';
const first = (name: string) => name.split(' ')[0]!.slice(0, 7);

/** Every hole for every player at once, plus my putts if I want them. Saves on Save; Finish locks the card. */
export default function WholeCard({ view }: { view: CasualRoundView }) {
  const router = useRouter();
  const [grid, setGrid] = useState<Record<string, string[]>>(() => Object.fromEntries(view.players.map((p) => [p.id, view.holes.map((_, i) => String(view.scores[p.id]?.[i] ?? ''))])));
  const [putts, setPutts] = useState<string[]>(() => view.holes.map((_, i) => String(view.myStats[i]?.putts ?? '')));
  const [withPutts, setWithPutts] = useState(view.myStats.some((s) => s?.putts != null));
  const [msg, setMsg] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const num = (v: string | undefined) => (v && /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 20 ? Number(v) : null);
  const allIn = view.players.every((p) => grid[p.id]!.every((v) => num(v) !== null));
  const total = (pid: string) => {
    const xs = grid[pid]!.map(num);
    const done = xs.map((g, i) => (g === null ? null : g - view.holes[i]!.par)).filter((x): x is number => x !== null);
    return { gross: xs.reduce<number>((t, g) => t + (g ?? 0), 0), toPar: done.reduce((t, x) => t + x, 0), thru: done.length };
  };
  const save = (finish: boolean) => start(async () => {
    setMsg(null);
    const ts = new Date().toISOString();
    const entries = view.players.flatMap((p) => view.holes.flatMap((h, i) => {
      const g = num(grid[p.id]![i]);
      if (g === null) return [];
      const mine = p.id === view.myRow && withPutts;
      const pt = putts[i] === '' ? null : Math.max(0, Math.min(10, Math.round(Number(putts[i]) || 0)));
      return [{ playerId: p.id, hole: h.number, gross: g, clientTs: ts, ...(mine ? { stats: { ...(view.myStats[i] ?? EMPTY_STATS), putts: pt } } : {}) }];
    }));
    const r = await saveRoundScores(view.id, entries, deviceId());
    if (!r.ok) return setMsg(r.error);
    if (finish) {
      const f = await finishRound(view.id, true);
      if (!f.ok) return setMsg(f.error);
      router.push(`/rounds/${view.id}`);
      return;
    }
    setSaved(true);
    router.refresh();
  });
  const set = (pid: string, i: number, v: string) => { setSaved(false); setGrid((g) => ({ ...g, [pid]: g[pid]!.map((x, k) => (k === i ? v.replace(/\D/g, '').slice(0, 2) : x)) })); };
  return (
    <div className="space-y-4">
      <div>
        <p className="eyebrow text-gold-400">Whole card · {formatRoundDate(view.playDate)}{view.practice ? ' · practice' : ''}</p>
        <h1 className="display text-3xl">{view.courseName}</h1>
        <p className="text-silver-300">{view.teeName} tees · {view.holes.length} holes</p>
      </div>
      {view.finished ? (
        <p className="card-dark p-4 text-silver-300">This round is finished. Reopen it on the hole-by-hole card to change a score.</p>
      ) : (
        <>
          {view.myRow && (
            <button type="button" aria-pressed={withPutts} onClick={() => setWithPutts(!withPutts)}
              className={`min-h-[44px] rounded-lg border-2 px-3 text-sm font-semibold ${withPutts ? 'border-gold-400 bg-gold-400 text-navy-950' : 'border-white/30 text-white'}`}>
              {withPutts ? 'My putts ✓' : 'Add my putts'}
            </button>
          )}
          <div className="overflow-x-auto">
            <table className="w-full border-separate border-spacing-y-1 text-center" aria-label="Whole card">
              <thead>
                <tr className="text-xs uppercase tracking-wider text-silver-400">
                  <th className="px-1 font-semibold">Hole</th>
                  <th className="px-1 font-semibold">Par</th>
                  {view.players.map((p) => <th key={p.id} className="px-1 font-semibold text-white">{first(p.name)}</th>)}
                  {withPutts && <th className="px-1 font-semibold text-gold-400">Putts</th>}
                </tr>
              </thead>
              <tbody>
                {view.holes.map((h, i) => (
                  <tr key={h.number}>
                    <th scope="row" className="display px-1 text-xl">{h.number}</th>
                    <td className="px-1 text-silver-300">{h.par}</td>
                    {view.players.map((p) => (
                      <td key={p.id} className="px-0.5">
                        <input type="text" inputMode="numeric" pattern="[0-9]*" aria-label={`${p.name} hole ${h.number}`} value={grid[p.id]![i]} onChange={(e) => set(p.id, i, e.target.value)} className={cell} />
                      </td>
                    ))}
                    {withPutts && (
                      <td className="px-0.5">
                        <input type="text" inputMode="numeric" pattern="[0-9]*" aria-label={`My putts hole ${h.number}`} value={putts[i]} onChange={(e) => { setSaved(false); setPutts(putts.map((x, k) => (k === i ? e.target.value.replace(/\D/g, '').slice(0, 1) : x))); }} className={`${cell} border-gold-400/40`} />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="font-bold">
                  <th scope="row" colSpan={2} className="px-1 text-left text-sm text-silver-300">Total</th>
                  {view.players.map((p) => {
                    const t = total(p.id);
                    return <td key={p.id} className="px-0.5" data-testid={`whole-total-${first(p.name)}`}><span className="block text-lg">{t.thru ? t.gross : '—'}</span><span className="block text-xs text-gold-400">{t.thru ? toParText(t.toPar) : ''}</span></td>;
                  })}
                  {withPutts && <td className="px-0.5 text-lg">{putts.reduce((t, v) => t + (Number(v) || 0), 0) || '—'}</td>}
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="text-sm text-silver-300">More stats (fairways, greens, penalties and the rest) go in hole by hole.</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={pending} onClick={() => save(false)} className="min-h-[56px] rounded-lg border-2 border-white/30 font-semibold">{saved ? 'Saved ✓' : 'Save'}</button>
            <button type="button" disabled={pending || !allIn} onClick={() => save(true)} className="btn-gold min-h-[56px] disabled:opacity-50">Save and finish</button>
          </div>
        </>
      )}
      {msg && <p role="alert" className="font-semibold text-red-400">{msg}</p>}
    </div>
  );
}
