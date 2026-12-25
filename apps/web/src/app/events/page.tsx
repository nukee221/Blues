import { requireTourPlayer } from '@/lib/auth';
import { createServerClient } from '@/lib/supabase/server';
import { pickCurrentSeason } from '@/lib/standings';
import { buildEventRows, ribbonText } from '@/lib/eventCards';
import { EventRowCard } from '@/components/EventRowCard';
import SeasonSelect from '@/components/SeasonSelect';
import { headers } from 'next/headers';
import CalendarLinks from '@/components/CalendarLinks';
import { calendarLinks, calendarPath } from '@/lib/calendarFeed';
import { originFromHeaders } from '@/lib/publicOrigin';
import { getT } from '@/lib/i18nServer';

export const dynamic = 'force-dynamic';

/** A season's events in the poster layout (this season unless ?season= names another): coming up, then played. */
export default async function EventsPage({ searchParams }: { searchParams: Promise<{ season?: string }> }) {
  const t = await getT();
  const { player } = await requireTourPlayer();
  const { season: wanted } = await searchParams;
  // User-scoped client: RLS hides draft events.
  const supabase = await createServerClient();
  const [{ data: events }, { data: seasons }] = await Promise.all([
    supabase.from('events').select('id, name, format, status, season_id, cancelled_at, played_on, rounds(play_date, cancelled_at, change_note, tees(courses(name)))'),
    supabase.from('seasons').select('id, year'),
  ]);
  const list = [...((seasons ?? []) as { id: string; year: number }[])].sort((a, b) => b.year - a.year);
  const current = pickCurrentSeason(list);
  const season = list.find((s) => s.id === wanted) ?? current;
  const past = !!season && !!current && season.year < current.year;
  const mine = (events ?? []).filter((e) => !season || e.season_id === season.id);
  const { upcoming, completed } = buildEventRows(mine, season?.year ?? new Date().getFullYear());

  return (
    <div className="space-y-6">
      <div className="text-center">
        <p className="eyebrow text-gold-400">
          {t("Official")} <span className="text-white">{season?.year ?? ''} season</span>
        </p>
        <h1 className="display mt-3 text-5xl">
          {t("The")} <span className="text-gold-grad">{season?.year ?? ''}</span> {t("Events")}
        </h1>
        {!past && (
          <div className="mt-4">
            <span className="ribbon text-xs">
              <span>{ribbonText(upcoming)}</span>
            </span>
          </div>
        )}
      </div>
      {season && <SeasonSelect seasons={list} current={season.id} path="/events" />}

      {upcoming.length === 0 && completed.length === 0 && <p className="text-center text-silver-300">{t("No events yet.")}</p>}

      {upcoming.length > 0 && (
        <ul className="-mx-2 space-y-3" aria-label={t("Upcoming events")}>
          {upcoming.map((r) => (
            <li key={r.id}>
              <EventRowCard row={r} />
            </li>
          ))}
        </ul>
      )}

      {upcoming.some((r) => !r.date) && (
        <p className="eyebrow text-center text-gold-400">
          {t("Dates & courses")} <span className="text-white">{t("announced soon")}</span>
        </p>
      )}

      {!past && <CalendarLinks {...calendarLinks(originFromHeaders(await headers(), 'http://localhost:3000'), calendarPath(player.id, process.env.SUPABASE_SERVICE_ROLE_KEY!))} />}

      {completed.length > 0 && (
        <section aria-labelledby="played" className="space-y-3">
          <h2 id="played" className="eyebrow border-t-2 border-gold-400/70 pt-4 text-center text-silver-300">
            {past ? t('Played in {year}', { year: season!.year }) : t("Played this season")}
          </h2>
          <ul className="-mx-2 space-y-3">
            {completed.map((r) => (
              <li key={r.id}>
                <EventRowCard row={r} compact />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
