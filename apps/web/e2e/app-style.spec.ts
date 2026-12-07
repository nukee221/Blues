import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { freshPlayer, removePlayer } from './support/players';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('app style: each person picks retro, classic, dark or Apple; it sticks and is only theirs', async ({ browser }) => {
  const email = `zstyle${Date.now()}@example.test`;
  await admin.from('players').insert({ name: 'Jordan Style', email, on_tour: false });
  const p = await (await phoneAs(browser, baseURL, email)).newPage();
  await p.goto('/me');
  const html = p.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'retro');
  const group = p.getByRole('group', { name: 'App style' });
  await expect(group.getByRole('button', { name: /Retro sports game/ })).toHaveAttribute('aria-pressed', 'true');

  for (const [name, theme] of [['Retro sports game', 'retro'], ['Classic country club', 'classic'], ['Dark mode', 'dark'], ['Apple style', 'apple']] as const) {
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

  // Apple style follows the phone: light by day, dark at night; the top bar colour follows too.
  await p.emulateMedia({ colorScheme: 'light' });
  await p.goto('/me');
  const bg = () => p.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const ink = () => p.evaluate(() => getComputedStyle(document.querySelector('h1')!).color);
  expect(await bg()).toBe('rgb(242, 242, 247)');
  expect(await ink()).toBe('rgb(0, 0, 0)');
  await expect(p.locator('meta[name="theme-color"][media="(prefers-color-scheme: light)"]')).toHaveAttribute('content', '#f2f2f7');
  if (shots) {
    await p.addStyleTag({ content: flow });
    for (const [path, shot] of [['/me', 'me'], ['/', 'home'], ['/rounds/new', 'start'], ['/feed', 'feed']] as const) {
      await p.goto(path);
      await p.screenshot({ path: `${shots}/style-apple-light-${shot}.png`, fullPage: shot === 'me' });
    }
  }
  await p.emulateMedia({ colorScheme: 'dark' });
  await p.goto('/me');
  expect(await bg()).toBe('rgb(0, 0, 0)');
  expect(await ink()).toBe('rgb(255, 255, 255)');
  if (shots) {
    for (const [path, shot] of [['/me', 'me'], ['/', 'home'], ['/rounds/new', 'start']] as const) {
      await p.goto(path);
      await p.screenshot({ path: `${shots}/style-apple-dark-${shot}.png`, fullPage: shot === 'me' });
    }
  }

  // Someone else still sees their own style.
  const other = await (await phoneAs(browser, baseURL, 'player05@example.test')).newPage();
  await other.goto('/');
  await expect(other.locator('html')).toHaveAttribute('data-theme', 'retro');
  if (shots) await other.screenshot({ path: `${shots}/style-retro-home.png` });

  // A tour player on Apple style: the tour pages, like the mockup (event page, standings).
  if (shots) {
    const tour = await freshPlayer('styletour', 'Casey Apple');
    await admin.from('players').update({ app_style: 'apple' }).eq('id', tour.id);
    const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
    const { data: tee } = await admin.from('tees').select('id').limit(1).single();
    const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Season Kick-off', event_type: 'major', format: 'stroke', status: 'published', handicap_mode: 'gross', registration_deadline: '2027-02-04T20:00:00-06:00' }).select('id').single();
    await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-02-07', kind: 'stroke' });
    const { data: some } = await admin.from('players').select('id').like('email', 'player__@example.test').limit(6);
    await admin.from('registrations').insert([tour, ...some!].map((x) => ({ event_id: ev!.id, player_id: x.id })));
    for (const scheme of ['light', 'dark'] as const) {
      const t = await (await phoneAs(browser, baseURL, tour.email)).newPage();
      await t.emulateMedia({ colorScheme: scheme });
      for (const [path, shot] of [[`/events/${ev!.id}`, 'event'], ['/standings', 'standings'], ['/events', 'events']] as const) {
        await t.goto(path);
        await t.screenshot({ path: `${shots}/style-apple-${scheme}-${shot}.png` });
      }
      await t.close();
    }
    await admin.from('events').delete().eq('id', ev!.id);
    await removePlayer(tour);
  }
});
