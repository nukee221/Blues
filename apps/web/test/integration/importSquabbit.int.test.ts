import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { localSupabase } from './supabaseEnv';

const h = vi.hoisted(() => ({ admin: null as unknown, commish: '' }));
vi.mock('next/navigation', () => ({ redirect: (u: string) => { throw new Error(`NEXT_REDIRECT:${u}`); } }));
vi.mock('@/lib/auth', () => ({
  requireUser: async () => ({ userId: 'c', player: { id: h.commish, is_commissioner: true } }),
  requireCommissioner: async () => ({ userId: 'c', player: { id: h.commish, is_commissioner: true } }),
}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => h.admin }));
vi.mock('@/lib/supabase/server', () => ({ createServerClient: async () => h.admin }));

import { deleteImportedEvent, importSquabbit, previewSquabbit } from '@/actions/importSquabbit';

const env = localSupabase();
const admin = createClient(env.url, env.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
h.admin = admin;
const stamp = Date.now();
const PAR = [4, 4, 3, 5, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 3, 5, 4];
const SI = [1, 3, 5, 7, 9, 11, 13, 15, 17, 2, 4, 6, 8, 10, 12, 14, 16, 18];
const line = (a: (number | string)[]) => [...a.slice(0, 9), '', ...a.slice(9), '', ''].join(',');
let known: { id: string; name: string };
let seasonId: string;
const newName = `Imported Golfer ${stamp}`;
const thirdName = `Third Golfer ${stamp}`;
const course = `Import Test Course ${stamp}`;

function card(name: string, idx: string, over: number[], played = 18): string[] {
  const g = PAR.map((p, i) => (i < played ? p + (over[i] ?? 0) : ''));
  return [`${name},White tee,${idx},${line(g)}`, `,Stroke,0.0,${line(PAR.map(() => 'E'))}`];
}
const header = ',,Handicap,Hole 1,Hole 2,Hole 3,Hole 4,Hole 5,Hole 6,Hole 7,Hole 8,Hole 9,Out,Hole 10,Hole 11,Hole 12,Hole 13,Hole 14,Hole 15,Hole 16,Hole 17,Hole 18,In,Total';
function csv(): string {
  const lines = ['', `Import Test Open ${stamp},Apr 25  2026`, '', 'Players', 'Name,Handicap,Role',
    `${known.name},10.0,Player`, `${newName},Not set,Player`, `${thirdName},5.0,Player`, '',
    'Strokeplay', 'Player,Round 1,Round 2,Total', `${known.name},E,E,E`, '', ''];
  for (const rn of [1, 2]) {
    lines.push(`Round ${rn}`, '', '', `${course},Apr ${24 + rn}  2026 9:00 AM`, header, `S.I.,,,${line(SI)}`, `Par,,,${line(PAR)}`);
    // known: par every hole; new: one over on hole 1 each round (shown as E: net); third: no round 2 scores.
    lines.push(...card(known.name, '10.0', []), ...card(newName, '', [1]), ...(rn === 1 ? card(thirdName, '5.0', [2]) : card(thirdName, '5.0', [], 0)), '', '');
  }
  return lines.join('\n');
}

beforeAll(async () => {
  const { data: ps } = await admin.from('players').select('id, name, is_commissioner').like('email', 'player%@example.test').order('email');
  h.commish = ps!.find((p) => p.is_commissioner)!.id;
  known = { id: ps![6]!.id, name: ps![6]!.name };
  const { data: s } = await admin.from('seasons').insert({ year: 2093 }).select('id').single();
  seasonId = s!.id;
});
afterAll(async () => {
  const { data: evs } = await admin.from('events').select('id').eq('season_id', seasonId);
  await admin.from('events').delete().in('id', (evs ?? []).map((e) => e.id));
  await admin.from('seasons').delete().eq('id', seasonId);
  await admin.from('players').delete().in('name', [newName, thirdName, `Fourth ${stamp}`]);
  const { data: cs } = await admin.from('courses').select('id').eq('name', course);
  await admin.from('courses').delete().in('id', (cs ?? []).map((c) => c.id));
});

describe('Squabbit import', () => {
  it('preview: matches the roster player, offers "new" for the others, reads rounds and the mode', async () => {
    const r = await previewSquabbit(csv());
    if (!r.ok) throw new Error(r.error);
    expect(r.data.supported).toBe(true);
    expect(r.data.rounds.map((x) => x.number)).toEqual([1, 2]);
    expect(r.data.mode).toBe('net');
    const byName = Object.fromEntries(r.data.people.map((p) => [p.csvName, p]));
    expect(byName[known.name]!.suggestion?.id).toBe(known.id);
    expect(byName[newName]!.suggestion).toBeNull();
    expect(byName[thirdName]!.complete).toBe(1);
  });

  it('import: players, course, rounds, signed cards, final with points; a missing round is a WD', async () => {
    const r = await importSquabbit({ csv: csv(), seasonId, eventType: 'major', names: { [known.name]: known.id, [newName]: 'new', [thirdName]: 'new' } });
    if (!r.ok) throw new Error(r.error);
    expect(r.data).toMatchObject({ players: 3, cards: 6, final: true });
    const { data: ev } = await admin.from('events').select('status, source, handicap_mode, format').eq('id', r.data.eventId).single();
    expect(ev).toEqual({ status: 'final', source: 'squabbit', handicap_mode: 'net', format: 'stroke' });
    const { data: np } = await admin.from('players').select('id, email').eq('name', newName).single();
    expect(np!.email).toBeNull();
    const { data: rounds } = await admin.from('rounds').select('id').eq('event_id', r.data.eventId);
    const { data: groups } = await admin.from('groups').select('locked').in('round_id', rounds!.map((x) => x.id));
    expect(groups!.length).toBe(2);
    expect(groups!.every((g) => g.locked)).toBe(true);
    const { data: awards } = await admin.from('points_awards').select('player_id, points').eq('event_id', r.data.eventId);
    const pts = new Map(awards!.map((a) => [a.player_id, Number(a.points)]));
    expect(pts.get(known.id)!).toBeGreaterThan(pts.get(np!.id)!);
    const { data: third } = await admin.from('players').select('id').eq('name', thirdName).single();
    expect(pts.has(third!.id)).toBe(false);
    const { data: c } = await admin.from('courses').select('tees(slope, par)').eq('name', course).single();
    expect((c!.tees as unknown as { slope: number; par: number }[])[0]).toEqual({ slope: 113, par: 72 });

    // The same file again reuses the course and tee; removing an import deletes it.
    const again = await importSquabbit({ csv: csv(), seasonId, eventType: 'major', names: { [known.name]: known.id, [newName]: np!.id, [thirdName]: third!.id } });
    if (!again.ok) throw new Error(again.error);
    const { data: cs } = await admin.from('courses').select('id, tees(id)').eq('name', course);
    expect(cs!.length).toBe(1);
    expect((cs![0]!.tees as unknown[]).length).toBe(1);
    expect((await deleteImportedEvent(again.data.eventId)).ok).toBe(true);
    expect((await admin.from('events').select('id').eq('id', again.data.eventId)).data).toEqual([]);
  });

  it('a format that comes later is refused clearly', async () => {
    const r = await previewSquabbit(csv().replace('Strokeplay', 'Skins'));
    if (!r.ok) throw new Error(r.error);
    expect(r.data.supported).toBe(false);
    expect(r.data.why).toMatch(/Skins/);
  });

  it('a guest takes no points and the places behind move up', async () => {
    const r = await importSquabbit({ csv: csv().replace(`Import Test Open ${stamp}`, `Guest Test ${stamp}`), seasonId, eventType: 'regular', names: { [known.name]: known.id, [newName]: 'new', [thirdName]: 'new' }, guests: [known.name] });
    if (!r.ok) throw new Error(r.error);
    const { data: aw } = await admin.from('points_awards').select('player_id, points').eq('event_id', r.data.eventId);
    expect(aw!.some((a) => a.player_id === known.id)).toBe(false);
    expect(Math.max(...aw!.map((a) => Number(a.points)))).toBe(500); // the next player is now 1st
  });

  it('team best ball: teams from the results table; the app scores it the same way, full team points', async () => {
    const team = [
      '', `Team Test ${stamp},Apr 25  2026`, '', 'Players', 'Name,Handicap,Role', `${known.name},10.0,Player`, `${newName},Not set,Player`, `${thirdName},5.0,Player`, `Fourth ${stamp},5.0,Player`, '',
      'Best Ball', 'Team,Player,Round 1,Total', 'Winners,,-1,-1', `,${known.name},,`, `,${thirdName},,`, 'Runners,,E,E', `,${newName},,`, `,Fourth ${stamp},,`, '', '',
      'Round 1', '', '', `${course},Apr 25  2026 9:00 AM`, header, `S.I.,,,${line(SI)}`, `Par,,,${line(PAR)}`,
      `${known.name},White tee,10.0,${line(PAR.map((p, i) => (i === 0 ? p - 1 : p)))}`, `,Best Ball,0.0,${line(PAR.map((_, i) => (i === 0 ? '-1' : 'E')))}`,
      `${thirdName},White tee,5.0,${line(PAR.map((p) => p + 1))}`, `,Best Ball,0.0,${line(PAR.map(() => '+1'))}`,
      `${newName},White tee,,${line(PAR)}`, `,Best Ball,0.0,${line(PAR.map(() => 'E'))}`,
      `Fourth ${stamp},White tee,5.0,${line(PAR.map((p) => p + 1))}`, `,Best Ball,0.0,${line(PAR.map(() => '+1'))}`, '',
    ].join('\n');
    const pv = await previewSquabbit(team);
    if (!pv.ok) throw new Error(pv.error);
    expect(pv.data.plan).toMatch(/Best Ball: 2 teams of 2, best ball \(gross\)/);
    const { data: np } = await admin.from('players').select('id').eq('name', newName).limit(1).single();
    const { data: tp } = await admin.from('players').select('id').eq('name', thirdName).limit(1).single();
    const r = await importSquabbit({ csv: team, seasonId, eventType: 'regular', names: { [known.name]: known.id, [newName]: np!.id, [thirdName]: tp!.id, [`Fourth ${stamp}`]: 'new' } });
    if (!r.ok) throw new Error(r.error);
    expect(r.data.note).toBeNull(); // the app's own places agree with Squabbit's
    const { data: ev } = await admin.from('events').select('scoring, team_points, scores_per_hole').eq('id', r.data.eventId).single();
    expect(ev).toEqual({ scoring: 'best_ball', team_points: 'full', scores_per_hole: 1 });
    const { data: aw } = await admin.from('points_awards').select('player_id, points').eq('event_id', r.data.eventId);
    const pts = new Map(aw!.map((a) => [a.player_id, Number(a.points)]));
    expect([pts.get(known.id), pts.get(tp!.id), pts.get(np!.id)]).toEqual([500, 500, 300]);
  });
  it('match play: every match saved (a halved one too), places and points from the Squabbit table, no rounds', async () => {
    const fourth = `Fourth ${stamp}`;
    const mp = [
      '', `MP Test ${stamp},Mar 1  2026`, '', 'Players', 'Name,Handicap,Role', `${known.name},10.0,Player`, `${newName},Not set,Player`, `${thirdName},5.0,Player`, `${fourth},5.0,Player`, '',
      'Matchplay', 'Player,Round 1,Round 2,Total', `${known.name},W,W,2`, `${thirdName},W,L,1`, `${newName},L,AS,0.5`, `${fourth},L,AS,0.5`, '', '',
      ...[1, 2].flatMap((rn) => [
        `Round ${rn}`, '', '', `${course},Mar ${rn}  2026 3:00 PM`, header, `S.I.,,,${line(SI)}`, `Par,,,${line(PAR)}`,
        ...(rn === 1 ? [known.name, newName, thirdName, fourth] : [known.name, thirdName, newName, fourth]).flatMap((n) => card(n, '10.0', [])), '', '',
      ]),
    ].join('\n');
    const pv = await previewSquabbit(mp);
    if (!pv.ok) throw new Error(pv.error);
    expect(pv.data).toMatchObject({ kind: 'match', supported: true });
    expect(pv.data.plan).toMatch(/^Match play: 4 matches/);
    const ids = Object.fromEntries(pv.data.people.map((p) => [p.csvName, p.suggestion?.id ?? 'new']));
    const r = await importSquabbit({ csv: mp, seasonId, eventType: 'regular', names: ids });
    if (!r.ok) throw new Error(r.error);
    expect(r.data).toMatchObject({ final: true, matches: 4 });
    const { data: ev } = await admin.from('events').select('format, status, source, played_on').eq('id', r.data.eventId).single();
    expect(ev).toEqual({ format: 'match_play', status: 'final', source: 'squabbit', played_on: '2026-03-01' });
    expect((await admin.from('rounds').select('id').eq('event_id', r.data.eventId)).data).toEqual([]);
    const { data: ms } = await admin.from('match_results').select('round_number, winner, halved, played_on').eq('event_id', r.data.eventId).order('round_number');
    expect(ms!.map((m) => [m.round_number, m.winner === known.id, m.halved])).toEqual([[1, true, false], [1, false, false], [2, true, false], [2, false, true]]);
    const { data: aw } = await admin.from('points_awards').select('player_id, points').eq('event_id', r.data.eventId);
    expect(aw!.map((a) => Number(a.points)).sort((a, b) => b - a)).toEqual([500, 300, 162.5, 162.5]);
    expect(aw!.find((a) => a.player_id === known.id)!.points).toBe(500);
  });

  it('a team cup from a typed-in sheet: two teams, the score, 150 for the winners and 50 for the losers', async () => {
    const sheet = { title: `Cup Test ${stamp}`, date: '2026-09-13', teams: [{ name: 'Blue', score: 11.5, players: `${known.name}, ${newName}` }, { name: 'Red', score: 8.5, players: `${thirdName}\nFourth ${stamp}` }] };
    const pv = await previewSquabbit('', sheet);
    if (!pv.ok) throw new Error(pv.error);
    expect(pv.data).toMatchObject({ kind: 'cup', supported: true });
    // Earlier tests added some names twice: the matcher leaves those for the commissioner, so pick one here.
    const pickId = (n: string) => pv.data.people.find((p) => p.csvName === n)!.suggestion?.id ?? pv.data.roster.find((x) => x.name === n)!.id;
    const r = await importSquabbit({ sheet, seasonId, eventType: 'regular', names: Object.fromEntries(pv.data.people.map((p) => [p.csvName, pickId(p.csvName)])) });
    if (!r.ok) throw new Error(r.error);
    const { data: ev } = await admin.from('events').select('format, status, source, played_on').eq('id', r.data.eventId).single();
    expect(ev).toEqual({ format: 'ryder_cup', status: 'final', source: 'sheet', played_on: '2026-09-13' });
    const { data: teams } = await admin.from('teams').select('name, score').eq('event_id', r.data.eventId).order('sort_order');
    expect(teams!.map((t) => [t.name, Number(t.score)])).toEqual([['Blue', 11.5], ['Red', 8.5]]);
    const { data: aw } = await admin.from('points_awards').select('player_id, points').eq('event_id', r.data.eventId);
    expect(aw!.find((a) => a.player_id === known.id)!.points).toBe(150);
    expect(aw!.map((a) => Number(a.points)).sort((a, b) => b - a)).toEqual([150, 150, 50, 50]);
  });

});
