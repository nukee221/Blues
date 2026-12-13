import Link from 'next/link';
import { Fragment } from 'react';
import type { StandingsEntry } from '@/actions/points';
import { formatPos } from '@/lib/leaderboardFormat';
import { formatPoints } from '@/lib/standings';
import { formatHandicap } from '@/lib/handicapFormat';
import { Avatar } from '@/components/Avatar';
import { getT } from '@/lib/i18nServer';

/** The season's events that awarded points, in season order (each player's byEvent carries the number). */
function eventColumns(rows: StandingsEntry[]) {
  const byNumber = new Map<number, { eventId: string; eventName: string }>();
  for (const r of rows) for (const b of r.byEvent) byNumber.set(b.eventNumber, { eventId: b.eventId, eventName: b.eventName });
  return [...byNumber.entries()].sort((a, b) => a[0] - b[0]).map(([, e]) => e);
}

// Pos and Player stay put while the event columns scroll sideways. Fixed widths keep them aligned.
const POS = 'sticky left-0 z-[1] w-12 min-w-12 bg-inherit px-2';
const PLAYER = 'sticky left-12 z-[1] w-52 min-w-52 max-w-52 bg-inherit px-2 shadow-[1px_0_0_0_rgb(255_255_255/0.12)]';

/**
 * Season standings: Pos (T on ties), Player with handicap index, Total (2 decimals), then a column
 * per event ("–" where the player did not score). Scrolls sideways on a phone. A labelled line runs
 * under the last qualifier (8th, or everyone tied at 8th). The viewer's own row is highlighted;
 * each name opens the player's per-event breakdown.
 */
export default async function StandingsTable({ rows, me, seasonId, watch = false }: { rows: StandingsEntry[]; me: string | null; seasonId?: string; /** Spectators: no player pages, no photos. */ watch?: boolean }) {
  const t = await getT();
  if (rows.length === 0) return <p className="text-silver-300">{t("No points awarded yet this season.")}</p>;
  const lastQualified = rows.reduce((at, r, i) => (r.qualified ? i : at), -1);
  const q = seasonId ? `?season=${seasonId}` : '';
  const events = eventColumns(rows);
  return (
    <div>
    <p className="pb-2 text-sm text-silver-400">
      Under each name: handicap index and home club.{events.length > 0 && <strong className="font-semibold text-gold-400"> {t("Swipe the table sideways for each event →")}</strong>}
    </p>
    <div className="-mx-5 overflow-x-auto border-y border-white/10">
      <table className="w-max min-w-full border-collapse text-base">
        <thead>
          <tr className="eyebrow border-b-2 border-gold-400/70 bg-navy-950 text-left text-silver-300">
            <th className={`${POS} py-2`}>{t("Pos")}</th>
            <th className={`${PLAYER} py-2`}>{t("Player")}</th>
            <th className="px-2 py-2 text-right">{t("Total")}</th>
            {events.map((e) => (
              <th key={e.eventId} title={e.eventName} className="max-w-28 px-2 py-2 text-right align-bottom font-sans text-xs normal-case leading-tight tracking-normal">
                {e.eventName}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const mine = r.playerId === me;
            const pts = new Map(r.byEvent.map((b) => [b.eventId, b.points]));
            return (
              <Fragment key={r.playerId}>
                <tr
                  className={`border-b border-white/10 ${mine ? 'bg-navy-600 font-semibold' : i % 2 ? 'bg-navy-900' : 'bg-navy-800'}`}
                  aria-current={mine ? 'true' : undefined}
                >
                  <td className={`${POS} display text-2xl`}>
                    <span className={r.qualified ? 'text-gold-grad' : 'text-silver-300'}>{formatPos(r.position, r.tied)}</span>
                  </td>
                  <td className={PLAYER}>
                    {watch ? (
                      <div className="flex min-h-[44px] items-center gap-2.5 py-1.5">
                      <Avatar playerId={r.playerId} name={r.name} photoVersion={watch ? 0 : r.photoVersion} size={36} />
                      <span className="min-w-0">
                        <span data-name className="block truncate font-semibold text-white underline-offset-2 group-hover:underline">{r.name}</span>
                        <span className="flex items-center gap-1.5 text-xs font-normal tabular-nums text-silver-400">
                          <span data-index title={t("Handicap index")}>{formatHandicap(r.handicapIndex)}</span>
                          {r.homeClub && <span className="truncate">· {r.homeClub}</span>}
                          {mine && <span className="shrink-0 rounded bg-gold-400 px-1.5 font-bold text-navy-950">{t("You")}</span>}
                        </span>
                      </span>
                      </div>
                    ) : (
                    <Link
                      href={`/standings/${r.playerId}${q}`}
                      aria-label={r.name}
                      className="group flex min-h-[44px] items-center gap-2.5 py-1.5"
                    >
                      <Avatar playerId={r.playerId} name={r.name} photoVersion={watch ? 0 : r.photoVersion} size={36} />
                      <span className="min-w-0">
                        <span data-name className="block truncate font-semibold text-white underline-offset-2 group-hover:underline">{r.name}</span>
                        <span className="flex items-center gap-1.5 text-xs font-normal tabular-nums text-silver-400">
                          <span data-index title={t("Handicap index")}>{formatHandicap(r.handicapIndex)}</span>
                          {r.homeClub && <span className="truncate">· {r.homeClub}</span>}
                          {mine && <span className="shrink-0 rounded bg-gold-400 px-1.5 font-bold text-navy-950">{t("You")}</span>}
                        </span>
                      </span>
                    </Link>
                    )}
                  </td>
                  <td className="px-3 text-right text-lg font-bold tabular-nums text-white">{formatPoints(r.total)}</td>
                  {events.map((e) => {
                    const p = pts.get(e.eventId);
                    return (
                      <td key={e.eventId} className={`px-2 text-right tabular-nums ${p === undefined ? 'text-silver-400/60' : 'text-silver-300'}`}>
                        {p === undefined ? '–' : formatPoints(p)}
                      </td>
                    );
                  })}
                </tr>
                {i === lastQualified && (
                  <tr data-testid="championship-cut">
                    <td colSpan={3 + events.length} className="border-y-2 border-brandred-500 bg-brandred-600 py-1.5">
                      <span className="eyebrow sticky left-0 px-3 text-white">{t("Season Championship cut")}</span>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
    </div>
  );
}
