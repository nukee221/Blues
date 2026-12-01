import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { anonymousPhone, phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('quota event: leaderboard by points − quota, scorecard shows points of quota', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').limit(1).single();
  const pars = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number).map((h) => h.par);
  const { data: players } = await admin.from('players').select('id, name').order('email').limit(3);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Quota Day', event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'net', scoring: 'quota' }).select('id').single();
  const { data: rd } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-03-27', kind: 'stroke' }).select('id').single();
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  const { data: g } = await admin.from('groups').insert({ round_id: rd!.id, code: 'QTA234' }).select('id').single();
  const hcp = [2, 14, 20];
  await admin.from('group_players').insert(players!.map((p, k) => ({ group_id: g!.id, player_id: p.id, playing_handicap: hcp[k] })));
  // p0 all pars (36 vs 34 -> +2); p1 bogeys with 6 pars (24 vs 22 -> +2); p2 16 bogeys + 2 doubles (16 vs 16 -> 0)
  const shape = [(p: number) => p, (p: number, i: number) => (i < 6 ? p : p + 1), (p: number, i: number) => (i < 2 ? p + 2 : p + 1)];
  const rows = players!.flatMap((p, k) => pars.map((par, i) => ({ group_id: g!.id, player_id: p.id, hole: i + 1, gross: shape[k]!(par, i) })));
  await admin.from('scores').insert(rows);

  const page = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await page.goto(`/events/${ev!.id}/leaderboard`);
  await expect(page.getByText('Quota (points vs 36 − handicap)')).toBeVisible();
  const lines = await page.locator('tbody tr').allInnerTexts();
  expect(lines[0]).toMatch(/\+2/);
  expect(lines[2]).toContain(players![2]!.name);
  expect(lines[2]).toMatch(/\t0\t/);
  await expect(page.getByText(`Quota 34 · 36 pts`)).toBeVisible();

  const card = await (await anonymousPhone(browser, baseURL)).newPage();
  await card.goto('/c/QTA234');
  await expect(card.getByText(/Round 1 · Quota/)).toBeVisible();
  await expect(card.getByText(/36 of 34 pts thru 18/)).toBeVisible();
});
