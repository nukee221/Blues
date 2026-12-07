'use server';
import { z } from 'zod';
import { requireCommissioner, requireUser } from '@/lib/auth';
import { assertOnTour } from '@/lib/tourAccess';
import { createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { notifyPromotions } from '@/lib/waitlist';
import { postAuto } from '@/lib/chatPosts';
import { noteFollowers } from '@/lib/followNotes';
import { championshipQualifiers } from '@/lib/championship';

const idSchema = z.string().uuid();
const statusSchema = z.enum(['registered', 'withdrawn']);
type RegStatus = z.infer<typeof statusSchema>;

type EventRow = { id: string; status: string; registration_deadline: string | null; event_type: string; season_id: string; cancelled_at?: string | null };
type RegRow = { id: string; status: RegStatus | 'waitlist' };
/** After a player's own change: in the field, on the waitlist (the event was full), or out. */
export type OwnStatus = { status: 'registered' | 'waitlist' | 'withdrawn' };

/**
 * Self-service change as the signed-in player. The player's own client is used so RLS
 * (published + before deadline + own row) enforces the same rule; the explicit checks
 * here just give clear errors (a Season Championship sign-up is checked here and written with the
 * service role: 0034). Update-or-insert (no upsert): the column grant only
 * allows updating `status`.
 */
async function setOwn(eventId: string, status: RegStatus): Promise<ActionResult<OwnStatus>> {
  const { player } = await requireUser();
  return toResult(async () => {
    assertOnTour(player);
    idSchema.parse(eventId);
    const own = await createServerClient();

    const { data: event, error: eventError } = await own
      .from('events')
      .select('id, status, registration_deadline, event_type, season_id, cancelled_at')
      .eq('id', eventId)
      .maybeSingle();
    if (eventError) throw new Error(eventError.message);
    const ev = event as EventRow | null;
    if (!ev || ev.status === 'draft') throw new ActionError(ACT.notFound, 'Event not found');
    if (ev.cancelled_at && status === 'registered') throw new ActionError(ACT.registrationClosed, 'This event is cancelled');
    if (ev.status !== 'published' || !ev.registration_deadline || Date.now() >= new Date(ev.registration_deadline).getTime()) {
      throw new ActionError(ACT.registrationClosed, 'Registration is closed');
    }
    // The Season Championship: only qualifiers sign themselves up (the commissioner adds anyone else).
    // Its writes go through the service role (0034) once the checks here have passed.
    const champ = ev.event_type === 'championship';
    if (champ && status === 'registered') {
      const qualified = await championshipQualifiers(createAdminClient(), ev.season_id);
      if (!qualified.has(player.id)) throw new ActionError(ACT.invalid, 'Only the top 8 in season points can sign up for the Championship. Ask a commissioner to add you.');
    }
    const supabase = champ ? createAdminClient() : own;

    const { data: existing, error: readError } = await supabase
      .from('registrations')
      .select('id, status')
      .eq('event_id', eventId)
      .eq('player_id', player.id)
      .maybeSingle();
    if (readError) throw new Error(readError.message);
    const reg = existing as RegRow | null;

    // A full event turns 'registered' into 'waitlist' (0024 trigger); read back what was stored.
    const stored = async (): Promise<OwnStatus> => {
      const { data, error } = await supabase.from('registrations').select('status').eq('event_id', eventId).eq('player_id', player.id).maybeSingle();
      if (error) throw new Error(error.message);
      return { status: ((data as { status: OwnStatus['status'] } | null)?.status ?? 'withdrawn') };
    };
    if (reg) {
      if (reg.status === status || (status === 'registered' && reg.status === 'waitlist')) return stored();
      const { error } = await supabase.from('registrations').update({ status }).eq('id', reg.id);
      if (error) throw new Error(error.message);
      // Withdrawing from the field may have moved the next waitlisted player up: tell them.
      if (status === 'withdrawn') await notifyPromotions(createAdminClient(), eventId);
      const now = await stored();
      if (status === 'registered' && now.status === 'registered') await postSignUp(eventId, player.name, player.id);
      return now;
    }
    if (status === 'withdrawn') return { status: 'withdrawn' }; // nothing to withdraw
    const { error } = await supabase
      .from('registrations')
      .insert({ event_id: eventId, player_id: player.id, status: 'registered' });
    // A concurrent double-click already inserted the row: still signed up.
    if (error && error.code !== '23505') throw new Error(error.message);
    const now = await stored();
    if (!error && now.status === 'registered') await postSignUp(eventId, player.name, player.id);
    return now;
  });
}

/** Tour news: "Alex Turner signed up for the Masters (14 of 16)". */
async function postSignUp(eventId: string, name: string, playerId?: string): Promise<void> {
  try {
    await signUpPost(eventId, name);
    if (playerId) {
      const { data: ev } = await createAdminClient().from('events').select('name').eq('id', eventId).maybeSingle();
      await noteFollowers(createAdminClient(), [playerId], (n) => `${n} signed up for ${(ev?.name as string) ?? 'an event'}.`, eventId, `signup:${eventId}:${playerId}`);
    }
  } catch {
    // Best effort: the chat never fails a sign-up.
  }
}

async function signUpPost(eventId: string, name: string): Promise<void> {
  const admin = createAdminClient();
  const [{ data: ev }, { count }] = await Promise.all([
    admin.from('events').select('name, field_limit').eq('id', eventId).maybeSingle(),
    admin.from('registrations').select('id', { count: 'exact', head: true }).eq('event_id', eventId).eq('status', 'registered'),
  ]);
  if (!ev) return;
  await postAuto(admin, `${name} signed up for ${ev.name} (${count ?? 0}${ev.field_limit ? ` of ${ev.field_limit}` : ' in'}).`, eventId);
}

export async function register(eventId: string): Promise<ActionResult<OwnStatus>> {
  return setOwn(eventId, 'registered');
}

export async function withdraw(eventId: string): Promise<ActionResult<OwnStatus>> {
  return setOwn(eventId, 'withdrawn');
}

/**
 * Commissioner adds/removes a player in any non-final status, even after close, and over the field
 * limit (e.g. moving a waitlisted player up after registration closes). Audited.
 */
export async function adminSetRegistration(eventId: string, playerId: string, status: RegStatus): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    idSchema.parse(eventId);
    idSchema.parse(playerId);
    statusSchema.parse(status);
    const admin = createAdminClient();

    const { data: event, error: eventError } = await admin
      .from('events')
      .select('id, status, registration_deadline')
      .eq('id', eventId)
      .maybeSingle();
    if (eventError) throw new Error(eventError.message);
    if (!event) throw new ActionError(ACT.notFound, 'Event not found');
    if ((event as EventRow).status === 'final') throw new ActionError(ACT.eventFinal, 'Cannot change registrations on a final event');

    const { data: existing, error: readError } = await admin
      .from('registrations')
      .select('id, status')
      .eq('event_id', eventId)
      .eq('player_id', playerId)
      .maybeSingle();
    if (readError) throw new Error(readError.message);
    const reg = existing as RegRow | null;

    let regId: string;
    if (reg) {
      if (reg.status === status) return null;
      const { error } = await admin.from('registrations').update({ status }).eq('id', reg.id);
      if (error) throw new Error(error.message);
      regId = reg.id;
    } else {
      if (status === 'withdrawn') return null;
      const { data, error } = await admin
        .from('registrations')
        .insert({ event_id: eventId, player_id: playerId, status })
        .select('id')
        .single();
      if (error || !data) throw new Error(error?.message ?? 'Could not add registration');
      regId = data.id as string;
    }

    const { error: auditError } = await admin.from('audit_log').insert({
      actor_player_id: player.id,
      entity: 'registration',
      entity_id: regId,
      before: reg ? { status: reg.status } : null,
      after: { event_id: eventId, player_id: playerId, status },
    });
    if (auditError) throw new Error(auditError.message);
    await notifyPromotions(admin, eventId);
    return null;
  });
}
