import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { anonymousPhone, phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('spectators: off until a commissioner turns it on; then leaderboard, stars on the phone, tee sheet, standings', async ({ browser }) => {
  await admin.from('site_settings').update({ public_watch: false }).eq('id', 1);
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').limit(1).single();
  const pars = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const { data: players } = await admin.from('players').select('id, name').order('email').range(3, 6);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Spectator Open', event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'gross' }).select('id').single();
  const { data: rd } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-07-10', kind: 'stroke' }).select('id').single();
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  const { data: g } = await admin.from('groups').insert({ round_id: rd!.id, code: 'WCH234', tee_time: '09:00' }).select('id').single();
  await admin.from('group_players').insert(players!.map((p) => ({ group_id: g!.id, player_id: p.id, playing_handicap: 0 })));
  await admin.from('scores').insert(players!.flatMap((p, k) => pars.slice(0, 6).map((x, h) => ({ group_id: g!.id, player_id: p.id, hole: x.number, gross: x.par + (h < k ? 1 : 0) }))));
  const { data: draft } = await admin.from('events').insert({ season_id: season!.id, name: 'Secret Draft', event_type: 'regular', format: 'stroke', status: 'draft', handicap_mode: 'gross' }).select('id').single();

  // Off: nothing to see.
  const fan = await (await anonymousPhone(browser, baseURL)).newPage();
  await fan.goto('/watch');
  await expect(fan.getByRole('heading', { name: 'Not open yet' })).toBeVisible();

  // The commissioner turns it on from Admin.
  const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await c.goto('/admin');
  const box = c.getByRole('region', { name: 'Spectators' });
  await box.getByRole('button', { name: 'Turn on spectator pages' }).click();
  await expect(box.getByTestId('watch-url')).toContainText('/watch');
  if (shots) {
    await c.addStyleTag({ content: flow });
    await box.scrollIntoViewIfNeeded();
    await c.screenshot({ path: `${shots}/watch-admin.png` });
  }

  // A spectator (not signed in): the season list, then the event's live board.
  await fan.goto('/watch');
  await expect(fan.getByText('Secret Draft')).toHaveCount(0);
  await fan.getByRole('link', { name: /Spectator Open/ }).click();
  await expect(fan.getByText('Round 1 leaderboard')).toBeVisible();
  await expect(fan.locator('tbody tr')).toHaveCount(4);
  const star = fan.getByRole('button', { name: `Follow ${players![2]!.name}` });
  await star.click();
  await expect(fan.getByRole('region', { name: 'Following' })).toContainText(players![2]!.name);
  await fan.reload();
  await expect(fan.getByRole('button', { name: `Unfollow ${players![2]!.name}` })).toBeVisible();
  if (shots) await fan.screenshot({ path: `${shots}/watch-board.png` });

  await fan.getByRole('link', { name: 'Tee sheet' }).click();
  await expect(fan.getByText(players![0]!.name)).toBeVisible();
  await fan.goto('/watch/standings');
  await expect(fan.getByRole('heading', { name: /Standings/ })).toBeVisible();
  // A draft event stays hidden even by its address.
  const res = await fan.goto(`/watch/${draft!.id}`);
  expect(res!.status()).toBe(404);

  await admin.from('site_settings').update({ public_watch: false }).eq('id', 1);
});
