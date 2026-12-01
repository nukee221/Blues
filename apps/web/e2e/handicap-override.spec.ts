import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('handicap override: the commissioner sets a player’s index for one event, with a reason, and clears it', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: players } = await admin.from('players').select('id, name').order('email').limit(4);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Huntsville Open', event_type: 'regular', format: 'stroke', status: 'registration_closed', handicap_mode: 'net' }).select('id').single();
  await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-06-12', kind: 'stroke' });
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  const target = players![2]!;

  const boss = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await boss.goto(`/admin/events/${ev!.id}`);
  const box = boss.getByRole('region', { name: 'Handicap overrides' });
  await box.getByLabel('Player').selectOption(target.id);
  await box.getByLabel('Index for this event').fill('14.2');
  await box.getByLabel('Reason').fill('Revision not posted yet');
  await box.getByRole('button', { name: 'Save override' }).click();
  await expect(box.getByRole('status')).toHaveText('Saved');
  await expect(box.getByText(`${target.name} plays off 14.2`)).toBeVisible();
  const { data: row } = await admin.from('handicap_overrides').select('handicap_index, reason').eq('event_id', ev!.id).eq('player_id', target.id).single();
  expect([Number(row!.handicap_index), row!.reason]).toEqual([14.2, 'Revision not posted yet']);
  if (process.env.SHOT_DIR) {
    await boss.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
    await box.scrollIntoViewIfNeeded();
    await box.screenshot({ path: `${process.env.SHOT_DIR}/handicap-override.png` });
  }
  await box.getByRole('button', { name: 'Clear' }).click();
  await expect(box.getByText(`${target.name} plays off 14.2`)).toHaveCount(0);
});
