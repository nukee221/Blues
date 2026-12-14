import { expect, test } from '@playwright/test';
import { anonymousPhone, phoneAs } from './support/auth';
import { adminClient } from './support/env';
import { freshPlayer, removePlayer } from './support/players';
import { signInCodeFor } from './support/mail';

// What the Apple and Google app stores need (Stephen, 2026-12-13): a public privacy page, Delete my account, and
// signing in by typing the emailed code (a tapped link opens the web browser, not the app).
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const admin = adminClient();

test('privacy page opens without signing in, and is linked from sign-in and Me', async ({ browser }) => {
  const q = await (await anonymousPhone(browser, baseURL)).newPage();
  await q.goto('/login');
  await q.getByRole('link', { name: 'Privacy' }).click();
  await expect(q).toHaveURL(/\/privacy$/);
  await expect(q.getByRole('heading', { name: 'Privacy', level: 1 })).toBeVisible();
  await expect(q.getByTestId('privacy')).toContainText('Former player');
  // Phone notifications in the store apps (store apps step 8).
  await expect(q.getByTestId('privacy')).toContainText('the app keeps a notification code for each phone');
  await expect(q.getByTestId('privacy')).toContainText('Notification text (names, tee times) passes through Apple’s and Google’s notification services');
  await expect(q.getByTestId('privacy')).toContainText('turn them off on Me › Notifications or in your phone’s settings');
  // The commissioner's email isn't in the page until a person taps Show email (spam robots read pages, they don't tap).
  expect(await q.content()).not.toMatch(/mailto:|@example\.test/);
  await q.getByRole('button', { name: 'Show email' }).click();
  await expect(q.getByRole('link', { name: /@/ })).toBeVisible();
  if (shots) await q.screenshot({ path: `${shots}/privacy.png`, fullPage: true });
});

test('sign in by typing the code from the email', async ({ browser }) => {
  const me = await freshPlayer('code1', 'Cody Code');
  const q = await (await anonymousPhone(browser, baseURL)).newPage();
  await q.context().setExtraHTTPHeaders({ 'x-forwarded-for': '203.0.113.81' });
  await q.goto('/login');
  await q.getByLabel('Email').fill(me.email);
  const since = Date.now() - 2000;
  await q.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect(q.getByRole('status')).toBeVisible();
  const code = await signInCodeFor(me.email, since);
  const wrong = code === '000000' ? '111111' : '000000';
  await q.getByLabel('Or type the code from the email').fill(wrong);
  await q.getByRole('button', { name: 'Sign in with the code' }).click();
  await expect(q.getByText('That code didn’t work. Check it, or get a new one.')).toBeVisible();
  await q.getByLabel('Or type the code from the email').fill(code);
  if (shots) await q.screenshot({ path: `${shots}/sign-in-code.png` });
  await q.getByRole('button', { name: 'Sign in with the code' }).click();
  await expect(q).not.toHaveURL(/\/login/);
  await q.goto('/me');
  await expect(q.getByText('Cody Code').first()).toBeVisible();
  await removePlayer(me);
});

test('delete my account: personal things go, the player row stays as "Former player"', async ({ browser }) => {
  const me = await freshPlayer('del1', 'Dana Delete');
  const friend = await freshPlayer('del2', 'Fran Friend');
  const p = await (await phoneAs(browser, baseURL, me.email)).newPage();
  const { data: row } = await admin.from('players').select('user_id').eq('id', me.id).single();
  await admin.from('follows').insert([{ follower_id: me.id, followee_id: friend.id }, { follower_id: friend.id, followee_id: me.id }]);
  await admin.from('players').update({ venmo: 'dana-del', home_club: 'Somewhere' }).eq('id', me.id);

  await p.goto('/me');
  await p.getByRole('link', { name: 'Delete my account' }).click();
  await expect(p.getByRole('heading', { name: 'Delete my account' })).toBeVisible();
  const go = p.getByRole('button', { name: 'Delete my account for good' });
  await expect(go).toBeDisabled();
  await p.getByLabel('Type DELETE to confirm').fill('delete');
  if (shots) await p.screenshot({ path: `${shots}/delete-account.png`, fullPage: true });
  await go.click();
  await expect(p).toHaveURL(/\/login\?deleted=1/);
  await expect(p.getByRole('status')).toContainText('Your account is deleted.');

  const { data: after } = await admin.from('players').select('name, email, user_id, venmo, home_club, findable, on_tour').eq('id', me.id).single();
  expect(after).toEqual({ name: 'Former player', email: null, user_id: null, venmo: null, home_club: null, findable: false, on_tour: false });
  const { count } = await admin.from('follows').select('*', { head: true, count: 'exact' }).or(`follower_id.eq.${me.id},followee_id.eq.${me.id}`);
  expect(count).toBe(0);
  const { data: user } = await admin.auth.admin.getUserById(row!.user_id as string);
  expect(user.user).toBeNull();
  // Signed out: Me goes back to sign-in.
  await p.goto('/me');
  await expect(p).toHaveURL(/\/login/);
  await removePlayer(me);
  await removePlayer(friend);
});

test('a commissioner can’t delete their account', async ({ browser }) => {
  const { data: boss } = await admin.from('players').select('email').eq('is_commissioner', true).order('created_at').limit(1).single();
  const p = await (await phoneAs(browser, baseURL, boss!.email as string)).newPage();
  await p.goto('/me/delete');
  await expect(p.getByRole('status')).toContainText('Make someone else commissioner first');
  await expect(p.getByRole('button', { name: 'Delete my account for good' })).toHaveCount(0);
});

test('home-screen name and icon are open without signing in', async ({ request }) => {
  const r = await request.get(`${baseURL}/manifest.webmanifest`);
  expect(r.status()).toBe(200);
  const m = await r.json();
  expect(m).toMatchObject({ name: 'Golf Format Club', short_name: 'Golf Format', display: 'standalone', start_url: '/' });
  for (const i of m.icons as { src: string }[]) expect((await request.get(`${baseURL}${i.src}`)).status()).toBe(200);
  expect((await request.get(`${baseURL}/brand/apple-touch-icon.png`)).status()).toBe(200);
});

test('security headers on every page, and the privacy page says there is no tracking', async ({ request }) => {
  for (const path of ['/login', '/privacy']) {
    const h = (await request.get(`${baseURL}${path}`)).headers();
    expect(h['x-frame-options']).toBe('DENY');
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(h['strict-transport-security']).toContain('max-age=');
    expect(h['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(h['x-powered-by']).toBeUndefined();
  }
  expect(await (await request.get(`${baseURL}/privacy`)).text()).toContain('no analytics');
});
