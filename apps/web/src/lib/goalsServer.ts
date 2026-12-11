import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PlayerRow } from '@/lib/auth';
import { playerStatRounds } from '@/lib/golfStatsServer';
import { playerLeagueHandicap } from '@/lib/leagueHandicapServer';
import { GOAL_KINDS, goalRounds, goalTitle, fmt, met, progress, reading, statusOf, suggestions, type Goal, type GoalKind, type GoalStatus, type Measure, type Suggestion } from '@/lib/goals';
import type { StatRound } from '@/lib/golfStats';
import { TOUR_TZ } from '@/lib/time';

type Admin = SupabaseClient;

export type GoalView = Goal & { achievedRound: string | null; title: string; status: GoalStatus; now: number | null; nowText: string; startText: string; targetText: string; progress: number; rounds: number; enough: boolean };
export type GoalAsk = { id: string; title: string; detail: string; roundKey: string; goalId: string };
export type GoalsPage = { goals: GoalView[]; suggestions: Suggestion[]; asks: GoalAsk[]; now: Partial<Record<GoalKind, number | null>>; ready: boolean };

type Row = { id: string; kind: GoalKind; target: number | string; measure: Measure; practice: boolean; deadline: string | null; start_value: number | string | null; created_at: string; achieved_at: string | null; achieved_value: number | string | null; achieved_round: string | null };
const n = (x: number | string | null) => (x === null ? null : Number(x));
export const todayCentral = () => new Intl.DateTimeFormat('en-CA', { timeZone: TOUR_TZ }).format(new Date());

/** My handicap for goals: my index, or my League handicap when I have no index. */
async function myHandicap(admin: Admin, player: PlayerRow): Promise<number | null> {
  if (player.handicap_index !== null) return Number(player.handicap_index);
  const h = await playerLeagueHandicap(admin, player).catch(() => null);
  return h?.value ?? null;
}

/** Where I stand on every kind of goal right now (the last 10 rounds, practice left out): for suggestions and new goals. */
export function currentValues(rounds: StatRound[], handicap: number | null, today: string): Partial<Record<GoalKind, number | null>> {
  const out: Partial<Record<GoalKind, number | null>> = {};
  for (const k of GOAL_KINDS) {
    const rs = goalRounds(rounds, { kind: k.kind === 'break' ? 'average' : k.kind, measure: '10', practice: false, createdAt: '1900-01-01' }, today);
    const r = reading(k.kind, rs, handicap);
    out[k.kind] = r.enough ? r.value : null;
  }
  return out;
}

/**
 * My goals with where I stand, suggestions, and goals just reached that I haven't said whether to share. A goal is
 * marked reached (once) the first time its target is met with enough rounds. Before 0080: nothing, ready false.
 */
export async function loadGoals(admin: Admin, player: PlayerRow): Promise<GoalsPage> {
  const [{ data, error }, rounds, handicap] = await Promise.all([
    admin.from('goals').select('*').eq('player_id', player.id).order('created_at'),
    playerStatRounds(admin, player.id),
    myHandicap(admin, player),
  ]);
  if (error) return { goals: [], suggestions: [], asks: [], now: {}, ready: false };
  const today = todayCentral();
  const goals: GoalView[] = [];
  for (const row of (data ?? []) as Row[]) {
    const g: Goal = { id: row.id, kind: row.kind, target: Number(row.target), measure: row.measure, practice: row.practice, deadline: row.deadline, startValue: n(row.start_value), createdAt: row.created_at, achievedAt: row.achieved_at, achievedValue: n(row.achieved_value) };
    const r = reading(g.kind, goalRounds(rounds, g, today), handicap, g.measure);
    if (!g.achievedAt && r.enough && met(g.kind, r.value, g.target)) {
      const at = new Date().toISOString();
      const { error: e } = await admin.from('goals').update({ achieved_at: at, achieved_value: r.value, achieved_round: r.round }).eq('id', g.id).is('achieved_at', null);
      if (!e) { g.achievedAt = at; g.achievedValue = r.value; row.achieved_round = r.round; }
    }
    const shown = g.achievedAt ? g.achievedValue : r.value;
    goals.push({
      ...g, achievedRound: row.achieved_round, title: goalTitle(g.kind, g.target), status: statusOf(g, today), now: r.value, nowText: fmt(g.kind, shown),
      startText: fmt(g.kind, g.startValue), targetText: fmt(g.kind, g.target),
      progress: g.achievedAt ? 1 : progress(g.kind, g.startValue, r.enough ? r.value : null, g.target), rounds: r.rounds, enough: r.enough,
    });
  }
  const now = currentValues(rounds, handicap, today);
  const open = goals.filter((g) => g.status === 'active').map((g) => g.kind);
  // Reached goals I haven't answered "share?" for (asked once, like records).
  const reached = goals.filter((g) => g.status === 'reached' && g.achievedRound);
  let asks: GoalAsk[] = [];
  if (reached.length) {
    const { data: done } = await admin.from('trophy_shares').select('moment').eq('player_id', player.id).in('moment', reached.map((g) => `g:${g.id}`));
    const answered = new Set(((done ?? []) as { moment: string }[]).map((x) => x.moment));
    asks = reached.filter((g) => !answered.has(`g:${g.id}`)).map((g) => ({
      id: `g:${g.id}`, goalId: g.id, roundKey: g.achievedRound!,
      title: `Goal reached: ${g.title}`, detail: g.kind === 'break' ? `Shot ${g.nowText}` : `Now ${g.nowText}`,
    }));
  }
  return { goals, suggestions: suggestions(now, open), asks, now, ready: true };
}
