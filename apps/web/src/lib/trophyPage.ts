import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { trophyRoom, type TrophyRound } from '@/lib/trophies';
import { trophyExtras, trophyRounds } from '@/lib/trophiesServer';

/** Which rounds a trophy page shows: all, tour only or everyday only (?only=), and the "under" number (?under=). */
export type Only = 'all' | 'tour' | 'everyday';
export function pageOptions(sp: Record<string, string | string[] | undefined>) {
  const only: Only = sp.only === 'tour' || sp.only === 'everyday' ? sp.only : 'all';
  const n = Math.round(Number(sp.under));
  const under = Number.isFinite(n) && n >= 50 && n <= 150 ? n : 80;
  return { only, under };
}
export const onlyRounds = (rs: TrophyRound[], only: Only) => (only === 'all' ? rs : rs.filter((r) => r.kind === only));

export async function loadTrophyRoom(admin: SupabaseClient, playerId: string, only: Only, under: number) {
  const [all, extras] = await Promise.all([trophyRounds(admin, playerId), trophyExtras(admin, playerId)]);
  const ex = {
    places: only === 'everyday' ? [] : extras.places,
    gameWins: only === 'tour' ? {} : extras.gameWins,
    tourEvents: only === 'everyday' ? [] : extras.tourEvents,
  };
  return { all, room: trophyRoom(onlyRounds(all, only), ex, under), places: ex.places };
}
