'use server';
import { z } from 'zod';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { getMailer, type MailMessage } from '@/lib/mailer';
import { postAuto } from '@/lib/chatPosts';
import { formatRoundDate, formatTeeTime } from '@/lib/time';
import { eventChangeSubject, renderEventChangeEmail } from '@/emails/eventChange';

/**
 * Real-world changes (Batch 4 step 7a): move a round (new date or "date to be announced"), change its course, move
 * its tee times, cancel or restore a round or the whole event, and the notice banner. Each change is logged and,
 * when `notify`, posted in the chat and emailed to the players it affects (registered players; for tee times, each
 * player gets his own new time). A reason is optional and shown with the change.
 */

type Admin = ReturnType<typeof createAdminClient>;
const id = z.string().uuid();
const reasonSchema = z.string().trim().max(200, 'Keep the reason under 200 characters').optional().default('');
const ROUND_COLS = 'id, event_id, round_number, play_date, tee_id, cancelled_at, change_note';

async function roundOf(admin: Admin, roundId: string) {
  const { data, error } = await admin.from('rounds').select(ROUND_COLS).eq('id', id.parse(roundId)).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new ActionError(ACT.notFound, 'Round not found');
  return data as { id: string; event_id: string; round_number: number; play_date: string | null; tee_id: string; cancelled_at: string | null; change_note: string | null };
}
async function eventOf(admin: Admin, eventId: string) {
  const { data, error } = await admin.from('events').select('id, name, status, cancelled_at').eq('id', eventId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new ActionError(ACT.notFound, 'Event not found');
  return data as { id: string; name: string; status: string; cancelled_at: string | null };
}
const audit = (admin: Admin, actor: string, entity: string, entityId: string, before: unknown, after: unknown) =>
  admin.from('audit_log').insert({ actor_player_id: actor, entity, entity_id: entityId, before, after });

/** Chat post + one email per registered player (or per listed player with his own lines). Best effort: a change never fails on it. */
async function tell(admin: Admin, ev: { id: string; name: string }, headline: string, reason: string, perPlayer?: Map<string, string[]>) {
  try {
    await postAuto(admin, `${ev.name}: ${headline}${reason ? ` (${reason})` : ''}.`, ev.id);
  } catch { /* chat is best effort */ }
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

const dateSchema = z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date'), z.null()]);

/** Move a round to a new date, or to "date to be announced" (null). */
export async function moveRound(roundId: string, date: string | null, reason?: string, notify = true): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const admin = createAdminClient();
    const r = await roundOf(admin, roundId);
    const d = dateSchema.parse(date);
    const why = reasonSchema.parse(reason);
    const ev = await eventOf(admin, r.event_id);
    const note = d ? `Moved from ${r.play_date ? formatRoundDate(r.play_date) : 'TBA'}` : 'Postponed: new date to be announced';
    const { error } = await admin.from('rounds').update({ play_date: d, change_note: why ? `${note} (${why})` : note }).eq('id', r.id);
    if (error) throw new Error(error.message);
    await audit(admin, player.id, 'round', r.id, { play_date: r.play_date }, { action: d ? 'move_round' : 'postpone_round', play_date: d, reason: why });
    if (notify) await tell(admin, ev, d ? `Round ${r.round_number} moved to ${formatRoundDate(d)}` : `Round ${r.round_number} is postponed, new date to be announced`, why);
    return null;
  });
}

/** Play a round on another course (another tee). Not once scores are in: the holes would change under them. */
export async function changeRoundCourse(roundId: string, teeId: string, reason?: string, notify = true): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const admin = createAdminClient();
    const r = await roundOf(admin, roundId);
    const tid = id.parse(teeId);
    const why = reasonSchema.parse(reason);
    const { data: tee } = await admin.from('tees').select('id, name, courses(name)').eq('id', tid).maybeSingle();
    if (!tee) throw new ActionError(ACT.notFound, 'Tee not found');
    const { data: groups } = await admin.from('groups').select('id').eq('round_id', r.id);
    const gids = ((groups ?? []) as { id: string }[]).map((g) => g.id);
    if (gids.length) {
      const { count } = await admin.from('scores').select('id', { count: 'exact', head: true }).in('group_id', gids);
      if ((count ?? 0) > 0) throw new ActionError(ACT.invalid, 'Scores are already in for this round: cancel it and add a new round instead');
    }
    const course = (tee.courses as unknown as { name: string } | null)?.name ?? 'another course';
    const { error } = await admin.from('rounds').update({ tee_id: tid, change_note: `Moved to ${course}${why ? ` (${why})` : ''}` }).eq('id', r.id);
    if (error) throw new Error(error.message);
    await audit(admin, player.id, 'round', r.id, { tee_id: r.tee_id }, { action: 'change_course', tee_id: tid, reason: why });
    if (notify) await tell(admin, await eventOf(admin, r.event_id), `Round ${r.round_number} moves to ${course} (${tee.name as string} tees)`, why);
    return null;
  });
}

const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Times look like 07:30');

/** New tee times for a round's groups (group id -> "HH:MM"); each player is told his own new time. */
export async function moveTeeTimes(roundId: string, times: Record<string, string>, reason?: string, notify = true): Promise<ActionResult<{ moved: number }>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const admin = createAdminClient();
    const r = await roundOf(admin, roundId);
    const why = reasonSchema.parse(reason);
    const wanted = z.record(z.string().uuid(), timeSchema).parse(times);
    const { data: groups } = await admin.from('groups').select('id, tee_time').eq('round_id', r.id);
    const before = new Map(((groups ?? []) as { id: string; tee_time: string | null }[]).map((g) => [g.id, g.tee_time ? String(g.tee_time).slice(0, 5) : null]));
    const changed = Object.entries(wanted).filter(([g, t]) => before.has(g) && before.get(g) !== t);
    for (const [g] of Object.entries(wanted)) if (!before.has(g)) throw new ActionError(ACT.invalid, 'A group is not in this round');
    for (const [g, t] of changed) {
      const { error } = await admin.from('groups').update({ tee_time: t }).eq('id', g);
      if (error) throw new Error(error.message);
    }
    if (changed.length === 0) return { moved: 0 };
    await audit(admin, player.id, 'round', r.id, { tee_times: changed.map(([g]) => [g, before.get(g)]) }, { action: 'move_tee_times', tee_times: changed, reason: why });
    if (notify) {
      const { data: members } = await admin.from('group_players').select('group_id, player_id').in('group_id', changed.map(([g]) => g));
      const per = new Map<string, string[]>();
      for (const m of (members ?? []) as { group_id: string; player_id: string }[]) {
        const t = wanted[m.group_id]!;
        per.set(m.player_id, [`Your new tee time: ${formatTeeTime(r.play_date, t)} (was ${formatTeeTime(r.play_date, before.get(m.group_id) ?? null)}).`]);
      }
      const list = changed.map(([g, t]) => `${formatTeeTime(r.play_date, before.get(g) ?? null)} → ${formatTeeTime(r.play_date, t)}`).join(', ');
      await tell(admin, await eventOf(admin, r.event_id), `Round ${r.round_number} tee times changed: ${list}`, why, per);
    }
    return { moved: changed.length };
  });
}

/** Cancel a round (it stays on record but no longer counts), or bring it back. */
export async function setRoundCancelled(roundId: string, cancelled: boolean, reason?: string, notify = true): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const admin = createAdminClient();
    const r = await roundOf(admin, roundId);
    const why = reasonSchema.parse(reason);
    const ev = await eventOf(admin, r.event_id);
    if (ev.status === 'final') throw new ActionError(ACT.wrongStatus, 'Reopen the event first');
    if (cancelled && !r.cancelled_at) {
      const { count } = await admin.from('rounds').select('id', { count: 'exact', head: true }).eq('event_id', r.event_id).is('cancelled_at', null);
      if ((count ?? 0) <= 1) throw new ActionError(ACT.invalid, 'This is the only round left: cancel the event instead');
    }
    const { error } = await admin.from('rounds').update({ cancelled_at: cancelled ? new Date().toISOString() : null, change_note: cancelled ? `Cancelled${why ? ` (${why})` : ''}` : null }).eq('id', r.id);
    if (error) throw new Error(error.message);
    await audit(admin, player.id, 'round', r.id, { cancelled_at: r.cancelled_at }, { action: cancelled ? 'cancel_round' : 'restore_round', reason: why });
    if (notify) await tell(admin, ev, cancelled ? `Round ${r.round_number} is cancelled` : `Round ${r.round_number} is back on`, why);
    return null;
  });
}

/** Cancel the whole event (registration closes, it never counts), or bring it back. */
export async function setEventCancelled(eventId: string, cancelled: boolean, reason?: string, notify = true): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const admin = createAdminClient();
    const ev = await eventOf(admin, id.parse(eventId));
    const why = reasonSchema.parse(reason);
    if (ev.status === 'final') throw new ActionError(ACT.wrongStatus, 'A final event cannot be cancelled: reopen it first');
    const { error } = await admin.from('events').update({ cancelled_at: cancelled ? new Date().toISOString() : null, cancel_reason: cancelled ? why || null : null }).eq('id', ev.id);
    if (error) throw new Error(error.message);
    await audit(admin, player.id, 'event', ev.id, { cancelled_at: ev.cancelled_at }, { action: cancelled ? 'cancel_event' : 'restore_event', reason: why });
    if (notify) await tell(admin, ev, cancelled ? 'cancelled' : 'is back on', why);
    return null;
  });
}

/** The notice banner on the event page (null clears it); can be told to the players too. */
export async function setEventNotice(eventId: string, text: string | null, notify = false): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const admin = createAdminClient();
    const ev = await eventOf(admin, id.parse(eventId));
    const t = text === null ? null : z.string().trim().min(1, 'Write the notice first').max(300, 'Keep the notice under 300 characters').parse(text);
    const { error } = await admin.from('events').update({ notice: t, notice_at: t ? new Date().toISOString() : null }).eq('id', ev.id);
    if (error) throw new Error(error.message);
    await audit(admin, player.id, 'event', ev.id, null, { action: 'notice', notice: t });
    if (notify && t) await tell(admin, ev, t, '');
    return null;
  });
}
