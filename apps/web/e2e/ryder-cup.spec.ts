import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('Ryder Cup setup: format, Red and Blue captains, first pick and season points saved on the event', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: players } = await admin.from('players').select('id, name').order('email').limit(4);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Ryder Cup', event_type: 'regular', format: 'stroke', status: 'draft', handicap_mode: 'net', registration_deadline: '2027-08-01T17:00:00Z' }).select('id').single();
  await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-08-14', kind: 'stroke' });

  const boss = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await boss.goto(`/admin/events/${ev!.id}`);
  await boss.getByLabel('Format').selectOption('ryder_cup');
  await expect(boss.getByLabel('Individual or teams')).toHaveCount(0);
  await expect(boss.getByLabel('Handicap mode')).toHaveValue('gross');
  await boss.getByLabel('Red captain').selectOption(players![1]!.id);
  await boss.getByLabel('Blue captain').selectOption(players![2]!.id);
  await boss.getByLabel('First pick in the draft').selectOption('blue');
  await boss.getByLabel('Season points per match point').fill('25');
  await boss.getByLabel('Bonus for each winner').fill('50');
  if (process.env.SHOT_DIR) {
    await boss.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
    await boss.getByRole('region', { name: 'Ryder Cup: Red v Blue' }).screenshot({ path: `${process.env.SHOT_DIR}/ryder-setup.png` });
  }
  await boss.getByRole('button', { name: 'Save event' }).click();
  await expect.poll(async () => (await admin.from('events').select('format, event_type, handicap_mode, rc_red_captain, rc_blue_captain, rc_first_pick, rc_points_per_point, rc_winner_bonus').eq('id', ev!.id).single()).data).toEqual({
    format: 'ryder_cup', event_type: 'ryder_cup', handicap_mode: 'gross',
    rc_red_captain: players![1]!.id, rc_blue_captain: players![2]!.id, rc_first_pick: 'blue', rc_points_per_point: 25, rc_winner_bonus: 50,
  });
  await boss.reload();
  await expect(boss.getByLabel('Format')).toHaveValue('ryder_cup');
  await expect(boss.getByLabel('Red captain')).toHaveValue(players![1]!.id);
});
