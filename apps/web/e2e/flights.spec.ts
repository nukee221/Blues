import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('flights: the commissioner places players; each flight has its own leaderboard', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').limit(1).single();
  const pars = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const { data: players } = await admin.from('players').select('id, name').order('email').range(3, 8);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Flighted Classic', event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'gross' }).select('id').single();
  const { data: rd } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-06-05', kind: 'stroke' }).select('id').single();
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  const { data: g } = await admin.from('groups').insert({ round_id: rd!.id, code: 'FLT234' }).select('id').single();
  await admin.from('group_players').insert(players!.map((p) => ({ group_id: g!.id, player_id: p.id, playing_handicap: 0 })));
  // Player k is k over par after 9 holes: overall order 0..5.
  await admin.from('scores').insert(players!.flatMap((p, k) => pars.slice(0, 9).map((x, h) => ({ group_id: g!.id, player_id: p.id, hole: x.number, gross: x.par + (h < k ? 1 : 0) }))));

  // Commissioner: players 0, 2, 4 in A; 1, 3, 5 in B.
  const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await c.goto(`/admin/events/${ev!.id}`);
  const box = c.getByRole('region', { name: 'Flights' });
  for (const [k, p] of players!.entries()) await box.getByRole('group', { name: `${p.name} flight` }).getByRole('button', { name: `Flight ${k % 2 === 0 ? 'A' : 'B'}` }).click();
  await box.getByRole('button', { name: 'Save flights' }).click();
  await expect(box.getByRole('status')).toHaveText('Saved');
  await expect(box).toContainText('A: 3 · B: 3');
  if (shots) {
    await c.addStyleTag({ content: flow });
    await box.scrollIntoViewIfNeeded();
    await c.screenshot({ path: `${shots}/flights-admin.png` });
  }

  // Leaderboard: All, then Flight B — player 1 leads it.
  const p = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await p.goto(`/events/${ev!.id}/leaderboard`);
  const tabs = p.getByRole('group', { name: 'Flights' });
  await expect(tabs.getByRole('button')).toHaveText(['All', 'Flight A', 'Flight B']);
  await expect(p.locator('tbody tr')).toHaveCount(6);
  await tabs.getByRole('button', { name: 'Flight B' }).click();
  const rows = p.locator('tbody tr');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText(players![1]!.name);
  await expect(rows.nth(0)).toContainText('1');
  await expect(rows.nth(2)).toContainText(players![5]!.name);
  if (shots) {
    await p.addStyleTag({ content: flow });
    await p.screenshot({ path: `${shots}/flights-board.png` });
  }
});
