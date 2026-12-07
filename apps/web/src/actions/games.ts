'use server';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { roundForMe } from '@/lib/casualRoundServer';
import { STABLEFORD_ROWS } from '@/lib/games/stableford';

/** Games in everyday rounds (Batch 7 step 4, 0068). Anyone in the round can set one up or change it. */
const pts = z.number().int().min(-10).max(10);
const stablefordSchema = z.object({
  points: z.object(Object.fromEntries(STABLEFORD_ROWS.map((r) => [r.key, pts])) as Record<(typeof STABLEFORD_ROWS)[number]['key'], typeof pts>),
  counts: z.enum(['net', 'gross']),
  strokes: z.record(z.string().uuid(), z.number().int().min(-10).max(54)),
});
const skinsSchema = z.object({
  counts: z.enum(['net', 'gross']),
  carryover: z.boolean(),
  money: z.enum(['per_skin', 'pot']),
  strokes: z.record(z.string().uuid(), z.number().int().min(-10).max(54)),
});
const nassauSchema = z.object({
  format: z.enum(['match', 'stroke']),
  counts: z.enum(['net', 'gross']),
  presses: z.boolean(),
  strokes: z.record(z.string().uuid(), z.number().int().min(-10).max(54)),
});
const KINDS = ['stableford', 'skins', 'nassau'] as const;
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

async function saveGame(roundId: string, kind: (typeof KINDS)[number], parse: () => { strokes: Record<string, number> }, stakeCents: number): Promise<ActionResult<null>> {
  const { player } = await requireUser();
  return toResult(async () => {
    const { admin, r } = await myRound(roundId, player.id);
    const s = parse();
    const { data: rps } = await admin.from('casual_round_players').select('id').eq('round_id', r.id);
    const ids = new Set(((rps ?? []) as { id: string }[]).map((x) => x.id));
    const strokes = Object.fromEntries(Object.entries(s.strokes).filter(([id]) => ids.has(id)));
    const { error } = await admin.from('casual_round_games').upsert(
      { round_id: r.id, kind, settings: { ...s, strokes }, stake_cents: stakeSchema.parse(stakeCents), created_by: player.id },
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
