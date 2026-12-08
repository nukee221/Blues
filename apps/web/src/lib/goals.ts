/** Goals (Batch 7 step 9). Pure (tested): no network, no React. Goals are private to the player. */
import { golfStats, type StatRound } from '@/lib/golfStats';
import { TOUR_TZ } from '@/lib/time';

/** The Central date an ISO time falls on (round dates are Central). */
const centralDay = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: TOUR_TZ }).format(new Date(iso));

export type GoalKind = 'handicap' | 'average' | 'break' | 'fairways' | 'greens' | 'putts' | 'updown' | 'threeputts' | 'penalties';
export type Measure = '5' | '10' | '20' | 'season';

type KindInfo = { kind: GoalKind; label: string; better: 'lower' | 'higher'; pct: boolean; stat: boolean; min: number; max: number; step: number };
/** Every kind of goal: what it measures, which way is better, and the target's range. */
export const GOAL_KINDS: KindInfo[] = [
  { kind: 'handicap', label: 'Handicap', better: 'lower', pct: false, stat: false, min: -10, max: 54, step: 0.1 },
  { kind: 'average', label: 'Scoring average', better: 'lower', pct: false, stat: false, min: 55, max: 150, step: 0.1 },
  { kind: 'break', label: 'Break a score', better: 'lower', pct: false, stat: false, min: 55, max: 150, step: 1 },
  { kind: 'fairways', label: 'Fairways hit', better: 'higher', pct: true, stat: true, min: 1, max: 100, step: 1 },
  { kind: 'greens', label: 'Greens in regulation', better: 'higher', pct: true, stat: true, min: 1, max: 100, step: 1 },
  { kind: 'putts', label: 'Putts per round', better: 'lower', pct: false, stat: true, min: 18, max: 54, step: 0.1 },
  { kind: 'updown', label: 'Up and down', better: 'higher', pct: true, stat: true, min: 1, max: 100, step: 1 },
  { kind: 'threeputts', label: 'Three-putts per round', better: 'lower', pct: false, stat: true, min: 0, max: 18, step: 0.1 },
  { kind: 'penalties', label: 'Penalties per round', better: 'lower', pct: false, stat: true, min: 0, max: 18, step: 0.1 },
];
export const kindInfo = (k: GoalKind) => GOAL_KINDS.find((x) => x.kind === k)!;
export const MEASURES: { key: Measure; label: string }[] = [
  { key: '5', label: 'Last 5' }, { key: '10', label: 'Last 10' }, { key: '20', label: 'Last 20' }, { key: 'season', label: 'This season' },
];

export type Goal = {
  id: string;
  kind: GoalKind;
  target: number;
  measure: Measure;
  practice: boolean;
  deadline: string | null; // YYYY-MM-DD
  startValue: number | null;
  createdAt: string; // ISO
  achievedAt: string | null;
  achievedValue: number | null;
};

const one = (x: number) => Math.round(x * 10) / 10;
const strip = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** A value as shown: 38%, 32.4, 13.0 (handicap), 87. */
export function fmt(kind: GoalKind, v: number | null): string {
  if (v === null) return '—';
  if (kindInfo(kind).pct) return `${Math.round(v)}%`;
  if (kind === 'handicap') return v < 0 ? `+${Math.abs(v).toFixed(1)}` : v.toFixed(1);
  if (kind === 'break') return String(Math.round(v));
  return strip(one(v));
}

/** The goal in words: "Break 85", "Average 86 or better", "Hit 50% of fairways". */
export function goalTitle(kind: GoalKind, target: number): string {
  const t = fmt(kind, target);
  switch (kind) {
    case 'handicap': return `Handicap ${t} or better`;
    case 'average': return `Average ${t} or better`;
    case 'break': return `Break ${t}`;
    case 'fairways': return `Hit ${t} of fairways`;
    case 'greens': return `Hit ${t} of greens in regulation`;
    case 'putts': return `${t} putts a round or fewer`;
    case 'updown': return `Get up and down ${t} of the time`;
    case 'threeputts': return `${t} three-putts a round or fewer`;
    case 'penalties': return `${t} penalty strokes a round or fewer`;
  }
}

/** The rounds a goal is judged on, newest first: practice only if the goal says so; the last 5/10/20 or this season. */
export function goalRounds(rounds: StatRound[], g: Pick<Goal, 'kind' | 'measure' | 'practice' | 'createdAt'>, today: string): StatRound[] {
  const rs = rounds.filter((r) => g.practice || !r.practice).sort((a, b) => b.date.localeCompare(a.date) || (b.order ?? 0) - (a.order ?? 0));
  if (g.kind === 'break') return rs.filter((r) => r.date >= centralDay(g.createdAt));
  if (g.measure === 'season') return rs.filter((r) => r.date >= `${today.slice(0, 4)}-01-01`);
  return rs.slice(0, Number(g.measure));
}

const hasStatsFor = (r: StatRound, k: GoalKind) => (r.stats ?? []).some((s, i) => {
  if (!s) return false;
  if (k === 'fairways') return r.holes[i]!.par >= 4 && s.fairway !== null;
  if (k === 'greens') return s.green !== null || s.putts !== null;
  if (k === 'putts' || k === 'threeputts') return s.putts !== null;
  if (k === 'updown') return s.upDown !== null;
  if (k === 'penalties') return s.penalties !== null;
  return false;
});

export type Reading = { value: number | null; rounds: number; enough: boolean; round: string | null };

/**
 * Where I stand on a goal: the value over its rounds, how many rounds had the data, whether that's enough to judge
 * (3 rounds, or every round asked for when fewer), and the newest round counted (or, for "break", the first round that
 * broke it).
 */
export function reading(kind: GoalKind, rs: StatRound[], handicap: number | null, measure: Measure = '10'): Reading {
  const need = 3; // rounds with the data before a goal can be judged (fewer if the goal asks for fewer)
  void measure;
  if (kind === 'handicap') return { value: handicap, rounds: rs.length, enough: handicap !== null, round: rs[0]?.key ?? null };
  if (kind === 'break' || kind === 'average') {
    const full = rs.filter((r) => r.holes.length === 18 && r.gross.length === 18);
    const totals = full.map((r) => ({ r, g: r.gross.reduce((a, x) => a + x, 0) }));
    if (kind === 'break') {
      const best = totals.length ? Math.min(...totals.map((x) => x.g)) : null;
      return { value: best, rounds: full.length, enough: full.length > 0, round: best === null ? null : totals.filter((x) => x.g === best).at(-1)!.r.key };
    }
    const avg = totals.length ? one(totals.reduce((a, x) => a + x.g, 0) / totals.length) : null;
    return { value: avg, rounds: full.length, enough: full.length >= Math.min(need, rs.length || need), round: full[0]?.key ?? null };
  }
  const withData = rs.filter((r) => hasStatsFor(r, kind));
  const s = golfStats(withData);
  const value =
    kind === 'fairways' ? s.firPct
      : kind === 'greens' ? s.girPct
        : kind === 'putts' ? s.puttsPerRound
          : kind === 'updown' ? (s.scrambling.tries ? Math.round((s.scrambling.made / s.scrambling.tries) * 100) : null)
            : kind === 'threeputts' ? threePer18(withData)
              : s.penaltiesPerRound;
  return { value, rounds: withData.length, enough: value !== null && withData.length >= Math.min(need, rs.length || need), round: withData[0]?.key ?? null };
}

/** Three-putts per 18 holes, from the holes where putts were kept. */
function threePer18(rs: StatRound[]): number | null {
  const putts = rs.flatMap((r) => (r.stats ?? []).map((x) => x?.putts ?? null)).filter((p): p is number => p !== null);
  return putts.length ? one((putts.filter((p) => p >= 3).length / putts.length) * 18) : null;
}

/** Is the target met? Lower-is-better goals: at or under (break: strictly under). Higher: at or over. */
export function met(kind: GoalKind, value: number | null, target: number): boolean {
  if (value === null) return false;
  if (kind === 'break') return value < target;
  return kindInfo(kind).better === 'lower' ? value <= target : value >= target;
}

/** How far from where I started to the target, 0 to 1. */
export function progress(kind: GoalKind, start: number | null, now: number | null, target: number): number {
  if (now === null) return 0;
  if (met(kind, now, target)) return 1;
  if (start === null || start === target) return 0;
  const p = (start - now) / (start - target);
  return Math.max(0, Math.min(1, p));
}

export type GoalStatus = 'reached' | 'missed' | 'active';
export const statusOf = (g: Pick<Goal, 'achievedAt' | 'deadline'>, today: string): GoalStatus =>
  g.achievedAt ? 'reached' : g.deadline && g.deadline < today ? 'missed' : 'active';

const up5 = (x: number) => Math.min(100, Math.ceil(x / 5) * 5);

export type Suggestion = { kind: GoalKind; target: number; title: string; why: string };

/**
 * Next goals from my numbers, for the kinds I'm not already working on: a step better than where I am now. At most
 * `max`, in a fixed order (scoring first, then the parts of the game).
 */
export function suggestions(now: Partial<Record<GoalKind, number | null>>, active: GoalKind[], max = 3): Suggestion[] {
  const out: Suggestion[] = [];
  const add = (kind: GoalKind, target: number | null, why: string) => {
    if (target === null || active.includes(kind)) return;
    out.push({ kind, target, title: goalTitle(kind, target), why });
  };
  const v = (k: GoalKind) => now[k] ?? null;
  const best = v('break');
  if (best !== null) add('break', best % 5 === 0 ? best : Math.floor(best / 5) * 5, `Your best 18 is ${best}`);
  const avg = v('average');
  if (avg !== null) add('average', Math.floor(avg) - 2, `You average ${fmt('average', avg)}`);
  const putts = v('putts');
  if (putts !== null && putts > 26) add('putts', Math.max(26, Math.floor(putts) - 2), `You average ${fmt('putts', putts)} putts`);
  const gir = v('greens');
  if (gir !== null && gir < 95) add('greens', up5(gir + 6), `You hit ${fmt('greens', gir)} of greens`);
  const fir = v('fairways');
  if (fir !== null && fir < 95) add('fairways', up5(fir + 8), `You hit ${fmt('fairways', fir)} of fairways`);
  const ud = v('updown');
  if (ud !== null && ud < 95) add('updown', up5(ud + 8), `You get up and down ${fmt('updown', ud)} of the time`);
  const three = v('threeputts');
  if (three !== null && three >= 0.5) add('threeputts', Math.max(0, Math.floor((three - 0.5) * 2) / 2), `You three-putt ${fmt('threeputts', three)} times a round`);
  const pen = v('penalties');
  if (pen !== null && pen >= 0.5) add('penalties', Math.max(0, Math.floor((pen - 0.5) * 2) / 2), `You take ${fmt('penalties', pen)} penalty strokes a round`);
  const hcp = v('handicap');
  if (hcp !== null && hcp > 1) add('handicap', Math.floor(hcp - Math.max(1, hcp * 0.1)), `Your handicap is ${fmt('handicap', hcp)}`);
  return out.slice(0, max);
}
