import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('field limit: a full event puts the next sign-up on the waitlist; a withdrawal moves them up', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: p02 } = await admin.from('players').select('id').eq('email', 'player02@example.test').single();
  const { data: p04 } = await admin.from('players').select('id').eq('email', 'player04@example.test').single();
  const { data: me } = await admin.from('players').select('id').eq('email', 'player03@example.test').single();
  const { data: ev } = await admin.from('events').insert({
    season_id: season!.id, name: 'Masters', event_type: 'major', format: 'stroke', status: 'published', handicap_mode: 'net',
    field_limit: 2, registration_deadline: new Date(Date.now() + 7 * 86400_000).toISOString(),
  }).select('id').single();
  await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-04-10', kind: 'stroke' });
  await admin.from('registrations').insert([p02, p04].map((p) => ({ event_id: ev!.id, player_id: p!.id })));

  const page = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await page.goto(`/events/${ev!.id}`);
  await expect(page.getByText('The field is full: sign up to join the waitlist.')).toBeVisible();
  await page.getByRole('button', { name: 'Join the waitlist' }).click();
  await expect(page.getByText('You’re #1 on the waitlist')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Leave the waitlist' })).toBeVisible();
  if (process.env.SHOT_DIR) {
    await page.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
    await page.screenshot({ path: `${process.env.SHOT_DIR}/waitlist-player.png`, fullPage: true });
  }

  // player02 withdraws through the app -> player03 moves up and is emailed (marked told).
  const other = await (await phoneAs(browser, baseURL, 'player02@example.test')).newPage();
  await other.goto(`/events/${ev!.id}`);
  await other.getByRole('button', { name: 'Withdraw' }).click();
  await expect(other.getByRole('button', { name: 'Join the waitlist' }).or(other.getByRole('button', { name: 'Register' }))).toBeVisible();
  await expect.poll(async () => (await admin.from('registrations').select('status, promotion_emailed').eq('event_id', ev!.id).eq('player_id', me!.id).single()).data)
    .toEqual({ status: 'registered', promotion_emailed: true });
  await page.reload();
  await expect(page.getByRole('button', { name: 'Withdraw' })).toBeVisible();

  const boss = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await boss.goto(`/admin/events/${ev!.id}`);
  await expect(boss.getByRole('heading', { name: 'Registered (2 of 2)' })).toBeVisible();
});
