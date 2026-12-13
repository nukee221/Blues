'use client';
import { Avatar } from '@/components/Avatar';
import { TeamAvatars, TeamName } from '@/components/TeamAvatars';
import HolePointsGrid from '@/components/HolePointsGrid';
import ScoreCardGrid from '@/components/ScoreCardGrid';
import FollowingStrip from '@/components/FollowingStrip';
import FlightTabs from '@/components/FlightTabs';
import { flightRows } from '@/lib/flights';
import { isFollowed } from '@/lib/followStrip';
import { useWatchFollows } from '@/lib/watchFollows';
import { useEffect, useRef, useState } from 'react';
import { watchScores } from '@/lib/liveScores';
import { holesLabel } from '@/lib/roundHoles';
import { getRoundLeaderboard, getWatchRound, type RoundLeaderboard } from '@/actions/leaderboard';
import { formatPos, formatThru, formatToPar } from '@/lib/leaderboardFormat';
import { throttle } from '@/lib/throttle';
import { useT } from '@/components/LangProvider';
import { everyOnScreen } from '@/lib/poll';

const THROTTLE_MS = 2000; // at most one re-query per 2 s
const POLL_MS = 20_000; // fallback when realtime is unavailable

export default function Live({ roundId, initial, watch = false, account = null }: { roundId: string; initial: RoundLeaderboard; /** Public Watch page: no sign-in, polls, stars kept on the phone. */ watch?: boolean; /** Signed-in spectator's saved follows (stars saved to the account). */ account?: string[] | null }) {
  const t = useT();
  const [board, setBoard] = useState(initial);
  const [flight, setFlight] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  /** The row whose hole-by-hole points are open (points formats). */
  const [open, setOpen] = useState<string | null>(null);
  const inflight = useRef(false);

  useEffect(() => {
    let alive = true;
    async function refresh() {
      if (inflight.current) return;
      inflight.current = true;
      try {
        const r = await (watch ? getWatchRound : getRoundLeaderboard)(roundId);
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
    const unwatch = watch ? () => {} : watchScores(`leaderboard-${roundId}`, () => throttled.call());
    const stopPoll = everyOnScreen(() => throttled.call(), POLL_MS);
    return () => {
      alive = false;
      throttled.cancel();
      stopPoll();
      unwatch();
    };
  }, [roundId, watch]);

  const { mode } = board;
  // A flight shows only its players, placed among themselves (no play-in cut line).
  const rows = flight ? flightRows(board.rows, board.flights ?? {}, flight) : board.rows;
  const cutLine = flight ? null : board.cutLine;
  const active = rows.filter((r) => !r.withdrawn);
  // Finished = every counted hole in (fewer on a rain-shortened round, 0043).
  const projected = active.some((r) => r.thru < (board.holesCounted?.length || 18));
  const lineAfter = cutLine !== null && active.length > cutLine ? cutLine : null;
  const net = mode === 'net';
  const quota = board.scoring === 'quota';
  const shamble = board.scoring === 'shamble';
  const sf = board.scoring === 'stableford' || quota || shamble;
  const watchFollows = useWatchFollows(account);
  const followSet = new Set(watch ? watchFollows.ids : (board.following ?? []));
  const scoreText = (r: (typeof rows)[number]) => (r.thru === 0 ? '-' : quota ? signed(r.points ?? 0) : sf ? String(r.points) : formatToPar(r.toPar));
  const followed = rows.filter((r) => !r.withdrawn && isFollowed(r, followSet));
  /** A row opens to its scorecard (points by hole in points formats) and who the player played with. */
  const tappable = (r: (typeof rows)[number]) => r.thru > 0 && ((!!r.holePoints && board.parPoints != null) || (!!r.card && !r.members));
  const tapHint = rows.some((r) => tappable(r));
  const teams = board.scoring === 'best_ball' || shamble;
  const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0');

  return (
    <div>
      <p className="mb-2 text-sm text-silver-300">
        {quota ? t("Quota (points vs 36 − handicap)") : `${t(net ? 'Net' : 'Gross')} ${t(shamble ? 'shamble (teams, most points)' : teams ? 'best ball (teams)' : sf ? 'Stableford (most points)' : 'stroke play')}`} · {t('updates live')}{stale ? t(" · connection lost, retrying") : ''}{tapHint ? (sf ? t(' · tap a name for points by hole') : t(' · tap a name for their scorecard')) : ''}
      </p>
      {board.suspended && <p role="status" className="mb-2 rounded border-l-4 border-gold-400 bg-navy-800 p-2 font-semibold text-gold-400">{t("Play is suspended. Scores resume where each group stopped.")}</p>}
      {board.holesCounted && <p className="mb-2 rounded border-l-4 border-gold-400 bg-navy-800 p-2 text-sm text-white">Shortened round: {holesLabel(board.holesCounted)} count.</p>}
      <FlightTabs flights={board.flights} value={flight} onChange={setFlight} />
      <div className="mb-3">
        <FollowingStrip items={followed.map((r) => ({ key: r.playerId, pos: r.thru === 0 ? '-' : formatPos(r.position, r.tied), name: r.name, score: scoreText(r), thru: formatThru(r.thru) }))} />
      </div>
      {rows.length === 0 ? (
        <p className="text-silver-300">{teams ? t("No teams in this round yet.") : t("No players in this round yet.")}</p>
      ) : (
        <div className="-mx-5 border-y border-white/10">
        <table className="w-full border-collapse text-base">
          <thead>
            <tr className="border-b-2 border-gold-400/70 bg-navy-950 text-left font-label text-xs font-semibold uppercase tracking-wider text-silver-300">
              <th className="px-2 py-2">{t("Pos")}</th>
              <th className="px-2 py-2">{teams ? 'Team' : 'Player'}</th>
              <th className="px-1.5 py-2 text-right">{t("Thru")}</th>
              <th className="whitespace-nowrap px-1.5 py-2 text-right">{quota ? '+/−' : sf ? 'Pts' : teams ? t("To par") : net ? 'Net' : t("To par")}</th>
              {!shamble && <th className="px-1.5 py-2 text-right">{teams ? 'Score' : 'Gross'}</th>}
              <th className="w-6 px-1 py-2 text-center"><span className="sr-only">{t("Signed")}</span></th>
                {watch && <th className="w-11 px-1 py-2 text-center"><span className="sr-only">{t("Follow")}</span></th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <RowWithCut key={r.playerId} showLine={lineAfter === i} n={cutLine} projected={projected}>
                <tr className={`min-h-[44px] border-b border-white/10 ${r.advancing ? 'bg-navy-600' : i % 2 ? 'bg-navy-900' : 'bg-navy-800'}`}>
                  <td className="display px-2 py-3 text-2xl">
                    <span className={!r.withdrawn && r.thru > 0 && (r.advancing || r.position <= 3) ? 'text-gold-grad' : 'text-silver-300'}>
                      {r.withdrawn ? 'WD' : r.thru === 0 ? '-' : formatPos(r.position, r.tied)}
                    </span>
                  </td>
                  <td className="w-full max-w-0 px-2 py-2 font-semibold text-white">
                    <span
                      className={`flex min-w-0 items-center gap-2 ${tappable(r) ? 'cursor-pointer' : ''}`}
                      {...(tappable(r)
                        ? {
                            role: 'button',
                            tabIndex: 0,
                            'aria-expanded': open === r.playerId,
                            'aria-label': `${r.name}: ${open === r.playerId ? 'hide' : 'show'} ${r.holePoints && board.parPoints != null ? 'points by hole' : 'scorecard'}`,
                            onClick: () => setOpen(open === r.playerId ? null : r.playerId),
                            onKeyDown: (e: React.KeyboardEvent) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setOpen(open === r.playerId ? null : r.playerId);
                              }
                            },
                          }
                        : {})}
                    >
                      {r.members ? <TeamAvatars members={r.members} /> : <Avatar playerId={r.playerId} name={r.name} photoVersion={r.photoVersion} size={32} />}
                      <span className="min-w-0">
                        <span className={`block ${r.members ? 'leading-tight' : 'truncate'}`}>
                          {r.members ? <TeamName name={r.name} /> : r.name}
                          {isFollowed(r, followSet) && <span aria-label={t("Following")} className="ml-1 text-gold-400">★</span>}
                        </span>
                        {/* Under the name, so it isn't cut off with a long name (walk-through, 2026-12-13). */}
                        {r.advancing && <span className="mt-0.5 inline-block rounded bg-gold-400 px-1.5 py-0.5 font-label text-[11px] font-bold uppercase leading-none tracking-wider text-navy-950">{t("Advancing")}</span>}
                        {r.handicaps !== undefined ? (
                          <span className="block truncate text-xs font-normal text-silver-400">Hcp {r.handicaps}</span>
                        ) : quota && r.quota !== null ? (
                          <span className="block truncate text-xs font-normal text-silver-400">Quota {r.quota} · {r.quotaPoints ?? 0} pts</span>
                        ) : (
                          r.homeClub && <span className="block truncate text-xs font-normal text-silver-400">{r.homeClub}</span>
                        )}
                      </span>
                    </span>
                  </td>
                  <td className="px-1.5 py-3 text-right tabular-nums text-silver-300">{formatThru(r.thru)}</td>
                  <td className={`px-1.5 py-3 text-right text-lg font-bold tabular-nums ${r.thru > 0 && !sf && r.toPar < 0 ? 'text-gold-400' : 'text-white'}`}>{r.thru === 0 ? '-' : quota ? signed(r.points ?? 0) : sf ? r.points : formatToPar(r.toPar)}</td>
                  {!shamble && <td className="px-1.5 py-3 text-right tabular-nums text-silver-300">{r.thru === 0 ? '-' : r.gross}</td>}
                  <td className="w-6 px-1 py-3 text-center font-bold text-gold-400" aria-label={r.signed ? t("Card signed") : undefined}>{r.signed ? '✓' : ''}</td>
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
                {open === r.playerId && tappable(r) && (
                  <tr className="border-b border-white/10 bg-navy-900">
                    <td colSpan={watch ? 7 : 6} className="px-2 py-2">
                      {r.holePoints && board.parPoints != null
                        ? <HolePointsGrid holePoints={r.holePoints} parPoints={board.parPoints} label={r.name} />
                        : <ScoreCardGrid gross={r.card!} pars={board.pars ?? []} label={r.name} />}
                      {r.playedWith && r.playedWith.length > 0 && <p className="mt-1 text-sm text-silver-300">Played with {r.playedWith.join(', ')}</p>}
                    </td>
                  </tr>
                )}
              </RowWithCut>
            ))}
          </tbody>
        </table>
        </div>
      )}
    </div>
  );
}

/** Renders the cut-line row (above the child row's table row) when `showLine`. */
function RowWithCut({ showLine, n, projected, children }: { showLine: boolean; n: number | null; projected: boolean; children: React.ReactNode }) {
  const t = useT();
  return (
    <>
      {showLine && (
        <tr data-testid="cut-line">
          <td colSpan={6} className="eyebrow border-y-2 border-dashed border-gold-400 bg-navy-950 px-2 py-2 text-center text-gold-400">
            Top {n} advance{projected ? ' (projected)' : ''}
          </td>
        </tr>
      )}
      {children}
    </>
  );
}
