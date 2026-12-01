import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test("partner picks: commissioner turns them on, players pick, Players' picks keeps pairs together", async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: players } = await admin.from('players').select('id, name, email').order('email').limit(6);
  const { data: ev } = await admin
    .from('events')
    .insert({ season_id: season!.id, name: 'Hackers Cup', event_type: 'regular', format: 'stroke', status: 'published', handicap_mode: 'net', registration_deadline: '2099-01-01T00:00:00Z' })
    .select('id')
    .single();
  await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-05-15', kind: 'stroke' });
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id })));

  const boss = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await boss.goto(`/admin/events/${ev!.id}/teams`);
  await boss.getByLabel(/Let players choose a partner/).check();
  await expect(boss.getByText('No picks yet.')).toBeVisible();

  // player 3 picks player 6 (the two would not be paired by a balanced draw of this field)
  const p3 = players!.find((p) => p.email === 'player03@example.test')!;
  const p6 = players!.find((p) => p.email === 'player06@example.test')!;
  const me = await (await phoneAs(browser, baseURL, p3.email)).newPage();
  await me.goto(`/events/${ev!.id}`);
  await me.getByLabel('Your partner').selectOption({ label: p6.name });
  await expect(me.getByRole('status')).toHaveText('Partner saved');

  await boss.reload();
  await expect(boss.getByText(`${p3.name} picked ${p6.name}`)).toBeVisible();
  await expect(boss.getByLabel('How')).toHaveValue('picks');
  await boss.getByRole('button', { name: 'Draw teams (6 players)' }).click();
  const teamWith = boss.locator('section').filter({ has: boss.getByRole('button', { name: new RegExp(p3.name) }) });
  await expect(teamWith.getByRole('button', { name: new RegExp(p6.name) })).toBeVisible();
});
