/** Stats (Batch 6 step 6): pure helpers (tested). Scoring from tour and everyday rounds; hole stats from everyday rounds. */
import type { HoleInfo } from '@hgt/scoring';

export type Fairway = 'hit' | 'left' | 'right' | 'short' | 'long';
export type PenaltyType = 'ob' | 'water' | 'unplayable' | 'lost' | 'other';
export const PENALTY_TYPES: { key: PenaltyType; label: string }[] = [
  { key: 'ob', label: 'Out of bounds' }, { key: 'water', label: 'Water' }, { key: 'unplayable', label: 'Unplayable' }, { key: 'lost', label: 'Lost ball' }, { key: 'other', label: 'Other' },
];
/** "1 penalty: OB" / "2 penalties: OB, Water" for the scorecard, or null with none (count without types: "1 penalty"). */
export function penaltyText(s: { penalties: number | null; penaltyTypes: PenaltyType[] | null } | null | undefined): string | null {
  const n = s?.penaltyTypes?.length || s?.penalties || 0;
  if (!n) return null;
  const kinds = (s?.penaltyTypes ?? []).map((t) => (t === 'ob' ? 'OB' : PENALTY_TYPES.find((p) => p.key === t)!.label));
  return `${n} penalt${n === 1 ? 'y' : 'ies'}${kinds.length ? `: ${kinds.join(', ')}` : ''}`;
}
/** sand: in a greenside bunker; fairwayBunker: in a fairway bunker; green: hit, or the side it was missed (0077). */
export type HoleStats = {
  putts: number | null; fairway: Fairway | null; penalties: number | null; sand: boolean | null; upDown: boolean | null;
  green: Fairway | null; penaltyTypes: PenaltyType[] | null; fairwayBunker: boolean | null; firstPutt: number | null; madePutt: number | null;
  /** Club off the tee (0088), a lib/bag club key. */
  teeClub: string | null;
};
export const EMPTY_STATS: HoleStats = { putts: null, fairway: null, penalties: null, sand: null, upDown: null, green: null, penaltyTypes: null, fairwayBunker: null, firstPutt: null, madePutt: null, teeClub: null };

/** casual_scores columns for the stats: before 0077 and after. */
export const STAT_COLS: string = 'putts, fairway, penalties, sand, up_down';
export const STAT_COLS_77: string = `${STAT_COLS}, green, penalty_types, fairway_bunker, first_putt, made_putt`;
export const STAT_COLS_88: string = `${STAT_COLS_77}, tee_club`;
export type StatRow = { putts: number | null; fairway: Fairway | null; penalties: number | null; sand: boolean | null; up_down: boolean | null; green?: Fairway | null; penalty_types?: PenaltyType[] | null; fairway_bunker?: boolean | null; first_putt?: number | null; made_putt?: number | null; tee_club?: string | null };
export const statsFromRow = (x: StatRow): HoleStats => ({
  putts: x.putts, fairway: x.fairway, penalties: x.penalties, sand: x.sand, upDown: x.up_down,
  green: x.green ?? null, penaltyTypes: x.penalty_types ?? null, fairwayBunker: x.fairway_bunker ?? null, firstPutt: x.first_putt ?? null, madePutt: x.made_putt ?? null,
  teeClub: x.tee_club ?? null,
});
/** level: which database update is on (88 = tee club, 77 = full stats, else the first stats). */
export const statsToRow = (s: HoleStats, level: 88 | 77 | 63 = 88) => ({
  putts: s.putts, fairway: s.fairway, penalties: s.penalties, sand: s.sand, up_down: s.upDown,
  ...(level >= 77 ? { green: s.green, penalty_types: s.penaltyTypes, fairway_bunker: s.fairwayBunker, first_putt: s.firstPutt, made_putt: s.madePutt } : {}),
  ...(level >= 88 ? { tee_club: s.teeClub ?? null } : {}),
});
export type StatKey = keyof HoleStats;
/** Which casual_scores column holds each stat. */
export const STAT_COLUMN: Record<StatKey, string> = {
  putts: 'putts', fairway: 'fairway', penalties: 'penalties', sand: 'sand', upDown: 'up_down', green: 'green',
  penaltyTypes: 'penalty_types', fairwayBunker: 'fairway_bunker', firstPutt: 'first_putt', madePutt: 'made_putt', teeClub: 'tee_club',
};
/** `was` with the changed stats (all of them when `fields` is not given) from `now` on top. */
export const overlayStats = (was: HoleStats | null | undefined, now: HoleStats, fields?: StatKey[]): HoleStats =>
  fields ? ({ ...(was ?? EMPTY_STATS), ...Object.fromEntries(fields.map((f) => [f, now[f]])) } as HoleStats) : now;
export const STAT_KEYS = Object.keys(STAT_COLUMN) as StatKey[];
/** The stats that differ from the copy the card was showing: only these are sent (HQ #38). */
export const changedStats = (was: HoleStats | null | undefined, now: HoleStats): StatKey[] =>
  STAT_KEYS.filter((k) => JSON.stringify((was ?? EMPTY_STATS)[k] ?? null) !== JSON.stringify(now[k] ?? null));
export const hasStats = (s: HoleStats) => Object.values(s).some((v) => v !== null);

export type StatRound = {
  key: string;
  date: string;
  label: string;
  everyday: boolean;
  holes: HoleInfo[];
  gross: number[];
  /** One per hole played (everyday rounds); missing for tour rounds. */
  stats?: (HoleStats | null)[];
  /** Everyday practice round (0077). */
  practice?: boolean;
  /** The tee as rated (for exports). */
  tee?: { rating: number; slope: number; name?: string };
  /** The round's name without "(practice)" (course or event), for exports. */
  name?: string;
  order?: number;
};

/** Green in regulation: on in par − 2 strokes or fewer. Null without putts. */
export const gir = (gross: number, par: number, putts: number | null) => (putts === null ? null : gross - putts <= par - 2);

/** Green in regulation: the green tapped as hit or missed (0077), else worked out from putts. */
export const girOf = (gross: number, par: number, s: HoleStats | null) => (s?.green ? s.green === 'hit' : gir(gross, par, s?.putts ?? null));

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
  // 0077 (full stats).
  missShortPct: number | null;
  missLongPct: number | null;
  greenMiss: { left: number | null; right: number | null; short: number | null; long: number | null; holes: number };
  penaltyTypes: Record<PenaltyType, number>;
  fairwayBunkers: number;
  greensideBunkers: number;
  firstPuttAvg: number | null; // feet
  byFirstPutt: { label: string; holes: number; onePuttPct: number | null; threePuttPct: number | null }[];
  madePuttAvg: number | null; // feet
  longestMade: number | null; // feet
  /** Off the tee by club (0088), most used first: tee shots, fairways hit (par 4s and 5s with a fairway entered), average to par on those holes. */
  byTeeClub: { club: string; shots: number; firPct: number | null; fairways: number; toPar: number | null }[];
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
  const greened = withStats.filter((x) => x.s!.green !== null || x.s!.putts !== null);
  const missed = withStats.filter((x) => (x.s!.green !== null || x.s!.putts !== null) && !girOf(x.g, x.h.par, x.s) && x.s!.upDown !== null);
  const missedGreen = withStats.filter((x) => x.s!.green && x.s!.green !== 'hit');
  const firsts = withStats.filter((x) => x.s!.firstPutt !== null && (x.s!.putts ?? 0) >= 1);
  const made = withStats.map((x) => x.s!.madePutt ?? (x.s!.putts === 1 ? x.s!.firstPutt : null)).filter((v): v is number => v !== null);
  const ranges = [{ label: '0–3 ft', max: 3 }, { label: '3–6 ft', max: 6 }, { label: '6–10 ft', max: 10 }, { label: '10–20 ft', max: 20 }, { label: '20–30 ft', max: 30 }, { label: '30+ ft', max: Infinity }];
  const rangeOf = (ft: number) => ranges.findIndex((r) => ft <= r.max);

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
    girPct: pct(greened.filter((x) => girOf(x.g, x.h.par, x.s)).length, greened.length),
    penaltiesPerRound: pen.length ? one((pen.reduce((a, x) => a + x.s!.penalties!, 0) / pen.length) * 18) : null,
    sandSaves: { made: sand.filter((x) => x.s!.upDown).length, tries: sand.length },
    scrambling: { made: missed.filter((x) => x.s!.upDown).length, tries: missed.length },
    trend: { recent: perHoleToPar(rounds.slice(0, 5)), before: perHoleToPar(rounds.slice(5, 20)) },
    missShortPct: pct(fw.filter((x) => x.s!.fairway === 'short').length, fw.length),
    missLongPct: pct(fw.filter((x) => x.s!.fairway === 'long').length, fw.length),
    greenMiss: {
      left: pct(missedGreen.filter((x) => x.s!.green === 'left').length, missedGreen.length),
      right: pct(missedGreen.filter((x) => x.s!.green === 'right').length, missedGreen.length),
      short: pct(missedGreen.filter((x) => x.s!.green === 'short').length, missedGreen.length),
      long: pct(missedGreen.filter((x) => x.s!.green === 'long').length, missedGreen.length),
      holes: missedGreen.length,
    },
    penaltyTypes: Object.fromEntries(PENALTY_TYPES.map((t) => [t.key, withStats.reduce((a, x) => a + (x.s!.penaltyTypes ?? []).filter((y) => y === t.key).length, 0)])) as Record<PenaltyType, number>,
    fairwayBunkers: withStats.filter((x) => x.s!.fairwayBunker).length,
    greensideBunkers: sand.length,
    firstPuttAvg: firsts.length ? one(avg(firsts.map((x) => x.s!.firstPutt!))) : null,
    byFirstPutt: ranges.map((r, i) => {
      const hs = firsts.filter((x) => rangeOf(x.s!.firstPutt!) === i);
      return { label: r.label, holes: hs.length, onePuttPct: pct(hs.filter((x) => x.s!.putts === 1).length, hs.length), threePuttPct: pct(hs.filter((x) => x.s!.putts! >= 3).length, hs.length) };
    }),
    madePuttAvg: made.length ? one(avg(made)) : null,
    longestMade: made.length ? Math.max(...made) : null,
    byTeeClub: [...new Set(withStats.map((x) => x.s!.teeClub).filter((c): c is string => !!c))].map((club) => {
      const hs = withStats.filter((x) => x.s!.teeClub === club);
      const f = hs.filter((x) => x.h.par >= 4 && x.s!.fairway);
      return { club, shots: hs.length, fairways: f.length, firPct: pct(f.filter((x) => x.s!.fairway === 'hit').length, f.length), toPar: Math.round((hs.reduce((a, x) => a + diff(x), 0) / hs.length) * 100) / 100 };
    }).sort((a, b) => b.shots - a.shots),
    lines: rounds.slice(0, 20).map((r) => {
      const ss = r.holes.map((h, i) => ({ h, g: r.gross[i]!, s: r.stats?.[i] ?? null }));
      const p = ss.filter((x) => x.s?.putts != null);
      const f = ss.filter((x) => x.h.par >= 4 && x.s?.fairway);
      return {
        key: r.key, date: r.date, label: r.label, holes: r.holes.length, gross: r.gross.reduce((a, g) => a + g, 0), toPar: toPar(r),
        putts: p.length === ss.length ? p.reduce((a, x) => a + x.s!.putts!, 0) : null,
        firPct: pct(f.filter((x) => x.s!.fairway === 'hit').length, f.length),
        girPct: (() => { const gg = ss.filter((x) => x.s && (x.s.green !== null || x.s.putts !== null)); return pct(gg.filter((x) => girOf(x.g, x.h.par, x.s)).length, gg.length); })(),
      };
    }),
  };
}
