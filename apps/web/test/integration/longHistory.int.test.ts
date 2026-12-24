import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { localSupabase } from './supabaseEnv';

// Someone who plays a lot: 60 finished everyday rounds is 1,080 scores, over the 1,000 rows one request returns.
const h = vi.hoisted(() => ({ admin: null as unknown, me: { id: '', handicap_source: null } }));
vi.mock('server-only', () => ({}));
vi.mock('next/link', () => ({ default: ({ children }: { children: unknown }) => children }));
vi.mock('@/components/RoundsInPlay', () => ({ RoundsInPlay: () => null }));
vi.mock('@/components/LeagueHandicapCard', () => ({ default: () => null }));
vi.mock('@/lib/auth', () => ({ requireUser: async () => ({ userId: 'u', player: h.me }) }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => h.admin }));
vi.mock('@/lib/supabase/server', () => ({ createServerClient: async () => h.admin }));

import RoundsPage from '@/app/rounds/page';
import { playerStatRounds } from '@/lib/golfStatsServer';
import { handicapRounds } from '@/lib/leagueHandicapServer';
import { trophyRounds } from '@/lib/trophiesServer';

const env = localSupabase();
const admin = createClient(env.url, env.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
h.admin = admin;
vi.stubGlobal('React', React); // the page's JSX
const ROUNDS = 60;

beforeAll(async () => {
  const { data: tee } = await admin.from('tees').select('id, holes(number)').eq('name', 'Blue').limit(1).single();
  const { data: p, error } = await admin.from('players').insert({ name: 'Plays Alot', email: `alot${Date.now()}@example.test`, on_tour: true }).select('id').single();
  if (error) throw error;
  h.me.id = p.id;
  const day = (i: number) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
  const { data: rs, error: e1 } = await admin.from('casual_rounds').insert(Array.from({ length: ROUNDS }, (_, i) => ({ created_by: p.id, tee_id: tee!.id, play_date: day(i), holes: 18, finished_at: `${day(i)}T20:00:00Z` }))).select('id');
  if (e1) throw e1;
  const { data: rows, error: e2 } = await admin.from('casual_round_players').insert(rs!.map((r) => ({ round_id: r.id, player_id: p.id, position: 0 }))).select('id');
  if (e2) throw e2;
  for (let i = 0; i < ROUNDS; i += 30) {
    const { error: e3 } = await admin.from('casual_scores').insert(rows!.slice(i, i + 30).flatMap((r) => Array.from({ length: 18 }, (_, k) => ({ round_player_id: r.id, hole: k + 1, gross: 5, putts: 2 }))));
    if (e3) throw e3;
  }
});
afterAll(async () => { await admin.from('players').delete().eq('id', h.me.id); });

describe('a player with 60 finished rounds', () => {
  it('every round reaches the league handicap', async () => {
    expect((await handicapRounds(admin, h.me.id)).length).toBe(ROUNDS);
  });
  it('every round has its hole stats', async () => {
    const rounds = await playerStatRounds(admin, h.me.id);
    expect(rounds.filter((r) => r.stats?.every((s) => s?.putts === 2)).length).toBe(ROUNDS);
  });
  it('every round has its putts for trophies', async () => {
    const rounds = await trophyRounds(admin, h.me.id);
    expect(rounds.filter((r) => r.putts?.every((x) => x === 2)).length).toBe(ROUNDS);
  });
  it('My rounds shows every score, none part-way', async () => {
    const html = renderToStaticMarkup(await RoundsPage());
    expect(html.match(/>90</g)?.length).toBe(50); // the page lists the newest 50
    expect(html).not.toMatch(/ thru \d/);
  });
});
