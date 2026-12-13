'use server';
import { headers } from 'next/headers';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { createServerClient } from '@/lib/supabase/server';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { originFromHeaders } from '@/lib/publicOrigin';
import { allowLoginRequest, allowPasswordTry, clientIp } from '@/lib/loginLimit';
import { linkPlayerByEmail } from '@/lib/auth';
import { linkSpectatorByEmail } from '@/lib/spectators';
import { watchOpen } from '@/lib/watch';
import { afterLinkSignIn, markPasswordReset } from '@/lib/passwordReset';

/** Supabase Auth's email rate limit / resend cooldown (429, over_email_send_rate_limit, "for security purposes ... after N seconds"). */
function isRateLimit(e: { status?: number; code?: string; message?: string }): boolean {
  return e.status === 429 || /rate_limit/i.test(e.code ?? '') || /rate limit|security purposes|after \d+ seconds/i.test(e.message ?? '');
}

const emailSchema = z.string().trim().toLowerCase().email('Enter a valid email');

/**
 * Email a magic sign-in link, but only to an email on the players roster. Any other email gets
 * the same neutral answer and no email, and no auth user is created: auth users are created
 * here, server-side, for roster emails only, and the link is requested with
 * shouldCreateUser: false (sign-ups are also disabled in Supabase Auth, see RUNBOOK).
 *
 * The OTP is requested through the cookie-session client, so @supabase/ssr stores the PKCE code
 * verifier as a cookie on THIS response, in the browser that will open the link; /auth/callback
 * exchanges the code with it and links the player by email.
 */
export async function requestSignInLink(email: string): Promise<ActionResult<null>> {
  return linkFor(email, false);
}

/**
 * "Forgot password?" (Dave, Dec 2026): the same sign-in link, and a note on the player's account so the link opens
 * Choose a new password (lib/passwordReset). Same neutral answer as the sign-in link.
 */
export async function requestPasswordReset(email: string): Promise<ActionResult<null>> {
  return linkFor(email, true);
}

async function linkFor(email: string, reset: boolean): Promise<ActionResult<null>> {
  return toResult(async () => {
    const address = emailSchema.parse(email);
    const h = await headers();
    if (!allowLoginRequest(clientIp(h))) {
      console.warn('[login] per-IP limit hit');
      return null; // neutral: same answer as an unknown email
    }
    const admin = createAdminClient();
    const { data: player, error } = await admin.from('players').select('id, user_id').eq('email', address).maybeSingle();
    if (error) throw new Error(error.message);
    // Not on the roster: a spectator account (0038) signs in the same way; anyone else gets the neutral answer.
    const account = player ?? (await admin.from('spectators').select('id, user_id').eq('email', address).maybeSingle()).data;
    if (!account) return null; // neutral: nothing sent, nothing created
    const created = await sendLink(admin, address, !account.user_id);
    const userId = (account.user_id as string | null) ?? created;
    if (reset && player && userId) await markPasswordReset(admin, userId);
    return null;
  });
}

/**
 * Spectator sign-up (0038), from the Watch pages while they are on: a name and an email. A roster
 * email just gets the players' sign-in link. Same neutral answer either way.
 */
export async function requestSpectatorLink(name: string, email: string): Promise<ActionResult<null>> {
  return toResult(async () => {
    const address = emailSchema.parse(email);
    const who = z.string().trim().min(1, 'Enter your name').max(60, 'That name is too long').parse(name);
    const h = await headers();
    if (!allowLoginRequest(clientIp(h))) {
      console.warn('[login] per-IP limit hit (spectator)');
      return null;
    }
    if (!(await watchOpen())) throw new ActionError(ACT.invalid, 'Spectator sign-up is closed right now');
    const admin = createAdminClient();
    const { data: player } = await admin.from('players').select('id, user_id').eq('email', address).maybeSingle();
    if (player) {
      await sendLink(admin, address, !player.user_id);
      return null;
    }
    const { data: existing } = await admin.from('spectators').select('id, user_id').eq('email', address).maybeSingle();
    if (!existing) {
      const { error } = await admin.from('spectators').insert({ email: address, name: who });
      if (error && error.code !== '23505') throw new Error(error.message);
    }
    await sendLink(admin, address, !existing?.user_id);
    return null;
  });
}

/**
 * Open sign-up (0064): anyone makes an account with a name and email. A new email gets a players row that is
 * not on the tour roster (everyday rounds, stats, League handicap); an email already on file just gets the
 * sign-in link. Same neutral answer either way.
 */
export async function requestSignUpLink(name: string, email: string): Promise<ActionResult<null>> {
  return toResult(async () => {
    const address = emailSchema.parse(email);
    const who = z.string().trim().min(2, 'Enter your name').max(60, 'That name is too long').parse(name);
    const h = await headers();
    if (!allowLoginRequest(clientIp(h))) {
      console.warn('[login] per-IP limit hit (sign-up)');
      return null;
    }
    const admin = createAdminClient();
    const { data: player, error } = await admin.from('players').select('id, user_id').eq('email', address).maybeSingle();
    if (error) throw new Error(error.message);
    if (player) {
      await sendLink(admin, address, !player.user_id);
      return null;
    }
    const { error: insErr } = await admin.from('players').insert({ name: who, email: address, on_tour: false });
    if (insErr && insErr.code !== '23505') throw new Error(insErr.message);
    await sendLink(admin, address, true);
    return null;
  });
}

/** Create the auth user when needed (roster or spectator emails only) and email the sign-in link. */
/** Send the link; returns the new sign-in account's id when it had to make one. */
async function sendLink(admin: ReturnType<typeof createAdminClient>, address: string, ensureUser: boolean): Promise<string | null> {
  const h = await headers();
  let made: string | null = null;
  if (ensureUser) {
    const created = await admin.auth.admin.createUser({ email: address, email_confirm: true });
    if (created.error && created.error.code !== 'email_exists' && !/already|registered|exists/i.test(created.error.message)) {
      throw new Error(created.error.message);
    }
    made = created.data?.user?.id ?? null;
  }

  const origin = originFromHeaders(h, 'http://localhost:3000');
  const supabase = await createServerClient();
  const { error: otpError } = await supabase.auth.signInWithOtp({
    email: address,
    options: { emailRedirectTo: `${origin}/auth/callback`, shouldCreateUser: false },
  });
  if (otpError) {
    if (isRateLimit(otpError)) {
      // Neutral, like an unknown email: a distinct message would reveal that the address is on the roster.
      console.warn('[login] magic link rate limited by auth', otpError.message);
      return made;
    }
    console.error('[login] magic link send failed', otpError.message);
    throw new ActionError(ACT.emailFailed, 'Could not send the link. Try again in a minute.');
  }
  return made;
}

const WRONG_PASSWORD = 'That email and password don’t match. Try again, or get a sign-in link.';

/**
 * Sign in with an email and password (set on Me › Password after signing in with a link). Same answer for an
 * unknown email and a wrong password. The session cookie is set on this response; the page then goes to `to`.
 */
export async function signInWithPassword(email: string, password: string): Promise<ActionResult<{ to: string }>> {
  return toResult(async () => {
    const address = emailSchema.parse(email);
    const pw = z.string().min(1, 'Enter your password').max(72).parse(password);
    const h = await headers();
    if (!allowPasswordTry([clientIp(h), address])) throw new ActionError(ACT.invalid, 'Too many tries. Wait 10 minutes, or get a sign-in link.');
    const supabase = await createServerClient();
    const { data, error } = await supabase.auth.signInWithPassword({ email: address, password: pw });
    if (error || !data.user) {
      if (error && isRateLimit(error)) throw new ActionError(ACT.invalid, 'Too many tries. Wait a few minutes, or get a sign-in link.');
      throw new ActionError(ACT.invalid, WRONG_PASSWORD);
    }
    const admin = createAdminClient();
    const linked = await linkPlayerByEmail(admin, data.user);
    if (linked.ok) return { to: '/' };
    if (await linkSpectatorByEmail(admin, data.user)) return { to: '/watch' };
    await supabase.auth.signOut();
    throw new ActionError(ACT.invalid, WRONG_PASSWORD);
  });
}

const WRONG_CODE = 'That code didn’t work. Check it, or get a new one.';

/**
 * Type the code from the sign-in email (6 digits locally, 8 on live: Builder, 2026-12-13) instead of tapping its link (Stephen, 2026-12-13, for the phone apps:
 * an emailed link opens the web browser, not the app). Same checks as the link: roster or spectator email only.
 * Limited like password tries, so a code can't be guessed.
 */
export async function signInWithCode(email: string, code: string): Promise<ActionResult<{ to: string }>> {
  return toResult(async () => {
    const address = emailSchema.parse(email);
    const token = z.string().trim().regex(/^\d{6,8}$/, 'Enter the code from the email').parse(code.replace(/\s+/g, ''));
    const h = await headers();
    if (!allowPasswordTry([clientIp(h), address])) throw new ActionError(ACT.invalid, 'Too many tries. Wait 10 minutes, or get a new code.');
    const supabase = await createServerClient();
    const { data, error } = await supabase.auth.verifyOtp({ email: address, token, type: 'email' });
    if (error || !data.user) {
      if (error && isRateLimit(error)) throw new ActionError(ACT.invalid, 'Too many tries. Wait 10 minutes, or get a new code.');
      throw new ActionError(ACT.invalid, WRONG_CODE);
    }
    const admin = createAdminClient();
    const linked = await linkPlayerByEmail(admin, data.user);
    if (linked.ok) return { to: await afterLinkSignIn(admin, data.user) };
    if (await linkSpectatorByEmail(admin, data.user)) return { to: '/watch' };
    await supabase.auth.signOut();
    throw new ActionError(ACT.invalid, WRONG_CODE);
  });
}
