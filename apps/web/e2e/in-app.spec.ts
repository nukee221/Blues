import { expect, test, type Browser } from '@playwright/test';
import { PHONE, sessionCookies } from './support/auth';
import { adminClient } from './support/env';
import { freshPlayer, removePlayer } from './support/players';
import { signInCodeFor } from './support/mail';

// Inside the store apps the page is the live site with a marker in its user agent (store apps step 5).
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const admin = adminClient();
const IOS_APP = `${PHONE.userAgent} GolfFormatClubApp/1 (ios)`;

async function phone(browser: Browser, userAgent: string, email?: string) {
  const context = await browser.newContext({ ...PHONE, userAgent, baseURL });
  if (email) await context.addCookies((await sessionCookies(email)).map((c) => ({ ...c, url: baseURL })));
  return context.newPage();
}

test('in the iPhone app: web tabs until the phone\'s tab bar confirms, Apple style until the player picks one; the website is unchanged', async ({ browser }) => {
  const me = await freshPlayer('inapp1', 'Ivy App');
  // An app whose native tab bar never answers (old build, plugin missing): the web tabs must stay (reviewer, 2026-12-15).
  const bare = await phone(browser, IOS_APP, me.email);
  await bare.goto('/');
  await expect(bare.locator('html')).toHaveAttribute('data-in-app', 'ios');
  await expect(bare.getByRole('navigation', { name: 'Primary' })).toBeVisible();
  // The shell's bridge confirms its bar is showing: the web tabs step aside.
  const app = await phone(browser, IOS_APP, me.email);
  await app.addInitScript(() => {
    (window as unknown as { Capacitor: unknown }).Capacitor = {
      isNativePlatform: () => true,
      nativePromise: async (plugin: string, method: string) => (plugin === 'TabBar' && method === 'setTabs' ? { shown: true } : {}),
      addListener: () => ({ remove: () => {} }),
    };
  });
  await app.goto('/');
  await expect(app.locator('html')).toHaveAttribute('data-in-app', 'ios');
  await expect(app.locator('html')).toHaveAttribute('data-theme', 'apple');
  await expect(app.locator('html')).toHaveAttribute('data-native-tabs', 'ready');
  await expect(app.getByRole('navigation', { name: 'Primary' })).toHaveCount(0);
  await expect(app.getByRole('link', { name: 'Play' })).toHaveCount(0);
  if (shots) await app.screenshot({ path: `${shots}/in-app-home.png` });

  const web = await phone(browser, PHONE.userAgent, me.email);
  await web.goto('/');
  await expect(web.locator('html')).not.toHaveAttribute('data-in-app', /.+/);
  await expect(web.locator('html')).toHaveAttribute('data-theme', 'retro');
  await expect(web.getByRole('navigation', { name: 'Primary' })).toBeVisible();

  // Picking a style in the app keeps it, even Retro.
  await app.goto('/me');
  await app.getByRole('group', { name: 'App style' }).getByRole('button', { name: /Retro sports game/ }).click();
  await expect.poll(async () => (await admin.from('players').select('app_style_chosen').eq('id', me.id).single()).data?.app_style_chosen).toBe(true);
  await app.reload();
  await expect(app.locator('html')).toHaveAttribute('data-theme', 'retro');
  await removePlayer(me);
});

test('in the app the sign-in page leads with the emailed code', async ({ browser }) => {
  const me = await freshPlayer('inapp2', 'Cal Code');
  const q = await phone(browser, IOS_APP);
  await q.context().setExtraHTTPHeaders({ 'x-forwarded-for': '203.0.113.82' });
  await q.goto('/login');
  await expect(q.locator('html')).toHaveAttribute('data-theme', 'apple');
  await q.getByLabel('Email').fill(me.email);
  const since = Date.now() - 2000;
  await q.getByRole('button', { name: 'Email me a sign-in code' }).click();
  const box = q.getByLabel('Type the code from the email');
  await expect(box).toBeVisible();
  // The code box comes before the note about the link.
  const boxTop = (await box.boundingBox())!.y;
  const noteTop = (await q.getByText('Or tap the link in the email.').boundingBox())!.y;
  expect(boxTop).toBeLessThan(noteTop);
  if (shots) await q.screenshot({ path: `${shots}/in-app-sign-in-code.png` });
  await box.fill(await signInCodeFor(me.email, since));
  await q.getByRole('button', { name: 'Sign in with the code' }).click();
  await expect(q).not.toHaveURL(/\/login/);
  await removePlayer(me);
});

test('the Universal Links file opens without signing in; the Android one waits for its setting', async ({ request }) => {
  const r = await request.get('/.well-known/apple-app-site-association', { maxRedirects: 0 });
  expect(r.status()).toBe(200);
  expect(r.headers()['content-type']).toContain('application/json');
  expect(await r.json()).toEqual({ applinks: { details: [{ appIDs: ['TEAMID1234.com.golfformatclub.app'], components: [{ '/': '/*' }] }] } });
  expect((await request.get('/.well-known/assetlinks.json', { maxRedirects: 0 })).status()).toBe(404);
});

test('app too old: asks to update, but never blocks a round with unsent scores', async ({ browser, request }) => {
  // The check itself is public (a signed-out app asks too) and says every build works unless Builder sets it.
  const cfg = await request.get(`${baseURL}/api/app/config`);
  expect(cfg.status()).toBe(200);
  expect(await cfg.json()).toEqual({ minBuild: 1, latestBuild: 1 });

  const me = await freshPlayer('inapp4', 'Olive Oldapp');
  const OLD = `${PHONE.userAgent} GolfFormatClubApp/1 (ios) build/4`;
  const p = await phone(browser, OLD, me.email);
  await p.context().route('**/api/app/config', (r) => r.fulfill({ json: { minBuild: 5, latestBuild: 8 } }));
  await p.goto('/');
  await expect(p.getByTestId('update-required')).toContainText('Please update the app');
  if (shots) await p.screenshot({ path: `${shots}/app-update-required.png` });

  // Scores waiting on this phone: only a note, the round goes on.
  await p.evaluate(() => localStorage.setItem('hgt_queue_round_x', JSON.stringify([{ playerId: 'a', hole: 1, gross: 4, clientTs: new Date().toISOString() }])));
  await p.reload();
  await expect(p.getByTestId('update-after-round')).toContainText('after your round. Your scores are kept.');
  await expect(p.getByTestId('update-required')).toHaveCount(0);
  if (shots) await p.screenshot({ path: `${shots}/app-update-after-round.png` });

  // A newer build only: a gentle note.
  const mid = await phone(browser, `${PHONE.userAgent} GolfFormatClubApp/1 (ios) build/6`, me.email);
  await mid.context().route('**/api/app/config', (r) => r.fulfill({ json: { minBuild: 5, latestBuild: 8 } }));
  await mid.goto('/');
  await expect(mid.getByTestId('update-available')).toContainText('A new version of the app is in the App Store.');
  await removePlayer(me);
});
