import CopyEvent from '@/components/CopyEvent';
import ForceLock, { type ForceCard } from '@/components/ForceLock';
import { loadCard } from '@/lib/cardData';
import { missingHoles } from '@/lib/forceLock';
import TvLink from '@/components/TvLink';
import FlightsAdmin from '@/components/FlightsAdmin';
import SkinsAdmin from '@/components/SkinsAdmin';
import NassauAdmin from '@/components/NassauAdmin';
import CalcuttaAdmin from '@/components/CalcuttaAdmin';
import { biddingOpen, calcuttaLots, calcuttaSettings, closeIfDue, highBids, type LotRow } from '@/lib/calcutta';
import type { NassauType } from '@/lib/nassau';
import BestRoundOnly from '@/components/BestRoundOnly';
import { skinsAllowed, type SkinsMode } from '@/lib/skins';
import PointsOptions from '@/components/PointsOptions';
import CupMatchesAdmin from '@/components/CupMatchesAdmin';
import { cupMatchesText } from '@/lib/cupMatches';
import EventChanges, { type ChangeRound, type Entrant } from '@/components/EventChanges';
import { getTeeInfo } from '@/lib/courses';
import { holesEveryoneFinished } from '@/lib/roundHoles';
import { formatRoundDate } from '@/lib/time';
import ChampionshipPlayoff from '@/components/ChampionshipPlayoff';
import { loadPointsEvent, strokePlacings, tiedLeaders } from '@/lib/pointsCore';
import { headers } from 'next/headers';
import { originFromHeaders } from '@/lib/publicOrigin';
import HandicapOverrides from '@/components/HandicapOverrides';
import Link from 'next/link';
import type { StablefordTable } from '@hgt/scoring';
import { notFound } from 'next/navigation';
import { requireCommissioner } from '@/lib/auth';
import { createServerClient } from '@/lib/supabase/server';
import EventForm, { type EventFormValue } from '@/components/EventForm';
import AdminRegistrations from '@/components/AdminRegistrations';
import ReminderAdmin from '@/components/ReminderAdmin';
import SetupSteps from '@/components/SetupSteps';
import NextStepBox from '@/components/NextStepBox';
import { createAdminClient } from '@/lib/supabase/admin';
import { eventDayCounts, type DayGroup } from '@/lib/eventDay';
import { allRows } from '@/lib/allRows';
import { eventSetupSteps } from '@/lib/eventSetup';
import type { EventStatus } from '@/lib/eventStatus';
import { bracketRoundIds, openMatchRounds } from '@/lib/bracketRounds';

export const dynamic = 'force-dynamic';

type Supabase = Awaited<ReturnType<typeof createServerClient>>;

/**
 * Event-day state of every group in the event's own rounds. Uses the service role (the caller
 * is a checked commissioner): whether a scorer has joined is the column-restricted device token.
 */
async function dayGroups(rounds: { id: string; round_number: number }[]): Promise<DayGroup[]> {
  if (rounds.length === 0) return [];
  const admin = createAdminClient();
  const roundNo = new Map(rounds.map((r) => [r.id, r.round_number]));
  const { data: groups } = await admin
    .from('groups')
    .select('id, round_id, scorer_device_token, signed_at, locked')
    .in('round_id', rounds.map((r) => r.id));
  const list = groups ?? [];
  if (list.length === 0) return [];
  const scores = await allRows((from, to) =>
    admin.from('scores').select('group_id').in('group_id', list.map((g) => g.id)).not('gross', 'is', null).order('id').range(from, to),
  );
  const scored = new Set(scores.map((x) => x.group_id as string));
  return list.map((g) => ({
    roundNumber: roundNo.get(g.round_id) ?? 0,
    joined: !!g.scorer_device_token,
    scoring: scored.has(g.id),
    signed: !!g.signed_at || g.locked,
  }));
}

/** Groups of the event's rounds whose card is not yet signed, with who is in them and how far along. */
async function unsignedGroups(supabase: Supabase, rounds: { id: string; round_number: number }[]) {
  if (rounds.length === 0) return [];
  const roundNo = new Map(rounds.map((r) => [r.id, r.round_number]));
  const { data: groups } = await supabase
    .from('groups')
    .select('id, round_id, tee_time, locked, signed_at')
    .in('round_id', rounds.map((r) => r.id))
    .eq('locked', false)
    .is('signed_at', null)
    .order('tee_time', { ascending: true, nullsFirst: false });
  const list = groups ?? [];
  if (list.length === 0) return [];
  const ids = list.map((g) => g.id);
  const [{ data: members }, { data: sigs }] = await Promise.all([
    supabase.from('group_players').select('group_id, player_id').in('group_id', ids),
    supabase.from('signatures').select('group_id, role').in('group_id', ids),
  ]);
  const pids = [...new Set((members ?? []).map((m) => m.player_id))];
  const { data: people } = pids.length ? await supabase.from('players').select('id, name').in('id', pids) : { data: [] };
  const name = new Map((people ?? []).map((p: { id: string; name: string }) => [p.id, p.name]));
  return list
    .map((g) => {
      const n = (sigs ?? []).filter((s) => s.group_id === g.id).length;
      return {
        id: g.id,
        roundId: g.round_id as string,
        roundNumber: roundNo.get(g.round_id) ?? 0,
        names: (members ?? [])
          .filter((m) => m.group_id === g.id)
          .map((m) => name.get(m.player_id) ?? 'Player')
          .join(', '),
        status: n === 0 ? 'not signed' : '1 of 2 signed',
      };
    })
    .sort((a, b) => a.roundNumber - b.roundNumber);
}

export default async function EditEventPage({ params }: { params: Promise<{ id: string }> }) {
  await requireCommissioner();
  const { id } = await params;
  const supabase = await createServerClient();

  // The event is asked for alongside the seasons and tees (speed, Dec 2026).
  const eventP = id === 'new'
    ? null
    : supabase.from('events').select('*, rounds(id, round_number, tee_id, play_date, kind, reminder_sent_at)').eq('id', id).maybeSingle();
  const [{ data: seasons }, { data: tees }] = await Promise.all([
    supabase.from('seasons').select('id, year').order('year', { ascending: false }),
    supabase.from('tees').select('id, name, courses(name)').order('name'),
  ]);
  const seasonOptions = seasons ?? [];
  const teeOptions = (tees ?? []).map((t) => ({
    id: t.id,
    label: `${(t.courses as unknown as { name: string } | null)?.name ?? 'Course'} – ${t.name}`,
  }));

  if (id === 'new') {
    const initial: EventFormValue = {
      seasonId: seasonOptions[0]?.id ?? '',
      name: '',
      eventType: 'regular',
      format: 'stroke',
      handicapMode: 'net',
      allowancePct: 100,
      handicapBasis: 'index',
      matchStrokes: 'full',
      scoring: 'strokes',
      stablefordPoints: null,
      scoresPerHole: 1,
      teamPoints: 'average',
      clubLimit: null,
      maxScore: null,
      fieldLimit: null,
      teamSize: null,
      partnerChoice: false,
      ryderCup: null,
      teamMatch: null,
      teamHcp: null,
      bracketType: 'single',
      podAdvance: null,
      registrationDeadline: '',
      rounds: [{ roundNumber: 1, teeId: '', playDate: null, kind: 'stroke' }],
    };
    const { data: everyone } = await supabase.from('players').select('id, name').eq('on_tour', true).order('name');
    return <EventForm initial={initial} seasons={seasonOptions} tees={teeOptions} players={everyone ?? []} />;
  }

  const { data: event } = await eventP!;
  if (!event) notFound();
  // Per-match rounds (createMatchCard) are managed from the bracket page, not the event form.
  const matchRounds = event.format === 'match_play' ? await bracketRoundIds(supabase, id) : new Set<string>();
  const formRounds = (event.rounds as { id: string; round_number: number; tee_id: string; play_date: string | null; kind: 'stroke' | 'match'; reminder_sent_at: string | null }[]).filter(
    (r) => !matchRounds.has(r.id),
  );

  const initial: EventFormValue = {
    id: event.id,
    seasonId: event.season_id,
    name: event.name,
    eventType: event.event_type,
    format: event.format === 'match_play' ? 'match_play' : event.format === 'ryder_cup' ? 'ryder_cup' : 'stroke',
    handicapMode: event.handicap_mode === 'gross' ? 'gross' : 'net',
    allowancePct: event.allowance_pct,
    handicapBasis: event.handicap_basis,
    matchStrokes: event.match_strokes,
    scoring: event.scoring === 'stableford' || event.scoring === 'quota' || event.scoring === 'best_ball' || event.scoring === 'shamble' ? event.scoring : 'strokes',
    stablefordPoints: (event.stableford_points as StablefordTable | null) ?? null,
    scoresPerHole: event.scores_per_hole === 2 ? 2 : 1,
    teamPoints: event.team_points === 'full' || event.team_points === 'winners_share' ? event.team_points : 'average',
    clubLimit: event.club_limit ?? null,
    maxScore: event.max_score_kind && event.max_score_value ? { kind: event.max_score_kind, value: Number(event.max_score_value) } : null,
    fieldLimit: event.field_limit ?? null,
    // Older team events saved before team size was on the form: a team format means teams of 2.
    teamSize: event.team_size === 2 || event.team_size === 3 || event.team_size === 4
      ? event.team_size
      : event.scoring === 'best_ball' || event.scoring === 'shamble' || event.team_match ? 2 : null,
    partnerChoice: event.partner_choice === true,
    ryderCup: event.format === 'ryder_cup'
      ? {
          redCaptain: event.rc_red_captain ?? null,
          blueCaptain: event.rc_blue_captain ?? null,
          firstPick: event.rc_first_pick === 'blue' ? 'blue' : 'red',
          pointsPerPoint: event.rc_points_per_point == null ? 0 : Number(event.rc_points_per_point),
          winnerBonus: event.rc_winner_bonus == null ? 0 : Number(event.rc_winner_bonus),
        }
      : null,
    bracketType: event.bracket_type === 'pods' ? 'pods' : 'single',
    podAdvance: event.pod_advance ?? null,
    teamHcp: event.team_hcp_method ? { method: event.team_hcp_method, pct1: event.team_hcp_pct1 ?? 0, pct2: event.team_hcp_pct2 ?? 0 } : null,
    teamMatch: event.team_match === 'best_ball' || event.team_match === 'scramble' || event.team_match === 'alt_shot' ? event.team_match : null,
    registrationDeadline: event.registration_deadline ?? '',
    rounds: [...formRounds]
      .sort((a, b) => a.round_number - b.round_number)
      .map((r) => ({ roundNumber: r.round_number, teeId: r.tee_id, playDate: r.play_date, kind: r.kind })),
  };
  const [{ data: roster }, { data: regs }, { data: roundGroups }, { data: bracket }] = await Promise.all([
    supabase.from('players').select('id, name, handicap_index').eq('on_tour', true).order('name'),
    supabase.from('registrations').select('player_id').eq('event_id', id).eq('status', 'registered'),
    formRounds.length
      ? supabase.from('groups').select('round_id').in('round_id', formRounds.map((r) => r.id))
      : Promise.resolve({ data: [] as { round_id: string }[] }),
    event.format === 'match_play'
      ? supabase.from('brackets').select('id, bracket_matches(id)').eq('event_id', id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const rosterList = roster ?? [];
  // Every part below needs only the event and the roster, so they are all asked for at once
  // (speed, Dec 2026: this page made ~35 trips to the database one after another).
  const unsignedP = event.status === 'in_progress' ? unsignedGroups(supabase, event.rounds) : Promise.resolve([] as Awaited<ReturnType<typeof unsignedGroups>>);
  // End event anyway: who on each unsigned card is missing holes.
  // Each card is named "Round 1 · Group 2", numbered as on the round's score sheet (Stephen, 2026-12-14: not every name again).
  const forceCardsP = unsignedP.then(async (unsigned) => {
    const admin = createAdminClient();
    const roundIds = [...new Set(unsigned.map((g) => g.roundId))];
    const { data: all } = roundIds.length
      ? await admin.from('groups').select('id, round_id').in('round_id', roundIds).order('tee_time', { ascending: true, nullsFirst: false }).order('created_at')
      : { data: [] as { id: string; round_id: string }[] };
    const groupNo = new Map<string, number>();
    for (const r of roundIds) (all ?? []).filter((x) => x.round_id === r).forEach((x, i) => groupNo.set(x.id, i + 1));
    return Promise.all(unsigned.map(async (g): Promise<ForceCard> => {
      const card = await loadCard(admin, { id: g.id, round_id: g.roundId });
      return { groupId: g.id, label: `Round ${g.roundNumber} · Group ${groupNo.get(g.id) ?? '?'}`, kind: card.round.kind, holeCount: card.holes.length, missing: missingHoles(card) };
    }));
  });
  const allRounds = event.rounds as { id: string; play_date: string | null; reminder_sent_at: string | null }[];
  const matchRemindersP = event.format === 'match_play' ? openMatchRounds(supabase, id) : Promise.resolve([] as Awaited<ReturnType<typeof openMatchRounds>>);
  const regIds = new Set((regs ?? []).map((r) => r.player_id));
  // Season Championship: players tied for 1st once every round is done (strokePlacings needs complete cards).
  const playoffTiedP = (async (): Promise<{ id: string; name: string }[]> => {
    if (event.event_type !== 'championship') return [];
    try {
      const adm = createAdminClient();
      const ids = tiedLeaders(await strokePlacings(adm, await loadPointsEvent(adm, id)));
      if (!ids.length) return [];
      const { data: ps } = await adm.from('public_players').select('id, name').in('id', ids);
      return ((ps ?? []) as { id: string; name: string }[]).sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      return [];
    }
  })();
  // Flights (0036): individual stroke-play events; registered players with their index and flight.
  const flightable = event.format === 'stroke' && event.scoring !== 'best_ball' && event.scoring !== 'shamble';
  const flightPlayersP = (async (): Promise<{ id: string; name: string; index: number | null; flight: string | null }[]> => {
    if (!flightable) return [];
    const adm = createAdminClient();
    const { data: fr } = await adm.from('registrations').select('player_id, flight').eq('event_id', id).eq('status', 'registered');
    const fids = ((fr ?? []) as { player_id: string }[]).map((r) => r.player_id);
    const { data: fp } = fids.length ? await adm.from('players').select('id, name, handicap_index').in('id', fids) : { data: [] };
    const fOf = new Map(((fr ?? []) as { player_id: string; flight: string | null }[]).map((r) => [r.player_id, r.flight]));
    return ((fp ?? []) as { id: string; name: string; handicap_index: unknown }[]).map((p) => ({ id: p.id, name: p.name, index: p.handicap_index == null ? null : Number(p.handicap_index), flight: fOf.get(p.id) ?? null }));
  })();
  // Skins (0049): individual stroke-play events; registered players and who is in.
  // 'skins_mode' in event: only once 0049 is on the database.
  const skinsable = 'skins_mode' in event && skinsAllowed(event) && event.status !== 'final' && !event.source;
  const skinsPlayersP = (async (): Promise<{ id: string; name: string; inSkins: boolean }[]> => {
    if (!skinsable) return [];
    const { data: sr } = await createAdminClient().from('registrations').select('player_id, in_skins').eq('event_id', id).eq('status', 'registered');
    const inOf = new Map(((sr ?? []) as { player_id: string; in_skins: boolean }[]).map((r) => [r.player_id, r.in_skins]));
    return rosterList.filter((p) => inOf.has(p.id)).map((p) => ({ id: p.id, name: p.name, inSkins: !!inOf.get(p.id) }));
  })();
  // Nassau (0052): same events as skins; only once 0052 is on the database.
  const nassauable = 'nassau_mode' in event && skinsAllowed(event) && event.status !== 'final' && !event.source;
  const nassauPlayersP = (async (): Promise<{ id: string; name: string; inNassau: boolean }[]> => {
    if (!nassauable) return [];
    const { data: nr } = await createAdminClient().from('registrations').select('player_id, in_nassau').eq('event_id', id).eq('status', 'registered');
    const inOf = new Map(((nr ?? []) as { player_id: string; in_nassau: boolean }[]).map((r) => [r.player_id, r.in_nassau]));
    return rosterList.filter((p) => inOf.has(p.id)).map((p) => ({ id: p.id, name: p.name, inNassau: !!inOf.get(p.id) }));
  })();
  // Calcutta (0053): same events as skins; null settings before 0053 is on the database.
  const calP = (async () => {
    let calSettings = skinsAllowed(event) && event.status !== 'final' && !event.source ? await calcuttaSettings(createAdminClient(), id) : null;
    let calHighs: { playerId: string; bidderName: string; amountCents: number; bids: number }[] = [];
    let calLots: LotRow[] = [];
    let calField: { id: string; name: string }[] = [];
    if (calSettings) {
      // Silent bids (0054): close at the deadline; while open, the high bids with the bidders' names.
      calSettings = await closeIfDue(createAdminClient(), id, calSettings).catch(() => calSettings!);
      const open = biddingOpen(calSettings);
      const [hsMap, lots, { data: cr }] = await Promise.all([
        open ? highBids(createAdminClient(), id).catch(() => new Map()) : Promise.resolve(new Map()),
        calcuttaLots(createAdminClient(), id).catch(() => [] as LotRow[]),
        createAdminClient().from('registrations').select('player_id').eq('event_id', id).eq('status', 'registered'),
      ]);
      if (open) {
        const hs = [...hsMap.values()] as { playerId: string; bidderId: string; amountCents: number; bids: number }[];
        const nameOf = new Map(rosterList.map((p) => [p.id, p.name]));
        calHighs = hs.map((h) => ({ playerId: h.playerId, bidderName: nameOf.get(h.bidderId) ?? 'Player', amountCents: h.amountCents, bids: h.bids }));
      }
      calLots = lots;
      const reg = new Set(((cr ?? []) as { player_id: string }[]).map((r) => r.player_id));
      calField = rosterList.filter((p) => reg.has(p.id)).map((p) => ({ id: p.id, name: p.name }));
    }
    return { calSettings, calHighs, calLots, calField };
  })();
  // Changes & weather (0042): each round's state, its groups' tee times and players.
  const adm2 = createAdminClient();
  const changeRoundsP = (async (): Promise<ChangeRound[]> => {
    const [{ data: rstate }, { data: cg }, teeList] = await Promise.all([
      adm2.from('rounds').select('id, cancelled_at, change_note, holes_counted, suspended_at').in('id', formRounds.map((r) => r.id)),
      formRounds.length ? adm2.from('groups').select('id, round_id, tee_time, group_players(player_id, withdrawn)').in('round_id', formRounds.map((r) => r.id)).order('tee_time') : Promise.resolve({ data: [] }),
      Promise.all([...new Set(formRounds.map((r) => r.tee_id).filter(Boolean))].map(async (t) => [t, (await getTeeInfo(t, adm2)).holes.map((h) => h.number)] as const)),
    ]);
    const stateOf = new Map(((rstate ?? []) as { id: string; cancelled_at: string | null; change_note: string | null; holes_counted: number[] | null; suspended_at: string | null }[]).map((x) => [x.id, x]));
    const cgList = (cg ?? []) as unknown as { id: string; round_id: string; tee_time: string | null; group_players: { player_id: string; withdrawn: boolean }[] }[];
    const teeHoles = new Map<string, number[]>(teeList);
    const cgIds = [...new Set(cgList.flatMap((g) => g.group_players.map((m) => m.player_id)))];
    // Weather (0043): each round's scores, for the holes everyone finished and who has not started.
    const [roundScores, { data: cgPeople }] = await Promise.all([
      Promise.all(formRounds.map(async (r) => {
        const gids = cgList.filter((g) => g.round_id === r.id).map((g) => g.id);
        return [r.id, gids.length ? await allRows<{ player_id: string; hole: number; gross: number | null }>((from, to) => adm2.from('scores').select('player_id, hole, gross').in('group_id', gids).lte('hole', 18).order('id').range(from, to)) : []] as const;
      })),
      cgIds.length ? adm2.from('players').select('id, name').in('id', cgIds) : Promise.resolve({ data: [] }),
    ]);
    const cgScores = new Map<string, { player_id: string; hole: number; gross: number | null }[]>(roundScores);
    const cgName = new Map(((cgPeople ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name]));
    const teeLabel = new Map(teeOptions.map((t) => [t.id, t.label]));
    return [...formRounds].sort((a, b) => a.round_number - b.round_number).map((r) => ({
      id: r.id,
      number: r.round_number,
      date: r.play_date,
      dateLabel: r.play_date ? formatRoundDate(r.play_date) : 'Date to be announced',
      course: teeLabel.get(r.tee_id) ?? 'Course',
      cancelled: !!stateOf.get(r.id)?.cancelled_at,
      note: stateOf.get(r.id)?.change_note ?? null,
      groups: cgList.filter((g) => g.round_id === r.id).map((g) => ({ id: g.id, time: g.tee_time ? String(g.tee_time).slice(0, 5) : null, players: g.group_players.map((m) => cgName.get(m.player_id) ?? 'Player').join(', ') })),
      stroke: r.kind === 'stroke',
      holes: teeHoles.get(r.tee_id) ?? [],
      common: holesEveryoneFinished(cgList.filter((g) => g.round_id === r.id).flatMap((g) => g.group_players.filter((m) => !m.withdrawn).map((m) => m.player_id)), cgScores.get(r.id) ?? [], teeHoles.get(r.tee_id) ?? []),
      holesCounted: stateOf.get(r.id)?.holes_counted ?? null,
      suspended: !!stateOf.get(r.id)?.suspended_at,
      members: cgList.filter((g) => g.round_id === r.id).flatMap((g) => g.group_players.map((m) => ({ id: m.player_id, name: cgName.get(m.player_id) ?? 'Player', scored: (cgScores.get(r.id) ?? []).some((x) => x.player_id === m.player_id) }))),
    }));
  })();
  const entrantsP = (async (): Promise<Entrant[]> => {
    const { data: entRegs } = await adm2.from('registrations').select('player_id, wd_points').eq('event_id', id).eq('status', 'registered');
    const entList = (entRegs ?? []) as { player_id: string; wd_points: 'none' | 'last' | null }[];
    const { data: entPeople } = entList.length ? await adm2.from('players').select('id, name').in('id', entList.map((e) => e.player_id)) : { data: [] };
    const entName = new Map(((entPeople ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name]));
    return entList.map((e) => ({ id: e.player_id, name: entName.get(e.player_id) ?? 'Player', wd: e.wd_points ?? null })).sort((a, b) => a.name.localeCompare(b.name));
  })();
  // A past team cup (0047): its matches as text, to edit.
  const cupP = (async (): Promise<{ text: string; teams: [string, string] } | null> => {
    if (event.format !== 'ryder_cup' || !event.source) return null;
    const adm3 = createAdminClient();
    const [{ data: cts }, { data: cms }] = await Promise.all([
      adm3.from('teams').select('name').eq('event_id', id).order('sort_order'),
      adm3.from('cup_matches').select('label, segment, side_a, side_b, points_a, points_b, note').eq('event_id', id).order('sort_order'),
    ]);
    const pids = [...new Set(((cms ?? []) as { side_a: string[]; side_b: string[] }[]).flatMap((m) => [...m.side_a, ...m.side_b]))];
    const { data: cpl } = pids.length ? await adm3.from('players').select('id, name').in('id', pids) : { data: [] };
    const cn = new Map(((cpl ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name]));
    const names = ((cts ?? []) as { name: string }[]).map((t) => t.name);
    return {
      teams: [names[0] ?? 'Team 1', names[1] ?? 'Team 2'],
      text: cupMatchesText(((cms ?? []) as { label: string; segment: string; side_a: string[]; side_b: string[]; points_a: unknown; points_b: unknown; note: string | null }[]).map((m) => ({
        label: m.label, segment: m.segment, a: m.side_a.map((x) => cn.get(x) ?? '?'), b: m.side_b.map((x) => cn.get(x) ?? '?'), pointsA: Number(m.points_a), pointsB: Number(m.points_b), note: m.note,
      }))),
    };
  })();
  // TV link token (0033, service role only) and this site's address for the link.
  // Overrides are service-role only (0025); this page is commissioner-only.
  const pods = event.format === 'match_play' && event.bracket_type === 'pods';
  const teamMatch = event.format === 'match_play' && !!event.team_match;
  const [
    unsigned, forceCards, matchReminders, playoffTied, flightPlayers, skinsPlayers, nassauPlayers,
    { calSettings, calHighs, calLots, calField }, changeRounds, entrants, cup,
    { data: tvRow }, hdrs, { data: overrides }, { data: waitRegs }, podRows, teamRows, dayRows,
  ] = await Promise.all([
    unsignedP, forceCardsP, matchRemindersP, playoffTiedP, flightPlayersP, skinsPlayersP, nassauPlayersP,
    calP, changeRoundsP, entrantsP, cupP,
    createAdminClient().from('tv_links').select('token').eq('event_id', id).maybeSingle(),
    headers(),
    createAdminClient().from('handicap_overrides').select('player_id, handicap_index, reason').eq('event_id', id),
    supabase.from('registrations').select('player_id').eq('event_id', id).eq('status', 'waitlist').order('status_changed_at').order('id'),
    pods ? supabase.from('pods').select('id').eq('event_id', id).then(({ data }) => data ?? []) : Promise.resolve([]),
    teamMatch ? supabase.from('teams').select('id').eq('event_id', id).then(({ data }) => data ?? []) : Promise.resolve([]),
    event.status === 'in_progress' ? dayGroups(formRounds) : Promise.resolve(null),
  ]);
  const tvToken = (tvRow?.token as string | undefined) ?? null;
  const origin = originFromHeaders(hdrs, 'http://localhost:3000');
  const steps = eventSetupSteps({
    eventId: id,
    status: event.status as EventStatus,
    format: event.format === 'match_play' ? 'match_play' : 'stroke',
    rounds: formRounds.map((r) => ({
      id: r.id,
      roundNumber: r.round_number,
      hasCourse: !!r.tee_id,
      hasDate: !!r.play_date,
      groupCount: (roundGroups ?? []).filter((g) => g.round_id === r.id).length,
    })),
    registeredCount: regIds.size,
    bracketDrawn: ((bracket as { bracket_matches?: unknown[] } | null)?.bracket_matches?.length ?? 0) > 0,
    teamMatch,
    pods,
    podCount: podRows.length,
    teamCount: teamRows.length,
  });
  const counts = dayRows ? eventDayCounts(dayRows) : null;
  return (
    <div className="space-y-8">
      {event.source ? (
        // An imported past event: nothing to set up (no sign-ups, groups or scoring), so no setup guide.
        <section aria-label="Imported past event" className="space-y-2 rounded border-2 border-green-700 bg-green-50 p-3">
          <h2 className="text-lg font-bold">Imported past event</h2>
          <p className="text-sm text-gray-800">
            From {event.source === 'sheet' ? 'your own sheet' : 'Squabbit'}, {event.status === 'final' ? 'final with its season points' : event.status}.
            {cup ? ' Paste its matches in Cup matches just below.' : ''} To import it again, remove it on Admin &gt; Import past events.
          </p>
          <Link href={`/events/${id}`} className="inline-flex min-h-[44px] items-center font-semibold text-green-800 underline">See the event page</Link>
        </section>
      ) : (
        <>
          <NextStepBox next={steps.find((s) => s.state === 'current')} counts={counts} />
          <SetupSteps steps={steps} />
        </>
      )}
      {cup && <CupMatchesAdmin eventId={id} initial={cup.text} teams={cup.teams} />}
      <EventForm
        initial={initial}
        status={event.status as EventStatus}
        seasons={seasonOptions}
        tees={teeOptions}
        players={rosterList.map((p) => ({ id: p.id, name: p.name }))}
      />
      {event.format === 'ryder_cup' && (
        <Link href={`/events/${id}/draft`} className="flex min-h-[44px] items-center rounded border-2 border-green-800 px-3 font-semibold text-green-800">
          Ryder Cup draft room
        </Link>
      )}
      {(initial.teamSize != null || (event.format === 'match_play' && event.bracket_type === 'pods')) && (
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{initial.teamSize != null ? 'Teams' : 'Pods'}</h2>
        {initial.teamSize != null && (
          <p className="text-sm text-gray-600">Teams of {initial.teamSize}{initial.partnerChoice ? ', players pick partners' : ''} (set on the form above). Once players have signed up, make the teams here.</p>
        )}
        {event.format === 'match_play' && event.bracket_type === 'pods' && (
          <Link
            href={`/admin/events/${id}/pods`}
            className="flex min-h-[44px] items-center rounded border-2 border-green-800 px-3 font-semibold text-green-800"
          >
            Pods and round-robin results
          </Link>
        )}
        {initial.teamSize != null && (
          <Link
            href={`/admin/events/${id}/teams`}
            className="flex min-h-[44px] items-center rounded border-2 border-green-800 px-3 font-semibold text-green-800"
          >
            Make the teams
          </Link>
        )}
        {initial.teamSize === 2 && event.format === 'stroke' && event.scoring === 'best_ball' && 'mg_match_holes' in event && (
          <Link
            href={`/admin/events/${id}/member-guest`}
            className="flex min-h-[44px] items-center rounded border-2 border-green-800 px-3 font-semibold text-green-800"
          >
            Member/guest: flights, matches and winner
          </Link>
        )}
      </section>
      )}
      <ReminderAdmin
        eventId={id}
        mode={event.reminder_mode === 'manual' ? 'manual' : 'auto'}
        time={event.reminder_time ?? '18:00'}
        canSend={['published', 'registration_closed', 'in_progress'].includes(event.status)}
        rounds={[...formRounds]
          .filter((r) => r.kind === 'stroke')
          .sort((a, b) => a.round_number - b.round_number)
          .map((r) => ({ id: r.id, label: `Round ${r.round_number}`, playDate: r.play_date, sentAt: r.reminder_sent_at }))
          .concat(
            matchReminders.map((m) => {
              const r = allRounds.find((x) => x.id === m.roundId);
              return { id: m.roundId, label: `${m.label} · ${m.players}`, playDate: r?.play_date ?? null, sentAt: r?.reminder_sent_at ?? null };
            }),
          )}
      />
      {event.status !== 'draft' && (
        <section id="event-groups" className="scroll-mt-20 space-y-2">
          <h2 className="text-lg font-semibold">Groups &amp; tee sheets</h2>

          {event.format === 'match_play' && (
            <Link
              href={`/admin/events/${id}/bracket`}
              className="flex min-h-[44px] items-center rounded border-2 border-green-800 px-3 font-semibold text-green-800"
            >
              Match-play bracket
            </Link>
          )}
          {[...formRounds]
            .sort((a, b) => a.round_number - b.round_number)
            .map((r) => (
              <Link
                key={r.id}
                href={`/admin/events/${id}/rounds/${r.id}`}
                className="flex min-h-[44px] items-center rounded border px-3 font-semibold text-green-800"
              >
                Round {r.round_number} groups
              </Link>
            ))}
        </section>
      )}
      {event.status === 'in_progress' && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Unsigned cards</h2>
          {unsigned.length === 0 ? (
            <p className="text-gray-600">Every card is signed.</p>
          ) : (
            unsigned.map((g) => (
              <Link
                key={g.id}
                href={`/admin/cards/${g.id}`}
                className="flex min-h-[44px] items-center justify-between rounded border px-3 font-semibold text-green-800"
              >
                <span>
                  Round {g.roundNumber} · {g.names || 'Empty group'}
                </span>
                <span className="text-sm text-gray-700">{g.status}</span>
              </Link>
            ))
          )}
          {unsigned.length > 0 && <ForceLock mode="event" eventId={id} cards={forceCards} />}
        </section>
      )}
      <AdminRegistrations eventId={id} registered={rosterList.filter((p) => regIds.has(p.id))} roster={rosterList} limit={event.field_limit ?? null}
        waitlist={(waitRegs ?? []).map((r) => rosterList.find((p) => p.id === r.player_id)).filter((p): p is (typeof rosterList)[number] => !!p)} />
      <HandicapOverrides
        eventId={id}
        players={rosterList.filter((p) => regIds.has(p.id)).map((p) => ({ id: p.id, name: p.name, index: p.handicap_index == null ? null : Number(p.handicap_index) }))}
        overrides={((overrides ?? []) as { player_id: string; handicap_index: number | string; reason: string }[]).map((o) => ({
          playerId: o.player_id, name: rosterList.find((p) => p.id === o.player_id)?.name ?? 'Player', index: Number(o.handicap_index), reason: o.reason,
        }))}
      />
      <EventChanges eventId={id} rounds={changeRounds} tees={teeOptions} cancelled={!!event.cancelled_at} cancelReason={(event.cancel_reason as string | null) ?? null} notice={(event.notice as string | null) ?? null} entrants={entrants} />
      {event.format !== 'ryder_cup' && (
        <PointsOptions
          eventId={id}
          team={event.format !== 'match_play' && (event.scoring === 'best_ball' || event.scoring === 'shamble')}
          multiplier={Number(event.points_multiplier ?? 1)}
          individual={((event.individual_points as unknown[] | null) ?? null)?.map(Number) ?? null}
          noPoints={event.no_points === true}
          final={event.status === 'final'}
        />
      )}
      {flightable && <FlightsAdmin eventId={id} players={flightPlayers} />}
      {'best_round_only' in event && event.format === 'stroke' && formRounds.length >= 2 && (
        <BestRoundOnly eventId={id} on={event.best_round_only === true} rounds={formRounds.length} alreadyFinal={event.status === 'final'} />
      )}
      {skinsable && <SkinsAdmin eventId={id} mode={(event.skins_mode ?? 'off') as SkinsMode} carry={event.skins_carry !== false} buyInCents={Number(event.skins_buy_in_cents ?? 0)} players={skinsPlayers} />}
      {calSettings && <CalcuttaAdmin eventId={id} settings={calSettings} lots={calLots} field={calField} buyers={rosterList.map((p) => ({ id: p.id, name: p.name }))} open={biddingOpen(calSettings)} highs={calHighs} />}
      {nassauable && <NassauAdmin eventId={id} mode={(event.nassau_mode ?? 'off') as SkinsMode} type={(event.nassau_type ?? 'match') as NassauType} cents={Number(event.nassau_cents ?? 0)} players={nassauPlayers} />}
      {event.event_type === 'championship' && <ChampionshipPlayoff eventId={id} tied={playoffTied} winnerId={(event.playoff_winner_id as string | null) ?? null} />}
      {event.format !== 'match_play' && event.format !== 'ryder_cup' && <TvLink eventId={id} initialToken={tvToken} origin={origin} />}
      <CopyEvent eventId={id} seasons={seasonOptions} current={event.season_id} />
    </div>
  );
}
