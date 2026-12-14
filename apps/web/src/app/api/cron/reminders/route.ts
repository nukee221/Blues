import { timingSafeEqual } from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/admin';
import { getMailer } from '@/lib/mailer';
import { sendDueReminders } from '@/lib/reminders';
import { getPusher } from '@/lib/push';
import { after } from 'next/server';
import { saveDueRoundWeather } from '@/lib/weatherServer';
import { runCourseLibrary } from '@/lib/courseLibraryServer';
import { todayCentral } from '@/lib/goalsServer';

export const dynamic = 'force-dynamic';

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const got = Buffer.from(req.headers.get('authorization') ?? '');
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

/**
 * Called every 15 minutes by the Supabase scheduler (pg_cron, set up in RUNBOOK part 3) with
 * `Authorization: Bearer <CRON_SECRET>`. Sends the automatic evening-before reminders that are due,
 * saves the weather of tour rounds just played, and adds a few courses to the course library.
 */
export async function GET(req: Request) {
  if (!authorized(req)) return new Response('Unauthorized', { status: 401 });
  const appUrl = process.env.APP_URL?.replace(/\/+$/, '');
  if (!appUrl) return new Response('APP_URL is not set', { status: 500 });
  // Also save the weather tour rounds were played in (Batch 6 step 5), after replying.
  try {
    after(() => saveDueRoundWeather(createAdminClient()));
    // And add a few courses to the course library (one part of a state a week, within its share of lookups).
    if (process.env.COURSE_LIBRARY_OFF !== '1') after(() => runCourseLibrary(createAdminClient(), todayCentral()).catch((e) => console.warn('[course library]', e)));
  } catch {
    // Outside a request (unit tests): skip.
  }
  return Response.json(await sendDueReminders(createAdminClient(), getMailer(), new Date(), appUrl, getPusher()));
}
