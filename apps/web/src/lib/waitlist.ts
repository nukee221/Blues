import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getMailer } from '@/lib/mailer';
import { configuredOrigin } from '@/lib/publicOrigin';
import { renderWaitlistEmail, waitlistSubject } from '@/emails/waitlist';

/**
 * Email the players the waitlist moved up (0024 sets promoted_at) who have not been told yet, then
 * mark them told. Best effort: a mail failure leaves them unmarked, so the next change retries.
 */
export async function notifyPromotions(admin: SupabaseClient, eventId: string): Promise<number> {
  try {
    const { data: rows, error } = await admin
      .from('registrations')
      .select('id, player_id, players(name, email)')
      .eq('event_id', eventId)
      .eq('status', 'registered')
      .not('promoted_at', 'is', null)
      .eq('promotion_emailed', false);
    if (error || !rows?.length) return 0;
    const { data: ev } = await admin.from('events').select('name').eq('id', eventId).maybeSingle();
    const eventUrl = `${configuredOrigin() ?? ''}/events/${eventId}`;
    const list = rows as unknown as { id: string; player_id: string; players: { name: string; email: string } | null }[];
    const messages = list
      .filter((r) => r.players?.email)
      .map((r) => ({ to: r.players!.email, subject: waitlistSubject((ev?.name as string) ?? 'your event'), html: renderWaitlistEmail({ playerName: r.players!.name, eventName: (ev?.name as string) ?? 'your event', eventUrl }) }));
    if (messages.length) await getMailer().sendBatch(messages);
    await admin.from('registrations').update({ promotion_emailed: true }).in('id', list.map((r) => r.id));
    return messages.length;
  } catch {
    return 0;
  }
}
