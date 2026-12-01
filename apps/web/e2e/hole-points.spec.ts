import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('points by hole: tapping a name on a Stableford board opens the 1–9 / OUT / 10–18 / IN grid', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').limit(1).single();
  const pars = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const { data: players } = await admin.from('players').select('id, name').order('email').limit(2);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Stableford Shootout', event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'gross', scoring: 'stableford' }).select('id').single();
  const { data: round } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-05-01', kind: 'stroke' }).select('id').single();
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  const { data: g } = await admin.from('groups').insert({ round_id: round!.id, code: 'HPGXA2' }).select('id').single();
  await admin.from('group_players').insert(players!.map((p) => ({ group_id: g!.id, player_id: p.id, playing_handicap: 0 })));
  // Player 1, 12 holes: birdie on 1, bogey on 2, double on 3, pars after (4 + 1 + 0 + 2*9 = 23).
  const diff = (n: number) => (n === 1 ? -1 : n === 2 ? 1 : n === 3 ? 2 : 0);
  await admin.from('scores').insert([
    ...pars.slice(0, 12).map((h) => ({ group_id: g!.id, player_id: players![0]!.id, hole: h.number, gross: h.par + diff(h.number) })),
    ...pars.slice(0, 12).map((h) => ({ group_id: g!.id, player_id: players![1]!.id, hole: h.number, gross: h.par })),
  ]);

  const page = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await page.goto(`/events/${ev!.id}/leaderboard`);
  await expect(page.getByText('tap a name for points by hole', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: `${players![0]!.name}: show points by hole` }).click();
  const grid = page.getByLabel(`${players![0]!.name}: points by hole`);
  await expect(grid.getByLabel('Hole 1: 4 points')).toBeVisible();
  await expect(grid.getByLabel('Hole 3: 0 points')).toBeVisible();
  await expect(grid.getByLabel('Hole 13: not played')).toBeVisible();
  await expect(grid).toContainText('OUT');
  if (process.env.SHOT_DIR) {
    await page.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
    await page.screenshot({ path: `${process.env.SHOT_DIR}/hole-points.png`, fullPage: true });
  }
  await page.getByRole('button', { name: `${players![0]!.name}: hide points by hole` }).click();
  await expect(grid).toHaveCount(0);
});
