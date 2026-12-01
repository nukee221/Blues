import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('pods: draw the pods, enter results; players see standings and matches', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: players } = await admin.from('players').select('id, name').order('email').limit(12);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'World Cup', event_type: 'match_play', format: 'match_play', status: 'registration_closed', handicap_mode: 'net', bracket_type: 'pods', pod_advance: 7 }).select('id').single();
  await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-07-01', kind: 'stroke' });
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id })));

  const boss = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await boss.goto(`/admin/events/${ev!.id}`);
  await boss.getByRole('link', { name: 'Pods and round-robin results' }).click();
  await boss.getByLabel('Number of pods').fill('3');
  await boss.getByRole('button', { name: 'Draw pods' }).click();
  await expect(boss.getByRole('status')).toHaveText('Pods drawn');
  await expect(boss.getByRole('region', { name: /^Pod [ABC]$/ })).toHaveCount(3);

  // Pod A: enter two results through the page.
  const podA = boss.getByRole('region', { name: 'Pod A' });
  const results = podA.getByLabel(/ result$/);
  await results.nth(0).selectOption({ index: 1 });
  await podA.getByLabel(/ score$/).nth(0).fill('3&2');
  await podA.getByRole('button', { name: 'Save' }).nth(0).click();
  await expect(boss.getByRole('status')).toHaveText('Result saved');
  await podA.getByLabel(/ result$/).nth(1).selectOption('halved');
  await podA.getByRole('button', { name: 'Save' }).nth(1).click();
  await expect(boss.getByRole('status')).toHaveText('Result saved');
  if (process.env.SHOT_DIR) {
    await boss.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
    await boss.screenshot({ path: `${process.env.SHOT_DIR}/pods-admin.png`, fullPage: true });
  }

  const page = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await page.goto(`/events/${ev!.id}`);
  await page.getByRole('link', { name: 'Pods' }).click();
  await expect(page.getByRole('heading', { name: 'Pod A' })).toBeVisible();
  await expect(page.getByText('3&2')).toBeVisible();
  await expect(page.getByText(/top 7 go to the knockout/)).toBeVisible();
  if (process.env.SHOT_DIR) {
    await page.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
    await page.screenshot({ path: `${process.env.SHOT_DIR}/pods-player.png`, fullPage: true });
  }
});
