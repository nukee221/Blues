'use server';
import { z } from 'zod';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { detectHandicapMode, parseSquabbit, type SqEvent, type SqGroup } from '@/lib/squabbitCsv';
import { nameKey, suggestPlayer } from '@/lib/nameMatch';
import { EVENT_TYPES } from '@/lib/eventStatus';
import { eventTable, loadPointsEvent, replaceAwards, strokePlacings } from '@/lib/pointsCore';
import { cardRule, individualPlacings, tableOddities, tablePlacings, teamsFromTable, withoutGuests, TEAM_TABLES } from '@/lib/squabbitTeams';
import { awardPoints, teamAwardPoints } from '@hgt/scoring';
import { matchesOf } from '@/lib/squabbitMatches';
import { cupAwards, cupEvent, type CupSheet } from '@/lib/teamCup';
import { parsePlaces } from '@/lib/placesList';
import { parsePointsList, withPointsOptions } from '@/lib/pointsOptions';
import { coursesChanged } from '@/lib/remember';

type Admin = ReturnType<typeof createAdminClient>;
const MAX_CSV = 600_000;
/** Result tables this importer loads: individual stroke play (6a), the team formats (6b), match play and team cups (6c). */
const SUPPORTED = new Set<string>(['Strokeplay', 'Stableford', 'Matchplay', 'Ryder Cup', 'Places', ...TEAM_TABLES]);
const matchTable = (ev: SqEvent) => ev.tables.find((t) => t.name === 'Matchplay') ?? null;
const cupTable = (ev: SqEvent) => ev.tables.find((t) => t.name === 'Ryder Cup') ?? null;
/** Match play and team cups keep results only (no stroke rounds); everything else is imported card by card. */
const placesTable = (ev: SqEvent) => ev.tables.find((t) => t.name === 'Places') ?? null;
const kindOf = (ev: SqEvent): 'match' | 'cup' | 'places' | 'stroke' => (matchTable(ev) ? 'match' : cupTable(ev) ? 'cup' : placesTable(ev) ? 'places' : 'stroke');
const teamTable = (ev: SqEvent) => ev.tables.find((t) => (TEAM_TABLES as readonly string[]).includes(t.name)) ?? null;

/** What the import makes of the file: individual stroke play, or a team event and how it is scored. */
function plan(ev: SqEvent) {
  const kind = kindOf(ev);
  if (kind === 'match') {
    const ms = matchesOf(ev, matchTable(ev)!);
    const pods = new Set(ms.map((m) => m.pod).filter((x) => x != null)).size;
    const first = ms.find((m) => m.stage === 'playoff')?.round;
    return { teams: null, scoring: 'strokes' as const, perHole: 1, table: null, mode: null, label: `Match play: ${ms.length} matches${pods ? `, ${pods} pods` : ''}${first ? `, playoffs from round ${first}` : ''} (places and points from Squabbit's table)` };
  }
  if (kind === 'places') return { teams: null, scoring: 'strokes' as const, perHole: 1, table: null, mode: null, label: `Places only: ${placesTable(ev)!.rows.length} players, points from the places (no scorecards)` };
  if (kind === 'cup') {
    const teams = teamsFromTable(cupTable(ev)!);
    return { teams, scoring: 'strokes' as const, perHole: 1, table: null, mode: null, label: `Team cup: ${teams.map((t) => `${t.name} ${t.total || '?'}`).join(' – ')} (check the final score)` };
  }
  const t = teamTable(ev);
  if (!t) {
    const rule = cardRule(ev);
    if (ev.tables.some((x) => x.name === 'Stableford') && rule.kind === 'points') return { teams: null, scoring: 'stableford' as const, perHole: 1, table: rule.table, mode: rule.mode, label: `Individual Stableford (${rule.mode})` };
    return { teams: null, scoring: 'strokes' as const, perHole: 1, table: null, mode: null, label: 'Individual stroke play' };
  }
  const teams = teamsFromTable(t);
  const size = Math.max(...teams.map((x) => x.members.length), 1);
  const rule = cardRule(ev);
  if (t.name === 'Team Quota') return { teams, scoring: 'quota' as const, perHole: 1, table: rule.kind === 'points' ? rule.table : null, mode: 'gross' as const, label: `Team quota, ${teams.length} teams (places from Squabbit's table)` };
  if (rule.kind === 'points') return { teams, scoring: 'shamble' as const, perHole: 1, table: rule.table, mode: rule.mode, label: `${t.name}: ${teams.length} teams of ${size}, best ball of Stableford points (${rule.mode})` };
  // LIV: every player's score counts; the other team formats count the best (scrambles and alternate shot: both players share one card).
  const perHole = t.name === 'LIV' ? Math.min(4, size) : 1;
  return { teams, scoring: 'best_ball' as const, perHole, table: null, mode: rule.kind === 'strokes' ? rule.mode : null, label: `${t.name}: ${teams.length} teams of ${size}, ${perHole > 1 ? 'all scores count' : 'best ball'} (${rule.kind === 'strokes' ? rule.mode : 'strokes'})` };
}

export type ImportPreview = {
  title: string;
  date: string | null;
  formats: string[];
  supported: boolean;
  why: string | null;
  mode: 'net' | 'gross';
  rounds: { number: number; course: string; date: string | null; groups: number }[];
  people: { csvName: string; index: number | null; suggestion: { id: string; name: string } | null; rounds: number; complete: number }[];
  roster: { id: string; name: string }[];
  /** An event of the same name already imported in some season. */
  alreadyImported: { id: string; season: number | null } | null;
  /** How it is scored in the app; team events list their teams. */
  plan: string;
  teams: { name: string; total: string; members: string[] }[] | null;
  /** Individual events: lines of Squabbit's table the cards do not explain (missing rounds, adjusted totals). */
  oddities: string[];
  kind: 'match' | 'cup' | 'places' | 'stroke';
};

const csvSchema = z.string().min(20, 'Choose a Squabbit export file').max(MAX_CSV, 'That file is too big');
const sheetSchema = z.object({
  title: z.string().trim().min(2, 'Name the event').max(120),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick the date').nullable(),
  kind: z.enum(['cup', 'places']).default('cup'),
  teams: z.array(z.object({ name: z.string().trim().min(1, 'Name each team').max(60), score: z.number().min(0).max(99).nullable(), players: z.string().max(4000) })).max(2).default([]),
  places: z.string().max(8000).optional(),
});

/** The file, or a typed-in team cup sheet. */
function readEvent(csv: string | undefined, sheet: CupSheet | undefined): SqEvent {
  if (sheet) {
    const sh = sheetSchema.parse(sheet);
    if (sh.kind === 'places') {
      const { places, bad } = parsePlaces(sh.places ?? '');
      if (bad.length) throw new ActionError(ACT.invalid, `Write each line as a place and a name, like "T3 Matt Bowen": ${bad.slice(0, 3).join('; ')}`);
      if (places.length === 0) throw new ActionError(ACT.invalid, 'Type the places, one player a line');
      return cupEvent(sh);
    }
    if (sh.teams.length !== 2) throw new ActionError(ACT.invalid, 'Two teams');
    const ev = cupEvent(sh);
    if (teamsFromTable(ev.tables[0]!).some((t) => t.members.length === 0)) throw new ActionError(ACT.invalid, 'List the players of each team');
    return ev;
  }
  try {
    return parseSquabbit(csvSchema.parse(csv));
  } catch (e) {
    if (e instanceof z.ZodError) throw e;
    throw new ActionError(ACT.invalid, 'This does not look like a Squabbit tournament export (CSV)');
  }
}
const needsCards = (ev: SqEvent) => kindOf(ev) === 'stroke';

/** Everyone in the file (players list, teams, cards), keyed by nameKey; `name` is the first spelling seen. */
function people(ev: SqEvent) {
  const by = new Map<string, { name: string; index: number | null; rounds: number; complete: number }>();
  const add = (name: string, index: number | null) => {
    const k = nameKey(name);
    const cur = by.get(k);
    if (!cur) by.set(k, { name, index, rounds: 0, complete: 0 });
    else if (cur.index == null) cur.index = index;
  };
  for (const p of ev.players) add(p.name, p.index);
  const t = teamTable(ev) ?? cupTable(ev);
  for (const m of t ? teamsFromTable(t).flatMap((x) => x.members) : []) add(m, null);
  for (const r of matchTable(ev)?.rows ?? []) if ((r[0] ?? '').trim()) add(r[0]!.trim(), null);
  for (const r of ev.rounds) for (const g of r.groups) for (const c of g.cards) {
    add(c.name, c.index);
    const cur = by.get(nameKey(c.name))!;
    const n = c.gross.filter((x) => x != null).length;
    if (n > 0) cur.rounds += 1;
    if (n === 18) cur.complete += 1;
  }
  return by;
}

/** The round's course: the group with full par and stroke index data (some exports leave a group's blank). */
function roundCourse(groups: SqGroup[]): SqGroup | null {
  return groups.find((g) => g.par.length === 18 && g.par.every((x) => x != null) && g.si.every((x) => x != null)) ?? null;
}

/** Commissioner: read an export and show what would be imported (nothing is written). */
export async function previewSquabbit(csv: string, sheet?: CupSheet): Promise<ActionResult<ImportPreview>> {
  await requireCommissioner();
  return toResult(async () => {
    const ev = readEvent(csv, sheet);
    const formats = ev.tables.map((t) => t.name);
    const unsupported = formats.filter((f) => !SUPPORTED.has(f));
    const admin = createAdminClient();
    const { data: roster } = await admin.from('players').select('id, name').eq('on_tour', true).order('name');
    const list = (roster ?? []) as { id: string; name: string }[];
    const { data: prior } = await admin.from('events').select('id, seasons(year)').eq('name', ev.title).not('source', 'is', null).limit(1).maybeSingle();
    return {
      title: ev.title,
      date: ev.date,
      formats,
      supported: unsupported.length === 0 && (ev.rounds.length > 0 || !needsCards(ev)),
      why: unsupported.length ? `${unsupported.join(', ')} events are not imported yet` : ev.rounds.length === 0 && needsCards(ev) ? 'No scorecards in this file' : null,
      mode: plan(ev).mode ?? detectHandicapMode(ev),
      rounds: ev.rounds.map((r) => ({ number: r.number, course: roundCourse(r.groups)?.course ?? r.groups[0]?.course ?? '?', date: r.groups.map((g) => g.date).filter((d): d is string => !!d).sort()[0] ?? null, groups: r.groups.length })),
      people: [...people(ev).values()].map((p) => ({ csvName: p.name, index: p.index, suggestion: suggestPlayer(p.name, list), rounds: p.rounds, complete: p.complete })),
      roster: list,
      alreadyImported: prior ? { id: prior.id as string, season: ((prior.seasons as unknown as { year: number } | null)?.year) ?? null } : null,
      plan: plan(ev).label,
      teams: plan(ev).teams,
      oddities: plan(ev).teams || kindOf(ev) !== 'stroke' ? [] : tableOddities(ev.tables.find((x) => x.name === 'Strokeplay' || x.name === 'Stableford') ?? { name: '', header: [], rows: [] }),
      kind: kindOf(ev),
    };
  });
}

const importSchema = z.object({
  csv: z.string().max(MAX_CSV, 'That file is too big').optional(),
  /** A typed-in team cup sheet instead of a file. */
  sheet: sheetSchema.optional(),
  /** Team cups: the real final score per team name (Squabbit's table counts a point per tee time). */
  cupScores: z.record(z.string(), z.number().min(0).max(99)).default({}),
  /** Team cups: season points for the winning and losing teams' players. */
  cupPoints: z.object({ win: z.number().min(0).max(1000), lose: z.number().min(0).max(1000) }).default({ win: 150, lose: 50 }),
  seasonId: z.string().uuid(),
  eventType: z.enum(EVENT_TYPES),
  /** Squabbit name -> roster player id, or 'new' to add them (no email). */
  names: z.record(z.string(), z.union([z.string().uuid(), z.literal('new')])),
  /** Team events: each player gets the team place's points ('full') or the average of the places the team covers. */
  teamPoints: z.enum(['full', 'average', 'winners_share']).default('full'),
  /** Squabbit names of guests: they play but take no season points (the places behind them move up). */
  guests: z.array(z.string()).max(200).default([]),
  /** Individual events: places from the app's scoring of the cards, Squabbit's results table as it was, or places typed in. */
  order: z.enum(['app', 'squabbit', 'list']).default('app'),
  /** order 'list': one player a line, "1st Josh Uberroth", "T3 Matt Bowen" (names as in the file). */
  places: z.string().max(8000).default(''),
  /** Points options (0045): double points, individual points on top for team events (LIV style), no season points. */
  multiplier: z.union([z.literal(1), z.literal(2)]).default(1),
  individual: z.string().max(2000).default(''),
  noPoints: z.boolean().default(false),
});
export type ImportInput = z.input<typeof importSchema>;
export type ImportResult = { eventId: string; players: number; cards: number; final: boolean; note: string | null; incomplete: string[]; matches?: number };

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** A tee with these holes: an existing course/tee of the same names and holes, else a new one (rating = par, slope 113: not in the export). */
async function teeFor(admin: Admin, course: string, teeName: string, g: SqGroup, cache: Map<string, string>): Promise<string> {
  const key = `${norm(course)}|${norm(teeName)}|${g.par.join(',')}|${g.si.join(',')}`;
  if (cache.has(key)) return cache.get(key)!;
  const { data: courses } = await admin.from('courses').select('id, name, tees(id, name, holes(number, par, stroke_index))');
  for (const c of (courses ?? []) as { id: string; name: string; tees: { id: string; name: string; holes: { number: number; par: number; stroke_index: number }[] }[] }[]) {
    if (norm(c.name) !== norm(course)) continue;
    for (const t of c.tees) {
      const hs = [...t.holes].sort((a, b) => a.number - b.number);
      if (hs.length === 18 && hs.every((h, i) => h.par === g.par[i] && h.stroke_index === g.si[i])) {
        cache.set(key, t.id);
        return t.id;
      }
    }
  }
  let courseId = ((courses ?? []) as { id: string; name: string }[]).find((c) => norm(c.name) === norm(course))?.id;
  if (!courseId) {
    const { data: nc, error } = await admin.from('courses').insert({ name: course }).select('id').single();
    if (error) throw new Error(error.message);
    courseId = nc!.id as string;
  }
  const par = (g.par as number[]).reduce((a, b) => a + b, 0);
  const { data: nt, error: tErr } = await admin.from('tees').insert({ course_id: courseId, name: teeName || 'Imported', rating: par, slope: 113, par }).select('id').single();
  if (tErr) throw new Error(tErr.message);
  const { error: hErr } = await admin.from('holes').insert(g.par.map((p, i) => ({ tee_id: nt!.id, number: i + 1, par: p, stroke_index: g.si[i] })));
  if (hErr) throw new Error(hErr.message);
  coursesChanged();
  cache.set(key, nt!.id as string);
  return nt!.id as string;
}

/**
 * Commissioner: import a past stroke-play event from a Squabbit export into a season: players (matched, or
 * added without an email), courses and tees, rounds, groups (signed), playing handicaps as Squabbit used them,
 * every gross score; then the app works out the places and season points (no chat posts, no emails).
 * Players with no score in a round are withdrawn from it. Logged.
 */
export async function importSquabbit(input: ImportInput): Promise<ActionResult<ImportResult>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const { csv, sheet, cupScores, cupPoints, seasonId, eventType, names, teamPoints, guests, order, places, multiplier, individual: indText, noPoints } = importSchema.parse(input);
    let individual: number[] | null;
    try { individual = parsePointsList(indText); } catch (e) { throw new ActionError(ACT.invalid, e instanceof Error ? e.message : 'Check the individual points'); }
    const opts = { multiplier, noPoints };
    const ev = readEvent(csv, sheet as CupSheet | undefined);
    const unsupported = ev.tables.map((t) => t.name).filter((f) => !SUPPORTED.has(f));
    if (unsupported.length || (ev.rounds.length === 0 && needsCards(ev))) throw new ActionError(ACT.invalid, unsupported.length ? `${unsupported.join(', ')} events are not imported yet` : 'No scorecards in this file');
    const admin = createAdminClient();
    const { data: season } = await admin.from('seasons').select('id').eq('id', seasonId).maybeSingle();
    if (!season) throw new ActionError(ACT.notFound, 'Season not found');
    const ppl = people(ev);
    for (const p of ppl.values()) if (!names[p.name]) throw new ActionError(ACT.invalid, `Choose who "${p.name}" is`);

    // Every check before the first write: a refused import leaves nothing behind.
    const picks = [...ppl.values()].map((p) => names[p.name]!).filter((x) => x !== 'new');
    if (new Set(picks).size !== picks.length) throw new ActionError(ACT.invalid, 'Two Squabbit names are matched to the same player');
    // Typed-in places: every name must be someone in the file.
    const typed = needsCards(ev) && order === 'list' ? parsePlaces(places) : null;
    if (typed) {
      if (typed.bad.length) throw new ActionError(ACT.invalid, `Write each line as a place and a name, like "T3 Matt Bowen": ${typed.bad.slice(0, 3).join('; ')}`);
      const missing = typed.places.filter((p) => !ppl.has(nameKey(p.name))).map((p) => p.name);
      if (missing.length) throw new ActionError(ACT.invalid, `Not in the file (use the names as Squabbit has them): ${missing.slice(0, 5).join(', ')}`);
      if (typed.places.length === 0) throw new ActionError(ACT.invalid, 'Type the places, one player a line');
    }
    if (needsCards(ev)) for (const r of ev.rounds) if (!roundCourse(r.groups)) throw new ActionError(ACT.invalid, `Round ${r.number} has no hole pars in the file`);

    // Players: the chosen roster player, or a new one (name only, the index from the export).
    const byKey = new Map<string, string>();
    const made: { players: string[]; eventId?: string } = { players: [] };
    // Anything that fails from here on removes what this import wrote (the new players and the event with all its rows).
    const undo = async () => {
      if (made.eventId) await admin.from('events').delete().eq('id', made.eventId);
      if (made.players.length) await admin.from('players').delete().in('id', made.players);
    };
    try {
    for (const [k, p] of ppl) {
      const pick = names[p.name]!;
      if (pick !== 'new') { byKey.set(k, pick); continue; }
      const { data, error } = await admin.from('players').insert({ name: p.name, handicap_index: p.index, handicap_source: p.index == null ? null : 'Other' }).select('id').single();
      if (error) throw new Error(error.message);
      byKey.set(k, data!.id as string);
      made.players.push(data!.id as string);
    }
    const idOf = { get: (name: string) => byKey.get(nameKey(name)), get size() { return byKey.size; }, values: () => byKey.values() };

    if (!needsCards(ev)) return await importResults(admin, player.id, ev, { seasonId, eventType, guests, cupScores, cupPoints, source: sheet ? 'sheet' : 'squabbit', ...opts }, idOf, made);

    const pl = plan(ev);
    const mode = pl.mode ?? detectHandicapMode(ev);
    const size = pl.teams ? Math.min(4, Math.max(2, ...pl.teams.map((t) => t.members.length))) : null;
    const { data: evRow, error: eErr } = await admin.from('events').insert({
      season_id: seasonId, name: ev.title, event_type: eventType, format: 'stroke', scoring: pl.scoring, status: 'in_progress', handicap_mode: mode, source: 'squabbit',
      points_multiplier: multiplier, no_points: noPoints, ...(pl.teams && individual ? { individual_points: individual } : {}),
      ...(pl.teams ? { team_size: size, scores_per_hole: pl.perHole, team_points: teamPoints } : {}),
      ...(pl.table ? { stableford_points: pl.table } : {}),
    }).select('id').single();
    if (eErr) throw new Error(eErr.message);
    const eventId = evRow!.id as string;
    made.eventId = eventId;
    // Teams as Squabbit had them (table order).
    const teamIdOf = new Map<string, string>();
    for (const [k, t] of (pl.teams ?? []).entries()) {
      const { data: tr, error: tErr } = await admin.from('teams').insert({ event_id: eventId, name: t.name.slice(0, 60), sort_order: k }).select('id').single();
      if (tErr) throw new Error(tErr.message);
      teamIdOf.set(t.name, tr!.id as string);
      const { error: mErr } = await admin.from('team_members').insert(t.members.map((m) => ({ team_id: tr!.id, event_id: eventId, player_id: idOf.get(m)! })));
      if (mErr) throw new Error(mErr.message);
    }
    await admin.from('registrations').insert([...new Set(idOf.values())].map((pid) => ({ event_id: eventId, player_id: pid, status: 'registered' })));

    const tees = new Map<string, string>();
    let cards = 0;
    const incomplete: string[] = [];
    for (const r of ev.rounds) {
      const base = roundCourse(r.groups)!;
      const teeName = base.cards[0]?.tee ?? 'Imported';
      const teeId = await teeFor(admin, base.course, teeName, base, tees);
      const date = r.groups.map((g) => g.date).filter((d): d is string => !!d).sort()[0] ?? ev.date;
      const { data: rd, error: rErr } = await admin.from('rounds').insert({ event_id: eventId, round_number: r.number, tee_id: teeId, play_date: date, kind: 'stroke' }).select('id').single();
      if (rErr) throw new Error(rErr.message);
      for (const g of r.groups) {
        // No scorecard code: an imported card is signed and never opened on a phone.
        const { data: gr, error: gErr } = await admin.from('groups').insert({ round_id: rd!.id, tee_time: g.teeTime, start_hole: 1 }).select('id').single();
        if (gErr) throw new Error(gErr.message);
        const members = g.cards.map((c) => {
          const n = c.gross.filter((x) => x != null).length;
          if (n > 0 && n < 18) incomplete.push(`${c.name} (round ${r.number}, ${n} holes)`);
          return { group_id: gr!.id, player_id: idOf.get(c.name)!, playing_handicap: Math.round(c.playing ?? 0), index_snapshot: c.index ?? ppl.get(nameKey(c.name))?.index ?? null, withdrawn: n === 0 };
        });
        const { error: mErr } = await admin.from('group_players').insert(members);
        if (mErr) throw new Error(mErr.message);
        const scores = g.cards.flatMap((c) => c.gross.map((x, h) => (x == null ? null : { group_id: gr!.id, player_id: idOf.get(c.name)!, hole: h + 1, gross: x, client_ts: `${date ?? '2000-01-01'}T12:00:00Z` })).filter((s) => s !== null));
        if (scores.length) {
          const { error: sErr } = await admin.from('scores').insert(scores);
          if (sErr) throw new Error(sErr.message);
        }
        cards += g.cards.length;
        await admin.from('groups').update({ locked: true, signed_at: new Date().toISOString() }).eq('id', gr!.id);
      }
    }

    // Places and season points the app's way. Team events are checked against Squabbit's own table: when the
    // app cannot place them the same way (team quota, "better of two rounds", unfinished cards), Squabbit's places are used.
    let final = false;
    let note: string | null = null;
    try {
      const pe = await loadPointsEvent(admin as never, eventId);
      if (pl.teams) {
        const theirs = tablePlacings(pl.teams).map((x) => ({ teamId: teamIdOf.get(x.name)!, position: x.position }));
        let ours: { teamId: string; position: number }[] = [];
        if (pl.scoring !== 'quota') {
          try { ours = (await strokePlacings(admin as never, pe)).map((x) => ({ teamId: x.playerId, position: x.position })); } catch { ours = []; }
        }
        const same = ours.length === theirs.length && theirs.every((x) => ours.find((o) => o.teamId === x.teamId)?.position === x.position);
        const placings = same ? ours : theirs;
        if (!same) note = pl.scoring === 'quota' ? "Places from Squabbit's team quota table" : "Places from Squabbit's results table (the app's own scoring of these cards came out differently)";
        const { table } = await eventTable(admin as never, pe);
        const members = Object.fromEntries((pl.teams).map((t) => [teamIdOf.get(t.name)!, t.members.map((m) => idOf.get(m)!)]));
        const guestIds = new Set(guests.map((g) => idOf.get(g)).filter((x): x is string => !!x));
        const teamAwards = teamAwardPoints(placings, members, table, teamPoints).filter((a) => !guestIds.has(a.playerId));
        // LIV style: each player's own place too, from Squabbit's individual table (or the app's stroke play of the cards).
        let extra: { playerId: string; points: number }[] = [];
        if (individual) {
          const st = ev.tables.find((x) => x.name === 'Strokeplay');
          const ind = st
            ? individualPlacings(st).filter((x) => idOf.get(x.name)).map((x) => ({ playerId: idOf.get(x.name)!, position: x.position }))
            : (await strokePlacings(admin as never, { ...pe, scoring: 'strokes' })).map((x) => ({ playerId: x.playerId, position: x.position }));
          const kept = withoutGuests(ind, (p) => guestIds.has(p.playerId));
          const n = new Map<number, number>();
          for (const p of kept) n.set(p.position, (n.get(p.position) ?? 0) + 1);
          extra = awardPoints(kept.map((p) => ({ ...p, tied: (n.get(p.position) ?? 0) > 1 })), individual);
        }
        await replaceAwards(admin as never, eventId, withPointsOptions(teamAwards, extra, opts));
      } else {
        // Individual: the app's scoring of the cards, or (the commissioner's choice for rain-outs, storms, penalties and
        // the old Championship head start) Squabbit's results table as it was.
        const t = ev.tables.find((x) => x.name === 'Strokeplay' || x.name === 'Stableford');
        const useTheirs = (order === 'squabbit' && !!t) || !!typed;
        const theirs = typed
          ? typed.places.map((x) => ({ playerId: idOf.get(x.name)!, position: x.position, tied: false }))
          : useTheirs ? individualPlacings(t!).filter((x) => idOf.get(x.name)).map((x) => ({ playerId: idOf.get(x.name)!, position: x.position, tied: false })) : [];
        const ours = useTheirs ? [] : await strokePlacings(admin as never, pe);
        const same = !useTheirs;
        if (useTheirs) note = typed ? 'Places as typed in, as chosen' : "Places from Squabbit's results table, as chosen";
        const guestIds = new Set(guests.map((g) => idOf.get(g)).filter((x): x is string => !!x));
        const placings = withoutGuests(same ? ours : theirs, (p) => guestIds.has(p.playerId));
        const counts = new Map<number, number>();
        for (const p of placings) counts.set(p.position, (counts.get(p.position) ?? 0) + 1);
        const { table } = await eventTable(admin as never, pe);
        await replaceAwards(admin as never, eventId, withPointsOptions(awardPoints(placings.map((p) => ({ ...p, tied: (counts.get(p.position) ?? 0) > 1 })), table), [], opts));
      }
      await admin.from('events').update({ status: 'final' }).eq('id', eventId);
      final = true;
    } catch (e) {
      note = e instanceof Error ? e.message : 'Points could not be worked out';
    }
    await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'event', entity_id: eventId, before: null, after: { action: 'import_squabbit', title: ev.title, rounds: ev.rounds.length, cards, final } });
    return { eventId, players: idOf.size, cards, final, note, incomplete };
    } catch (e) {
      await undo();
      throw e;
    }
  });
}

type IdOf = { get: (name: string) => string | undefined; readonly size: number; values: () => IterableIterator<string> };

/**
 * Match play and team cups: the results only (no stroke rounds). Match play: every match (pod or playoff) and the
 * places from Squabbit's table; team cups: the two teams, the final score and the cup points. Final at once.
 */
async function importResults(
  admin: Admin,
  actor: string,
  ev: SqEvent,
  o: { seasonId: string; eventType: string; guests: string[]; cupScores: Record<string, number>; cupPoints: { win: number; lose: number }; source: 'sheet' | 'squabbit'; multiplier: number; noPoints: boolean },
  idOf: IdOf,
  made: { eventId?: string },
): Promise<ImportResult> {
  const kind = kindOf(ev);
  const matches = kind === 'match' ? matchesOf(ev, matchTable(ev)!) : [];
  const date = matches.map((m) => m.date).filter((d): d is string => !!d).sort()[0] ?? ev.date;
  const { data: evRow, error: eErr } = await admin.from('events').insert({
    season_id: o.seasonId, name: ev.title, event_type: o.eventType, format: kind === 'match' ? 'match_play' : kind === 'cup' ? 'ryder_cup' : 'stroke', status: 'in_progress', handicap_mode: 'net', source: o.source, played_on: date,
    points_multiplier: o.multiplier, no_points: o.noPoints,
    ...(kind === 'match' ? { bracket_type: matches.some((m) => m.pod != null) ? 'pods' : 'single' } : {}),
  }).select('id').single();
  if (eErr) throw new Error(eErr.message);
  const eventId = evRow!.id as string;
  made.eventId = eventId;
  await admin.from('registrations').insert([...new Set(idOf.values())].map((pid) => ({ event_id: eventId, player_id: pid, status: 'registered' })));
  const guestIds = new Set(o.guests.map((g) => idOf.get(g)).filter((x): x is string => !!x));
  let awards: { playerId: string; points: number }[];
  if (kind === 'match') {
    const rows = matches.map((m) => {
      const [a, b] = [idOf.get(m.a)!, idOf.get(m.b)!];
      return { event_id: eventId, round_number: m.round, stage: m.stage, pod: m.pod, player_a: a, player_b: b, winner: m.winner === 'a' ? a : m.winner === 'b' ? b : null, halved: m.halved, forfeit: m.forfeit, played_on: m.date, course: m.course?.slice(0, 120) ?? null };
    }).filter((r) => r.player_a && r.player_b && r.player_a !== r.player_b);
    if (rows.length) {
      const { error } = await admin.from('match_results').insert(rows);
      if (error) throw new Error(error.message);
    }
    const placings = withoutGuests(individualPlacings(matchTable(ev)!).filter((x) => idOf.get(x.name)).map((x) => ({ playerId: idOf.get(x.name)!, position: x.position })), (p) => guestIds.has(p.playerId));
    const counts = new Map<number, number>();
    for (const p of placings) counts.set(p.position, (counts.get(p.position) ?? 0) + 1);
    const { table } = await eventTable(admin as never, await loadPointsEvent(admin as never, eventId));
    awards = awardPoints(placings.map((p) => ({ ...p, tied: (counts.get(p.position) ?? 0) > 1 })), table);
  } else if (kind === 'places') {
    // Places as typed (the commissioner's sheet): ties are the same place.
    const placings = withoutGuests(placesTable(ev)!.rows.map((r) => ({ playerId: idOf.get(r[0]!)!, position: Number(r[1]) })).filter((p) => p.playerId), (p) => guestIds.has(p.playerId));
    const counts = new Map<number, number>();
    for (const p of placings) counts.set(p.position, (counts.get(p.position) ?? 0) + 1);
    const { table } = await eventTable(admin as never, await loadPointsEvent(admin as never, eventId));
    awards = awardPoints(placings.map((p) => ({ ...p, tied: (counts.get(p.position) ?? 0) > 1 })), table);
  } else {
    const teams = teamsFromTable(cupTable(ev)!).map((t) => ({ ...t, score: o.cupScores[t.name] ?? (t.total === '' ? null : Number(t.total)) }));
    if (teams.length !== 2) throw new ActionError(ACT.invalid, 'A team cup has two teams');
    for (const [k, t] of teams.entries()) {
      const { data: tr, error: tErr } = await admin.from('teams').insert({ event_id: eventId, name: t.name.slice(0, 60), sort_order: k, score: t.score }).select('id').single();
      if (tErr) throw new Error(tErr.message);
      const { error: mErr } = await admin.from('team_members').insert(t.members.map((m) => ({ team_id: tr!.id, event_id: eventId, player_id: idOf.get(m)! })));
      if (mErr) throw new Error(mErr.message);
    }
    awards = cupAwards(teams, o.cupPoints.win, o.cupPoints.lose).map((a) => ({ playerId: idOf.get(a.name)!, points: a.points }));
  }
  await replaceAwards(admin as never, eventId, withPointsOptions(awards.filter((a) => !guestIds.has(a.playerId)), [], o));
  await admin.from('events').update({ status: 'final' }).eq('id', eventId);
  await admin.from('audit_log').insert({ actor_player_id: actor, entity: 'event', entity_id: eventId, before: null, after: { action: kind === 'match' ? 'import_match_play' : kind === 'cup' ? 'import_team_cup' : 'import_places', title: ev.title, source: o.source, matches: matches.length } });
  return { eventId, players: idOf.size, cards: 0, final: true, note: null, incomplete: [], ...(kind === 'match' ? { matches: matches.length } : {}) };
}

/** Commissioner: remove an imported event (its rounds, cards, scores and points) to import it again. Logged. */
export async function deleteImportedEvent(eventId: string): Promise<ActionResult<null>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const id = z.string().uuid().parse(eventId);
    const admin = createAdminClient();
    const { data: ev } = await admin.from('events').select('id, name, source').eq('id', id).maybeSingle();
    if (!ev) throw new ActionError(ACT.notFound, 'Event not found');
    if (!ev.source) throw new ActionError(ACT.invalid, 'Only imported events can be removed here');
    const { error } = await admin.from('events').delete().eq('id', id);
    if (error) throw new Error(error.message);
    await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'event', entity_id: id, before: { name: ev.name, source: ev.source }, after: { action: 'delete_import' } });
    return null;
  });
}

/** Commissioner: add a past (or future) season by year, so its events can be imported. Logged. */
export async function addSeason(year: number): Promise<ActionResult<{ id: string }>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const y = z.number().int().min(2000, 'Enter a year like 2024').max(2100, 'Enter a year like 2024').parse(year);
    const admin = createAdminClient();
    const { data: found } = await admin.from('seasons').select('id').eq('year', y).maybeSingle();
    if (found) throw new ActionError(ACT.invalid, `The ${y} season is already there`);
    const { data, error } = await admin.from('seasons').insert({ year: y }).select('id').single();
    if (error) throw new Error(error.message);
    await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'season', entity_id: data!.id, before: null, after: { action: 'add_season', year: y } });
    return { id: data!.id as string };
  });
}
