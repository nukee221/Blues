'use server';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { noLinksTable } from '@/lib/roundLinkServer';
import { createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';

const pwSchema = z.string().min(8, 'Use at least 8 characters').max(72, 'That password is too long');

/** Set or change my password (for "Sign in with a password"); the emailed link keeps working too. */
export async function setPassword(password: string, again: string): Promise<ActionResult<null>> {
  const { userId } = await requireUser();
  return toResult(async () => {
    const pw = pwSchema.parse(password);
    if (pw !== again) throw new ActionError(ACT.invalid, 'The two passwords don’t match');
    if (/^\s|\s$/.test(pw)) throw new ActionError(ACT.invalid, 'No spaces at the start or end');
    const { error } = await createAdminClient().auth.admin.updateUserById(userId, { password: pw });
    if (error) throw new ActionError(ACT.invalid, /weak|short|characters/i.test(error.message) ? 'Pick a stronger password (letters and numbers, 8 or more)' : 'Could not save the password. Try again.');
    return null;
  });
}

const FORMER_PLAYER = 'Former player';

/**
 * Delete my account (Stephen, 2026-12-13: the app stores require it; he chose "keep scores, hide name"). The sign-in and
 * everything personal goes: email, photo, pay names, bag, goals, chat, comments, likes, follows, clubs and everyday
 * rounds (shared ones keep my scores under "Former player" so the others' cards stay whole). League results stay so
 * past standings don't change; the player row is renamed "Former player". A commissioner hands the role on first.
 */
export async function deleteMyAccount(confirm: string): Promise<ActionResult<null>> {
  const { userId, player } = await requireUser();
  return toResult(async () => {
    if (confirm.trim().toUpperCase() !== 'DELETE') throw new ActionError(ACT.invalid, 'Type DELETE to confirm');
    if (player.is_commissioner) throw new ActionError(ACT.invalid, 'A commissioner can’t delete their account. Make someone else commissioner first.');
    const admin = createAdminClient();
    const id = player.id;
    const must = (r: { error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); };

    // Everyday rounds: mine alone are deleted; in a shared one my line becomes a nameless guest.
    const { data: mine } = await admin.from('casual_round_players').select('id, round_id').eq('player_id', id);
    for (const rp of mine ?? []) {
      const { count } = await admin.from('casual_round_players').select('id', { head: true, count: 'exact' }).eq('round_id', rp.round_id).not('player_id', 'is', null).neq('player_id', id);
      if (count) must(await admin.from('casual_round_players').update({ player_id: null, guest_name: FORMER_PLAYER }).eq('id', rp.id));
      else must(await admin.from('casual_rounds').delete().eq('id', rp.round_id));
    }
    // Rounds I started but am not in and nobody else is in either.
    const { data: made } = await admin.from('casual_rounds').select('id').eq('created_by', id);
    for (const r of made ?? []) {
      const { count } = await admin.from('casual_round_players').select('id', { head: true, count: 'exact' }).eq('round_id', r.id).not('player_id', 'is', null);
      if (!count) must(await admin.from('casual_rounds').delete().eq('id', r.id));
    }

    // Links I turned on for others to follow a round (0121).
    const { data: links, error: lErr } = await admin.from('round_links').select('round_id, casual_rounds!inner(created_by)').eq('casual_rounds.created_by', id);
    if (lErr && !noLinksTable(lErr)) throw new Error(lErr.message);
    if (links?.length) must(await admin.from('round_links').delete().in('round_id', links.map((x) => x.round_id as string)));

    const personal: [string, string][] = [
      ['player_photos', 'player_id'], ['follows', 'follower_id'], ['follows', 'followee_id'], ['spectator_follows', 'player_id'],
      ['feed_comments', 'player_id'], ['feed_likes', 'player_id'], ['round_reactions', 'from_player'],
      ['chat_reactions', 'player_id'], ['chat_reads', 'player_id'], ['chat_messages', 'author_id'], ['chat_messages', 'for_player_id'],
      ['goals', 'player_id'], ['course_favorites', 'player_id'], ['hole_notes', 'player_id'], ['trophy_shares', 'player_id'],
      ['club_members', 'player_id'], ['club_weekly_signups', 'player_id'], ['pin_attempts', 'player_id'], ['pin_blocks', 'player_id'],
      ['push_devices', 'player_id'],
    ];
    for (const [table, col] of personal) must(await admin.from(table).delete().eq(col, id));

    must(await admin.from('players').update({
      name: FORMER_PLAYER, email: null, user_id: null, pin_hash: null, home_club: null,
      photo_version: (player.photo_version ?? 0) + 1, venmo: null, cashapp: null, bag: null, club_yards: null,
      findable: false, on_tour: false, handicap_source: null,
    }).eq('id', id));
    const { error } = await admin.auth.admin.deleteUser(userId);
    if (error) console.error('[account] could not delete the sign-in', error.message);
    await admin.from('audit_log').insert({ entity: 'account_deleted', entity_id: id }).then(() => null, () => null);
    await (await createServerClient()).auth.signOut();
    return null;
  });
}
