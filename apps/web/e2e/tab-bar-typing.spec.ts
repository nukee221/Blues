import { expect, test } from '@playwright/test';
import { phoneAs } from './support/auth';

const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('tab bar steps aside while the keyboard is open (iPhone left it mid-screen) and comes back after', async ({ browser }) => {
  const p = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await p.goto('/events');
  const bar = p.getByRole('navigation', { name: 'Primary' });
  await expect(bar).toBeVisible();
  await p.evaluate(() => {
    const i = document.createElement('input');
    i.type = 'number';
    i.setAttribute('aria-label', 'Feet');
    document.querySelector('main')!.prepend(i);
    const c = document.createElement('input');
    c.type = 'checkbox';
    c.setAttribute('aria-label', 'Tick');
    document.querySelector('main')!.prepend(c);
  });
  await p.getByLabel('Tick').focus();
  await expect(bar).toBeVisible(); // a tick box opens no keyboard
  await p.getByLabel('Feet').focus();
  await expect(bar).toBeHidden();
  await p.getByLabel('Feet').blur();
  await expect(bar).toBeVisible();
});
