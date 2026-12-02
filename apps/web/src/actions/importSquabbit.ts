'use server';
import { z } from 'zod';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { detectHandicapMode, parseSquabbit, type SqEvent, type SqGroup } from '@/lib/squabbitCsv';
import { suggestPlayer } from '@/lib/nameMatch';
import { generateGroupCode } from '@/lib/codes';
import { EVENT_TYPES } from '@/lib/eventStatus';
import { computeAwards, loadPointsEvent, replaceAwards } from '@/lib/pointsCore';

type Admin = ReturnType<typeof createAdminClient>;
const MAX_CSV = 600_000;
/** Formats this importer loads (Batch 4 step 6a); the rest come in later steps. */
const SUPPORTED = new Set(['Strokeplay']);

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
};

const csvSchema = z.string().min(20, 'Choose a Squabbit export file').max(MAX_CSV, 'That file is too big');

function people(ev: SqEvent) {
  const by = new Map<string, { index: number | null; rounds: number; complete: number }>();
  for (const p of ev.players) by.set(p.name, { index: p.index, rounds: 0, complete: 0 });
  for (const r of ev.rounds) for (const g of r.groups) for (const c of g.cards) {
    const cur = by.get(c.name) ?? { index: c.index, rounds: 0, complete: 0 };
    const n = c.gross.filter((x) => x != null).length;
    if (n > 0) cur.rounds += 1;
    if (n === 18) cur.complete += 1;
    if (cur.index == null) cur.index = c.index;
    by.set(c.name, cur);
  }
  return by;
}

/** The round's course: the group with full par and stroke index data (some exports leave a group's blank). */
function roundCourse(groups: SqGroup[]): SqGroup | null {
  return groups.find((g) => g.par.length === 18 && g.par.every((x) => x != null) && g.si.every((x) => x != null)) ?? null;
}

/** Commissioner: read an export and show what would be imported (nothing is written). */
export async function previewSquabbit(csv: string): Promise<ActionResult<ImportPreview>> {
  await requireCommissioner();
  return toResult(async () => {
    let ev: SqEvent;
    try {
      ev = parseSquabbit(csvSchema.parse(csv));
    } catch (e) {
      if (e instanceof z.ZodError) throw e;
      throw new ActionError(ACT.invalid, 'This does not look like a Squabbit tournament export (CSV)');
    }
    const formats = ev.tables.map((t) => t.name);
    const unsupported = formats.filter((f) => !SUPPORTED.has(f));
    const admin = createAdminClient();
    const { data: roster } = await admin.from('players').select('id, name').order('name');
    const list = (roster ?? []) as { id: string; name: string }[];
    const { data: prior } = await admin.from('events').select('id, seasons(year)').eq('name', ev.title).not('source', 'is', null).limit(1).maybeSingle();
    return {
      title: ev.title,
      date: ev.date,
      formats,
      supported: unsupported.length === 0 && ev.rounds.length > 0,
      why: ev.rounds.length === 0 ? 'No scorecards in this file' : unsupported.length ? `${unsupported.join(', ')} events come in a later import step` : null,
      mode: detectHandicapMode(ev),
      rounds: ev.rounds.map((r) => ({ number: r.number, course: roundCourse(r.groups)?.course ?? r.groups[0]?.course ?? '?', date: r.groups.map((g) => g.date).filter((d): d is string => !!d).sort()[0] ?? null, groups: r.groups.length })),
      people: [...people(ev).entries()].map(([csvName, p]) => ({ csvName, index: p.index, suggestion: suggestPlayer(csvName, list), rounds: p.rounds, complete: p.complete })),
      roster: list,
      alreadyImported: prior ? { id: prior.id as string, season: ((prior.seasons as unknown as { year: number } | null)?.year) ?? null } : null,
    };
  });
}

const importSchema = z.object({
  csv: csvSchema,
  seasonId: z.string().uuid(),
  eventType: z.enum(EVENT_TYPES),
  /** Squabbit name -> roster player id, or 'new' to add them (no email). */
  names: z.record(z.string(), z.union([z.string().uuid(), z.literal('new')])),
});
export type ImportInput = z.infer<typeof importSchema>;
export type ImportResult = { eventId: string; players: number; cards: number; final: boolean; note: string | null; incomplete: string[] };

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
    const { csv, seasonId, eventType, names } = importSchema.parse(input);
    const ev = parseSquabbit(csv);
    const unsupported = ev.tables.map((t) => t.name).filter((f) => !SUPPORTED.has(f));
    if (unsupported.length || ev.rounds.length === 0) throw new ActionError(ACT.invalid, unsupported.length ? `${unsupported.join(', ')} events come in a later import step` : 'No scorecards in this file');
    const admin = createAdminClient();
    const { data: season } = await admin.from('seasons').select('id').eq('id', seasonId).maybeSingle();
    if (!season) throw new ActionError(ACT.notFound, 'Season not found');
    const ppl = people(ev);
    for (const n of ppl.keys()) if (!names[n]) throw new ActionError(ACT.invalid, `Choose who "${n}" is`);

    // Players: the chosen roster player, or a new one (name only, the index from the export).
    const idOf = new Map<string, string>();
    for (const [n, p] of ppl) {
      const pick = names[n]!;
      if (pick !== 'new') { idOf.set(n, pick); continue; }
      const { data, error } = await admin.from('players').insert({ name: n, handicap_index: p.index, handicap_source: p.index == null ? null : 'Other' }).select('id').single();
      if (error) throw new Error(error.message);
      idOf.set(n, data!.id as string);
    }
    if (new Set(idOf.values()).size !== idOf.size) throw new ActionError(ACT.invalid, 'Two Squabbit names are matched to the same player');

    const mode = detectHandicapMode(ev);
    const { data: evRow, error: eErr } = await admin.from('events').insert({
      season_id: seasonId, name: ev.title, event_type: eventType, format: 'stroke', scoring: 'strokes', status: 'in_progress', handicap_mode: mode, source: 'squabbit',
    }).select('id').single();
    if (eErr) throw new Error(eErr.message);
    const eventId = evRow!.id as string;
    await admin.from('registrations').insert([...new Set(idOf.values())].map((pid) => ({ event_id: eventId, player_id: pid, status: 'registered' })));

    const tees = new Map<string, string>();
    let cards = 0;
    const incomplete: string[] = [];
    const used = new Set<string>();
    for (const r of ev.rounds) {
      const base = roundCourse(r.groups);
      if (!base) throw new ActionError(ACT.invalid, `Round ${r.number} has no hole pars in the file`);
      const teeName = base.cards[0]?.tee ?? 'Imported';
      const teeId = await teeFor(admin, base.course, teeName, base, tees);
      const date = r.groups.map((g) => g.date).filter((d): d is string => !!d).sort()[0] ?? ev.date;
      const { data: rd, error: rErr } = await admin.from('rounds').insert({ event_id: eventId, round_number: r.number, tee_id: teeId, play_date: date, kind: 'stroke' }).select('id').single();
      if (rErr) throw new Error(rErr.message);
      for (const g of r.groups) {
        let code = generateGroupCode();
        while (used.has(code)) code = generateGroupCode();
        used.add(code);
        const { data: gr, error: gErr } = await admin.from('groups').insert({ round_id: rd!.id, code, tee_time: g.teeTime, start_hole: 1 }).select('id').single();
        if (gErr) throw new Error(gErr.message);
        const members = g.cards.map((c) => {
          const n = c.gross.filter((x) => x != null).length;
          if (n > 0 && n < 18) incomplete.push(`${c.name} (round ${r.number}, ${n} holes)`);
          return { group_id: gr!.id, player_id: idOf.get(c.name)!, playing_handicap: Math.round(c.playing ?? 0), index_snapshot: c.index ?? ppl.get(c.name)?.index ?? null, withdrawn: n === 0 };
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

    // Places and season points the app's way; the event stays in progress if they cannot be worked out yet.
    let final = false;
    let note: string | null = null;
    try {
      const pe = await loadPointsEvent(admin as never, eventId);
      const { awards } = await computeAwards(admin as never, pe);
      await replaceAwards(admin as never, eventId, awards);
      await admin.from('events').update({ status: 'final' }).eq('id', eventId);
      final = true;
    } catch (e) {
      note = e instanceof Error ? e.message : 'Points could not be worked out';
    }
    await admin.from('audit_log').insert({ actor_player_id: player.id, entity: 'event', entity_id: eventId, before: null, after: { action: 'import_squabbit', title: ev.title, rounds: ev.rounds.length, cards, final } });
    return { eventId, players: idOf.size, cards, final, note, incomplete };
  });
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
