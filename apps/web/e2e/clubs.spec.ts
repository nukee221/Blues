import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('clubs: start one, commissioner approves, invite a player, a player asks to join, admin sees handicap and rounds, tour invite', async ({ browser }) => {
  const stamp = Date.now();
  const signup = async (name: string, findable = true) => {
    const email = `zclub${name.split(' ')[0]!.toLowerCase()}${stamp}@example.test`;
    await admin.from('players').insert({ name, email, on_tour: false, findable });
    return email;
  };
  const casey = await signup('Casey Fairway');
  const robin = await signup('Robin Bunker');
  await signup('Hidden Hacker', false);

  // A tour player asks to start a club; it waits for a commissioner.
  const owner = await (await phoneAs(browser, baseURL, 'player05@example.test')).newPage();
  await owner.goto('/clubs');
  await owner.getByLabel('Club name', { exact: true }).fill('Monday Skins Club');
  await owner.getByRole('button', { name: 'Ask to start this club' }).click();
  await expect(owner.getByRole('status')).toContainText('A commissioner will approve it');
  await expect(owner.getByText('Waiting for a commissioner to approve')).toBeVisible();

  const commish = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await commish.goto('/clubs');
  await commish.getByRole('button', { name: 'Approve Monday Skins Club' }).click();
  await expect(commish.getByRole('button', { name: 'Approve Monday Skins Club' })).toHaveCount(0);

  // The owner (its admin) invites Casey by name; someone who turned off "Clubs can find me" is not found.
  await owner.goto('/clubs');
  await owner.getByRole('link', { name: /Monday Skins Club/ }).click();
  await expect(owner.getByText('You’re an admin')).toBeVisible();
  await owner.getByLabel('Player’s name').fill('Hidden');
  await owner.getByRole('button', { name: 'Find' }).click();
  await expect(owner.getByText('No one found by that name.')).toBeVisible();
  await owner.getByLabel('Player’s name').fill('Casey F');
  await owner.getByRole('button', { name: 'Find' }).click();
  await owner.getByRole('button', { name: 'Invite Casey Fairway' }).click();
  await expect(owner.getByRole('list', { name: 'Invited' })).toContainText('Casey Fairway');

  // Casey sees the invite on Me and Clubs, and joins.
  const c = await (await phoneAs(browser, baseURL, casey)).newPage();
  await c.goto('/me');
  await expect(c.getByRole('link', { name: 'My clubs (1)' })).toBeVisible();
  await c.getByRole('link', { name: 'My clubs (1)' }).click();
  await expect(c.getByRole('heading', { name: 'Invites' })).toBeVisible();
  if (shots) {
    await c.addStyleTag({ content: flow });
    await c.screenshot({ path: `${shots}/clubs-invite.png`, fullPage: true });
  }
  await c.getByRole('button', { name: 'Join Monday Skins Club' }).click();
  await expect(c.getByRole('heading', { name: 'Invites' })).toHaveCount(0);
  await expect(c.getByRole('link', { name: /Monday Skins Club\s*Member/ })).toBeVisible();

  // Robin finds the club and asks to join; the admin lets Robin in.
  const r = await (await phoneAs(browser, baseURL, robin)).newPage();
  await r.goto('/clubs?q=monday');
  await r.getByRole('button', { name: 'Ask to join Monday Skins Club' }).click();
  await expect(r.getByText('You asked to join')).toBeVisible();
  await owner.reload();
  await expect(owner.getByRole('heading', { name: 'Asked to join' })).toBeVisible();
  if (shots) {
    await owner.addStyleTag({ content: flow });
    await owner.screenshot({ path: `${shots}/clubs-admin.png`, fullPage: true });
  }
  await owner.getByRole('button', { name: 'Let Robin Bunker in' }).click();
  await expect(owner.getByRole('heading', { name: 'Roster' })).toBeVisible();
  await expect(owner.locator('section', { hasText: 'Roster' })).toContainText('Robin Bunker');

  // The admin sees a member's League handicap and the rounds behind it.
  await owner.getByRole('link', { name: /Casey Fairway/ }).click();
  await expect(owner.getByTestId('league-handicap-card')).toContainText('Casey needs 3 scores');
  if (shots) await owner.screenshot({ path: `${shots}/clubs-member.png` });
  // A member who isn't an admin can't open it.
  const res = await c.goto(owner.url());
  expect(res?.status()).toBe(404);

  // The tour is a club too: a commissioner invites Casey; joining puts Casey on the tour roster.
  const { data: tour } = await admin.from('clubs').select('id').eq('is_tour', true).single();
  await commish.goto(`/clubs/${tour!.id}`);
  await commish.getByLabel('Player’s name').fill('Casey F');
  await commish.getByRole('button', { name: 'Find' }).click();
  await commish.getByRole('button', { name: 'Invite Casey Fairway' }).click();
  await expect(commish.getByRole('list', { name: 'Invited' })).toContainText('Casey Fairway');
  await c.goto('/clubs');
  await c.getByRole('button', { name: 'Join Huntsville Golf Tour' }).click();
  await expect.poll(async () => (await admin.from('players').select('on_tour').eq('email', casey).single()).data?.on_tour).toBe(true);
  await c.goto('/');
  await expect(c.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Events' })).toBeVisible();
});
