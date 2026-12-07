import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { anonymousPhone, phoneAs } from './support/auth';
import { chooseCourse } from './support/course';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('open sign-up: anyone makes an account; not on the tour roster until a club adds them', async ({ browser }) => {
  const email = `znewgolfer${Date.now()}@example.test`;
  const p = await (await anonymousPhone(browser, baseURL)).newPage();
  await p.goto('/login');
  await p.getByRole('button', { name: 'New here? Create an account' }).click();
  await p.getByLabel('Your name').fill('Casey Newman');
  await p.getByLabel('Email').fill(email);
  if (shots) await p.screenshot({ path: `${shots}/signup-form.png` });
  await p.getByRole('button', { name: 'Create my account' }).click();
  await expect(p.getByRole('status')).toHaveText('Check your email: your sign-in link is on its way.');
  const { data: row } = await admin.from('players').select('name, on_tour, handicap_index').eq('email', email).single();
  expect(row).toEqual({ name: 'Casey Newman', on_tour: false, handicap_index: null });

  // Signed in: their own rounds, stats and profile; tour pages send them to their rounds.
  const me = await (await phoneAs(browser, baseURL, email)).newPage();
  await me.goto('/');
  await expect(me).toHaveURL(/\/feed$/);
  const nav = me.getByRole('navigation', { name: 'Primary' });
  await expect(nav.getByRole('link')).toHaveText(['Feed', 'Rounds', 'Stats', 'Clubs', 'Me']);
  if (shots) await me.screenshot({ path: `${shots}/signup-rounds.png` });
  for (const path of ['/events', '/standings', '/chat']) {
    await me.goto(path);
    await expect(me).toHaveURL(/\/feed$/);
  }
  await me.goto('/me');
  await expect(me.getByTestId('no-club')).toContainText('You’re not on the tour roster');
  await expect(me.getByRole('heading', { name: 'Following' })).toBeVisible();
  if (shots) {
    await me.addStyleTag({ content: flow });
    await me.screenshot({ path: `${shots}/signup-me.png`, fullPage: true });
  }

  // Start a round: friends go in by name (no tour list).
  await me.goto('/rounds/new');
  await expect(me.getByLabel('Tour player')).toHaveCount(0);
  await chooseCourse(me, 'Cherokee Ridge Country Club');
  await me.getByLabel('Guest’s name').fill('Pat');
  await me.getByRole('button', { name: 'Add' }).click();
  await expect(me.getByText('Pat (guest)')).toBeVisible();
  if (shots) await me.screenshot({ path: `${shots}/signup-start.png` });
  await me.getByRole('button', { name: 'Tee off' }).click();
  await expect(me.getByRole('heading', { name: 'Hole 1' })).toBeVisible();

  // Not on the commissioner's roster; counted underneath.
  const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await c.goto('/admin/players');
  await expect(c.getByText('Casey Newman')).toHaveCount(0);
  await expect(c.getByTestId('self-signups')).toContainText('signed up on their own');
});
