/** Trophy room (Batch 7 step 5): records, counts and streaks from a player's finished tour and everyday rounds. Pure. */
import type { HoleInfo } from '@hgt/scoring';

export type TrophyRound = {
  key: string;
  date: string;
  order: number;
  /** Event name (tour) or course name (everyday). */
  label: string;
  course: string;
  kind: 'tour' | 'everyday';
  holes: HoleInfo[];
  gross: number[];
  /** Strokes for net: the playing/course handicap the round was played off; null when unknown. */
  hcp: number | null;
  /** Putts per hole (everyday rounds with stats); null when none were kept. */
  putts: (number | null)[] | null;
};

export type RoundRef = { key: string; date: string; label: string; course: string; kind: 'tour' | 'everyday' };
export type TrophyRecord = { id: string; title: string; value: string; round: RoundRef | null };
export type HoleMoment = { hole: number; par: number; score: number; round: RoundRef };
export type Streak = { best: number; current: number; bestEnded: string | null };

export type TrophyRoom = {
  records: TrophyRecord[];
  courseBests: { course: string; gross: number; toPar: number; round: RoundRef }[];
  aces: HoleMoment[];
  eagles: HoleMoment[];
  counts: { id: string; label: string; value: number }[];
  streaks: { id: string; label: string; unit: string; streak: Streak }[];
  gameWins: Record<string, number>;
};

export type TourPlace = { eventId: string; name: string; date: string; place: number };
export type Extras = { places: TourPlace[]; gameWins: Record<string, number>; tourEvents: { date: string; played: boolean }[] };

const ref = (r: TrophyRound): RoundRef => ({ key: r.key, date: r.date, label: r.label, course: r.course, kind: r.kind });
const toParText = (n: number) => (n === 0 ? 'E' : n > 0 ? `+${n}` : String(n));
const sum = (xs: number[]) => xs.reduce((a, x) => a + x, 0);
const par = (r: TrophyRound) => sum(r.holes.map((h) => h.par));
const gross = (r: TrophyRound) => sum(r.gross);
const diffs = (r: TrophyRound) => r.holes.map((h, i) => r.gross[i]! - h.par);

/** Net for a round: the handicap it was played off (a 9-hole tour round gets half of an 18-hole handicap). */
export function netOf(r: TrophyRound): number | null {
  if (r.hcp === null) return null;
  const strokes = r.kind === 'tour' && r.holes.length === 9 ? Math.round(r.hcp / 2) : r.hcp;
  return gross(r) - strokes;
}

/** Oldest first: by date, then the order the rounds were made. */
export const chronological = (rs: TrophyRound[]) => [...rs].sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);

/** Best and current run of `ok` in a sequence (the current run is the one at the end). */
export function runOf<T>(xs: T[], ok: (x: T) => boolean, when: (x: T) => string): Streak {
  let best = 0;
  let cur = 0;
  let bestEnded: string | null = null;
  for (const x of xs) {
    if (ok(x)) {
      cur++;
      if (cur > best) { best = cur; bestEnded = when(x); }
    } else cur = 0;
  }
  return { best, current: cur, bestEnded };
}

/** Lowest (or highest) of a measure over the rounds; ties go to the earliest round. */
function pick(rs: TrophyRound[], f: (r: TrophyRound) => number | null, low = true): { r: TrophyRound; v: number } | null {
  let out: { r: TrophyRound; v: number } | null = null;
  for (const r of rs) {
    const v = f(r);
    if (v === null) continue;
    if (!out || (low ? v < out.v : v > out.v)) out = { r, v };
  }
  return out;
}

export function trophyRoom(rounds: TrophyRound[], extras: Extras, underScore = 80): TrophyRoom {
  const rs = chronological(rounds);
  const r18 = rs.filter((r) => r.holes.length === 18);
  const r9 = rs.filter((r) => r.holes.length === 9);
  const records: TrophyRecord[] = [];
  const add = (id: string, title: string, best: { r: TrophyRound; v: number } | null, text: (v: number, r: TrophyRound) => string) => {
    if (best) records.push({ id, title, value: text(best.v, best.r), round: ref(best.r) });
  };
  for (const [n, set] of [[18, r18], [9, r9]] as const) {
    const tag = n === 18 ? '' : ' (9 holes)';
    add(`low${n}`, `Lowest round${tag}`, pick(set, gross), (v, r) => `${v} (${toParText(v - par(r))})`);
    add(`net${n}`, `Lowest net${tag}`, pick(set, netOf), (v) => String(v));
    add(`par${n}`, `Best to par${tag}`, pick(set, (r) => gross(r) - par(r)), (v) => toParText(v));
  }
  add('birdies', 'Most birdies in a round', pick(rs, (r) => diffs(r).filter((d) => d <= -1).length || null, false), (v) => `${v} birdie${v === 1 ? '' : 's'} or better`);
  add('pars', 'Most pars in a round', pick(rs, (r) => diffs(r).filter((d) => d === 0).length || null, false), (v) => `${v} pars`);
  add('putts', 'Fewest putts (18 holes)', pick(r18, (r) => (r.putts && r.putts.every((p) => p !== null) ? sum(r.putts as number[]) : null)), (v) => `${v} putts`);

  const byCourse = new Map<string, { course: string; gross: number; toPar: number; round: RoundRef }>();
  for (const r of r18) {
    const g = gross(r);
    const had = byCourse.get(r.course);
    if (!had || g < had.gross) byCourse.set(r.course, { course: r.course, gross: g, toPar: g - par(r), round: ref(r) });
  }

  const aces: HoleMoment[] = [];
  const eagles: HoleMoment[] = [];
  for (const r of rs) {
    r.holes.forEach((h, i) => {
      const g = r.gross[i]!;
      if (g === 1) aces.push({ hole: h.number, par: h.par, score: g, round: ref(r) });
      else if (g - h.par <= -2) eagles.push({ hole: h.number, par: h.par, score: g, round: ref(r) });
    });
  }

  const allDiffs = rs.flatMap(diffs);
  const wins = extras.places.filter((p) => p.place === 1).length;
  const top3 = extras.places.filter((p) => p.place <= 3).length;
  const counts = [
    { id: 'rounds', label: 'Rounds played', value: rs.length },
    { id: 'rounds18', label: '18-hole rounds', value: r18.length },
    { id: 'rounds9', label: '9-hole rounds', value: r9.length },
    { id: 'holes', label: 'Holes played', value: allDiffs.length },
    { id: 'aces', label: 'Holes-in-one', value: aces.length },
    { id: 'eagles', label: 'Eagles or better', value: allDiffs.filter((d) => d <= -2).length },
    { id: 'birdies', label: 'Birdies', value: allDiffs.filter((d) => d === -1).length },
    { id: 'pars', label: 'Pars', value: allDiffs.filter((d) => d === 0).length },
    { id: 'courses', label: 'Courses played', value: new Set(rs.map((r) => r.course)).size },
    { id: 'tourWins', label: 'Tour wins', value: wins },
    { id: 'tourTop3', label: 'Tour top 3s', value: top3 },
    { id: 'gameWins', label: 'Game wins', value: sum(Object.values(extras.gameWins)) },
  ];

  const holeSeq = rs.flatMap((r) => r.holes.map((h, i) => ({ d: r.gross[i]! - h.par, date: r.date })));
  const streaks = [
    { id: 'parOrBetter', label: 'Pars or better in a row', unit: 'holes', streak: runOf(holeSeq, (x) => x.d <= 0, (x) => x.date) },
    { id: 'birdiesRow', label: 'Birdies in a row', unit: 'holes', streak: runOf(holeSeq, (x) => x.d <= -1, (x) => x.date) },
    { id: 'bogeyFree', label: 'Bogey-free rounds in a row', unit: 'rounds', streak: runOf(rs, (r) => diffs(r).every((d) => d <= 0), (r) => r.date) },
    { id: 'under', label: `18-hole rounds under ${underScore} in a row`, unit: 'rounds', streak: runOf(r18, (r) => gross(r) < underScore, (r) => r.date) },
    { id: 'tourEvents', label: 'Tour events in a row', unit: 'events', streak: runOf(extras.tourEvents, (e) => e.played, (e) => e.date) },
  ];
  return { gameWins: extras.gameWins, records, courseBests: [...byCourse.values()].sort((a, b) => a.course.localeCompare(b.course)), aces, eagles, counts, streaks };
}

/** Places in a finished tour event from the season points it gave: more points, better place (ties share). */
export function placesFromPoints(awards: { player_id: string; points: number }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const a of awards) out.set(a.player_id, 1 + awards.filter((b) => b.points > a.points).length);
  return out;
}

export type BoardEntry = { playerId: string; name: string; value: number; text: string; round: RoundRef | null };
export type BoardRecord = { id: string; title: string; top: BoardEntry[] };

/** The records board: the best few players on each record (lowest first, or most first). */
export function recordsBoard(people: { id: string; name: string; rounds: TrophyRound[] }[], size = 3): BoardRecord[] {
  const rows: { id: string; title: string; low: boolean; f: (rs: TrophyRound[]) => { v: number; r: TrophyRound | null; text: string } | null }[] = [
    { id: 'low18', title: 'Lowest round', low: true, f: (rs) => { const b = pick(rs.filter((r) => r.holes.length === 18), gross); return b && { v: b.v, r: b.r, text: `${b.v} (${toParText(b.v - par(b.r))})` }; } },
    { id: 'net18', title: 'Lowest net', low: true, f: (rs) => { const b = pick(rs.filter((r) => r.holes.length === 18), netOf); return b && { v: b.v, r: b.r, text: String(b.v) }; } },
    { id: 'low9', title: 'Lowest 9', low: true, f: (rs) => { const b = pick(rs.filter((r) => r.holes.length === 9), gross); return b && { v: b.v, r: b.r, text: `${b.v} (${toParText(b.v - par(b.r))})` }; } },
    { id: 'birdies', title: 'Most birdies in a round', low: false, f: (rs) => { const b = pick(rs, (r) => diffs(r).filter((d) => d <= -1).length || null, false); return b && { v: b.v, r: b.r, text: String(b.v) }; } },
    { id: 'aces', title: 'Holes-in-one', low: false, f: (rs) => { const n = rs.reduce((t, r) => t + r.gross.filter((g) => g === 1).length, 0); return n ? { v: n, r: null, text: String(n) } : null; } },
    { id: 'eagles', title: 'Eagles or better', low: false, f: (rs) => { const n = rs.reduce((t, r) => t + diffs(r).filter((d, i) => d <= -2 && r.gross[i] !== 1).length, 0); return n ? { v: n, r: null, text: String(n) } : null; } },
    { id: 'birdieCount', title: 'Most birdies', low: false, f: (rs) => { const n = rs.reduce((t, r) => t + diffs(r).filter((d) => d === -1).length, 0); return n ? { v: n, r: null, text: String(n) } : null; } },
    { id: 'rounds', title: 'Most rounds', low: false, f: (rs) => (rs.length ? { v: rs.length, r: null, text: String(rs.length) } : null) },
    { id: 'parRun', title: 'Pars or better in a row', low: false, f: (rs) => { const s = runOf(chronological(rs).flatMap((r) => diffs(r)), (d) => d <= 0, () => ''); return s.best ? { v: s.best, r: null, text: `${s.best} holes` } : null; } },
  ];
  return rows.map((row) => {
    const entries = people.flatMap((p) => {
      const x = row.f(p.rounds);
      return x ? [{ playerId: p.id, name: p.name, value: x.v, text: x.text, round: x.r ? ref(x.r) : null }] : [];
    });
    entries.sort((a, b) => (row.low ? a.value - b.value : b.value - a.value) || a.name.localeCompare(b.name));
    return { id: row.id, title: row.title, top: entries.slice(0, size) };
  }).filter((r) => r.top.length > 0);
}

/** Things worth sharing from one round: personal records it set (vs the rounds before it), holes-in-one and eagles. */
export type Moment = { id: string; title: string; detail: string };
export function newMoments(rounds: TrophyRound[], key: string): Moment[] {
  const rs = chronological(rounds);
  const i = rs.findIndex((r) => r.key === key);
  if (i < 0) return [];
  const r = rs[i]!;
  const before = rs.slice(0, i).filter((x) => x.holes.length === r.holes.length);
  const out: Moment[] = [];
  const g = gross(r);
  const tag = r.holes.length === 9 ? ' for 9 holes' : '';
  if (before.length > 0 && before.every((x) => gross(x) > g)) out.push({ id: `low${r.holes.length}`, title: `New personal best${tag}`, detail: `${g} (${toParText(g - par(r))}) at ${r.course}` });
  const n = netOf(r);
  if (n !== null && before.some((x) => netOf(x) !== null) && before.every((x) => netOf(x) === null || netOf(x)! > n)) out.push({ id: `net${r.holes.length}`, title: `New best net${tag}`, detail: `Net ${n} at ${r.course}` });
  const b = diffs(r).filter((d) => d <= -1).length;
  if (b > 0 && rs.slice(0, i).length > 0 && rs.slice(0, i).every((x) => diffs(x).filter((d) => d <= -1).length < b)) out.push({ id: 'birdies', title: 'Most birdies in a round', detail: `${b} at ${r.course}` });
  r.holes.forEach((h, k) => {
    const s = r.gross[k]!;
    if (s === 1) out.push({ id: `ace${h.number}`, title: 'Hole-in-one!', detail: `Hole ${h.number} (par ${h.par}) at ${r.course}` });
    else if (s - h.par <= -2) out.push({ id: `eagle${h.number}`, title: s - h.par <= -3 ? 'Albatross!' : 'Eagle!', detail: `Hole ${h.number} (par ${h.par}) at ${r.course}` });
  });
  return out;
}
