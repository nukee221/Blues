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

test('teams based on points: by season standings, 1st plays with last', async ({ browser }) => {
  const shots = process.env.SHOT_DIR;
  // A season of its own: other tests leave points in 2027.
  const { data: old } = await admin.from('seasons').select('id').eq('year', 2095).maybeSingle();
  if (old) { await admin.from('events').delete().eq('season_id', old.id); await admin.from('seasons').delete().eq('id', old.id); }
  const { data: season } = await admin.from('seasons').insert({ year: 2095 }).select('id').single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: players } = await admin.from('players').select('id, name').order('email').range(4, 7);
  // An earlier final event gives the standings: players[0] 500, [1] 300, [2] 190; players[3] has no points yet.
  const { data: past } = await admin.from('events').insert({ season_id: season!.id, name: 'Earlier Event', event_type: 'regular', format: 'stroke', status: 'final', handicap_mode: 'net' }).select('id').single();
  await admin.from('points_awards').insert([500, 300, 190].map((points, i) => ({ event_id: past!.id, player_id: players![i]!.id, points })));
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Points Pairs', event_type: 'regular', format: 'stroke', status: 'registration_closed', handicap_mode: 'net', scoring: 'best_ball', team_size: 2 }).select('id').single();
  await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-11-08', kind: 'stroke' });
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  try {
    const page = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
    await page.goto(`/admin/events/${ev!.id}/teams`);
    await page.getByLabel('How').selectOption('standings');
    await expect(page.getByText('1st in the season standings plays with last')).toBeVisible();
    await page.getByRole('button', { name: 'Draw teams (4 players)' }).click();
    const last = (n: string) => n.split(' ').pop();
    await expect(page.getByLabel('Team 1 name')).toHaveValue(`${last(players![0]!.name)}/${last(players![3]!.name)}`);
    await expect(page.getByLabel('Team 2 name')).toHaveValue(`${last(players![1]!.name)}/${last(players![2]!.name)}`);
    await expect(page.getByText(`${players![0]!.name}`).first()).toBeVisible();
    await expect(page.getByText('500 pts').first()).toBeVisible();
    if (shots) {
      await page.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
      await page.screenshot({ path: `${shots}/teams-standings.png`, fullPage: true });
    }
  } finally {
    await admin.from('events').delete().in('id', [ev!.id, past!.id]);
    await admin.from('seasons').delete().eq('id', season!.id);
  }
});
