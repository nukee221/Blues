import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('app style: each person picks retro, classic or dark; it sticks and is only theirs', async ({ browser }) => {
  const email = `zstyle${Date.now()}@example.test`;
  await admin.from('players').insert({ name: 'Jordan Style', email, on_tour: false });
  const p = await (await phoneAs(browser, baseURL, email)).newPage();
  await p.goto('/me');
  const html = p.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'retro');
  const group = p.getByRole('group', { name: 'App style' });
  await expect(group.getByRole('button', { name: /Retro sports game/ })).toHaveAttribute('aria-pressed', 'true');

  for (const [name, theme] of [['Retro sports game', 'retro'], ['Classic country club', 'classic'], ['Dark mode', 'dark']] as const) {
    await group.getByRole('button', { name: new RegExp(name) }).click();
    await expect(group.getByRole('button', { name: new RegExp(name) })).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await admin.from('players').select('app_style').eq('email', email).single()).data?.app_style).toBe(theme);
    await p.reload();
    await expect(html).toHaveAttribute('data-theme', theme);
    if (shots) {
      await p.addStyleTag({ content: flow });
      await p.screenshot({ path: `${shots}/style-${theme}-me.png`, fullPage: true });
      await p.goto('/rounds/new');
      await p.screenshot({ path: `${shots}/style-${theme}-start.png` });
      await p.goto('/me');
    }
  }

  // Someone else still sees their own style.
  const other = await (await phoneAs(browser, baseURL, 'player05@example.test')).newPage();
  await other.goto('/');
  await expect(other.locator('html')).toHaveAttribute('data-theme', 'retro');
  if (shots) await other.screenshot({ path: `${shots}/style-retro-home.png` });
});
