import { ClubRuleNote } from '@/components/ClubRuleNote';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { formatCentral, formatDayDate } from '@/lib/time';
import { Avatar } from '@/components/Avatar';
import { defendingChampion } from '@/lib/champions';
import { coursesInOrder, eventLogo } from '@/lib/eventCards';
import { LogoTile } from '@/components/LogoTile';
import { requireTourPlayer } from '@/lib/auth';
import { createServerClient } from '@/lib/supabase/server';
import { advanceCount } from '@hgt/scoring';
import RegisterButton from '@/components/RegisterButton';
import { createAdminClient } from '@/lib/supabase/admin';
import { championshipQualifiers } from '@/lib/championship';
import { formatDistance, roundLeaders } from '@/lib/closestPin';
import SkinsBoard from '@/components/SkinsBoard';
import SkinsOptIn from '@/components/SkinsOptIn';
import NassauBoard from '@/components/NassauBoard';
import CalcuttaBoard from '@/components/CalcuttaBoard';
import { biddingOpen, calcuttaSettings, closeIfDue, eventCalcutta, highBids, type CalcuttaView } from '@/lib/calcutta';
import CalcuttaBids, { type BidRow } from '@/components/CalcuttaBids';
import CalcuttaLive from '@/components/CalcuttaLive';
import MemberGuestBoard from '@/components/MemberGuestBoard';
import { eventMemberGuest, mgSettings, type MgView } from '@/lib/memberGuest';
import { playerNames } from '@/lib/skins';
import { eventNassau, type NassauResult, type NassauType } from '@/lib/nassau';
import { eventSkins, skinsAllowed, dollars, type RoundSkins, type SkinsMode } from '@/lib/skins';
import PartnerPicker from '@/components/PartnerPicker';
import { bracketRoundIds } from '@/lib/bracketRounds';
import ImportedResults from '@/components/ImportedResults';
import { maxScoreLabel, maxScoreOf } from '@/lib/maxScore';
import { eventWeather } from '@/lib/eventWeather';
import { WeatherBox } from '@/components/WeatherBox';
import { getT } from '@/lib/i18nServer';

export const dynamic = 'force-dynamic';

type Tee = { name: string; courses: { name: string } | null };

export default async function EventPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  const { player } = await requireTourPlayer();
  const { id } = await params;
  // User-scoped client: RLS makes drafts invisible (-> 404).
  const supabase = await createServerClient();
  const { data: event } = await supabase
    .from('events')
    .select('id, name, format, event_type, season_id, playoff_winner_id, handicap_mode, status, registration_deadline, partner_choice, club_limit, bracket_type, field_limit, team_match, seasons(year), rounds(id, round_number, play_date, ctp_holes, cancelled_at, change_note, tee_id, holes_counted, tees(name, courses(name))), cancelled_at, cancel_reason, notice, source, played_on, max_score_kind, max_score_value, scoring')
    .eq('id', id)
    .maybeSingle();
  if (!event) notFound();

  // Everything below needs only the event, so it is all asked for at once (speed, Dec 2026: it was ~13 trips in a row).
  const deadlineMs = event.registration_deadline ? new Date(event.registration_deadline).getTime() : null;
  const cancelled = !!event.cancelled_at;
  const open = !cancelled && event.status === 'published' && deadlineMs !== null && Date.now() < deadlineMs;
  const gamesAllowed = skinsAllowed(event as { format: string | null; scoring: string | null });
  type GameRound = { id: string; round_number: number; tee_id: string | null; holes_counted?: number[] | null; cancelled_at?: string | null };
  const gameRounds = (event.rounds ?? []) as GameRound[];

  const fieldP = (async () => {
    const { data: regs } = await supabase
      .from('registrations')
      .select('player_id, flight')
      .eq('event_id', id)
      .eq('status', 'registered');
    const ids = (regs ?? []).map((r) => r.player_id as string);
    const { data: players } = ids.length
      ? await supabase.from('public_players').select('id, name, home_club, photo_version').in('id', ids)
      : { data: [] as { id: string; name: string; home_club: string | null; photo_version: number | null }[] };
    return { regs: (regs ?? []) as { player_id: string; flight: string | null }[], ids, players: players ?? [] };
  })();
  // Waitlist (0024): in the order players joined it.
  const waitP = (async () => {
    const { data: waitRows } = await supabase
      .from('registrations')
      .select('player_id, status_changed_at')
      .eq('event_id', id)
      .eq('status', 'waitlist')
      .order('status_changed_at')
      .order('id');
    const waitIds = (waitRows ?? []).map((r) => r.player_id as string);
    const { data: waitPeople } = waitIds.length
      ? await supabase.from('public_players').select('id, name').in('id', waitIds)
      : { data: [] as { id: string; name: string }[] };
    return { waitIds, waitName: new Map((waitPeople ?? []).map((p) => [p.id as string, p.name as string])) };
  })();
  // Closest to the pin: each round's holes and the leader on each (service role: marks are server-only).
  const ctpP = Promise.all(
    [...((event.rounds ?? []) as { id: string; round_number: number; ctp_holes: number[] | null }[])]
      .filter((r) => (r.ctp_holes ?? []).length > 0)
      .sort((a, b) => a.round_number - b.round_number)
      .map(async (r) => ({ round: r.round_number, holes: await roundLeaders(createAdminClient(), r.id, (r.ctp_holes ?? []).map(Number)) })),
  );
  // Skins (0049): who is in, my own opt-in, and each round's results so far (service role).
  // Read on its own so the page still works before 0049 is on the database (then: no skins).
  const skinsP = (async () => {
    const { data: skinsRow } = await supabase.from('events').select('skins_mode, skins_carry, skins_buy_in_cents').eq('id', id).maybeSingle();
    const sk0 = (skinsRow ?? {}) as { skins_mode?: SkinsMode; skins_carry?: boolean; skins_buy_in_cents?: number };
    const skinsMode = (sk0.skins_mode ?? 'off') as SkinsMode;
    const skinsOn = skinsMode !== 'off' && gamesAllowed;
    let skinsIn: string[] = [];
    let skinsRounds: RoundSkins[] = [];
    if (skinsOn) {
      const adm = createAdminClient();
      const [{ data: sk }, results] = await Promise.all([
        adm.from('registrations').select('player_id').eq('event_id', id).eq('status', 'registered').eq('in_skins', true),
        eventSkins(adm, { id, status: event.status as string, skins_mode: skinsMode, skins_carry: sk0.skins_carry !== false, skins_buy_in_cents: Number(sk0.skins_buy_in_cents ?? 0) }, gameRounds)
          .catch(() => [] as RoundSkins[]),
      ]);
      skinsIn = ((sk ?? []) as { player_id: string }[]).map((r) => r.player_id);
      skinsRounds = results;
    }
    return { sk0, skinsMode, skinsOn, skinsIn, skinsRounds };
  })();
  // Nassau (0052): read on its own so the page still works before 0052 is on the database (then: no Nassau).
  const nassauP = (async () => {
    const { data: nassauRow } = await supabase.from('events').select('nassau_mode, nassau_type, nassau_cents').eq('id', id).maybeSingle();
    const na0 = (nassauRow ?? {}) as { nassau_mode?: SkinsMode; nassau_type?: NassauType; nassau_cents?: number };
    const nassauMode = (na0.nassau_mode ?? 'off') as SkinsMode;
    const nassauType = (na0.nassau_type ?? 'match') as NassauType;
    const nassauCents = Number(na0.nassau_cents ?? 0);
    const nassauOn = nassauMode !== 'off' && gamesAllowed;
    let nassauIn: string[] = [];
    let nassau: NassauResult = { names: {}, rounds: [] };
    if (nassauOn) {
      const adm = createAdminClient();
      const [{ data: na }, result] = await Promise.all([
        adm.from('registrations').select('player_id').eq('event_id', id).eq('status', 'registered').eq('in_nassau', true),
        eventNassau(adm, { id, status: event.status as string, nassau_mode: nassauMode, nassau_type: nassauType, nassau_cents: nassauCents }, gameRounds)
          .catch(() => ({ names: {}, rounds: [] }) as NassauResult),
      ]);
      nassauIn = ((na ?? []) as { player_id: string }[]).map((r) => r.player_id);
      nassau = result;
    }
    return { nassauMode, nassauType, nassauCents, nassauOn, nassauIn, nassau };
  })();
  // Calcutta (0053): settings read on their own (null before 0053 is on the database).
  const calP = (async () => {
    let calcutta: CalcuttaView | null = null;
    let calSettings = gamesAllowed ? await calcuttaSettings(supabase, id) : null;
    // Silent bids (0054): close at the deadline; while open, each player's high bid (not the bidder) for the bid list.
    let bidRows: BidRow[] = [];
    if (calSettings) calSettings = await closeIfDue(createAdminClient(), id, calSettings).catch(() => calSettings);
    const bidding = !!calSettings && biddingOpen(calSettings) && event.status !== 'final';
    if (bidding) {
      const adm = createAdminClient();
      const { ids } = await fieldP;
      const [highs, names] = await Promise.all([highBids(adm, id).catch(() => new Map()), playerNames(adm, ids)]);
      bidRows = ids
        .map((pid) => {
          const h = highs.get(pid) as { bidderId: string; amountCents: number; bids: number } | undefined;
          return { playerId: pid, name: names[pid] ?? 'Player', highCents: h ? h.amountCents : null, mine: h?.bidderId === player.id, bids: h?.bids ?? 0 };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
    }
    if (calSettings && calSettings.mode !== 'off' && !bidding) {
      try {
        calcutta = await eventCalcutta(createAdminClient(), id, calSettings);
      } catch {
        calcutta = null;
      }
    }
    return { calcutta, calSettings, bidRows, bidding };
  })();
  // Member/guest (0056): best-ball events with teams of 2 and a match length set.
  const mgP = (async (): Promise<MgView | null> => {
    if (event.format !== 'stroke' || event.scoring !== 'best_ball') return null;
    const mgs = await mgSettings(supabase, id);
    if (!mgs?.holes) return null;
    try {
      const mg = await eventMemberGuest(createAdminClient(), { id, status: event.status as string, handicap_mode: event.handicap_mode as string | null }, mgs, gameRounds);
      return mg.matches.length === 0 && !mg.winnerTeamId ? null : mg;
    } catch {
      return null;
    }
  })();
  // Season Championship: who may sign themselves up (top 8 now), and the playoff winner once recorded.
  const champ = event.event_type === 'championship';
  const qualifiersP = champ && open ? championshipQualifiers(createAdminClient(), event.season_id as string) : null;
  const playoffP = champ && event.playoff_winner_id
    ? supabase.from('public_players').select('name').eq('id', event.playoff_winner_id as string).maybeSingle().then(({ data: w }) => (w?.name as string | undefined) ?? null)
    : null;
  // My partner pick: only shown when I'm registered (checked once the field is in).
  const myPickP = open && event.partner_choice === true
    ? supabase.from('partner_requests').select('partner_id').eq('event_id', id).eq('player_id', player.id).maybeSingle().then(({ data }) => data)
    : null;
  // Per-match rounds (one per bracket match) are shown on the bracket page, not here.
  const roundsP = (async () => {
    const matchRounds = event.format === 'match_play' ? await bracketRoundIds(supabase, id) : new Set<string>();
    const rounds = [...event.rounds].filter((r) => !matchRounds.has(r.id)).sort((a, b) => a.round_number - b.round_number);
    // Imported match play and team cups (6c) have no rounds: their day is events.played_on, their results shown below.
    const pastResults = !!event.source && (event.format === 'match_play' || event.format === 'ryder_cup' || rounds.length === 0);
    // Weather (Batch 6 step 5): forecast for the tee times, or what the round was played in.
    const weather = pastResults ? [] : await eventWeather(createAdminClient(), id, rounds as { id: string; round_number: number; play_date: string | null; tee_id: string | null; cancelled_at?: string | null }[]).catch(() => []);
    return { matchRounds, rounds, pastResults, weather };
  })();

  const [
    { regs, ids, players },
    { waitIds, waitName },
    ctpRounds,
    { sk0, skinsMode, skinsOn, skinsIn, skinsRounds },
    { nassauMode, nassauType, nassauCents, nassauOn, nassauIn, nassau },
    { calcutta, calSettings, bidRows, bidding },
    mg,
    qualifiers,
    playoffWinner,
    pick,
    { matchRounds, rounds, pastResults, weather },
  ] = await Promise.all([fieldP, waitP, ctpP, skinsP, nassauP, calP, mgP, qualifiersP, playoffP, myPickP, roundsP]);

  const flightOf = new Map(regs.filter((r) => r.flight).map((r) => [r.player_id, r.flight as string]));
  const isRegistered = ids.includes(player.id);
  const myWait = waitIds.indexOf(player.id) + 1;
  const limit = (event.field_limit as number | null) ?? null;
  const full = limit !== null && ids.length >= limit;
  const field = [...players].sort((a, b) => a.name.localeCompare(b.name));
  const skinsBuyIn = Number(sk0.skins_buy_in_cents ?? 0);
  const skinsLabel = `${skinsMode === 'both' ? 'gross and net' : skinsMode}${skinsBuyIn > 0 ? `, ${dollars(skinsBuyIn)} a round${skinsMode === 'both' ? ' each' : ''}` : ''} · ${skinsIn.length} in`;
  const nassauLabel = `${nassauType === 'match' ? 'head-to-head in your group' : 'field pool'}, ${nassauMode === 'both' ? 'gross and net' : nassauMode}${nassauCents > 0 ? `, ${dollars(nassauCents)} ${nassauType === 'match' ? 'a bet' : 'a round'}` : ''} · ${nassauIn.length} in`;
  const qualified = champ && open && !isRegistered ? (qualifiers ?? new Set<string>()).has(player.id) : true;
  const canPick = open && isRegistered && event.partner_choice === true;
  const myPick = canPick ? pick : null;
  const dates = [...rounds.map((r) => r.play_date), pastResults ? (event.played_on as string | null) : null].filter((d): d is string => !!d).sort();
  const courses = coursesInOrder(rounds);
  // Two- and three-day events can move courses: then list each round's day and course.
  const schedule = rounds.map((r) => ({
    key: r.id,
    label: t('Round {n}', { n: r.round_number }),
    day: r.play_date ? formatDayDate(r.play_date) : t("Date to be announced"),
    course: (r.tees as unknown as Tee | null)?.courses?.name ?? 'TBA',
    cancelled: !!r.cancelled_at,
    note: (r.change_note as string | null) ?? null,
  }));
  // Changes (0042): notes on rounds that moved, were postponed or cancelled.
  const roundNotes = schedule.filter((r) => r.note);
  const multiRound = schedule.length > 1;

  const year = (event.seasons as unknown as { year: number } | null)?.year ?? null;
  const defending = year ? defendingChampion(event.name, year) : null;
  const logo = eventLogo(event.name);
  const uniqueDates = [...new Set(dates)];
  // One round: Date and Course. Two or three rounds (36/54 holes, maybe on different courses): a schedule instead.
  const facts: [string, string][] = [
    ...(multiRound
      ? []
      : ([
          ['Date', uniqueDates.length ? uniqueDates.map(formatDayDate).join(' & ') : 'TBA'],
          ...(pastResults && !courses[0] ? [] : ([['Course', courses[0] ?? 'TBA']] as [string, string][])),
        ] as [string, string][])),
    ['Format', event.format === 'match_play' ? t("Match play") : event.format === 'ryder_cup' ? t("Ryder Cup") : rounds.length === 0 ? t("Stroke play") : `${rounds.length * 18} holes, stroke`],
    ...(maxScoreOf(event.max_score_kind as string | null, event.max_score_value as number | null) ? ([[t("Max score"), maxScoreLabel(maxScoreOf(event.max_score_kind as string | null, event.max_score_value as number | null))!.replace(/^Max /, '').replace(/^./, (c) => c.toUpperCase())]] as [string, string][]) : []),
    ...(pastResults ? [] : ([[t("Register by"), event.registration_deadline ? formatCentral(event.registration_deadline) : t("No deadline")]] as [string, string][])),
  ];

  return (
    <div className="space-y-6">
      {/* Banner, as in public/brand/event-banner-example.png: logo on white, red stripe, navy title. */}
      <header className="event-banner -mx-5 flex min-h-[176px] overflow-hidden border-y border-white/10 shadow-lg shadow-black/40">
        <div className="flex w-[34%] shrink-0 items-center justify-center bg-navy-900 p-3">
          <LogoTile src={logo === '/brand/flag-icon.webp' ? '/brand/shield-2027-transparent.webp' : logo} size={100} />
        </div>
        <div className="poster-only w-1.5 shrink-0 bg-brandred-600 shadow-[2px_0_0_0_theme(colors.silver.300)]" />
        <div className="flex min-w-0 flex-1 flex-col justify-center bg-navy-800 px-4 py-4">
          <p className="eyebrow text-[10px] text-silver-300">{t("Huntsville Golf Tour")}</p>
          {year && !event.name.includes(String(year)) && (
            <p className="display mt-1 text-4xl">
              <span className="text-gold-grad">{year}</span>
            </p>
          )}
          <h1 className="display mt-1 text-3xl text-white">
            {year && event.name.includes(String(year))
              ? event.name.split(String(year)).flatMap((part: string, i: number) => (i === 0 ? [part] : [<span key={i} className="text-gold-grad">{year}</span>, part]))
              : event.name}
          </h1>
          <span className="poster-only mt-3 block h-1 w-12 bg-brandred-600" />
        </div>
      </header>

      <dl className="card-dark grid grid-cols-2 gap-x-4 gap-y-4 p-4">
        {multiRound && (
          <div className="col-span-2">
            <dt className="eyebrow text-[10px] text-silver-400">{t("Schedule")}</dt>
            <dd>
              <ol className="mt-1 divide-y divide-white/10">
                {schedule.map((r) => (
                  <li key={r.key} className="flex items-center gap-3 py-2">
                    <span className="eyebrow w-16 shrink-0 text-[10px] tracking-[0.15em] text-gold-400">{r.label}</span>
                    <span className="min-w-0">
                      <span className={`display block text-xl ${r.cancelled ? 'text-silver-400 line-through' : 'text-white'}`}>{r.day}</span>
                      <span className="block text-sm text-silver-300">{r.course}{r.cancelled && <span className="ml-2 rounded bg-brandred-600 px-1.5 text-xs font-bold text-white">{t("Cancelled")}</span>}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </dd>
          </div>
        )}
        {facts.map(([k, v]) => (
          <div key={k} className={k === 'Date' || k === 'Course' ? 'col-span-2' : ''}>
            <dt className="eyebrow text-[10px] text-silver-400">{k}</dt>
            <dd className={k === 'Date' ? 'display mt-1 text-2xl text-white' : 'mt-1 whitespace-pre-line font-semibold text-white'}>{v}</dd>
          </div>
        ))}
        {defending && (
          <div className="col-span-2 border-t border-white/10 pt-3">
            <dt className="eyebrow text-[10px] text-silver-400">{t("Defending champion")}</dt>
            <dd className="display mt-1 text-xl text-gold-400">{defending.champion}</dd>
            {defending.note && <dd className="text-sm text-silver-300">{defending.note}</dd>}
          </div>
        )}
      </dl>

      <WeatherBox items={weather} />

      {cancelled && (
        <p role="alert" className="rounded-lg border-2 border-brandred-500 bg-brandred-700/30 p-3 font-semibold text-white">This event is cancelled{event.cancel_reason ? `: ${event.cancel_reason}` : ''}.</p>
      )}
      {event.notice && (
        <section aria-label={t("Notice")} className="rounded-lg border-l-4 border-gold-400 bg-navy-800 p-3">
          <p className="eyebrow text-xs text-gold-400">{t("Notice")}</p>
          <p className="mt-1 whitespace-pre-line text-white">{event.notice}</p>
        </section>
      )}
      {roundNotes.length > 0 && (
        <ul aria-label={t("Changes")} className="space-y-1 text-sm">
          {roundNotes.map((r) => <li key={r.key} className="text-silver-300"><span className="font-semibold text-gold-400">{r.label}:</span> {r.note}</li>)}
        </ul>
      )}

      <ClubRuleNote limit={event.club_limit} />

      {event.format === 'match_play' && !pastResults && (
        <p className="text-sm text-silver-300">Top {advanceCount(ids.length)} advance (8 at 16+ players)</p>
      )}
      {pastResults && <ImportedResults supabase={supabase} eventId={event.id} format={event.format as 'match_play' | 'ryder_cup' | 'stroke'} />}

      {champ && (
        <p className="text-sm text-silver-300">Season Championship{event.rounds?.length ? `: ${event.rounds.length * 18} holes` : ''}, {event.handicap_mode === 'net' ? 'net' : 'gross'}. The top 8 in season points (ties at 8th included) can sign up; a commissioner can add others. A tie for 1st goes to a playoff.</p>
      )}
      {playoffWinner && <p className="font-semibold text-gold-400">🏆 {playoffWinner} won the playoff for 1st</p>}

      <div className={`space-y-3 ${pastResults ? 'hidden' : ''}`}>
        {open && champ && !isRegistered && myWait === 0 && !qualified ? (
          <p className="text-center text-sm font-semibold text-silver-300">{t("You’re not in the top 8 in season points yet. Ask a commissioner if you should be added.")}</p>
        ) : open ? (
          <>
            {myWait > 0 && <p className="text-center font-semibold text-gold-400">You’re #{myWait} on the waitlist</p>}
            {!isRegistered && myWait === 0 && full && <p className="text-center text-sm text-silver-300">{t("The field is full: sign up to join the waitlist.")}</p>}
            <RegisterButton eventId={event.id} state={isRegistered ? 'registered' : myWait > 0 ? 'waitlist' : 'none'} full={full} />
            {skinsOn && isRegistered && <SkinsOptIn eventId={event.id} inSkins={skinsIn.includes(player.id)} label={skinsLabel} />}
            {nassauOn && isRegistered && <SkinsOptIn game="nassau" eventId={event.id} inSkins={nassauIn.includes(player.id)} label={nassauLabel} />}
          </>
        ) : (
          <p className="eyebrow text-center text-silver-400">{t("Registration is closed")}</p>
        )}
        {canPick && (
          <PartnerPicker
            eventId={event.id}
            current={(myPick?.partner_id as string | undefined) ?? null}
            options={field.filter((f) => f.id !== player.id).map((f) => ({ id: f.id, name: f.name }))}
          />
        )}
        <div className="grid grid-cols-2 gap-3">
          {/* Pods and team match play have no stroke rounds: their standings are the Pods page and the bracket. */}
          {!(event.format === 'match_play' && (event.bracket_type === 'pods' || event.team_match)) && event.format !== 'ryder_cup' && (
            <Link href={`/events/${event.id}/leaderboard`} className="btn-red">
              {t("Leaderboard")}
            </Link>
          )}
          <Link href={`/events/${event.id}/tee-sheet`} className="btn-red">
            {t("Tee sheet")}
          </Link>
          {event.status === 'in_progress' && (
            <Link href={`/events/${event.id}/pace`} className="btn-red col-span-2">
              {t("Pace of play")}
            </Link>
          )}
          {event.format === 'ryder_cup' && (
            <>
              <Link href={`/events/${event.id}/ryder`} className="btn-red col-span-2">
                {t("Ryder Cup board")}
              </Link>
              <Link href={`/events/${event.id}/draft`} className="btn-red">
                {t("Draft room")}
              </Link>
              <Link href={`/events/${event.id}/lineups`} className="btn-red">
                {t("Lineups")}
              </Link>
            </>
          )}
          {event.format === 'match_play' && event.bracket_type === 'pods' && (
            <Link href={`/events/${event.id}/pods`} className="btn-red col-span-2">
              {t("Pods")}
            </Link>
          )}
          {event.format === 'match_play' && (
            <Link href={`/events/${event.id}/bracket`} className="btn-red col-span-2">
              {t("Bracket")}
            </Link>
          )}
        </div>
      </div>

      {ctpRounds.length > 0 && (
        <section aria-labelledby="ctp">
          <h2 id="ctp" className="eyebrow border-b-2 border-gold-400/70 pb-2 text-silver-300">📍 Closest to the pin</h2>
          {ctpRounds.map((r) => (
            <div key={r.round}>
              {ctpRounds.length > 1 && <p className="eyebrow mt-3 text-xs text-gold-400">Round {r.round}</p>}
              <ul className="divide-y divide-white/10">
                {r.holes.map((h) => (
                  <li key={h.hole} className="flex min-h-[48px] items-center justify-between gap-3 py-2">
                    <span className="font-semibold">Hole {h.hole}</span>
                    <span className="text-right">{h.leader ? <><span className="font-semibold">{h.leader.name}</span> <span className="text-silver-300">· {formatDistance(h.leader.inches)}</span></> : <span className="text-silver-400">{t("Nobody on the green yet")}</span>}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}

      {skinsOn && skinsRounds.length > 0 && <SkinsBoard rounds={skinsRounds} carry={sk0.skins_carry !== false} players={skinsIn.length} />}
      {bidding && calSettings && bidRows.length > 0 && <CalcuttaBids eventId={event.id} rows={bidRows} minBidCents={calSettings.minBidCents} raiseCents={calSettings.raiseCents} closes={formatCentral(calSettings.deadline!)} />}
      {mg && <MemberGuestBoard view={mg} />}
      {calSettings?.mode === 'auction' && event.status !== 'final' && (calcutta?.lots.length ?? 0) < ids.length && <CalcuttaLive eventId={event.id} />}
      {calcutta && calcutta.lots.length > 0 && !(calSettings?.mode === 'auction' && (calcutta?.lots.length ?? 0) < ids.length) && <CalcuttaBoard view={calcutta} final={event.status === 'final'} />}
      {nassauOn && nassau.rounds.length > 0 && <NassauBoard result={nassau} type={nassauType} cents={nassauCents} players={nassauIn.length} />}

      <section aria-labelledby="field" className={pastResults ? 'hidden' : undefined}>
        <h2 id="field" className="eyebrow flex items-baseline justify-between border-b-2 border-gold-400/70 pb-2 text-silver-300">
          <span>{t("Registered")}</span>
          <span className="display text-2xl tracking-normal text-white">{field.length}{limit !== null && <span className="text-silver-400"> / {limit}</span>}</span>
        </h2>
        {field.length === 0 ? (
          <p className="mt-3 text-sm text-silver-300">{t("Nobody yet.")}</p>
        ) : (
          <ul className="divide-y divide-white/10">
            {field.map((p) => (
              <li key={p.id} className="flex min-h-[56px] items-center gap-3 py-2">
                <Avatar playerId={p.id} name={p.name} photoVersion={p.photo_version} size={36} />
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{p.name}</span>
                  {p.home_club && <span className="block truncate text-xs text-silver-400">{p.home_club}</span>}
                </span>
                {flightOf.has(p.id) && <span aria-label={`Flight ${flightOf.get(p.id)}`} className={`ml-auto rounded border border-gold-400/70 px-1.5 text-xs font-bold text-gold-400`}>{flightOf.get(p.id)}</span>}
                {p.id === player.id && <span className={`${flightOf.has(p.id) ? '' : 'ml-auto '}rounded bg-gold-400 px-1.5 text-xs font-bold text-navy-950`}>{t("You")}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>

      {waitIds.length > 0 && (
        <section aria-labelledby="waitlist">
          <h2 id="waitlist" className="eyebrow flex items-baseline justify-between border-b-2 border-gold-400/70 pb-2 text-silver-300">
            <span>{t("Waitlist")}</span>
            <span className="display text-2xl tracking-normal text-white">{waitIds.length}</span>
          </h2>
          <ol className="divide-y divide-white/10">
            {waitIds.map((pid, i) => (
              <li key={pid} className="flex min-h-[48px] items-center gap-3 py-2">
                <span className="display w-8 text-xl text-gold-400">{i + 1}</span>
                <span className="font-semibold">{waitName.get(pid) ?? 'Player'}</span>
                {pid === player.id && <span className="ml-auto rounded bg-gold-400 px-1.5 text-xs font-bold text-navy-950">{t("You")}</span>}
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
