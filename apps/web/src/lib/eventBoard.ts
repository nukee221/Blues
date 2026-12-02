import type { TeamMemberView } from '@/lib/teamBoard';

/** One player's line in one round, as the round leaderboard gives it. */
export type RoundRow = {
  playerId: string;
  name: string;
  homeClub: string | null;
  photoVersion: number;
  thru: number;
  toPar: number;
  gross: number;
  net: number;
  withdrawn: boolean;
  /** Stableford points (null in stroke play). */
  points?: number | null;
  /** Best ball: the row is a team (playerId = team id). */
  members?: TeamMemberView[];
  handicaps?: string;
};
/** holes: what finishes the round (fewer when rain-shortened, 0043); 18 when left out. */
export type RoundRows = { roundNumber: number; rows: RoundRow[]; holes?: number };

export type EventRow = {
  playerId: string;
  name: string;
  homeClub: string | null;
  photoVersion: number;
  /** Strokes (net or gross, the event's mode) per round in round order; null until that round is finished. */
  rounds: (number | null)[];
  /** Strokes over the finished rounds. */
  total: number;
  /** To par over every hole played in the event. */
  toPar: number;
  /** Stableford: points over every hole played; round columns then hold each finished round's points. */
  points: number;
  /** Holes played in the round being played (the latest round the player has started). */
  thru: number;
  currentRound: number | null;
  started: boolean;
  withdrawn: boolean;
  /** 0 = no position (not started, or withdrawn). */
  position: number;
  tied: boolean;
  /** Best ball: the team's players and playing handicaps (latest round). */
  members?: TeamMemberView[];
  handicaps?: string;
};

const HOLES = 18;

/**
 * The event leaderboard of a multi-round stroke event (e.g. the 36-hole Masters): everyone ranked by
 * total to par over all holes played so far, ties sharing a position. Not started and withdrawn
 * players are listed after, without a position.
 */
export function eventBoard(rounds: RoundRows[], mode: 'gross' | 'net', scoring: 'strokes' | 'stableford' | 'quota' = 'strokes'): EventRow[] {
  // Stableford points and quota results (points − quota) both rank highest first.
  const sf = scoring !== 'strokes';
  const ordered = [...rounds].sort((a, b) => a.roundNumber - b.roundNumber);
  const byPlayer = new Map<string, EventRow>();
  ordered.forEach((round, i) => {
    for (const row of round.rows) {
      let e = byPlayer.get(row.playerId);
      if (!e) {
        e = {
          playerId: row.playerId, name: row.name, homeClub: row.homeClub, photoVersion: row.photoVersion,
          rounds: ordered.map(() => null), total: 0, toPar: 0, points: 0, thru: 0, currentRound: null,
          started: false, withdrawn: false, position: 0, tied: false,
        };
        byPlayer.set(row.playerId, e);
      }
      if (row.members) {
        e.members = row.members;
        e.handicaps = row.handicaps;
      }
      if (row.withdrawn) e.withdrawn = true;
      if (row.thru === 0) continue;
      e.started = true;
      e.toPar += row.toPar;
      e.points += row.points ?? 0;
      e.thru = row.thru;
      e.currentRound = round.roundNumber;
      if (row.thru >= (round.holes ?? HOLES)) {
        const strokes = sf ? (row.points ?? 0) : mode === 'net' ? row.net : row.gross;
        e.rounds[i] = strokes;
        e.total += strokes;
      }
    }
  });
  const all = [...byPlayer.values()];
  const ranked = all.filter((e) => e.started && !e.withdrawn).sort((a, b) => (sf ? b.points - a.points : a.toPar - b.toPar) || a.name.localeCompare(b.name));
  ranked.forEach((e, i) => {
    const prev = ranked[i - 1];
    if (prev && (sf ? prev.points === e.points : prev.toPar === e.toPar)) {
      e.position = prev.position;
      e.tied = prev.tied = true;
    } else e.position = i + 1;
  });
  const rest = all.filter((e) => !e.started && !e.withdrawn).sort((a, b) => a.name.localeCompare(b.name));
  const wd = all.filter((e) => e.withdrawn).sort((a, b) => a.name.localeCompare(b.name));
  return [...ranked, ...rest, ...wd];
}
