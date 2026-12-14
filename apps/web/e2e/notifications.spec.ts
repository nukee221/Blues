import { expect, test, type Browser } from '@playwright/test';
import { PHONE, sessionCookies } from './support/auth';
import { adminClient } from './support/env';
import { freshPlayer, removePlayer } from './support/players';

// Me › Notifications, only inside the store apps (store apps step 6). Each switch says On or Off in words.
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const admin = adminClient();
const IOS_APP = `${PHONE.userAgent} GolfFormatClubApp/1 (ios)`;

async function phone(browser: Browser, userAgent: string, email: string) {
  const context = await browser.newContext({ ...PHONE, userAgent, baseURL });
  await context.addCookies((await sessionCookies(email)).map((c) => ({ ...c, url: baseURL })));
  return context.newPage();
}

test('in the app, Me shows Notifications: each kind On, Chat turned Off stays Off', async ({ browser }) => {
  const me = await freshPlayer('notify1', 'Nora Notify');
  const p = await phone(browser, IOS_APP, me.email);
  await p.goto('/me');
  const box = p.getByRole('region', { name: 'Notifications' });
  for (const name of ['Tee times and reminders', 'Results', 'Chat', 'Followed players']) {
    const sw = box.getByRole('switch', { name, exact: true });
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    await expect(sw).toContainText('On');
  }
  await expect(box.getByRole('switch', { name: 'Also email me' })).toHaveCount(1);
  await expect(box.getByRole('switch', { name: 'Also email me' })).toContainText('On');

  await box.getByRole('switch', { name: 'Chat', exact: true }).click();
  await expect(box.getByRole('switch', { name: 'Chat', exact: true })).toContainText('Off');
  await expect.poll(async () => (await admin.from('players').select('notify_chat').eq('id', me.id).single()).data?.notify_chat).toBe(false);
  if (shots) await box.screenshot({ path: `${shots}/me-notifications.png` });
  await p.reload();
  await expect(box.getByRole('switch', { name: 'Chat', exact: true })).toHaveAttribute('aria-checked', 'false');
  await expect(box.getByRole('switch', { name: 'Chat', exact: true })).toContainText('Off');
  await expect(box.getByRole('switch', { name: 'Results', exact: true })).toContainText('On');
  await removePlayer(me);
});

test('on the website, Me has no Notifications section', async ({ browser }) => {
  const me = await freshPlayer('notify2', 'Wes Web');
  const p = await phone(browser, PHONE.userAgent, me.email);
  await p.goto('/me');
  await expect(p.getByRole('heading', { name: 'App style' })).toBeVisible();
  await expect(p.getByRole('region', { name: 'Notifications' })).toHaveCount(0);
  await removePlayer(me);
});

/** A stand-in for the app shell's native bridge: the phone says yes and hands out `token`. */
const fakeBridge = (token: string) => `window.Capacitor = {
  isNativePlatform: () => true,
  nativePromise: async (plugin, method) => {
    if (plugin === 'FirebaseMessaging' && method === 'requestPermissions') return { receive: 'granted' };
    if (plugin === 'FirebaseMessaging' && method === 'getToken') return { token: '${token}' };
    return {};
  },
  addListener: () => ({ remove: () => {} }),
};`;

test('in the app: Turn on saves this phone; signing out forgets only this phone', async ({ browser }) => {
  const me = await freshPlayer('notify3', 'Pia Phone');
  const ipad = `e2e-ipad-${Date.now()}`;
  await admin.from('push_devices').insert({ player_id: me.id, token: ipad, platform: 'ios' });
  const iphone = `e2e-iphone-${Date.now()}`;
  const p = await phone(browser, IOS_APP, me.email);
  await p.addInitScript(fakeBridge(iphone));
  await p.goto('/');
  const ask = p.getByTestId('push-ask');
  await expect(ask).toContainText('Get notified about tee times, results and chat');
  if (shots) await p.screenshot({ path: `${shots}/in-app-get-notified.png` });
  await ask.getByRole('button', { name: 'Turn on' }).click();
  await expect(ask).toHaveCount(0);
  const mine = async () => ((await admin.from('push_devices').select('token').eq('player_id', me.id)).data ?? []).map((r) => r.token).sort();
  await expect.poll(mine).toEqual([ipad, iphone].sort());
  // Asked once: not shown again.
  await p.reload();
  await expect(p.locator('main')).toBeVisible();
  await expect(p.getByTestId('push-ask')).toHaveCount(0);

  await p.goto('/me');
  await p.getByRole('button', { name: 'Log out' }).click();
  await expect(p).toHaveURL(/\/login/);
  await expect.poll(mine).toEqual([ipad]);
  await removePlayer(me);
});
