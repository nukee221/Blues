import 'server-only';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { getMailer, type MailMessage } from '@/lib/mailer';
import { postAuto } from '@/lib/chatPosts';
import { eventChangeSubject, renderEventChangeEmail } from '@/emails/eventChange';

/** Shared by the real-world change actions (0042, 0043): reads, the audit row, and telling the players. */
export type Admin = ReturnType<typeof createAdminClient>;
const id = z.string().uuid();
export const reasonSchema = z.string().trim().max(200, 'Keep the reason under 200 characters').optional().default('');
const ROUND_COLS = 'id, event_id, round_number, play_date, tee_id, kind, cancelled_at, change_note, holes_counted, suspended_at';

export async function roundOf(admin: Admin, roundId: string) {
  const { data, error } = await admin.from('rounds').select(ROUND_COLS).eq('id', id.parse(roundId)).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new ActionError(ACT.notFound, 'Round not found');
  return data as { id: string; event_id: string; round_number: number; play_date: string | null; tee_id: string; kind: string; cancelled_at: string | null; change_note: string | null; holes_counted: number[] | null; suspended_at: string | null };
}
export async function eventOf(admin: Admin, eventId: string) {
  const { data, error } = await admin.from('events').select('id, name, status, cancelled_at').eq('id', eventId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new ActionError(ACT.notFound, 'Event not found');
  return data as { id: string; name: string; status: string; cancelled_at: string | null };
}
export const audit = (admin: Admin, actor: string, entity: string, entityId: string, before: unknown, after: unknown) =>
  admin.from('audit_log').insert({ actor_player_id: actor, entity, entity_id: entityId, before, after });

/** Chat post + one email per registered player (or per listed player with his own lines). Best effort: a change never fails on it. */
export async function tell(admin: Admin, ev: { id: string; name: string }, headline: string, reason: string, perPlayer?: Map<string, string[]>, chatOnly = false) {
  try {
    await postAuto(admin, `${ev.name}: ${headline}${reason ? ` (${reason})` : ''}.`, ev.id);
  } catch { /* chat is best effort */ }
  if (chatOnly) return;
  const appUrl = process.env.APP_URL?.replace(/\/+$/, '');
  if (!appUrl) return;
  let ids: string[];
  if (perPlayer) ids = [...perPlayer.keys()];
  else {
    const { data } = await admin.from('registrations').select('player_id').eq('event_id', ev.id).in('status', ['registered', 'waitlist']);
    ids = ((data ?? []) as { player_id: string }[]).map((r) => r.player_id);
  }
  if (ids.length === 0) return;
  const { data: people } = await admin.from('players').select('id, name, email').in('id', ids);
  const msgs: MailMessage[] = ((people ?? []) as { id: string; name: string; email: string | null }[])
    .filter((p) => p.email)
    .map((p) => ({
      to: p.email!,
      subject: eventChangeSubject(ev.name, headline),
      html: renderEventChangeEmail({ playerName: p.name, eventName: ev.name, headline, lines: [...(perPlayer?.get(p.id) ?? []), ...(reason ? [`Why: ${reason}`] : [])], eventUrl: `${appUrl}/events/${ev.id}`, appUrl }),
    }));
  try {
    await getMailer().sendBatch(msgs);
  } catch (e) {
    console.error('[event change] email failed', e instanceof Error ? e.message : e);
  }
}

