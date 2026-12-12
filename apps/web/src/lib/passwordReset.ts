import 'server-only';
import type { User } from '@supabase/supabase-js';
import type { createAdminClient } from '@/lib/supabase/admin';

type Admin = ReturnType<typeof createAdminClient>;

/** A "Forgot password?" link opens Choose a new password if it is used within this long (Dave, Dec 2026). */
export const RESET_WINDOW_MS = 60 * 60 * 1000;
export const RESET_PAGE = '/me/password?reset=1';

/** Note on the sign-in account (app_metadata, no migration) that this player asked to reset their password. */
export async function markPasswordReset(admin: Admin, userId: string): Promise<void> {
  const { error } = await admin.auth.admin.updateUserById(userId, { app_metadata: { password_reset_at: new Date().toISOString() } });
  if (error) console.warn('[login] could not mark the password reset', error.message);
}

/** Where a player goes after signing in with a link: Choose a new password if they asked within the hour, else `to`. */
export async function afterLinkSignIn(admin: Admin, user: User, to = '/'): Promise<string> {
  const at = (user.app_metadata as { password_reset_at?: string | null } | undefined)?.password_reset_at;
  if (!at) return to;
  await admin.auth.admin.updateUserById(user.id, { app_metadata: { password_reset_at: null } });
  return Date.now() - Date.parse(at) < RESET_WINDOW_MS ? RESET_PAGE : to;
}
