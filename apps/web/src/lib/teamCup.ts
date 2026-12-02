import type { SqEvent } from '@/lib/squabbitCsv';
import type { SqTeam } from '@/lib/squabbitTeams';
import { parsePlaces } from '@/lib/placesList';

/**
 * Team cups (the Hackers Cup, Ryder Cup style; Batch 4 step 6c). Past cups come from the commissioner's score sheets
 * (typed in: two teams, their players and the final score) or from Squabbit's "Ryder Cup" table. Either way the
 * winning team's players get `win` season points and the losing team's `lose` (150 / 50 in past seasons); a tie
 * shares them. With no score, the team listed first is the winner. Pure: no database.
 */

export type CupSheet = {
  title: string;
  date: string | null;
  /** 'cup' (default): two teams and the score. 'places': an individual event's places only (e.g. the 2023 Masters, kept in TheGrint). */
  kind?: 'cup' | 'places';
  teams: { name: string; score: number | null; players: string }[];
  /** kind 'places': one player a line, "1st Josh Uberroth", "T3 Matt Bowen" (see placesList). */
  places?: string;
};

/** "Shannon Hagarty, Adam Kim\nJessie Mitchell" -> names, trimmed, each once. */
export function splitNames(text: string): string[] {
  const out: string[] = [];
  for (const n of text.split(/[\n,;]+/).map((x) => x.trim().replace(/\s+/g, ' ')).filter(Boolean)) if (!out.some((o) => o.toLowerCase() === n.toLowerCase())) out.push(n);
  return out;
}

/** A typed-in sheet as the importer reads a Squabbit file: one "Ryder Cup" team table, no scorecards. */
export function cupEvent(s: CupSheet): SqEvent {
  if (s.kind === 'places') {
    const { places } = parsePlaces(s.places ?? '');
    return { title: s.title.trim(), date: s.date, players: places.map((p) => ({ name: p.name, index: null })), tables: [{ name: 'Places', header: ['Player', 'Place'], rows: places.map((p) => [p.name, String(p.position)]) }], rounds: [] };
  }
  const rows: string[][] = [];
  for (const t of s.teams) {
    rows.push([t.name.trim(), '', t.score == null ? '' : String(t.score)]);
    for (const n of splitNames(t.players)) rows.push(['', n, '']);
  }
  const players = s.teams.flatMap((t) => splitNames(t.players)).map((name) => ({ name, index: null }));
  return { title: s.title.trim(), date: s.date, players, tables: [{ name: 'Ryder Cup', header: ['Team', 'Player', 'Total'], rows }], rounds: [] };
}

/** Season points per player: the winning team `win`, the losing team `lose`, a tie (equal scores) the average. */
export function cupAwards(teams: (SqTeam & { score: number | null })[], win: number, lose: number): { name: string; points: number }[] {
  if (teams.length !== 2) return [];
  const [a, b] = teams as [SqTeam & { score: number | null }, SqTeam & { score: number | null }];
  const known = a.score != null && b.score != null;
  const tie = known && a.score === b.score;
  const aWins = !known || a.score! > b.score!;
  const pts = (first: boolean) => (tie ? (win + lose) / 2 : first === aWins ? win : lose);
  return [...a.members.map((name) => ({ name, points: pts(true) })), ...b.members.map((name) => ({ name, points: pts(false) }))];
}
