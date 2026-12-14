import { cache } from 'react';
import { redirect } from 'next/navigation';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import type { AppStyle } from '@/lib/appStyle';

/** Every players column a signed-in client may read (not pin_hash). */
const PLAYER_COLS = 'id, created_at, user_id, name, email, handicap_index, handicap_source, is_commissioner, has_pin, home_club, photo_version, on_tour, findable, app_style, app_style_chosen, notify_tee, notify_results, notify_chat, notify_follows, email_tee, email_results';

export type PlayerRow = {
  id: string;
  created_at: string;
  user_id: string | null;
  name: string;
  email: string;
  handicap_index: number | null;
  handicap_source: 'GHIN' | 'TheGrint' | '18Birdies' | 'Other' | null;
  is_commissioner: boolean;
  /** Whether a signing PIN is set. pin_hash itself is not readable by signed-in clients (0005). */
  has_pin: boolean;
  home_club: string | null;
  /** 0 = no photo; otherwise changes with each new photo (see photoUrl). */
  photo_version: number;
  /** On the tour roster. False for someone who signed up on their own (0064): everyday rounds, stats, handicap only. */
  on_tour: boolean;
  /** Clubs can find this player by name (0065). */
  findable: boolean;
  /** How the app looks for them (0067). */
  app_style: AppStyle;
  /** They picked a style themselves (0096); until then the iPhone app shows Apple style. */
  app_style_chosen: boolean;
  /** Me › Notifications (0096): which kinds reach their phone, and whether the email still comes too. */
  notify_tee: boolean;
  notify_results: boolean;
  notify_chat: boolean;
  notify_follows: boolean;
  email_tee: boolean;
  email_results: boolean;
};

/** Current session's user and own player row (RLS lets a player read only their own row). Null when signed out. */
// Speed (Stephen, Dec 2026: "everything lags"): once per request (the layout and the page both ask), and getClaims checks
// the sign-in's signature here instead of a trip to the Auth server each time (it still asks the server when the
// project's keys can't be checked locally).
export const getCurrentPlayer = cache(async (): Promise<{ userId: string; player: PlayerRow | null } | null> => {
  const supabase = await createServerClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return null;
  const { data: player } = await supabase.from('players').select(PLAYER_COLS).eq('user_id', userId).maybeSingle();
  return { userId, player: (player as PlayerRow | null) ?? null };
});

export async function requireUser(): Promise<{ userId: string; player: PlayerRow }> {
  const current = await getCurrentPlayer();
  if (!current) redirect('/login');
  if (!current.player) {
    // A spectator account (0038) has no player row: the Watch pages are theirs.
    const { data: sp } = await createAdminClient().from('spectators').select('id').eq('user_id', current.userId).maybeSingle();
    redirect(sp ? '/watch' : '/login?error=not-on-roster');
  }
  return { userId: current.userId, player: current.player };
}

/** Tour pages (home, events, standings, chat): someone not on the tour roster goes to their feed. */
export async function requireTourPlayer(): Promise<{ userId: string; player: PlayerRow }> {
  const result = await requireUser();
  if (result.player.on_tour === false) redirect('/feed');
  return result;
}

export async function requireCommissioner(): Promise<{ userId: string; player: PlayerRow }> {
  const result = await requireUser();
  if (!result.player.is_commissioner) redirect('/forbidden');
  return result;
}

export type LinkResult = { ok: true } | { ok: false; reason: 'not-on-roster' };

/**
 * Link an auth user to the players row with the same email. Must be given the
 * service-role client: players.user_id is not writable by the browser role.
 */
export async function linkPlayerByEmail(
  admin: SupabaseClient,
  user: { id: string; email?: string | null },
): Promise<LinkResult> {
  if (!user.email) return { ok: false, reason: 'not-on-roster' };
  const { data: row } = await admin.from('players').select('id, user_id').eq('email', user.email).maybeSingle();
  if (!row) return { ok: false, reason: 'not-on-roster' };
  if (row.user_id === user.id) return { ok: true };
  if (row.user_id) return { ok: false, reason: 'not-on-roster' };
  const { error } = await admin.from('players').update({ user_id: user.id }).eq('id', row.id).is('user_id', null);
  if (error) return { ok: false, reason: 'not-on-roster' };
  return { ok: true };
}
