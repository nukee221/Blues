'use client';
import { useEffect, useRef, useState } from 'react';
import { getTvBoard, type TvBoard } from '@/actions/leaderboard';
import { formatPos, formatThru, formatToPar } from '@/lib/leaderboardFormat';

const REFRESH_MS = 30_000;
const SPEED_PX = 1; // per tick
const TICK_MS = 40;
const PAUSE_MS = 5_000;

type Line = { key: string; pos: string; name: string; sub: string | null; thru: string; score: string; good: boolean };

/** Big rows; scrolls slowly when the list is taller than the screen, pausing at the top and bottom. */
export default function TvBoardLive({ token, initial }: { token: string; initial: TvBoard }) {
  const [tv, setTv] = useState(initial);
  const [clock, setClock] = useState('');
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = setInterval(async () => {
      const r = await getTvBoard(token).catch(() => null);
      if (r?.ok) setTv(r.data);
    }, REFRESH_MS);
    return () => clearInterval(t);
  }, [token]);

  useEffect(() => {
    const tick = () => setClock(new Date().toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' }));
    tick();
    const t = setInterval(tick, 15_000);
    return () => clearInterval(t);
  }, []);

  // Auto-scroll: down slowly, pause at the bottom, jump to the top, pause, repeat.
  useEffect(() => {
    let wait = Date.now() + PAUSE_MS;
    const t = setInterval(() => {
      const el = box.current;
      if (!el || Date.now() < wait) return;
      if (el.scrollHeight <= el.clientHeight + 2) return;
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 2) {
        wait = Date.now() + PAUSE_MS;
        setTimeout(() => {
          if (box.current) box.current.scrollTop = 0;
          wait = Date.now() + PAUSE_MS;
        }, PAUSE_MS);
        return;
      }
      el.scrollTop += SPEED_PX;
    }, TICK_MS);
    return () => clearInterval(t);
  }, []);

  const lines: Line[] = [];
  let title = '';
  let scoreHead = 'To par';
  if (tv.kind === 'round') {
    const b = tv.board;
    const points = b.scoring === 'stableford' || b.scoring === 'quota' || b.scoring === 'shamble';
    scoreHead = b.scoring === 'quota' ? '+/−' : points ? 'Pts' : 'To par';
    title = `Round ${b.roundNumber}`;
    for (const r of b.rows) {
      lines.push({
        key: r.playerId,
        pos: r.withdrawn ? 'WD' : r.thru === 0 ? '–' : formatPos(r.position, r.tied),
        name: r.name,
        sub: r.handicaps ? `Hcp ${r.handicaps}` : r.homeClub,
        thru: r.withdrawn ? '' : formatThru(r.thru),
        score: r.thru === 0 ? '–' : b.scoring === 'quota' ? ((r.points ?? 0) > 0 ? `+${r.points}` : String(r.points ?? 0)) : points ? String(r.points ?? 0) : formatToPar(r.toPar),
        good: r.thru > 0 && !points && r.toPar < 0,
      });
    }
  } else {
    const b = tv.board;
    const points = b.scoring === 'stableford' || b.scoring === 'quota' || b.scoring === 'shamble';
    scoreHead = points ? 'Pts' : 'To par';
    title = `Total · ${b.roundNumbers.length} rounds`;
    for (const r of b.rows) {
      lines.push({
        key: r.playerId,
        pos: r.withdrawn ? 'WD' : r.position === 0 ? '–' : formatPos(r.position, r.tied),
        name: r.name,
        sub: r.handicaps ? `Hcp ${r.handicaps}` : r.homeClub,
        thru: r.started ? formatThru(r.thru) : '',
        score: r.started ? (points ? String(r.points) : formatToPar(r.toPar)) : '–',
        good: r.started && !points && r.toPar < 0,
      });
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-navy-950 text-white">
      <header className="flex items-end justify-between gap-4 border-b-4 border-gold-400 px-[3vw] pb-[1.5vh] pt-[2.5vh]">
        <div className="min-w-0">
          <p className="eyebrow text-[1.6vw] text-gold-400">Huntsville Golf Tour · {title}</p>
          <h1 className="display truncate text-[5vw] leading-none">{tv.eventName}</h1>
        </div>
        <p className="display shrink-0 text-[3vw] text-silver-300">{clock}</p>
      </header>
      <div className="grid grid-cols-[8vw_1fr_10vw_12vw] bg-navy-900 px-[3vw] py-[1vh] font-label text-[1.6vw] font-semibold uppercase tracking-widest text-silver-300">
        <span>Pos</span>
        <span>Player</span>
        <span className="text-right">Thru</span>
        <span className="text-right">{scoreHead}</span>
      </div>
      <div ref={box} className="flex-1 overflow-hidden" aria-label="Leaderboard">
        {lines.length === 0 && <p className="p-[3vw] text-[2.5vw] text-silver-300">No scores yet.</p>}
        <ol>
          {lines.map((l, i) => (
            <li key={l.key} className={`grid grid-cols-[8vw_1fr_10vw_12vw] items-center border-b border-white/10 px-[3vw] py-[1.2vh] ${i % 2 ? 'bg-navy-900' : 'bg-navy-800'}`}>
              <span className={`display text-[3.4vw] ${i < 3 && l.pos !== '–' && l.pos !== 'WD' ? 'text-gold-grad' : 'text-silver-300'}`}>{l.pos}</span>
              <span className="min-w-0">
                <span className="block truncate text-[2.8vw] font-semibold leading-tight">{l.name}</span>
                {l.sub && <span className="block truncate text-[1.5vw] text-silver-400">{l.sub}</span>}
              </span>
              <span className="text-right text-[2.4vw] tabular-nums text-silver-300">{l.thru}</span>
              <span className={`text-right text-[3.4vw] font-bold tabular-nums ${l.good ? 'text-gold-400' : 'text-white'}`}>{l.score}</span>
            </li>
          ))}
        </ol>
      </div>
      <p className="px-[3vw] py-[0.8vh] text-right text-[1.2vw] text-silver-400">Updates every 30 seconds</p>
    </div>
  );
}
