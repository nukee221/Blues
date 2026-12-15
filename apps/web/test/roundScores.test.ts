import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeDb } from './fakeDb';
import { EMPTY_STATS } from '@/lib/golfStats';

const h = vi.hoisted(() => ({
  db: null as unknown as ReturnType<typeof import('./fakeDb').createFakeDb>,
  requireUser: vi.fn(),
  getTeeInfo: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ requireUser: h.requireUser }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ from: (t: string) => h.db.from(t) }) }));
vi.mock('@/lib/courses', () => ({ getTeeInfo: h.getTeeInfo }));
vi.mock('next/server', () => ({ after: () => {} }));

import { saveRoundScores } from '@/actions/rounds';

/**
 * Everyday rounds (reviewer, 2026-12-15): any player in the round can score, so two phones can write the same hole.
 * The server decides by revision (0097), not by phone clocks, and a player's own stats never undo another phone's
 * score (or the other way round).
 */
const ROUND = '77777777-7777-4777-8777-000000000001';
const TEE = '33333333-3333-4333-8333-333333333333';
const ME = '55555555-5555-4555-8555-000000000001';
const PAL = '55555555-5555-4555-8555-000000000002';
const MY_ROW = '66666666-6666-4666-8666-000000000001';
const PAL_ROW = '66666666-6666-4666-8666-000000000002';
const ts = (min: number) => new Date(Date.UTC(2026, 11, 15, 15, min)).toISOString();
const as = (id: string) => h.requireUser.mockResolvedValue({ userId: `u-${id}`, player: { id, is_commissioner: false } });
const rows = () => h.db.tables.casual_scores!;
const row = (rp: string, hole = 1) => rows().find((r) => r.round_player_id === rp && r.hole === hole);
const ok = <T,>(r: { ok: boolean; data?: T }) => {
  expect(r.ok).toBe(true);
  return r.data as T;
};
type Res = { accepted: number; applied?: { playerId: string; hole: number; gross: number; revision: number }[]; superseded?: { playerId: string; hole: number; gross: number; revision: number; by: string }[] };
const e = (over: Record<string, unknown> = {}) => ({ playerId: PAL_ROW, hole: 1, gross: 5, clientTs: ts(1), baseRevision: 0, ...over });

beforeEach(() => {
  h.db = createFakeDb({
    casual_rounds: [{ id: ROUND, created_by: ME, tee_id: TEE, play_date: '2026-12-15', holes: 18, start_hole: 1, finished_at: null }],
    casual_round_players: [
      { id: MY_ROW, round_id: ROUND, player_id: ME, position: 1 },
      { id: PAL_ROW, round_id: ROUND, player_id: PAL, position: 2 },
    ],
    casual_scores: [],
  }, { casual_scores: [] });
  h.getTeeInfo.mockResolvedValue({ rating: 71, slope: 120, par: 72, holes: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 })) });
  as(ME);
});

describe('saveRoundScores revisions (0097)', () => {
  it('stores a new score as revision 1 written by this player', async () => {
    const r = ok<Res>(await saveRoundScores(ROUND, [e()]));
    expect(r.applied).toEqual([{ playerId: PAL_ROW, hole: 1, gross: 5, revision: 1 }]);
    expect(row(PAL_ROW)).toMatchObject({ gross: 5, revision: 1, writer: `player:${ME}` });
  });

  it('two scorekeepers enter the same hole: the first stays, the second phone is shown it', async () => {
    ok(await saveRoundScores(ROUND, [e({ gross: 5 })]));
    as(PAL);
    const r = ok<Res>(await saveRoundScores(ROUND, [e({ gross: 6, clientTs: ts(2) })]));
    expect(r.superseded).toEqual([{ playerId: PAL_ROW, hole: 1, gross: 5, revision: 1, by: 'other' }]);
    expect(row(PAL_ROW)).toMatchObject({ gross: 5 });
  });

  it('a delayed offline upload made before a newer edit does not replace it', async () => {
    ok(await saveRoundScores(ROUND, [e({ gross: 5 })]));
    ok(await saveRoundScores(ROUND, [e({ gross: 4, clientTs: ts(5), baseRevision: 1 })])); // revision 2
    as(PAL);
    const r = ok<Res>(await saveRoundScores(ROUND, [e({ gross: 7, clientTs: ts(50), baseRevision: 1 })]));
    expect(r.superseded?.[0]).toMatchObject({ gross: 4, revision: 2 });
    expect(row(PAL_ROW)).toMatchObject({ gross: 4 });
  });

  it('a phone with its clock behind still saves an edit to the revision it saw', async () => {
    ok(await saveRoundScores(ROUND, [e({ gross: 5, clientTs: ts(30) })]));
    as(PAL);
    const r = ok<Res>(await saveRoundScores(ROUND, [e({ gross: 3, clientTs: ts(-120), baseRevision: 1 })]));
    expect(r.applied).toEqual([{ playerId: PAL_ROW, hole: 1, gross: 3, revision: 2 }]);
    expect(row(PAL_ROW)).toMatchObject({ gross: 3, writer: `player:${PAL}` });
  });

  it('a duplicate submission changes nothing', async () => {
    ok(await saveRoundScores(ROUND, [e()]));
    const n = h.db.writes.length;
    const r = ok<Res>(await saveRoundScores(ROUND, [e()]));
    expect(r.applied).toEqual([{ playerId: PAL_ROW, hole: 1, gross: 5, revision: 1 }]);
    expect(h.db.writes.length).toBe(n);
  });

  it('a finished round takes no scores', async () => {
    h.db.tables.casual_rounds![0]!.finished_at = ts(90);
    const r = await saveRoundScores(ROUND, [e()]);
    expect(r.ok).toBe(false);
    expect(rows()).toHaveLength(0);
  });

  it('scores and stats edited separately: another phone\'s score and my stats both stand', async () => {
    // My hole 1 with my stats.
    ok(await saveRoundScores(ROUND, [e({ playerId: MY_ROW, gross: 5, stats: { ...EMPTY_STATS, putts: 2 } })]));
    // Pal fixes my score from his phone (he saw revision 1).
    as(PAL);
    ok(await saveRoundScores(ROUND, [e({ playerId: MY_ROW, gross: 4, clientTs: ts(3), baseRevision: 1 })]));
    expect(row(MY_ROW)).toMatchObject({ gross: 4, putts: 2 }); // my stats kept
    // My phone, not yet updated, saves a stats change with the old score.
    as(ME);
    const r = ok<Res>(await saveRoundScores(ROUND, [e({ playerId: MY_ROW, gross: 5, clientTs: ts(4), baseRevision: 1, stats: { ...EMPTY_STATS, putts: 1 } })]));
    expect(r.superseded?.[0]).toMatchObject({ gross: 4 });
    expect(row(MY_ROW)).toMatchObject({ gross: 4, putts: 1 }); // Pal's score stands, my new stats saved
  });
});

describe('saveRoundScores before 0097 is on the database', () => {
  it('falls back to the old rule so scoring never stops', async () => {
    const from = h.db.from;
    h.db.from = (t: string) => {
      const b = from(t) as unknown as Record<string, (...a: unknown[]) => unknown>;
      if (t !== 'casual_scores') return b as never;
      const sel = b.select!;
      b.select = (cols?: unknown) => (typeof cols === 'string' && cols.includes('writer')
        ? { in: async () => ({ data: null, error: { message: 'column casual_scores.writer does not exist' } }) }
        : sel(cols));
      return b as never;
    };
    const r = ok<Res>(await saveRoundScores(ROUND, [e({ gross: 6 })]));
    expect(r.accepted).toBe(1);
    expect(row(PAL_ROW)).toMatchObject({ gross: 6 });
    h.db.from = from;
  });
});
