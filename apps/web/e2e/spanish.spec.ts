import { expect, test } from '@playwright/test';
import { phoneAs } from './support/auth';
import { adminClient } from './support/env';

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

test('Spanish: start a round, the scorecard and Standings in Spanish (steps 2 and 3)', async ({ browser }) => {
  const admin = adminClient();
  const { data: lake } = await admin.from('courses').select('id').ilike('name', '%goose pond%lake%').single();
  const { data: tee } = await admin.from('tees').insert({ course_id: lake!.id, name: 'Verde', rating: 70.1, slope: 125, par: 72 }).select('id').single();
  await admin.from('holes').insert(Array.from({ length: 18 }, (_, i) => ({ tee_id: tee!.id, number: i + 1, par: 4, stroke_index: i + 1 })));
  const ctx = await phoneAs(browser, baseURL, 'player08@example.test');
  await ctx.addCookies([{ name: 'gfc-lang', value: 'es', url: baseURL }]);
  const p = await ctx.newPage();
  await p.goto('/rounds/new');
  await expect(p.getByRole('heading', { name: 'Empezar una ronda' })).toBeVisible();
  await p.getByLabel('Buscar un campo').fill('Goose Pond – Lake Course');
  await p.getByRole('list', { name: 'Campos' }).getByRole('button', { name: 'Goose Pond – Lake Course', exact: true }).click();
  await p.getByRole('button', { name: /^Verde/ }).first().click();
  await p.getByRole('button', { name: 'Salir', exact: true }).click();
  await expect(p.getByRole('heading', { name: 'Hoyo 1' })).toBeVisible();
  if (shots) await p.screenshot({ path: `${shots}/spanish-scorecard.png` });
  await p.goto('/standings');
  await expect(p.getByText('Carrera de puntos de la temporada')).toBeVisible();
  if (shots) await p.screenshot({ path: `${shots}/spanish-standings.png` });
  await ctx.close();
});
