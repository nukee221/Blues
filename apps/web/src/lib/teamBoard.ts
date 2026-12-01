import { bestBallLeaderboard, shambleLeaderboard, type PlayerCard, type StablefordTable, type TeeInfo } from '@hgt/scoring';
import { formatHandicap } from '@/lib/handicapFormat';

export type TeamPerson = {
  playerId: string;
  name: string;
  homeClub: string | null;
  photoVersion: number;
  /** Playing handicap locked in for the round. */
  playing: number;
  withdrawn: boolean;
  /** The player's card is signed. */
  signed: boolean;
};
export type TeamMemberView = { playerId: string; name: string; photoVersion: number };

/** A team's line on a best-ball board, shaped like a player's line (playerId = team id). */
export type TeamBoardRow = {
  playerId: string;
  name: string;
  homeClub: null;
  photoVersion: 0;
  members: TeamMemberView[];
  /** Playing handicaps in team order: "9,14". */
  handicaps: string;
  thru: number;
  /** Counting strokes (the event's net or gross); also in `net` so multi-round totals work. */
  gross: number;
  net: number;
  toPar: number;
  /** Shamble: the team's Stableford points (null in best ball). */
  points: number | null;
  /** Shamble: the team's counting points per hole (index = hole − 1). */
  holePoints?: (number | null)[];
  position: number;
  tied: boolean;
  signed: boolean;
  withdrawn: boolean;
};

/**
 * The round's best-ball board: one row per team, ranked by bestBallLeaderboard over the players
 * still in (or, with a `shamble` points table, by shambleLeaderboard: most points first). A team whose players have all withdrawn is listed last as WD. Players on no team
 * are left out.
 */
export function teamBoardRows(
  teams: { teamId: string; name: string; playerIds: string[] }[],
  people: TeamPerson[],
  cards: PlayerCard[],
  tee: TeeInfo,
  mode: 'gross' | 'net',
  perHole: number,
  shamble: StablefordTable | null = null,
): TeamBoardRow[] {
  const byId = new Map(people.map((p) => [p.playerId, p]));
  const inRound = teams.map((t) => ({ ...t, playerIds: t.playerIds.filter((id) => byId.has(id)) })).filter((t) => t.playerIds.length > 0);
  const active = (t: { playerIds: string[] }) => t.playerIds.filter((id) => !byId.get(id)!.withdrawn);
  const entries = inRound.filter((t) => active(t).length > 0).map((t) => ({ teamId: t.teamId, playerIds: active(t) }));
  type Ranked = { teamId: string; thru: number; strokes: number; toPar: number; points: number | null; holePoints?: (number | null)[]; position: number; tied: boolean };
  const board: Ranked[] = shamble
    ? shambleLeaderboard(entries, cards, tee, mode, perHole, shamble).map((r) => ({ ...r, strokes: 0, toPar: 0 }))
    : bestBallLeaderboard(entries, cards, tee, mode, perHole).map((r) => ({ ...r, points: null }));
  const teamOf = new Map(inRound.map((t) => [t.teamId, t]));
  const row = (t: (typeof inRound)[number], r: Ranked | null): TeamBoardRow => {
    const ps = t.playerIds.map((id) => byId.get(id)!);
    return {
      playerId: t.teamId, name: t.name, homeClub: null, photoVersion: 0,
      members: ps.map((p) => ({ playerId: p.playerId, name: p.name, photoVersion: p.photoVersion })),
      handicaps: ps.map((p) => formatHandicap(p.playing)).join(','),
      thru: r?.thru ?? 0, gross: r?.strokes ?? 0, net: r?.strokes ?? 0, toPar: r?.toPar ?? 0, points: shamble ? (r?.points ?? 0) : null,
      ...(shamble && r?.holePoints ? { holePoints: r.holePoints } : {}),
      position: r?.position ?? 0, tied: r?.tied ?? false,
      signed: ps.every((p) => p.signed || p.withdrawn),
      withdrawn: r === null,
    };
  };
  const ranked = board.map((r) => row(teamOf.get(r.teamId)!, r));
  const wd = inRound.filter((t) => active(t).length === 0).map((t) => row(t, null));
  return [...ranked, ...wd];
}
