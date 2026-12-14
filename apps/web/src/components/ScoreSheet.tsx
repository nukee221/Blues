'use client';
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { adminSaveCardScores } from '@/actions/signing';

export type SheetPlayer = { id: string; name: string; playing: number | null; withdrawn: boolean; gross: Record<number, number> };
export type SheetGroup = { id: string; label: string; locked: boolean; players: SheetPlayer[] };
type Hole = { number: number; par: number };

/** Every group of a round, a row of 18 boxes per player; each group saves on its own. */
export default function ScoreSheet({ holes, groups }: { holes: Hole[]; groups: SheetGroup[] }) {
  return (
    <div className="space-y-6">
      {groups.map((g) => (
        <GroupSheet key={g.id} holes={holes} group={g} />
      ))}
    </div>
  );
}

const key = (pid: string, hole: number) => `${pid}:${hole}`;

function GroupSheet({ holes, group }: { holes: Hole[]; group: SheetGroup }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const value = (p: SheetPlayer, h: number) => draft[key(p.id, h)] ?? (p.gross[h] != null ? String(p.gross[h]) : '');
  const changed = Object.entries(draft).filter(([k, v]) => {
    const [pid, h] = k.split(':');
    const p = group.players.find((x) => x.id === pid)!;
    return v.trim() !== '' && Number(v) !== p.gross[Number(h)];
  });
  const bad = changed.find(([, v]) => !/^\d{1,2}$/.test(v.trim()) || Number(v) < 1 || Number(v) > 15);
  const total = (p: SheetPlayer, from: number, to: number) =>
    holes.filter((h) => h.number >= from && h.number <= to).reduce((sum, h) => sum + (Number(value(p, h.number)) || 0), 0);

  function save() {
    setError(null);
    setNotice(null);
    const entries = changed.map(([k, v]) => {
      const [playerId, hole] = k.split(':');
      return { playerId: playerId!, hole: Number(hole), gross: Number(v) };
    });
    start(async () => {
      try {
        const r = await adminSaveCardScores(group.id, entries);
        if (!r.ok) return setError(r.error);
        setDraft({});
        setNotice(`Saved ${r.data.saved} score${r.data.saved === 1 ? '' : 's'}`);
        router.refresh();
      } catch {
        setError('Could not reach the server. Try again.');
      }
    });
  }

  return (
    <section className="space-y-2 rounded border p-3" aria-label={group.label}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{group.label}</h2>
        <span className="text-sm">
          {group.locked ? <span className="font-semibold text-green-800">Signed ✓</span> : <span className="text-gray-600">Not signed</span>} ·{' '}
          <Link href={`/admin/cards/${group.id}`} className="font-semibold text-green-800 underline">Card</Link>
        </span>
      </div>
      {group.locked && <p className="text-sm text-amber-800">This card is signed: changes are allowed and logged, but check with the players.</p>}
      {/* Stephen, 2026-12-14: on a phone only holes 1–4 show, so say the grid scrolls (words and an arrow, not colour). */}
      <p className="text-sm text-gray-700 lg:hidden">Swipe sideways for all {holes.length} holes →</p>
      <div className="-mx-3 overflow-x-auto">
        <table className="border-collapse text-sm">
          <thead>
            <tr className="bg-gray-100">
              <th className="sticky left-0 z-10 bg-gray-100 px-2 py-1 text-left">Player</th>
              {holes.map((h) => (
                <th key={h.number} className="w-10 px-0.5 py-1 text-center font-semibold">
                  {h.number}
                  <span className="block text-[10px] font-normal text-gray-500">{h.par}</span>
                </th>
              ))}
              <th className="px-2 py-1 text-right">Out</th>
              <th className="px-2 py-1 text-right">In</th>
              <th className="px-2 py-1 text-right">Tot</th>
            </tr>
          </thead>
          <tbody>
            {group.players.map((p) => (
              <tr key={p.id} className="border-t">
                <th scope="row" className="sticky left-0 z-10 max-w-[9rem] truncate bg-paper px-2 py-1 text-left font-semibold">
                  {p.name}
                  {p.withdrawn && <span className="ml-1 rounded bg-gray-300 px-1 text-xs">WD</span>}
                  {p.playing != null && <span className="block text-xs font-normal text-gray-500">Hcp {p.playing}</span>}
                </th>
                {holes.map((h) => {
                  const v = value(p, h.number);
                  const dirty = draft[key(p.id, h.number)] !== undefined && Number(v) !== p.gross[h.number];
                  return (
                    <td key={h.number} className="px-0.5 py-1">
                      <input
                        aria-label={`${p.name} hole ${h.number}`}
                        inputMode="numeric"
                        maxLength={2}
                        disabled={p.withdrawn}
                        value={v}
                        onChange={(e) => setDraft({ ...draft, [key(p.id, h.number)]: e.target.value.replace(/\D/g, '') })}
                        className={`h-11 w-10 rounded border text-center text-base ${dirty ? 'border-amber-500 bg-amber-50' : ''}`}
                      />
                    </td>
                  );
                })}
                <td className="px-2 text-right tabular-nums">{total(p, 1, 9) || ''}</td>
                <td className="px-2 text-right tabular-nums">{total(p, 10, 18) || ''}</td>
                <td className="px-2 text-right font-semibold tabular-nums">{total(p, 1, 18) || ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {bad && <p role="alert" className="text-sm text-red-700">Scores must be 1 to 15.</p>}
      <button
        type="button"
        disabled={pending || changed.length === 0 || !!bad}
        onClick={save}
        className="min-h-[44px] rounded bg-green-700 px-4 font-semibold text-white disabled:opacity-50"
      >
        {pending ? 'Saving…' : changed.length ? `Save ${changed.length} change${changed.length === 1 ? '' : 's'}` : 'Save'}
      </button>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {notice && <p role="status" className="text-green-800">{notice}</p>}
    </section>
  );
}
