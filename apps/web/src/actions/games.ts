'use server';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { roundForMe } from '@/lib/casualRoundServer';
import { checkGameGroup } from '@/lib/leftEarlyServer';
import { STABLEFORD_ROWS } from '@/lib/games/stableford';
import { playStrokes } from '@/lib/handicapAllowance';

/** Games in everyday rounds (Batch 7 step 4, 0068). Anyone in the round can set one up or change it. */
/** Handicap percent and off the low man (everyday games). The client sends full handicaps in strokes. */
const allowance = { percent: z.number().int().min(0).max(100).default(100), offLow: z.boolean().default(false) };
/** Keep the full handicaps and store the strokes actually played. */
function allow<T extends { strokes: Record<string, number>; percent: number; offLow: boolean }>(s: T, strokes: Record<string, number>) {
  return s.percent === 100 && !s.offLow ? { ...s, strokes } : { ...s, fullStrokes: strokes, strokes: playStrokes(strokes, s.percent, s.offLow) };
}
const pts = z.number().int().min(-10).max(10);
const stablefordSchema = z.object({
  points: z.object(Object.fromEntries(STABLEFORD_ROWS.map((r) => [r.key, pts])) as Record<(typeof STABLEFORD_ROWS)[number]['key'], typeof pts>),
  counts: z.enum(['net', 'gross']),
  strokes: z.record(z.string().uuid(), z.number().int().min(-10).max(54)),
  ...allowance,
});
const skinsSchema = z.object({
  counts: z.enum(['net', 'gross']),
  carryover: z.boolean(),
  money: z.enum(['per_skin', 'pot']),
  strokes: z.record(z.string().uuid(), z.number().int().min(-10).max(54)),
  ...allowance,
});
const nassauSchema = z.object({
  format: z.enum(['match', 'stroke']),
  counts: z.enum(['net', 'gross']),
  presses: z.boolean(),
  strokes: z.record(z.string().uuid(), z.number().int().min(-10).max(54)),
  ...allowance,
});
const bestBallSchema = z.object({
  teams: z.record(z.string().uuid(), z.enum(['A', 'B'])),
  balls: z.union([z.literal(1), z.literal(2)]),
  format: z.enum(['match', 'total']),
  counts: z.enum(['net', 'gross']),
  strokes: z.record(z.string().uuid(), z.number().int().min(-10).max(54)),
  ...allowance,
});
const scrambleSchema = z.object({
  teams: z.array(z.object({
    name: z.string().trim().min(1, 'Name each team').max(40),
    members: z.array(z.object({ key: z.string().min(1).max(80), name: z.string().trim().min(1, 'Name each player').max(60), hcp: z.number().int().min(-10).max(54) })).min(1, 'Each team needs a player').max(12),
  })).min(1).max(20),
  handicap: z.enum(['gross', 'percent']),
  percents: z.array(z.number().int().min(0).max(100)).max(12),
  minDrives: z.number().int().min(0).max(9),
  format: z.enum(['total', 'match']),
});
const wolfSchema = z.object({
  order: z.array(z.string().uuid()).min(3, 'Wolf needs 3 to 5 players').max(5, 'Wolf needs 3 to 5 players'),
  blind: z.boolean(),
  lastPlaceWolf: z.boolean(),
  counts: z.enum(['net', 'gross']),
  strokes: z.record(z.string().uuid(), z.number().int().min(-10).max(54)),
  ...allowance,
});
const vegasSchema = z.object({
  teams: z.record(z.string().uuid(), z.enum(['A', 'B'])),
  switch: z.enum(['none', 'six']),
  flip: z.enum(['none', 'birdie', 'eagle']),
  big: z.enum(['high_first', 'cap9', 'double_par']),
  counts: z.enum(['net', 'gross']),
  strokes: z.record(z.string().uuid(), z.number().int().min(-10).max(54)),
  ...allowance,
});
const shambleSchema = z.object({
  mode: z.enum(['two', 'one']),
  teams: z.record(z.string().uuid(), z.enum(['A', 'B'])),
  scoring: z.enum(['stableford', 'stroke', 'match']),
  balls: z.union([z.literal(1), z.literal(2)]),
  points: stablefordSchema.shape.points,
  counts: z.enum(['net', 'gross']),
  percent: z.number().int().min(0).max(100),
  strokes: z.record(z.string().uuid(), z.number().int().min(-10).max(54)),
  drives: z.enum(['off', 'track', 'min']),
  minDrives: z.number().int().min(0).max(9),
  fourClub: z.boolean(),
  money: z.enum(['player', 'point']),
});
const KINDS = ['stableford', 'skins', 'nassau', 'best_ball', 'scramble', 'wolf', 'vegas', 'shamble'] as const;
const stakeSchema = z.number().int().min(0).max(100000);

async function myRound(roundId: string, playerId: string) {
  const admin = createAdminClient();
  const r = await roundForMe(admin, roundId, playerId);
  if (!r) throw new ActionError(ACT.notFound, 'Round not found');
  return { admin, r };
}

export async function saveStableford(roundId: string, settings: unknown, stakeCents: number): Promise<ActionResult<null>> {
  return saveGame(roundId, 'stableford', () => stablefordSchema.parse(settings), stakeCents);
}

export async function saveSkins(roundId: string, settings: unknown, stakeCents: number): Promise<ActionResult<null>> {
  return saveGame(roundId, 'skins', () => skinsSchema.parse(settings), stakeCents);
}

export async function saveNassau(roundId: string, settings: unknown, stakeCents: number): Promise<ActionResult<null>> {
  return saveGame(roundId, 'nassau', () => nassauSchema.parse(settings), stakeCents);
}

export async function saveBestBall(roundId: string, settings: unknown, stakeCents: number): Promise<ActionResult<null>> {
  return saveGame(roundId, 'best_ball', () => bestBallSchema.parse(settings), stakeCents, (s, ids) => {
    const t = s as z.infer<typeof bestBallSchema>;
    const size = (team: 'A' | 'B') => [...ids].filter((id) => t.teams[id] === team).length;
    if ([...ids].some((id) => !t.teams[id])) throw new ActionError(ACT.invalid, 'Put every player on a team');
    if (size('A') === 0 || size('B') === 0) throw new ActionError(ACT.invalid, 'Each team needs a player');
    if (t.balls === 2 && (size('A') < 2 || size('B') < 2)) throw new ActionError(ACT.invalid, 'Best 2 balls needs two players on each team');
  });
}

export async function saveVegas(roundId: string, settings: unknown, stakeCents: number): Promise<ActionResult<null>> {
  return saveGame(roundId, 'vegas', () => vegasSchema.parse(settings), stakeCents, (s, ids) => {
    const t = s as z.infer<typeof vegasSchema>;
    if (ids.size !== 4) throw new ActionError(ACT.invalid, 'Vegas needs 4 players');
    const size = (team: 'A' | 'B') => [...ids].filter((id) => t.teams[id] === team).length;
    if (size('A') !== 2 || size('B') !== 2) throw new ActionError(ACT.invalid, 'Put two players on each team');
  });
}

export async function saveScramble(roundId: string, settings: unknown, stakeCents: number): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const { admin, r } = await myRound(roundId, player.id);
    const s = scrambleSchema.parse(settings);
    await checkGameGroup(admin, r.id, 'scramble', s);
    const keys = s.teams.flatMap((t) => t.members.map((m) => m.key));
    if (new Set(keys).size !== keys.length) throw new ActionError(ACT.invalid, 'A player can only be on one team');
    const settingsOut = { ...s, format: s.teams.length === 2 ? s.format : 'total', strokes: {} };
    const { data: g, error } = await admin.from('casual_round_games').upsert(
      { round_id: r.id, kind: 'scramble', settings: settingsOut, stake_cents: stakeSchema.parse(stakeCents), created_by: player.id },
      { onConflict: 'round_id,kind' },
    ).select('id').single();
    if (error || !g) throw new Error(error?.message ?? 'Could not save the game');
    // Teams that are gone take their scores with them.
    await admin.from('casual_game_scores').delete().eq('game_id', g.id).gte('team', s.teams.length);
    return null;
  });
}

/** A team's score on a hole (null clears it), and whose drive was used. */
export async function saveScrambleScore(roundId: string, team: number, hole: number, score: number | null, drive: string | null): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const { admin, r } = await myRound(roundId, player.id);
    const { data: g } = await admin.from('casual_round_games').select('id, settings').eq('round_id', r.id).eq('kind', 'scramble').maybeSingle();
    if (!g) throw new ActionError(ACT.notFound, 'No scramble in this round');
    const teams = (g.settings as { teams: { members: { key: string }[] }[] }).teams;
    const t = z.number().int().min(0).max(teams.length - 1).parse(team);
    const h = z.number().int().min(1).max(18).parse(hole);
    if (score === null) {
      const { error } = await admin.from('casual_game_scores').delete().eq('game_id', g.id).eq('team', t).eq('hole', h);
      if (error) throw new Error(error.message);
      return null;
    }
    const d = drive === null ? null : z.string().parse(drive);
    if (d !== null && !teams[t]!.members.some((m) => m.key === d)) throw new ActionError(ACT.invalid, 'That player is not on the team');
    const { error } = await admin.from('casual_game_scores').upsert({ game_id: g.id, team: t, hole: h, score: z.number().int().min(1).max(20).parse(score), drive: d, updated_at: new Date().toISOString() });
    if (error) throw new Error(error.message);
    return null;
  });
}

export async function saveWolf(roundId: string, settings: unknown, stakeCents: number): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const { admin, r } = await myRound(roundId, player.id);
    const s = wolfSchema.parse(settings);
    await checkGameGroup(admin, r.id, 'wolf');
    const { data: rps } = await admin.from('casual_round_players').select('id').eq('round_id', r.id);
    const ids = ((rps ?? []) as { id: string }[]).map((x) => x.id);
    if (ids.length < 3 || ids.length > 5) throw new ActionError(ACT.invalid, 'Wolf needs 3 to 5 players');
    if (s.order.length !== ids.length || new Set(s.order).size !== ids.length || s.order.some((id) => !ids.includes(id))) throw new ActionError(ACT.invalid, 'Put every player in the order');
    const { data: old } = await admin.from('casual_round_games').select('settings').eq('round_id', r.id).eq('kind', 'wolf').maybeSingle();
    const picks = ((old?.settings as { picks?: Record<string, string> } | undefined)?.picks) ?? {};
    const strokes = Object.fromEntries(Object.entries(s.strokes).filter(([id]) => ids.includes(id)));
    const { error } = await admin.from('casual_round_games').upsert(
      { round_id: r.id, kind: 'wolf', settings: { ...allow(s, strokes), picks }, stake_cents: stakeSchema.parse(stakeCents), created_by: player.id },
      { onConflict: 'round_id,kind' },
    );
    if (error) throw new Error(error.message);
    return null;
  });
}

export async function saveShamble(roundId: string, settings: unknown, stakeCents: number): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const { admin, r } = await myRound(roundId, player.id);
    const s = shambleSchema.parse(settings);
    await checkGameGroup(admin, r.id, 'shamble');
    const { data: rps } = await admin.from('casual_round_players').select('id').eq('round_id', r.id);
    const ids = ((rps ?? []) as { id: string }[]).map((x) => x.id);
    if (ids.length < 2) throw new ActionError(ACT.invalid, 'Shamble needs 2 or more players');
    if (s.mode === 'two') {
      if (ids.some((id) => !s.teams[id])) throw new ActionError(ACT.invalid, 'Put every player on a team');
      const size = (t: 'A' | 'B') => ids.filter((id) => s.teams[id] === t).length;
      if (size('A') < 2 || size('B') < 2) throw new ActionError(ACT.invalid, 'Each team needs 2 or more players');
    }
    const scoring = s.mode === 'one' && s.scoring === 'match' ? 'stableford' : s.scoring;
    const { data: old } = await admin.from('casual_round_games').select('settings').eq('round_id', r.id).eq('kind', 'shamble').maybeSingle();
    const driveUsed = ((old?.settings as { driveUsed?: Record<string, string> } | undefined)?.driveUsed) ?? {};
    const strokes = Object.fromEntries(Object.entries(s.strokes).filter(([id]) => ids.includes(id)));
    const { error } = await admin.from('casual_round_games').upsert(
      { round_id: r.id, kind: 'shamble', settings: { ...s, scoring, minDrives: s.drives === 'min' ? Math.max(1, s.minDrives) : 0, strokes, driveUsed }, stake_cents: stakeSchema.parse(stakeCents), created_by: player.id },
      { onConflict: 'round_id,kind' },
    );
    if (error) throw new Error(error.message);
    return null;
  });
}

/** Whose drive a shamble team used on a hole (null clears it). */
export async function setShambleDrive(roundId: string, team: 'A' | 'B', hole: number, who: string | null): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const { admin, r } = await myRound(roundId, player.id);
    const { data: g } = await admin.from('casual_round_games').select('id, settings').eq('round_id', r.id).eq('kind', 'shamble').maybeSingle();
    if (!g) throw new ActionError(ACT.notFound, 'No shamble in this round');
    const s = g.settings as { mode: 'two' | 'one'; teams: Record<string, string>; driveUsed?: Record<string, string> };
    const t = z.enum(['A', 'B']).parse(team);
    const h = z.number().int().min(1).max(18).parse(hole);
    if (who !== null) {
      const { data: rp } = await admin.from('casual_round_players').select('id').eq('round_id', r.id).eq('id', z.string().uuid().parse(who)).maybeSingle();
      if (!rp || (s.mode === 'two' && s.teams[who] !== t)) throw new ActionError(ACT.invalid, 'That player is not on the team');
    }
    const driveUsed = { ...(s.driveUsed ?? {}) };
    if (who === null) delete driveUsed[`${t}:${h}`];
    else driveUsed[`${t}:${h}`] = who;
    const { error } = await admin.from('casual_round_games').update({ settings: { ...s, driveUsed } }).eq('id', g.id);
    if (error) throw new Error(error.message);
    return null;
  });
}

/** The wolf's choice on a hole: a partner, lone or blind (null clears it). */
export async function setWolfPick(roundId: string, hole: number, pick: string | null): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const { admin, r } = await myRound(roundId, player.id);
    const { data: g } = await admin.from('casual_round_games').select('id, settings').eq('round_id', r.id).eq('kind', 'wolf').maybeSingle();
    if (!g) throw new ActionError(ACT.notFound, 'No wolf game in this round');
    const s = g.settings as { order: string[]; blind: boolean; picks?: Record<string, string> };
    const h = z.number().int().min(1).max(18).parse(hole);
    if (pick !== null && pick !== 'lone' && !(pick === 'blind' && s.blind) && !s.order.includes(pick)) throw new ActionError(ACT.invalid, 'Pick a partner, lone or blind');
    const picks = { ...(s.picks ?? {}) };
    if (pick === null) delete picks[String(h)];
    else picks[String(h)] = pick;
    const { error } = await admin.from('casual_round_games').update({ settings: { ...s, picks } }).eq('id', g.id);
    if (error) throw new Error(error.message);
    return null;
  });
}

async function saveGame(roundId: string, kind: (typeof KINDS)[number], parse: () => { strokes: Record<string, number>; percent: number; offLow: boolean }, stakeCents: number, check?: (s: unknown, ids: Set<string>) => void): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const { admin, r } = await myRound(roundId, player.id);
    const s = parse();
    await checkGameGroup(admin, r.id, kind);
    const { data: rps } = await admin.from('casual_round_players').select('id').eq('round_id', r.id);
    const ids = new Set(((rps ?? []) as { id: string }[]).map((x) => x.id));
    check?.(s, ids);
    const strokes = Object.fromEntries(Object.entries(s.strokes).filter(([id]) => ids.has(id)));
    const { error } = await admin.from('casual_round_games').upsert(
      { round_id: r.id, kind, settings: allow(s, strokes), stake_cents: stakeSchema.parse(stakeCents), created_by: player.id },
      { onConflict: 'round_id,kind' },
    );
    if (error) throw new Error(error.message);
    return null;
  });
}

export async function removeGame(roundId: string, kind: (typeof KINDS)[number]): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const { admin, r } = await myRound(roundId, player.id);
    const { error } = await admin.from('casual_round_games').delete().eq('round_id', r.id).eq('kind', z.enum(KINDS).parse(kind));
    if (error) throw new Error(error.message);
    return null;
  });
}
