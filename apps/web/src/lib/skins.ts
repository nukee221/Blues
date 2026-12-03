import type { SupabaseClient } from '@supabase/supabase-js';
import { skinsResult, type PlayerCard, type SkinsResult } from '@hgt/scoring';
import { getTeeInfo } from '@/lib/courses';

export type SkinsMode = 'off' | 'gross' | 'net' | 'both';
export const SKINS_MODES: SkinsMode[] = ['off', 'gross', 'net', 'both'];

/** Skins are played on individual cards: stroke-play events that are not team formats. */
export function skinsAllowed(e: { format: string | null; scoring: string | null }): boolean {
  return e.format === 'stroke' && e.scoring !== 'best_ball' && e.scoring !== 'shamble';
}

/** "$12.50", "$10". */
export function dollars(cents: number): string {
  return cents % 100 === 0 ? `$${cents / 100}` : `$${(cents / 100).toFixed(2)}`;
}

export type SkinsGame = SkinsResult & { mode: 'gross' | 'net'; names: Record<string, string> };
export type RoundSkins = { round: number; final: boolean; games: SkinsGame[] };

type EventSkins = { id: string; status: string; skins_mode: SkinsMode; skins_carry: boolean; skins_buy_in_cents: number };

/**
 * Each round's skins for an event (service role: reads the players in the skins, every group's scores and
 * handicaps). A round is final once the event is final or every group's card is signed. Withdrawn players
 * drop out of the game for that round.
 */
export async function eventSkins(admin: SupabaseClient, ev: EventSkins, rounds: { id: string; round_number: number; tee_id: string | null; holes_counted?: number[] | null; cancelled_at?: string | null }[]): Promise<RoundSkins[]> {
  if (ev.skins_mode === 'off') return [];
  const { data: regs, error } = await admin.from('registrations').select('player_id').eq('event_id', ev.id).eq('status', 'registered').eq('in_skins', true);
  if (error) throw new Error(error.message);
  const inGame = new Set(((regs ?? []) as { player_id: string }[]).map((r) => r.player_id));
  if (inGame.size === 0) return [];
  const { data: ppl } = await admin.from('public_players').select('id, name').in('id', [...inGame]);
  const names = Object.fromEntries(((ppl ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name]));
  const modes: ('gross' | 'net')[] = ev.skins_mode === 'both' ? ['gross', 'net'] : [ev.skins_mode];
  const out: RoundSkins[] = [];
  for (const r of [...rounds].sort((a, b) => a.round_number - b.round_number)) {
    if (r.cancelled_at || !r.tee_id) continue;
    const { data: groups, error: gErr } = await admin.from('groups').select('id, locked').eq('round_id', r.id);
    if (gErr) throw new Error(gErr.message);
    const gs = (groups ?? []) as { id: string; locked: boolean }[];
    if (gs.length === 0) continue;
    const gIds = gs.map((g) => g.id);
    const [{ data: gp, error: pErr }, { data: sc, error: sErr }] = await Promise.all([
      admin.from('group_players').select('player_id, playing_handicap, withdrawn').in('group_id', gIds),
      admin.from('scores').select('player_id, hole, gross').in('group_id', gIds),
    ]);
    if (pErr) throw new Error(pErr.message);
    if (sErr) throw new Error(sErr.message);
    const members = ((gp ?? []) as { player_id: string; playing_handicap: number | null; withdrawn: boolean | null }[]).filter((m) => inGame.has(m.player_id) && !m.withdrawn);
    if (members.length < 2) continue;
    const counted = r.holes_counted && r.holes_counted.length ? new Set(r.holes_counted) : null;
    const cards: PlayerCard[] = members.map((m) => ({ playerId: m.player_id, playing: m.playing_handicap ?? 0, gross: Array<number | null>(18).fill(null) }));
    const cardOf = new Map(cards.map((c) => [c.playerId, c]));
    for (const s of (sc ?? []) as { player_id: string; hole: number; gross: number | null }[]) {
      const c = cardOf.get(s.player_id);
      if (c && s.hole >= 1 && s.hole <= 18 && s.gross != null && (!counted || counted.has(s.hole))) c.gross[s.hole - 1] = s.gross;
    }
    const tee = await getTeeInfo(r.tee_id, admin);
    const final = ev.status === 'final' || gs.every((g) => g.locked);
    out.push({
      round: r.round_number,
      final,
      games: modes.map((mode) => ({ ...skinsResult(cards, tee, mode, ev.skins_carry, ev.skins_buy_in_cents, final, r.holes_counted), mode, names })),
    });
  }
  return out;
}
