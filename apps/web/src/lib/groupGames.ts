/**
 * Other groups (Stephen, 2026-12-07; 0084, 0085): one line per game a group is playing, and its last hole's best
 * score, for the groups out at the same course the same day. Pure (tested).
 */
import type { HoleInfo } from '@hgt/scoring';
import { stablefordBoard, type StablefordSettings } from '@/lib/games/stableford';
import { skinsBoard, type SkinsSettings } from '@/lib/games/skins';
import { betText, nassauBoard, type NassauSettings } from '@/lib/games/nassau';
import { bestBallBoard, type BestBallSettings } from '@/lib/games/bestBall';
import { scrambleBoard, type ScrambleScores, type ScrambleSettings } from '@/lib/games/scramble';
import { wolfBoard, type WolfSettings } from '@/lib/games/wolf';
import { vegasBoard, type VegasSettings } from '@/lib/games/vegas';
import { shambleBoard, type ShambleSettings } from '@/lib/games/shamble';
import { GAME_NAMES } from '@/lib/games/winners';
import { rankIn, strokesOn } from '@/lib/casualRound';

type P = { id: string; name: string };
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
const toPar = (n: number) => (n === 0 ? 'E' : signed(n));
const both = (names: string[]) => names.join(' & ');
const ORDER = ['skins', 'nassau', 'best_ball', 'wolf', 'vegas', 'stableford', 'shamble', 'scramble'];

/** "Skins: Sam 3, Lee 1 · 2 carried", "Wolf: Sam +4, Lee −2", "Best ball: Sam & Lee 2 up thru 6" … */
export function gameLine(kind: string, settings: unknown, holes: HoleInfo[], players: P[], scores: Record<string, (number | null)[]>, scramble?: ScrambleScores): string | null {
  const name = (id: string) => players.find((p) => p.id === id)?.name ?? 'Player';
  const ids = players.map((p) => ({ id: p.id }));
  const title = GAME_NAMES[kind] ?? kind;
  const ranked = (vals: Record<string, number>, show: (n: number) => string) =>
    Object.entries(vals).sort((a, b) => b[1] - a[1]).map(([id, v]) => `${name(id)} ${show(v)}`).join(', ');
  switch (kind) {
    case 'skins': {
      const r = skinsBoard(holes, ids, scores, settings as SkinsSettings);
      const won = Object.fromEntries(Object.entries(r.won).filter(([, v]) => v > 0));
      const parts = [Object.keys(won).length ? ranked(won, String) : 'no skins yet', r.carried ? `${r.carried} carried` : null].filter(Boolean);
      return `${title}: ${parts.join(' · ')}`;
    }
    case 'nassau': {
      const s = settings as NassauSettings;
      const pairs = nassauBoard(holes, ids, scores, s);
      if (!pairs.length) return null;
      const one = pairs.slice(0, 2).map((pr) => {
        const bets = pr.bets.filter((b) => b.thru > 0 && b.name !== 'Press').map((b) => `${b.name} ${b.status === 0 ? 'all square' : `${name(b.status > 0 ? pr.a : pr.b)} ${betText(b.status, s.format)}`}`);
        return `${name(pr.a)} v ${name(pr.b)}: ${bets.length ? bets.join(', ') : 'not started'}`;
      });
      return `${title}: ${one.join(' · ')}${pairs.length > 2 ? ` · +${pairs.length - 2} more` : ''}`;
    }
    case 'best_ball': {
      const s = settings as BestBallSettings;
      const r = bestBallBoard(holes, ids, scores, s);
      if (!r.thru) return `${title}: ${both(r.a.map(name))} v ${both(r.b.map(name))}, not started`;
      const lead = r.status === 0 ? 'all square' : `${both((r.status > 0 ? r.a : r.b).map(name))} ${s.format === 'match' ? `${Math.abs(r.status)} up` : `by ${Math.abs(r.status)}`}`;
      return `${title}: ${lead} thru ${r.thru}`;
    }
    case 'wolf':
      return `${title}: ${ranked(wolfBoard(holes, ids, scores, { ...(settings as WolfSettings), picks: (settings as WolfSettings).picks ?? {} }).totals, signed)}`;
    case 'vegas':
      return `${title}: ${ranked(vegasBoard(holes, ids, scores, settings as VegasSettings).totals, signed)}`;
    case 'stableford': {
      const s = settings as StablefordSettings;
      const lines = stablefordBoard(holes, ids, scores, s);
      return `${title}: ${ranked(Object.fromEntries(lines.map((l) => [l.id, s.counts === 'net' ? l.net : l.gross])), String)}`;
    }
    case 'shamble': {
      const s = settings as ShambleSettings;
      const r = shambleBoard(holes, ids, scores, s);
      if (r.match) return `${title}: ${r.match.status === 0 ? 'all square' : `${both(r.lines[r.match.status > 0 ? 0 : 1]!.ids.map(name))} ${Math.abs(r.match.status)} up`} thru ${r.match.thru}`;
      const show = (l: (typeof r.lines)[number]) => `${both(l.ids.map(name))} ${s.scoring === 'stableford' ? l.total : toPar(l.total - l.par)}`;
      return `${title}: ${r.lines.map(show).join(', ')}`;
    }
    case 'scramble': {
      const s = settings as ScrambleSettings;
      const r = scrambleBoard(holes, s, scramble ?? {});
      if (r.match) return `${title}: ${r.match.status === 0 ? 'all square' : `${s.teams[r.match.status > 0 ? 0 : 1]!.name} ${Math.abs(r.match.status)} up`} thru ${r.match.thru}`;
      return `${title}: ${[...r.lines].sort((a, b) => a.net - a.par - (b.net - b.par)).map((l) => `${s.teams[l.team]!.name} ${l.thru ? toPar(l.net - l.par) : '–'}`).join(', ')}`;
    }
    default:
      return null;
  }
}

/** Every game's line, in a set order. */
export function gameLines(games: { kind: string; settings: unknown }[], holes: HoleInfo[], players: P[], scores: Record<string, (number | null)[]>, scramble?: ScrambleScores): string[] {
  return [...games].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))
    .map((g) => { try { return gameLine(g.kind, g.settings, holes, players, scores, scramble); } catch { return null; } })
    .filter((x): x is string => !!x);
}

const WORD: Record<number, string> = { [-3]: 'albatross', [-2]: 'eagle', [-1]: 'birdie', 0: 'par', 1: 'bogey', 2: 'double' };

/** The latest hole everyone still playing has a score on, and who did best there: "Hole 7: Sam birdie 3". `left`: players who left early (everyday rounds). */
export function lastHoleBest(holes: HoleInfo[], players: P[], scores: Record<string, (number | null)[]>, left: ReadonlySet<string> = new Set()): { thru: number | null; text: string | null } {
  const playing = players.filter((p) => !left.has(p.id));
  let i = -1;
  holes.forEach((_, k) => { if (playing.length && playing.every((p) => scores[p.id]?.[k] != null)) i = k; });
  if (i < 0) return { thru: null, text: null };
  const h = holes[i]!;
  const there = players.filter((p) => scores[p.id]?.[i] != null);
  const low = Math.min(...there.map((p) => scores[p.id]![i]!));
  const who = there.filter((p) => scores[p.id]![i] === low).map((p) => p.name);
  const word = WORD[low - h.par] ?? `${signed(low - h.par)}`;
  return { thru: h.number, text: `Hole ${h.number}: ${who.length > 2 ? `${who.length} players` : both(who)} ${word} ${low}` };
}

/** A tour group's line: each player to par (net when the event is net), best first: "Riley −1, Sam +2". */
export function scoreLine(holes: HoleInfo[], players: (P & { hcp: number })[], scores: Record<string, (number | null)[]>, net: boolean): string {
  const rows = players.map((p) => {
    let rel = 0, n = 0;
    holes.forEach((h, i) => {
      const g = scores[p.id]?.[i];
      if (g == null) return;
      n++;
      rel += g - h.par - (net && p.hcp ? strokesOn(p.hcp, rankIn(holes, h.strokeIndex), holes.length) : 0);
    });
    return { name: p.name, rel, n };
  });
  return rows.sort((a, b) => (a.n ? a.rel : 999) - (b.n ? b.rel : 999)).map((r) => `${r.name} ${r.n ? toPar(r.rel) : '–'}`).join(', ');
}
