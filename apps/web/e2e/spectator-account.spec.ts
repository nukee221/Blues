import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { anonymousPhone, phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('spectator account: sign up, sign in by link, stars saved to the account, no player pages, commissioner can remove', async ({ browser }) => {
  await admin.from('site_settings').update({ public_watch: true }).eq('id', 1);
  const email = `fan-${Date.now()}@example.test`;
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').limit(1).single();
  const pars = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const { data: players } = await admin.from('players').select('id, name').order('email').range(6, 8);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Fan Day Open', event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'gross' }).select('id').single();
  const { data: rd } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-07-24', kind: 'stroke' }).select('id').single();
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  const { data: g } = await admin.from('groups').insert({ round_id: rd!.id, code: 'FAN234', tee_time: '09:00' }).select('id').single();
  await admin.from('group_players').insert(players!.map((p) => ({ group_id: g!.id, player_id: p.id, playing_handicap: 0 })));
  await admin.from('scores').insert(players!.flatMap((p) => pars.slice(0, 3).map((x) => ({ group_id: g!.id, player_id: p.id, hole: x.number, gross: x.par }))));

  // Sign up on the Watch pages.
  const ctx = await anonymousPhone(browser, baseURL);
  const fan = await ctx.newPage();
  await fan.goto('/watch');
  await fan.getByRole('link', { name: 'Spectator account' }).click();
  await fan.getByLabel('Your name').fill('Pat Fan');
  await fan.getByLabel('Email').fill(email);
  await fan.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect(fan.getByRole('status')).toContainText('Check your email');
  if (shots) await fan.screenshot({ path: `${shots}/spectator-join.png` });
  const { data: sp } = await admin.from('spectators').select('id, name').eq('email', email).single();
  expect(sp!.name).toBe('Pat Fan');

  // Open the emailed link (the app's confirm page): lands on the Watch pages, signed in.
  const link = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  await fan.goto(`/auth/confirm?token_hash=${link.data.properties!.hashed_token}&type=magiclink`);
  await fan.getByRole('button').first().click();
  await expect(fan).toHaveURL(/\/watch$/);
  await expect(fan.getByText('Spectator: Pat Fan')).toBeVisible();

  // Star a player: saved to the account.
  await fan.getByRole('link', { name: /Fan Day Open/ }).click();
  await fan.getByRole('button', { name: `Follow ${players![1]!.name}` }).click();
  await expect.poll(async () => (await admin.from('spectator_follows').select('player_id').eq('spectator_id', sp!.id)).data?.length).toBe(1);
  if (shots) await fan.screenshot({ path: `${shots}/spectator-board.png` });
  // A new phone, same account: the star is there.
  const phone2 = await anonymousPhone(browser, baseURL);
  await phone2.addCookies(await ctx.cookies());
  const p2 = await phone2.newPage();
  await p2.goto(`/watch/${ev!.id}`);
  await expect(p2.getByRole('button', { name: `Unfollow ${players![1]!.name}` })).toBeVisible();

  // Player pages send a spectator back to Watch.
  await fan.goto('/standings');
  await expect(fan).toHaveURL(/\/watch$/);

  // The commissioner sees the account and can remove it.
  const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await c.goto('/admin');
  const list = c.getByRole('region', { name: /Spectator accounts/ });
  await expect(list).toContainText('Pat Fan');
  await expect(list).toContainText('following 1');
  if (shots) {
    await c.addStyleTag({ content: flow });
    await list.scrollIntoViewIfNeeded();
    await c.screenshot({ path: `${shots}/spectator-admin.png` });
  }
  c.once('dialog', (d) => d.accept());
  await list.getByRole('button', { name: 'Remove' }).first().click();
  await expect(list).not.toContainText('Pat Fan');
  expect((await admin.from('spectators').select('id').eq('email', email)).data).toEqual([]);
  await admin.from('site_settings').update({ public_watch: false }).eq('id', 1);
});
