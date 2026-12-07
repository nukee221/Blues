import Link from 'next/link';
import type { ReactNode } from 'react';
import type { BoardRecord, RoundRef, TrophyRoom } from '@/lib/trophies';
import { GAME_NAMES } from '@/lib/games/winners';
import { formatShortDate } from '@/lib/time';
import { TrophyIcon } from '@/components/TrophyIcon';

export { TrophyIcon };

/** Trophy room pieces (Batch 7 step 5): gold trophy cards for records, plain tiles for counts and streaks. */
const where = (r: RoundRef) => `${r.course} · ${formatShortDate(r.date)}${r.kind === 'tour' && r.label !== r.course ? ` · ${r.label}` : ''}`;

export function RoundLink({ r, children }: { r: RoundRef; children: ReactNode }) {
  return r.kind === 'everyday' ? <Link href={`/rounds/${r.key.slice(9)}`} className="underline decoration-white/30">{children}</Link> : <>{children}</>;
}

export function TrophyCard({ title, value, note, round }: { title: string; value: string; note?: string; round?: RoundRef | null }) {
  return (
    <div className="rounded-xl border-2 border-gold-400/70 bg-gradient-to-b from-gold-400/20 to-navy-900/40 p-3" data-testid="trophy-card">
      <div className="flex items-center gap-2 text-gold-400">
        <TrophyIcon className="h-5 w-5 shrink-0" />
        <p className="eyebrow text-[11px] leading-tight">{title}</p>
      </div>
      <p className="display mt-1 text-3xl leading-none text-white">{value}</p>
      {round && <p className="mt-1 text-xs text-silver-300"><RoundLink r={round}>{where(round)}</RoundLink></p>}
      {note && <p className="mt-1 text-xs text-silver-300">{note}</p>}
    </div>
  );
}

export function TrophyRoomView({ room, places }: { room: TrophyRoom; places: { name: string; date: string; place: number }[] }) {
  const counts = room.counts.filter((c) => c.value > 0 || ['rounds', 'tourWins', 'aces'].includes(c.id));
  const wins = room.counts.find((c) => c.id === 'gameWins');
  return (
    <div className="space-y-5">
      <section aria-label="Records" className="space-y-2">
        <h2 className="eyebrow text-silver-300">Records</h2>
        {room.records.length === 0 ? <p className="text-silver-300">No finished rounds yet.</p> : (
          <div className="grid grid-cols-2 gap-3">
            {room.records.map((r) => <TrophyCard key={r.id} title={r.title} value={r.value} round={r.round} />)}
          </div>
        )}
      </section>

      {(room.aces.length > 0 || room.eagles.length > 0) && (
        <section aria-label="Holes-in-one and eagles" className="space-y-2">
          <h2 className="eyebrow text-silver-300">Holes-in-one and eagles</h2>
          <div className="grid grid-cols-2 gap-3">
            {room.aces.map((a, i) => <TrophyCard key={`a${i}`} title="Hole-in-one" value={`Hole ${a.hole}`} note={`Par ${a.par}`} round={a.round} />)}
            {room.eagles.map((e, i) => <TrophyCard key={`e${i}`} title={e.score - e.par <= -3 ? 'Albatross' : 'Eagle'} value={`Hole ${e.hole}`} note={`${e.score} on a par ${e.par}`} round={e.round} />)}
          </div>
        </section>
      )}

      {room.courseBests.length > 0 && (
        <section aria-label="Best at each course" className="space-y-2">
          <h2 className="eyebrow text-silver-300">Best at each course (18 holes)</h2>
          <ul className="row-card divide-y divide-white/10 px-3">
            {room.courseBests.map((c) => (
              <li key={c.course} className="flex min-h-[52px] items-center justify-between gap-2">
                <span className="min-w-0"><span className="block truncate font-semibold">{c.course}</span><span className="block text-xs text-silver-400"><RoundLink r={c.round}>{formatShortDate(c.round.date)}</RoundLink></span></span>
                <span className="display shrink-0 text-2xl">{c.gross} <span className="text-base text-gold-400">{c.toPar === 0 ? 'E' : c.toPar > 0 ? `+${c.toPar}` : c.toPar}</span></span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-label="Counts" className="space-y-2">
        <h2 className="eyebrow text-silver-300">Counts</h2>
        <dl className="grid grid-cols-3 gap-2">
          {counts.map((c) => (
            <div key={c.id} className="row-card p-2 text-center"><dt className="text-[11px] leading-tight text-silver-400">{c.label}</dt><dd className="display text-2xl">{c.value}</dd></div>
          ))}
        </dl>
        {wins && wins.value > 0 && <p className="text-sm text-silver-300" data-testid="game-wins">Game wins: {Object.entries(room.gameWins).map(([k, n]) => `${GAME_NAMES[k] ?? k} ${n}`).join(' · ')}</p>}
        {places.length > 0 && (
          <ul className="space-y-1 text-sm text-silver-300" aria-label="Tour finishes">
            {places.filter((p) => p.place <= 3).map((p) => <li key={p.name + p.date}><span className="font-semibold text-white">{p.place === 1 ? 'Won' : p.place === 2 ? '2nd' : '3rd'}</span> · {p.name}{p.date ? ` · ${formatShortDate(p.date)}` : ''}</li>)}
          </ul>
        )}
      </section>

      <section aria-label="Streaks" className="space-y-2">
        <h2 className="eyebrow text-silver-300">Streaks</h2>
        <ul className="row-card divide-y divide-white/10 px-3">
          {room.streaks.map((s) => (
            <li key={s.id} className="flex min-h-[56px] items-center justify-between gap-2">
              <span className="min-w-0"><span className="block font-semibold">{s.label}</span>{s.streak.bestEnded && <span className="block text-xs text-silver-400">Best set {formatShortDate(s.streak.bestEnded)}</span>}</span>
              <span className="shrink-0 text-right"><span className="display block text-2xl leading-none">{s.streak.best}</span><span className="block text-xs text-silver-300">best · now {s.streak.current}</span></span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export function RecordsBoardView({ board, me }: { board: BoardRecord[]; me: string }) {
  if (!board.length) return <p className="text-silver-300">No finished rounds yet.</p>;
  return (
    <div className="grid grid-cols-1 gap-3">
      {board.map((b) => (
        <section key={b.id} aria-label={b.title} className="rounded-xl border-2 border-gold-400/70 bg-gradient-to-b from-gold-400/15 to-navy-900/40 p-3" data-testid="board-record">
          <div className="flex items-center gap-2 text-gold-400"><TrophyIcon className="h-5 w-5" /><h2 className="eyebrow text-[11px]">{b.title}</h2></div>
          <ol className="mt-2 space-y-1">
            {b.top.map((e, i) => (
              <li key={e.playerId} className={`flex items-center justify-between gap-2 ${e.playerId === me ? 'text-gold-400' : ''}`}>
                <span className="min-w-0 truncate"><span className="text-silver-400">{i + 1}.</span> <Link href={`/players/${e.playerId}/trophies`} className="font-semibold">{e.name}</Link>
                  {e.round && <span className="block truncate text-xs text-silver-400">{e.round.course} · {formatShortDate(e.round.date)}</span>}</span>
                <span className={`display shrink-0 ${i === 0 ? 'text-3xl' : 'text-xl'}`}>{e.text}</span>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
