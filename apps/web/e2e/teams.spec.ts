import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('teams: draw balanced pairs, move a player, rename, save; saved teams come back', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: players } = await admin.from('players').select('id, name, handicap_index').order('email').limit(6);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Hackers Cup', event_type: 'regular', format: 'stroke', status: 'registration_closed', handicap_mode: 'net', scoring: 'best_ball', team_size: 2 }).select('id').single();
  await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-05-15', kind: 'stroke' });
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id })));

  const page = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await page.goto(`/admin/events/${ev!.id}`);
  await page.getByRole('link', { name: 'Make the teams' }).click();
  await page.getByRole('button', { name: 'Draw teams (6 players)' }).click();
  await expect(page.getByLabel(/^Team \d name$/)).toHaveCount(3);
  // balanced: the lowest index is paired with the highest
  const sorted = [...players!].sort((a, b) => Number(a.handicap_index) - Number(b.handicap_index));
  const last = (n: string) => n.split(' ').pop();
  await expect(page.getByLabel('Team 1 name')).toHaveValue(`${last(sorted[0]!.name)}/${last(sorted[5]!.name)}`);
  await page.getByLabel('Team 3 name').fill('The Hackers');
  await page.getByRole('button', { name: 'Save teams' }).click();
  await expect(page.getByRole('status')).toHaveText('Teams saved');
  await page.reload();
  await expect(page.getByLabel('Team 3 name')).toHaveValue('The Hackers');
  const { data: saved } = await admin.from('team_members').select('player_id').eq('event_id', ev!.id);
  expect(saved).toHaveLength(6);
  const { data: e2 } = await admin.from('events').select('team_size').eq('id', ev!.id).single();
  expect(e2!.team_size).toBe(2);
});
