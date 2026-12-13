import { expect, test } from '@playwright/test';
import { phoneAs } from './support/auth';

const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;

test('Spanish: Español on Me switches the tabs and Me; English switches back (Stephen, 2026-12-13)', async ({ browser }) => {
  const p = await (await phoneAs(browser, baseURL, 'player07@example.test')).newPage();
  await p.goto('/me');
  const pick = p.getByRole('group', { name: 'Language / Idioma' });
  await expect(pick.getByRole('button', { name: '✓ English' })).toHaveAttribute('aria-pressed', 'true');
  await pick.getByRole('button', { name: 'Español' }).click();
  await expect(p.getByRole('heading', { name: 'Yo', exact: true })).toBeVisible();
  await expect(p.locator('html')).toHaveAttribute('lang', 'es');
  await expect(p.getByRole('navigation', { name: 'Primary' })).toContainText('Posiciones');
  await expect(p.getByRole('link', { name: 'Jugar' })).toBeVisible();
  await expect(p.getByRole('heading', { name: 'Buscar amigos' })).toBeVisible();
  if (shots) await p.screenshot({ path: `${shots}/spanish-me.png` });
  await p.getByRole('button', { name: 'Menu' }).click();
  await expect(p.getByRole('navigation', { name: 'Menu links' })).toContainText('Mis rondas');
  if (shots) await p.screenshot({ path: `${shots}/spanish-menu.png` });
  await p.getByRole('button', { name: 'Cerrar menú' }).click();
  await pick.getByRole('button', { name: 'English' }).click();
  await expect(p.getByRole('heading', { name: 'Me', exact: true })).toBeVisible();
  await expect(p.locator('html')).toHaveAttribute('lang', 'en');
});

test('Spanish: a phone set to Spanish opens sign-in in Spanish', async ({ browser }) => {
  const ctx = await browser.newContext({ baseURL, locale: 'es-PA', viewport: { width: 390, height: 844 } });
  const p = await ctx.newPage();
  await p.goto('/login');
  await expect(p.getByRole('button', { name: 'Envíame un enlace para entrar' })).toBeVisible();
  await expect(p.getByText('Correo', { exact: true })).toBeVisible();
  if (shots) await p.screenshot({ path: `${shots}/spanish-login.png` });
  await ctx.close();
});
