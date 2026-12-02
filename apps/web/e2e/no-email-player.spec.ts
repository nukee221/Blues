import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test.afterEach(async () => {
  // Other specs expect the seeded roster: remove the players this one adds.
  await admin.from('players').delete().like('name', 'Old Timer %');
});

test('players without an email: added by name only, then their email added later on the same player', async ({ browser }) => {
  const name = `Old Timer ${Date.now() % 100000}`;
  const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await c.goto('/admin/players');
  await c.getByRole('button', { name: 'Add player' }).click();
  await c.getByLabel('Name').fill(name);
  await c.getByRole('button', { name: 'Save player' }).click();
  const row = c.getByRole('button', { name: new RegExp(`^${name} No email`) });
  await expect(row).toContainText('No email (can’t sign in)');
  const { data: p } = await admin.from('players').select('id, email, handicap_index').eq('name', name).single();
  expect([p!.email, p!.handicap_index]).toEqual([null, null]);
  if (shots) {
    await c.addStyleTag({ content: flow });
    await row.scrollIntoViewIfNeeded();
    await c.screenshot({ path: `${shots}/no-email-list.png` });
  }

  // A second no-email player is fine too (many players may have none).
  await c.getByRole('button', { name: 'Add player' }).click();
  await c.getByLabel('Name').fill(`${name} Jr`);
  await c.getByRole('button', { name: 'Save player' }).click();
  await expect(c.getByRole('button', { name: new RegExp(`${name} Jr`) })).toContainText('No email');

  // He joins the app: his email goes on the same player, so his history stays his.
  await row.click();
  await c.getByLabel(/^Email/).fill(`oldtimer-${Date.now()}@example.test`);
  if (shots) {
    await c.addStyleTag({ content: flow });
    await c.getByRole('heading', { name: 'Edit player' }).scrollIntoViewIfNeeded();
    await c.screenshot({ path: `${shots}/no-email-edit.png` });
  }
  await c.getByRole('button', { name: 'Save player' }).click();
  await expect(c.getByRole('button', { name: new RegExp(`^${name} oldtimer-`) })).toBeVisible();
  const { data: after } = await admin.from('players').select('id, email').eq('id', p!.id).single();
  expect(after!.email).toMatch(/^oldtimer-/);

  // An email already used by another player is refused.
  await c.getByRole('button', { name: new RegExp(`${name} Jr`) }).click();
  await c.getByLabel(/^Email/).fill('player02@example.test');
  await c.getByRole('button', { name: 'Save player' }).click();
  await expect(c.getByText('That email already belongs to another player')).toBeVisible();
});
