import type { SupabaseClient } from '@supabase/supabase-js';
import { skinsResult, type PlayerCard, type SkinsResult, type TeeInfo } from '@hgt/scoring';
import { allRows } from '@/lib/allRows';
import { getTeeInfo } from '@/lib/courses';

export type SkinsMode = 'off' | 'gross' | 'net' | 'both';
export const SKINS_MODES: SkinsMode[] = ['off', 'gross', 'net', 'both'];

/** Skins are played on individual cards: stroke-play events that are not team formats. */
export function skinsAllowed(e: { format: string | null; scoring: string | null }): boolean {
  return e.format === 'stroke' && e.scoring !== 'best_ball' && e.scoring !== 'shamble';
}

export { dollars } from '@/lib/money';

export type SkinsGame = SkinsResult & { mode: 'gross' | 'net'; names: Record<string, string> };
export type RoundSkins = { round: number; final: boolean; games: SkinsGame[] };

type EventSkins = { id: string; status: string; skins_mode: SkinsMode; skins_carry: boolean; skins_buy_in_cents: number };

type RoundRow = { id: string; round_number: number; tee_id: string | null; holes_counted?: number[] | null; cancelled_at?: string | null };

/** One round of a side game: the players in it with their cards, their tee group, and whether the round is final. */
export type GameRound = { round: number; final: boolean; tee: TeeInfo; holesCounted: number[] | null; cards: PlayerCard[]; groupOf: Map<string, string>; /** The hole each tee group started on. */ startOf: Map<string, number> };

/**
 * The cards of the players in a side game, round by round (service role: every group's scores and handicaps).
 * A round is final once the event is final or every group's card is signed. Withdrawn players drop out for that
 * round; rounds with fewer than two players in are skipped.
 */
export async function sideGameRounds(admin: SupabaseClient, status: string, inGame: Set<string>, rounds: RoundRow[]): Promise<GameRound[]> {
  const out: GameRound[] = [];
  for (const r of [...rounds].sort((a, b) => a.round_number - b.round_number)) {
    if (r.cancelled_at || !r.tee_id) continue;
    const { data: groups, error: gErr } = await admin.from('groups').select('id, locked, start_hole').eq('round_id', r.id);
    if (gErr) throw new Error(gErr.message);
    const gs = (groups ?? []) as { id: string; locked: boolean; start_hole: number }[];
    if (gs.length === 0) continue;
    const gIds = gs.map((g) => g.id);
    const [{ data: gp, error: pErr }, sc] = await Promise.all([
      admin.from('group_players').select('group_id, player_id, playing_handicap, withdrawn').in('group_id', gIds),
      allRows((a, b) => admin.from('scores').select('player_id, hole, gross').in('group_id', gIds).order('id').range(a, b)),
    ]);
    if (pErr) throw new Error(pErr.message);
    const members = ((gp ?? []) as { group_id: string; player_id: string; playing_handicap: number | null; withdrawn: boolean | null }[]).filter((m) => inGame.has(m.player_id) && !m.withdrawn);
    if (members.length < 2) continue;
    const counted = r.holes_counted && r.holes_counted.length ? new Set(r.holes_counted) : null;
    const cards: PlayerCard[] = members.map((m) => ({ playerId: m.player_id, playing: m.playing_handicap ?? 0, gross: Array<number | null>(18).fill(null) }));
    const cardOf = new Map(cards.map((c) => [c.playerId, c]));
    for (const s of sc as { player_id: string; hole: number; gross: number | null }[]) {
      const c = cardOf.get(s.player_id);
      if (c && s.hole >= 1 && s.hole <= 18 && s.gross != null && (!counted || counted.has(s.hole))) c.gross[s.hole - 1] = s.gross;
    }
    const tee = await getTeeInfo(r.tee_id, admin);
    out.push({
      round: r.round_number,
      final: status === 'final' || gs.every((g) => g.locked),
      tee,
      holesCounted: r.holes_counted && r.holes_counted.length ? r.holes_counted : null,
      cards,
      groupOf: new Map(members.map((m) => [m.player_id, m.group_id])),
      startOf: new Map(gs.map((g) => [g.id, g.start_hole])),
    });
  }
  return out;
}

/** Names for a side game's players. */
export async function playerNames(admin: SupabaseClient, ids: Iterable<string>): Promise<Record<string, string>> {
  const { data: ppl } = await admin.from('public_players').select('id, name').in('id', [...ids]);
  return Object.fromEntries(((ppl ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name]));
}

/** Each round's skins for an event. */
export async function eventSkins(admin: SupabaseClient, ev: EventSkins, rounds: RoundRow[]): Promise<RoundSkins[]> {
  if (ev.skins_mode === 'off') return [];
  const { data: regs, error } = await admin.from('registrations').select('player_id').eq('event_id', ev.id).eq('status', 'registered').eq('in_skins', true);
  if (error) throw new Error(error.message);
  const inGame = new Set(((regs ?? []) as { player_id: string }[]).map((r) => r.player_id));
  if (inGame.size === 0) return [];
  const names = await playerNames(admin, inGame);
  const modes: ('gross' | 'net')[] = ev.skins_mode === 'both' ? ['gross', 'net'] : [ev.skins_mode];
  return (await sideGameRounds(admin, ev.status, inGame, rounds)).map((r) => ({
    round: r.round,
    final: r.final,
    games: modes.map((mode) => ({ ...skinsResult(r.cards, r.tee, mode, ev.skins_carry, ev.skins_buy_in_cents, r.final, r.holesCounted), mode, names })),
  }));
}
