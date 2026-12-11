import { expect, test, type Page } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { freshPlayer, removePlayer } from './support/players';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;

const back = (p: Page) => p.getByRole('banner').getByRole('button', { name: 'Go back' });

test('navigation: floating tabs with a Play button, a side menu, and a back arrow off the main pages', async ({ browser }) => {
  const me = await freshPlayer('nav', 'Riley Nav');
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Back Nine Classic', event_type: 'major', format: 'stroke', status: 'published', handicap_mode: 'gross', registration_deadline: '2027-02-04T20:00:00-06:00' }).select('id').single();
  try {
    const p = await (await phoneAs(browser, baseURL, me.email)).newPage();
    await p.goto('/events');
    const nav = p.getByRole('navigation', { name: 'Primary' });
    await expect(nav.getByRole('link')).toHaveText(['Events', 'Standings', 'Code', 'Chat', 'Me']);
    await expect(nav.getByRole('link', { name: 'Events' })).toHaveAttribute('aria-current', 'page');
    await expect(back(p)).toHaveCount(0); // a main page
    if (shots) await p.screenshot({ path: `${shots}/nav-retro-bar.png` });

    // Play starts a round from anywhere; the back arrow returns to where you were.
    await p.getByRole('link', { name: 'Play', exact: true }).click();
    await expect(p).toHaveURL(/\/rounds\/new$/);
    await back(p).click();
    await expect(p).toHaveURL(/\/events$/);

    // The side menu: profile on top, then stats and trophies, clubs and friends. No Admin for a player.
    await p.getByRole('button', { name: 'Menu' }).click();
    const menu = p.getByRole('dialog', { name: 'Menu' });
    await expect(menu).toBeVisible();
    await expect(menu).toContainText('Riley Nav');
    await expect(menu.getByRole('navigation').getByRole('link')).toHaveText(['Home', 'My stats', 'Goals', 'Trophy room', 'My rounds', 'Clubs', 'Friends', 'Chat']);
    await p.waitForTimeout(300); // the slide
    if (shots) await p.screenshot({ path: `${shots}/nav-retro-menu.png` });
    await menu.getByRole('link', { name: 'Goals' }).click();
    await expect(p).toHaveURL(/\/goals$/);
    await expect(menu).toBeHidden();
    await back(p).click();
    await expect(p).toHaveURL(/\/events$/);

    // Escape closes it.
    await p.getByRole('button', { name: 'Menu' }).click();
    await expect(menu).toBeVisible();
    await p.keyboard.press('Escape');
    await expect(menu).toBeHidden();

    // Opened straight from a link: the back arrow goes to the page above.
    const q = await (await phoneAs(browser, baseURL, me.email)).newPage();
    await q.goto(`/events/${ev!.id}`);
    await back(q).click();
    await expect(q).toHaveURL(/\/events$/);

    // Apple style, light and dark.
    await admin.from('players').update({ app_style: 'apple' }).eq('id', me.id);
    for (const scheme of ['light', 'dark'] as const) {
      const a = await (await phoneAs(browser, baseURL, me.email)).newPage();
      await a.emulateMedia({ colorScheme: scheme });
      await a.goto(`/events/${ev!.id}`);
      await expect(back(a)).toBeVisible();
      if (shots) await a.screenshot({ path: `${shots}/nav-apple-${scheme}-bar.png` });
      await a.getByRole('button', { name: 'Menu' }).click();
      await expect(a.getByRole('dialog', { name: 'Menu' })).toBeVisible();
      await a.waitForTimeout(300); // the slide
      if (shots) await a.screenshot({ path: `${shots}/nav-apple-${scheme}-menu.png` });
      await a.close();
    }

    // A commissioner finds Admin in the menu, not as a sixth tab.
    const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
    await c.goto('/events');
    await expect(c.getByRole('navigation', { name: 'Primary' }).getByRole('link')).toHaveCount(5);
    await c.getByRole('button', { name: 'Menu' }).click();
    await c.getByRole('dialog', { name: 'Menu' }).getByRole('link', { name: 'Admin' }).click();
    await expect(c).toHaveURL(/\/admin$/);
    await expect(back(c)).toBeVisible();
  } finally {
    await admin.from('events').delete().eq('id', ev!.id);
    await removePlayer(me);
  }
});

test('a tapped link shows the loading bar at once, until the next page is on screen (Stephen: taps felt laggy)', async ({ browser }) => {
  const me = await freshPlayer('navbar', 'Riley Bar');
  try {
    const p = await (await phoneAs(browser, baseURL, me.email)).newPage();
    // A slow signal: hold the Me page for 2 seconds.
    await p.route(/\/me(\?|$)/, async (r) => { await new Promise((res) => setTimeout(res, 2000)); await r.continue(); });
    await p.goto('/events');
    await p.waitForLoadState('networkidle'); // the page is ready for taps
    await expect(p.getByTestId('nav-progress')).toHaveCount(0);
    await p.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Me', exact: true }).click();
    await expect(p.getByTestId('nav-progress')).toBeVisible({ timeout: 1000 });
    if (shots) await p.emulateMedia({ reducedMotion: 'reduce' }); // a still bar for the picture
    if (shots) await p.screenshot({ path: `${shots}/nav-progress.png`, clip: { x: 0, y: 0, width: 390, height: 120 } });
    await expect(p).toHaveURL(/\/me$/);
    await expect(p.getByTestId('nav-progress')).toHaveCount(0);
  } finally {
    await removePlayer(me);
  }
});
