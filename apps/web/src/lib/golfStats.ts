/** Stats (Batch 6 step 6): pure helpers (tested). Scoring from tour and everyday rounds; hole stats from everyday rounds. */
import type { HoleInfo } from '@hgt/scoring';

export type Fairway = 'hit' | 'left' | 'right';
export type HoleStats = { putts: number | null; fairway: Fairway | null; penalties: number | null; sand: boolean | null; upDown: boolean | null };
export const EMPTY_STATS: HoleStats = { putts: null, fairway: null, penalties: null, sand: null, upDown: null };

export type StatRound = {
  key: string;
  date: string;
  label: string;
  everyday: boolean;
  holes: HoleInfo[];
  gross: number[];
  /** One per hole played (everyday rounds); missing for tour rounds. */
  stats?: (HoleStats | null)[];
};

/** Green in regulation: on in par − 2 strokes or fewer. Null without putts. */
export const gir = (gross: number, par: number, putts: number | null) => (putts === null ? null : gross - putts <= par - 2);

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : null);
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null);
const one = (x: number | null) => (x === null ? null : Math.round(x * 10) / 10);

export type RoundLine = { key: string; date: string; label: string; holes: number; gross: number; toPar: number; putts: number | null; firPct: number | null; girPct: number | null };

export type StatsSummary = {
  rounds: number;
  avg18: number | null; // average 18-hole score
  avgToPar18: number | null; // per 18 holes, all rounds (9s count as half)
  byPar: Record<3 | 4 | 5, number | null>; // average score on par 3s, 4s, 5s
  perRound: { eagles: number | null; birdies: number | null; pars: number | null; bogeys: number | null; doubles: number | null }; // per 18 holes
  statRounds: number;
  puttsPerRound: number | null; // per 18 holes
  puttsPerHole: number | null;
  threePuttPct: number | null;
  firPct: number | null;
  missLeftPct: number | null;
  missRightPct: number | null;
  girPct: number | null;
  penaltiesPerRound: number | null; // per 18
  sandSaves: { made: number; tries: number };
  scrambling: { made: number; tries: number };
  trend: { recent: number | null; before: number | null }; // to par per 18: last 5 rounds vs the ones before
  lines: RoundLine[]; // newest first, at most 20
};

export function golfStats(input: StatRound[]): StatsSummary {
  const rounds = [...input].sort((a, b) => b.date.localeCompare(a.date));
  const holes = rounds.flatMap((r) => r.holes.map((h, i) => ({ r, h, g: r.gross[i]!, s: r.stats?.[i] ?? null })));
  const per18 = (count: number) => (holes.length ? Math.round(((count / holes.length) * 18) * 10) / 10 : null);
  const toPar = (r: StatRound) => r.gross.reduce((a, g, i) => a + g - r.holes[i]!.par, 0);
  const diff = (x: { g: number; h: HoleInfo }) => x.g - x.h.par;

  const byPar = Object.fromEntries(([3, 4, 5] as const).map((p) => [p, one(avg(holes.filter((x) => x.h.par === p).map((x) => x.g)))])) as Record<3 | 4 | 5, number | null>;

  const withStats = holes.filter((x) => x.s);
  const putted = withStats.filter((x) => x.s!.putts !== null);
  const fw = withStats.filter((x) => x.h.par >= 4 && x.s!.fairway);
  const pen = withStats.filter((x) => x.s!.penalties !== null);
  const sand = withStats.filter((x) => x.s!.sand);
  const missed = putted.filter((x) => !gir(x.g, x.h.par, x.s!.putts) && x.s!.upDown !== null);

  const perHoleToPar = (rs: StatRound[]) => {
    const n = rs.reduce((a, r) => a + r.holes.length, 0);
    return n ? one((rs.reduce((a, r) => a + toPar(r), 0) / n) * 18) : null;
  };

  return {
    rounds: rounds.length,
    avg18: one(avg(rounds.filter((r) => r.holes.length === 18).map((r) => r.gross.reduce((a, g) => a + g, 0)))),
    avgToPar18: perHoleToPar(rounds),
    byPar,
    perRound: {
      eagles: per18(holes.filter((x) => diff(x) <= -2).length),
      birdies: per18(holes.filter((x) => diff(x) === -1).length),
      pars: per18(holes.filter((x) => diff(x) === 0).length),
      bogeys: per18(holes.filter((x) => diff(x) === 1).length),
      doubles: per18(holes.filter((x) => diff(x) >= 2).length),
    },
    statRounds: rounds.filter((r) => r.stats?.some((s) => s)).length,
    puttsPerRound: putted.length ? one((putted.reduce((a, x) => a + x.s!.putts!, 0) / putted.length) * 18) : null,
    puttsPerHole: putted.length ? Math.round((putted.reduce((a, x) => a + x.s!.putts!, 0) / putted.length) * 100) / 100 : null,
    threePuttPct: pct(putted.filter((x) => x.s!.putts! >= 3).length, putted.length),
    firPct: pct(fw.filter((x) => x.s!.fairway === 'hit').length, fw.length),
    missLeftPct: pct(fw.filter((x) => x.s!.fairway === 'left').length, fw.length),
    missRightPct: pct(fw.filter((x) => x.s!.fairway === 'right').length, fw.length),
    girPct: pct(putted.filter((x) => gir(x.g, x.h.par, x.s!.putts)).length, putted.length),
    penaltiesPerRound: pen.length ? one((pen.reduce((a, x) => a + x.s!.penalties!, 0) / pen.length) * 18) : null,
    sandSaves: { made: sand.filter((x) => x.s!.upDown).length, tries: sand.length },
    scrambling: { made: missed.filter((x) => x.s!.upDown).length, tries: missed.length },
    trend: { recent: perHoleToPar(rounds.slice(0, 5)), before: perHoleToPar(rounds.slice(5, 20)) },
    lines: rounds.slice(0, 20).map((r) => {
      const ss = r.holes.map((h, i) => ({ h, g: r.gross[i]!, s: r.stats?.[i] ?? null }));
      const p = ss.filter((x) => x.s?.putts != null);
      const f = ss.filter((x) => x.h.par >= 4 && x.s?.fairway);
      return {
        key: r.key, date: r.date, label: r.label, holes: r.holes.length, gross: r.gross.reduce((a, g) => a + g, 0), toPar: toPar(r),
        putts: p.length === ss.length ? p.reduce((a, x) => a + x.s!.putts!, 0) : null,
        firPct: pct(f.filter((x) => x.s!.fairway === 'hit').length, f.length),
        girPct: pct(p.filter((x) => gir(x.g, x.h.par, x.s!.putts)).length, p.length),
      };
    }),
  };
}
