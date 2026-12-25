import type { SupabaseClient } from '@supabase/supabase-js';
import { nassauMatch, nassauPool, type NassauMatch, type NassauPool } from '@hgt/scoring';
import { playerNames, sideGameRounds, type SkinsMode } from '@/lib/skins';

export type NassauType = 'match' | 'pool';
export type NassauGame = { mode: 'gross' | 'net'; matches: NassauMatch[]; pool: NassauPool | null };
export type RoundNassau = { round: number; final: boolean; games: NassauGame[] };
export type NassauResult = { names: Record<string, string>; rounds: RoundNassau[] };

type EventNassau = { id: string; status: string; nassau_mode: SkinsMode; nassau_type: NassauType; nassau_cents: number };

/**
 * Each round's Nassau. 'match': every pair of players in the game who share a tee group plays a Nassau of
 * `nassau_cents` a bet (automatic presses at 2 down). 'pool': everyone in the game, low front / back / 18.
 */
export async function eventNassau(admin: SupabaseClient, ev: EventNassau, rounds: { id: string; round_number: number; tee_id: string | null; holes_counted?: number[] | null; cancelled_at?: string | null }[]): Promise<NassauResult> {
  if (ev.nassau_mode === 'off') return { names: {}, rounds: [] };
  const { data: regs, error } = await admin.from('registrations').select('player_id').eq('event_id', ev.id).eq('status', 'registered').eq('in_nassau', true);
  if (error) throw new Error(error.message);
  const inGame = new Set(((regs ?? []) as { player_id: string }[]).map((r) => r.player_id));
  if (inGame.size < 2) return { names: {}, rounds: [] };
  const names = await playerNames(admin, inGame);
  const modes: ('gross' | 'net')[] = ev.nassau_mode === 'both' ? ['gross', 'net'] : [ev.nassau_mode];
  const out: RoundNassau[] = [];
  for (const r of await sideGameRounds(admin, ev.status, inGame, rounds)) {
    const games = modes.map((mode): NassauGame => {
      if (ev.nassau_type === 'pool') return { mode, matches: [], pool: nassauPool(r.cards, r.tee, mode, ev.nassau_cents, r.final, r.holesCounted) };
      const matches: NassauMatch[] = [];
      const cards = [...r.cards].sort((a, b) => (names[a.playerId] ?? '').localeCompare(names[b.playerId] ?? ''));
      cards.forEach((a, i) => {
        for (const b of cards.slice(i + 1)) {
          const g = r.groupOf.get(a.playerId)!;
          if (g === r.groupOf.get(b.playerId)) matches.push(nassauMatch(a, b, r.tee, mode, ev.nassau_cents, r.final, r.holesCounted, r.startOf.get(g)));
        }
      });
      return { mode, matches, pool: null };
    });
    if (games.some((g) => g.matches.length > 0 || g.pool)) out.push({ round: r.round, final: r.final, games });
  }
  return { names, rounds: out };
}
