import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { anonymousPhone } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('Stableford scorecard: points for the hole under each score, and a points total', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id, holes(number, par, stroke_index)').limit(1).single();
  const holes = (tee!.holes as { number: number; par: number; stroke_index: number }[]).sort((a, b) => a.number - b.number);
  const { data: players } = await admin.from('players').select('id').order('email').limit(2);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Spring Stableford', event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'net', scoring: 'stableford' }).select('id').single();
  const { data: rd } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-03-20', kind: 'stroke' }).select('id').single();
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  const { data: g } = await admin.from('groups').insert({ round_id: rd!.id, code: 'SFC234' }).select('id').single();
  // player 0 scratch, player 1 gets a stroke on every hole (18)
  await admin.from('group_players').insert(players!.map((p, k) => ({ group_id: g!.id, player_id: p.id, playing_handicap: k === 0 ? 0 : 18 })));

  const page = await (await anonymousPhone(browser, baseURL)).newPage();
  await page.goto('/c/SFC234');
  await expect(page.getByText(/Round 1 · Stableford/)).toBeVisible();
  await page.getByRole('combobox', { name: 'Scorer' }).selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Keep score on this phone' }).click();
  const plus = page.getByRole('button', { name: /plus one/ });
  await expect(plus.first()).toBeVisible();
  // first tap enters par for both; then player 1 makes a bogey: net par with the stroke = 2 pts
  await plus.nth(0).click();
  await plus.nth(1).click();
  await plus.nth(1).click();
  const par = holes[0]!.par;
  await expect(page.getByLabel(/gross$/).nth(1)).toHaveValue(String(par + 1));
  const cards = page.locator('li.row-card');
  await expect(cards.nth(0)).toContainText('2 pts');
  await expect(cards.nth(1)).toContainText('2 pts');
  await expect(cards.nth(0)).toContainText(`2 pts · ${par} thru 1`);
});
