'use client';
import { Avatar } from '@/components/Avatar';
import { TeamAvatars, TeamName } from '@/components/TeamAvatars';
import FollowingStrip from '@/components/FollowingStrip';
import FlightTabs from '@/components/FlightTabs';
import { flightRows } from '@/lib/flights';
import { isFollowed } from '@/lib/followStrip';
import { useWatchFollows } from '@/lib/watchFollows';
import { useEffect, useRef, useState } from 'react';
import { createBrowserClient } from '@/lib/supabase/browser';
import { getEventLeaderboard, getWatchEvent, type EventLeaderboard } from '@/actions/leaderboard';
import { formatPos, formatThru, formatToPar } from '@/lib/leaderboardFormat';
import { throttle } from '@/lib/throttle';

const THROTTLE_MS = 2000;

/** "Casey Reynolds" -> "C. Reynolds", so names fit beside the round columns. */
export function shortName(name: string): string {
  const parts = name.trim().split(/\s+/);
  return parts.length < 2 ? name : `${parts[0]![0]}. ${parts.slice(1).join(' ')}`;
}
const POLL_MS = 20_000;

/** The whole-event board (Total tab) of a multi-round event, live like the round board. */
export default function EventLive({ eventId, initial, watch = false, account = null }: { eventId: string; initial: EventLeaderboard; /** Public Watch page: no sign-in, polls, stars kept on the phone. */ watch?: boolean; /** Signed-in spectator's saved follows (stars saved to the account). */ account?: string[] | null }) {
  const [board, setBoard] = useState(initial);
  const [flight, setFlight] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const inflight = useRef(false);

  useEffect(() => {
    let alive = true;
    async function refresh() {
      if (inflight.current) return;
      inflight.current = true;
      try {
        const r = await (watch ? getWatchEvent : getEventLeaderboard)(eventId);
        if (!alive) return;
        if (r.ok) {
          setBoard(r.data);
          setStale(false);
        } else setStale(true);
      } catch {
        if (alive) setStale(true);
      } finally {
        inflight.current = false;
      }
    }
    const throttled = throttle(() => void refresh(), THROTTLE_MS);
    // Signed-out spectators have no realtime access: the poll keeps their board fresh.
    const supabase = watch ? null : createBrowserClient();
    const channel = supabase
      ?.channel(`event-board-${eventId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'scores' }, () => throttled.call())
      .subscribe();
    const poll = setInterval(() => throttled.call(), POLL_MS);
    return () => {
      alive = false;
      throttled.cancel();
      clearInterval(poll);
      if (supabase && channel) void supabase.removeChannel(channel);
    };
  }, [eventId, watch]);

  const { mode, roundNumbers } = board;
  // A flight shows only its players, placed among themselves.
  const rows = flight ? flightRows(board.rows, board.flights ?? {}, flight) : board.rows;
  const quota = board.scoring === 'quota';
  const shamble = board.scoring === 'shamble';
  const sf = board.scoring === 'stableford' || quota || shamble;
  const teams = board.scoring === 'best_ball' || shamble;
  const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0');
  const show = (n: number) => (quota ? signed(n) : String(n));
  const th = 'px-1.5 py-2 text-right';
  const watchFollows = useWatchFollows(account);
  const followSet = new Set(watch ? watchFollows.ids : (board.following ?? []));
  const followed = rows.filter((r) => !r.withdrawn && isFollowed(r, followSet));
  return (
    <div>
      <p className="mb-2 text-sm text-silver-300">
        {quota ? 'Quota' : `${mode === 'net' ? 'Net' : 'Gross'} ${shamble ? 'shamble' : teams ? 'best ball (teams)' : sf ? 'Stableford' : 'stroke play'}`} · {roundNumbers.length} rounds{board.bestOnly ? ' · only the best round counts' : ''} · updates live{stale ? ' · connection lost, retrying' : ''}
      </p>
      <FlightTabs flights={board.flights} value={flight} onChange={setFlight} />
      <div className="mb-3">
        <FollowingStrip items={followed.map((r) => ({ key: r.playerId, pos: r.position === 0 ? '-' : formatPos(r.position, r.tied), name: r.name, score: r.started ? (sf ? show(r.points) : formatToPar(r.toPar)) : '-', thru: r.started ? formatThru(r.thru) : '-' }))} />
      </div>
      {rows.length === 0 ? (
        <p className="text-silver-300">{teams ? 'No teams yet.' : 'No players yet.'}</p>
      ) : (
        <div className="-mx-5 border-y border-white/10">
          <table className="w-full border-collapse text-base">
            <thead>
              <tr className="border-b-2 border-gold-400/70 bg-navy-950 text-left font-label text-xs font-semibold uppercase tracking-wider text-silver-300">
                <th className="px-2 py-2">Pos</th>
                <th className="px-2 py-2">{teams ? 'Team' : 'Player'}</th>
                <th className={th}>Thru</th>
                <th className={`${th} whitespace-nowrap`}>{quota ? '+/−' : sf ? 'Pts' : 'To par'}</th>
                {roundNumbers.map((n) => (
                  <th key={n} className={th}>R{n}</th>
                ))}
                <th className={th}>{board.bestOnly ? 'Best' : 'Tot'}</th>
                {watch && <th className="w-11 px-1 py-2 text-center"><span className="sr-only">Follow</span></th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.playerId} className={`border-b border-white/10 ${i % 2 ? 'bg-navy-900' : 'bg-navy-800'}`}>
                  <td className="display px-2 py-3 text-2xl">
                    <span className={r.position > 0 && r.position <= 3 ? 'text-gold-grad' : 'text-silver-300'}>
                      {r.withdrawn ? 'WD' : r.position === 0 ? '-' : formatPos(r.position, r.tied)}
                    </span>
                  </td>
                  <td className="w-full max-w-0 px-2 py-2 font-semibold text-white">
                    <span className="flex min-w-0 items-center gap-2">
                      {r.members ? <TeamAvatars members={r.members} /> : <Avatar playerId={r.playerId} name={r.name} photoVersion={r.photoVersion} size={32} />}
                      <span className="min-w-0">
                        <span className={`block ${r.members ? 'break-words leading-tight' : 'truncate'}`} title={r.name}>{r.members ? <TeamName name={r.name} /> : shortName(r.name)}{isFollowed(r, followSet) && <span aria-label="Following" className="ml-1 text-gold-400">★</span>}</span>
                        {r.handicaps !== undefined ? (
                          <span className="block truncate text-xs font-normal text-silver-400">Hcp {r.handicaps}</span>
                        ) : (
                          r.homeClub && <span className="block truncate text-xs font-normal text-silver-400">{r.homeClub}</span>
                        )}
                      </span>
                    </span>
                  </td>
                  <td className="px-1.5 py-3 text-right tabular-nums text-silver-300">
                    {r.started ? formatThru(r.thru) : '-'}
                  </td>
                  <td className={`px-1.5 py-3 text-right text-lg font-bold tabular-nums ${r.started && !sf && r.toPar < 0 ? 'text-gold-400' : 'text-white'}`}>
                    {r.started ? (sf ? show(r.points) : formatToPar(r.toPar)) : '-'}
                  </td>
                  {r.rounds.map((s, k) => (
                    <td key={k} className={`px-1.5 py-3 text-right tabular-nums ${board.bestOnly && r.best === k ? 'font-bold text-gold-400' : 'text-silver-300'}`}>{s === null ? '-' : show(s)}</td>
                  ))}
                  <td className="px-1.5 py-3 text-right font-semibold tabular-nums text-white">{(board.bestOnly ? r.best != null : r.rounds.every((x) => x !== null)) ? show(r.total) : '-'}</td>
                  {watch && (
                    <td className="w-11 px-1 py-1 text-center">
                      {!r.members && (
                        <button type="button" onClick={() => watchFollows.toggle(r.playerId)} aria-pressed={followSet.has(r.playerId)} aria-label={`${followSet.has(r.playerId) ? 'Unfollow' : 'Follow'} ${r.name}`}
                          className={`h-11 w-10 text-2xl ${followSet.has(r.playerId) ? 'text-gold-400' : 'text-silver-400'}`}>
                          {followSet.has(r.playerId) ? '★' : '☆'}
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-2 text-xs text-silver-400">Round columns show {quota ? 'each round’s result against quota' : sf ? `${shamble ? 'team ' : ''}points`   : `${mode === 'net' ? 'net' : 'gross'} ${teams ? 'team ' : ''}strokes`} once a round is finished; {board.bestOnly ? 'Best is the round that counts (in gold).' : 'Tot once every round is.'}</p>
    </div>
  );
}
