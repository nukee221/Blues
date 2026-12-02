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
  await admin.from('players').delete().in('name', [newName, thirdName]);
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
    const r = await previewSquabbit(csv().replace('Strokeplay', 'Shamble'));
    if (!r.ok) throw new Error(r.error);
    expect(r.data.supported).toBe(false);
    expect(r.data.why).toMatch(/Shamble/);
  });
});
