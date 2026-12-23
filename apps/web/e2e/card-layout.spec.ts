import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { adminClient } from './support/env';
import { PHONE, phoneAs, sessionCookies } from './support/auth';
import { freshPlayer, removePlayer, type FreshPlayer } from './support/players';
import { centralToday } from '../src/lib/home';

/**
 * The everyday card on a phone: the hole, every player's score and Next come first, clear of the bottom bar.
 * The built app at two phone sizes and the local database (made-up players), with GPS and the hole timer on.
 */
const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const PARS = [4, 5, 3, 4, 4, 4, 5, 3, 4, 5, 4, 4, 3, 4, 5, 3, 4, 4];
/** Between hole 1's tee and green at Goose Pond Lake. */
const FAIRWAY = { latitude: 34.5892, longitude: -86.07908, accuracy: 5 };
const SIZES = [{ width: 390, height: 664 }, { width: 375, height: 553 }];
const GUESTS = ['Gus Guest', 'Lou Guest', 'Max Guest', 'Ned Guest'];

let me: FreshPlayer;
let pal: FreshPlayer;
let round = '';
let tee = '';
let rows: { id: string; position: number }[] = [];

/** `players` in the round, me first and my pal second; the clock started `minutes` ago. */
async function setUp({ players = 4, minutes = 7, holes = 18, gps = true }: { players?: number; minutes?: number | null; holes?: number; gps?: boolean } = {}) {
  let teeId = tee;
  if (!gps) teeId = (await admin.from('tees').select('id').eq('name', 'Blue').eq('rating', 71.8).limit(1).single()).data!.id;
  round = (await admin.from('casual_rounds').insert({
    created_by: me.id, tee_id: teeId, play_date: centralToday(), holes, start_hole: 1, pace_minutes: 240,
    clock_started_at: minutes === null ? null : new Date(Date.now() - minutes * 60_000).toISOString(),
  }).select('id').single()).data!.id;
  const names = [me.id, pal.id].slice(0, players).map((player_id) => ({ player_id, guest_name: null as string | null }));
  while (names.length < players) names.push({ player_id: null as unknown as string, guest_name: GUESTS[names.length - 2]! });
  const { data, error } = await admin.from('casual_round_players').insert(names.map((x, position) => ({ ...x, round_id: round, position }))).select('id, position');
  if (error) throw error;
  rows = data!.sort((a, b) => a.position - b.position);
}
async function open(browser: Browser, { size = SIZES[0]!, gps = true, lang }: { size?: { width: number; height: number }; gps?: boolean; lang?: string } = {}) {
  const ctx = await phoneAs(browser, baseURL, me.email);
  await ctx.grantPermissions(['geolocation'], { origin: baseURL });
  await ctx.setGeolocation(FAIRWAY);
  if (lang) await ctx.addCookies([{ name: 'gfc-lang', value: lang, url: baseURL }]);
  if (gps) await ctx.addInitScript(() => window.localStorage.setItem('hgt_gps', 'on'));
  const p = await ctx.newPage();
  await p.setViewportSize(size);
  await p.goto(`/rounds/${round}`);
  await expect(p.getByLabel('Cam Card score')).toBeEnabled();
  return p;
}
/** Where it is on the screen now. */
const spot = async (_: Page, sel: Locator) => (await sel.boundingBox())!;
const barTop = async (p: Page) => p.evaluate(() => document.querySelector('.app-dock nav')?.getBoundingClientRect().top ?? window.innerHeight);
const next = (p: Page) => p.getByRole('button', { name: 'Next →' });
const plus = (p: Page, name: string) => p.getByRole('button', { name: `${name} plus one` });
const onScreen = async (p: Page, testId: string) => {
  const b = await spot(p, p.getByTestId(testId));
  expect(b.y, `${testId} is not scrolled past`).toBeGreaterThanOrEqual(0);
  expect(b.y + b.height, `${testId} is above the bottom bar`).toBeLessThanOrEqual(await barTop(p));
};

test.beforeAll(async () => {
  const { data: lake } = await admin.from('courses').select('id').ilike('name', '%goose pond%lake%').single();
  tee = (await admin.from('tees').insert({ course_id: lake!.id, name: 'Layout', rating: 70.1, slope: 125, par: 72 }).select('id').single()).data!.id;
  await admin.from('holes').insert(PARS.map((par, i) => ({ tee_id: tee, number: i + 1, par, stroke_index: i + 1 })));
});
test.afterAll(async () => { await admin.from('holes').delete().eq('tee_id', tee); await admin.from('tees').delete().eq('id', tee); });
test.beforeEach(async () => { [me, pal] = [await freshPlayer('lay1', 'Cam Card'), await freshPlayer('lay2', 'Pia Pal')]; });
test.afterEach(async () => {
  await admin.from('casual_rounds').delete().eq('id', round);
  for (const p of [me, pal]) if (p) await removePlayer(p);
});

for (const size of SIZES) {
  test(`${size.width} × ${size.height}: a score box on the first screen with GPS on; four players and Next close together`, async ({ browser }) => {
    await setUp();
    const p = await open(browser, { size });
    await expect(p.getByTestId('gps-yards')).toBeVisible();
    await expect(p.getByTestId('gps-club')).toBeVisible();
    if (shots) await p.screenshot({ path: `${shots}/layout-first-${size.width}.png` });
    const first = await spot(p, p.getByLabel('Cam Card score'));
    const bar = await barTop(p);
    const hole = await spot(p, p.getByRole('heading', { level: 2, name: /Hole 1/ }));
    const nx = await spot(p, next(p));
    console.log(JSON.stringify({ size, firstScoreBottom: first.y + first.height, barTop: bar, holeToNext: nx.y + nx.height - hole.y }));
    expect(first.y + first.height).toBeLessThanOrEqual(bar);
    expect(nx.y + nx.height - hole.y, 'the hole down to Next').toBeLessThanOrEqual(1.5 * 664);
    // My stats come after everyone's scores and Next, and say which hole.
    const stats = p.getByRole('region', { name: 'My stats · Hole 1' });
    expect((await spot(p, stats)).y).toBeGreaterThan(nx.y + nx.height);
    await expect(stats.getByTestId('hole-stats')).toBeVisible();
    if (shots) {
      await p.addStyleTag({ content: '.app-dock { position: static !important; }' });
      await p.screenshot({ path: `${shots}/layout-whole-${size.width}.png`, fullPage: true });
      await p.addStyleTag({ content: 'html { filter: grayscale(1); }' });
      await p.screenshot({ path: `${shots}/layout-grey-${size.width}.png`, fullPage: true });
    }
  });
}

for (const lang of ['en', 'es'] as const) {
  test(`Front, Middle and Back fit beside the Hole map and GPS off buttons on the narrow phone (${lang})`, async ({ browser }) => {
    await setUp({ minutes: 85 });
    const { data: t } = await admin.from('tees').select('course_id').eq('id', tee).single();
    const g = { lat: 34.5897823, lon: -86.0774341 };
    const ring = Array.from({ length: 8 }, (_, i) => [g.lat + 0.00013 * Math.cos((i * Math.PI) / 4), g.lon + 0.00016 * Math.sin((i * Math.PI) / 4)]);
    await admin.from('course_features').delete().eq('course_id', t!.course_id);
    const { error } = await admin.from('course_features').insert({ course_id: t!.course_id, kind: 'green', ring, osm_way: 1, source: 'osm' });
    if (error) throw error;
    try {
      const p = await open(browser, { size: SIZES[1]!, lang });
      await expect(p.getByTestId('gps-front')).toBeVisible();
      if (shots) await p.screenshot({ path: `${shots}/layout-tiles-${lang}.png` });
      const boxes = await p.getByTestId('gps-tiles').locator(':scope > div').evaluateAll((els) => els.map((e) => {
        const b = e.getBoundingClientRect();
        const digits = document.createRange();
        digits.selectNodeContents(e.lastElementChild!);
        const d = digits.getBoundingClientRect();
        return { right: b.right, top: b.top, fits: d.left >= b.left + 2 && d.right <= b.right - 5 }; // 5: the digits lean right
      }));
      expect(boxes).toHaveLength(3);
      const off = await spot(p, p.getByRole('button', { name: lang === 'es' ? 'GPS apagado' : 'GPS off' }));
      for (const b of boxes) expect(b.fits).toBe(true);
      expect(new Set(boxes.map((b) => b.top)).size, 'all three on one row').toBe(1);
      expect(boxes[2]!.right).toBeLessThan(off.x);
      expect(off.y).toBeLessThan(boxes[0]!.top + 90); // beside the numbers, not on a row of its own
      const first = await spot(p, p.getByLabel('Cam Card score'));
      expect(first.y + first.height).toBeLessThanOrEqual(await barTop(p));
      // The phone's text at twice the size: the three numbers still fit the screen.
      await p.addStyleTag({ content: 'html { font-size: 200% !important; }' });
      if (shots) await p.getByRole('region', { name: 'GPS', exact: true }).screenshot({ path: `${shots}/layout-tiles-${lang}-large.png` });
      for (const e of await p.getByTestId('gps-tiles').locator(':scope > div').all()) expect((await e.boundingBox())!.x + (await e.boundingBox())!.width).toBeLessThanOrEqual(SIZES[1]!.width);
    } finally {
      await admin.from('course_features').delete().eq('course_id', t!.course_id);
    }
  });
}

test('one Round menu button holds Practice, Whole card, Edit group and My rounds; Practice still shows in words', async ({ browser }) => {
  await setUp();
  const p = await open(browser, { gps: false });
  const menu = p.getByRole('button', { name: 'Round menu' });
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await expect(p.getByRole('button', { name: 'Edit group' })).toHaveCount(0);
  await menu.click();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  const box = p.getByRole('region', { name: 'Round menu' });
  await expect(box.getByRole('link', { name: 'Whole card' })).toHaveAttribute('href', `/rounds/${round}/card`);
  await expect(box.getByRole('link', { name: 'My rounds' })).toHaveAttribute('href', '/rounds');
  await box.getByRole('button', { name: 'Practice round' }).click();
  await expect(box.getByTestId('practice-note')).toBeVisible();
  if (shots) await p.screenshot({ path: `${shots}/layout-menu.png` });
  await box.getByRole('button', { name: 'Edit group' }).click();
  await expect(p.getByRole('region', { name: 'Edit group' })).toBeVisible();
  await menu.click();
  await expect(p.getByRole('region', { name: 'Edit group' })).toHaveCount(0);
  await expect(p.getByTestId('practice-on')).toHaveText('Practice round');
});

test('the pace is on the hole bar in words, and a tap goes to the full timer; before the start the Tee off box is at the top', async ({ browser }) => {
  await setUp({ minutes: 20 });
  const p = await open(browser, { gps: false });
  const pace = p.getByTestId('pace-line');
  await expect(pace).toContainText(/20:\d\d/);
  await expect(pace).toContainText(/[67] min behind/);
  const timer = p.getByTestId('hole-timer');
  expect((await spot(p, timer)).y).toBeGreaterThan((await spot(p, next(p))).y);
  await pace.click();
  await expect(timer).toBeInViewport({ ratio: 1 });
  await onScreen(p, 'hole-timer');

  await admin.from('casual_rounds').update({ clock_started_at: null }).eq('id', round);
  await p.reload();
  const tee = p.getByRole('button', { name: 'Tee off: start the clock' });
  await expect(tee).toBeVisible();
  await expect(p.getByTestId('pace-line')).toHaveCount(0);
  expect((await spot(p, tee)).y).toBeLessThan((await spot(p, p.getByRole('heading', { level: 2 }))).y);
  // No signal: it says so and the box is back.
  await p.context().setOffline(true);
  await tee.click();
  await expect(p.getByText('Not started: check your connection')).toBeVisible();
  await expect(tee).toBeVisible();
  await p.context().setOffline(false);
  await tee.click();
  await expect(p.getByTestId('pace-line')).toContainText('on pace');
});

for (const players of [1, 4, 5]) {
  test(`${players} player${players > 1 ? 's' : ''}: scores and Next for three holes, every tap counts once`, async ({ browser }) => {
    await setUp({ players });
    const p = await open(browser);
    const names = ['Cam Card', 'Pia Pal', ...GUESTS].slice(0, players);
    for (let h = 1; h <= 3; h++) {
      await expect(p.getByRole('heading', { level: 2 })).toHaveText(`Hole ${h}`);
      for (const [i, name] of names.entries()) {
        for (let k = 0; k <= i % 3; k++) await plus(p, name).click(); // par, then one more each
      }
      await next(p).click();
      if (players > 1) {
        // The new hole is at the top of the screen, ready to score.
        await expect.poll(async () => Math.round((await spot(p, p.getByTestId('hole-bar'))).y)).toBeLessThan(30);
        await expect(p.getByTestId('hole-bar')).toBeInViewport({ ratio: 1 });
      }
    }
    const want = names.flatMap((_, i) => [1, 2, 3].map((hole) => ({ round_player_id: rows[i]!.id, hole, gross: PARS[hole - 1]! + (i % 3) })));
    await expect.poll(async () => {
      const { data } = await admin.from('casual_scores').select('round_player_id, hole, gross').in('round_player_id', rows.map((r) => r.id));
      return data!.sort((a, b) => a.hole - b.hole || rows.findIndex((r) => r.id === a.round_player_id) - rows.findIndex((r) => r.id === b.round_player_id));
    }).toEqual([...want].sort((a, b) => a.hole - b.hole || rows.findIndex((r) => r.id === a.round_player_id) - rows.findIndex((r) => r.id === b.round_player_id)));
  });
}

test('a quick second tap where Next was never puts in a score on the new hole', async ({ browser }) => {
  await setUp();
  const p = await open(browser);
  await next(p).scrollIntoViewIfNeeded();
  for (const dx of [0, 40, 80, 120]) {
    await next(p).scrollIntoViewIfNeeded();
    const b = await spot(p, next(p));
    await p.touchscreen.tap(b.x + b.width - 20 - dx, b.y + b.height / 2);
    await p.touchscreen.tap(b.x + b.width - 20 - dx, b.y + b.height / 2);
    await p.waitForTimeout(600);
  }
  await p.waitForTimeout(1500);
  const { data } = await admin.from('casual_scores').select('hole, gross').in('round_player_id', rows.map((r) => r.id));
  expect(data).toEqual([]);
});

test('Next does not scroll past a refused score, a nudge or the waiting-for-signal line', async ({ browser }) => {
  await setUp();
  const p = await open(browser);
  // Refused: another phone saved a newer score for hole 1 first.
  await admin.from('casual_scores').insert({ round_player_id: rows[1]!.id, hole: 1, gross: 7, client_ts: new Date(Date.now() + 2000).toISOString() });
  await plus(p, 'Pia Pal').click();
  await expect(p.getByTestId('stale-scores')).toBeVisible();
  await next(p).click();
  await expect(p.getByTestId('stale-scores')).toBeInViewport({ ratio: 1 });
  await onScreen(p, 'stale-scores');
  if (shots) await p.screenshot({ path: `${shots}/layout-refused.png` });
  await p.getByRole('button', { name: 'OK, keep what is saved' }).click();

  // A nudge from my pal.
  await admin.from('casual_rounds').update({ nudged_at: new Date().toISOString(), nudged_by: pal.id }).eq('id', round);
  await p.reload();
  await expect(p.getByTestId('nudge')).toBeVisible();
  await next(p).click();
  await expect(p.getByTestId('nudge')).toBeInViewport({ ratio: 1 });
  await onScreen(p, 'nudge');
  await p.getByTestId('nudge').getByRole('button', { name: 'OK' }).click();
  await expect(p.getByTestId('nudge')).toHaveCount(0);

  // No signal: the score waits, and the card says so in words.
  await p.context().setOffline(true);
  await plus(p, 'Pia Pal').click();
  const waiting = p.getByTestId('waiting-scores');
  await expect(waiting).toContainText('1 score saved on this phone');
  await next(p).click();
  await expect(waiting).toBeInViewport({ ratio: 1 });
  await p.context().setOffline(false);
  await expect(waiting).toHaveCount(0, { timeout: 25_000 });
});

for (const size of SIZES) {
  test(`${size.width} × ${size.height}: moving through every box and button, none ends up under the bottom bar`, async ({ browser }) => {
    await setUp();
    const p = await open(browser, { size });
    await plus(p, 'Cam Card').click(); // so my stats can be used
    await expect.poll(async () => (await admin.from('casual_scores').select('hole').eq('round_player_id', rows[0]!.id)).data?.length).toBe(1);
    await p.reload();
    await expect(p.getByRole('button', { name: '2 putts' })).toBeEnabled();
    const seen: string[] = [];
    for (let i = 0; i < 200; i++) {
      await p.keyboard.press('Tab');
      const r = await p.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || !el.closest('[data-hgt-round]')) return null;
        const b = el.getBoundingClientRect();
        const dock = [...document.querySelectorAll('.app-dock nav, .app-dock .play-button')].map((d) => d.getBoundingClientRect().top);
        return { name: el.getAttribute('aria-label') ?? el.textContent!.trim().slice(0, 40), bottom: b.bottom, top: b.top, limit: Math.min(window.innerHeight, ...dock) };
      });
      if (!r) { if (seen.length) break; continue; }
      seen.push(r.name);
      expect(r.bottom, `${r.name} is above the bottom bar`).toBeLessThanOrEqual(r.limit + 1);
    }
    for (const want of ['Cam Card score', 'Gus Guest score', '← Prev', 'Next →', '2 putts', 'In a greenside bunker', 'Delete round']) expect(seen).toContain(want);
  });
}

test('a scramble: its scores stay near Next, my stats go below the games, and Next does not jump away', async ({ browser }) => {
  await setUp({ gps: false });
  const p = await open(browser, { gps: false });
  await p.getByRole('button', { name: 'Play a scramble' }).click();
  await p.getByRole('button', { name: 'Start scramble' }).click();
  const board = p.getByTestId('scramble');
  await expect(board.getByRole('button', { name: 'Team 1 plus one' })).toBeVisible();
  const nx = await spot(p, next(p));
  const top = await spot(p, board);
  expect(top.y - (nx.y + nx.height), 'from Next to the scramble').toBeLessThanOrEqual(1.5 * 664);
  expect((await spot(p, p.getByTestId('hole-stats'))).y).toBeGreaterThan(top.y);
  await next(p).scrollIntoViewIfNeeded();
  const before = await p.evaluate(() => window.scrollY);
  await next(p).click();
  await expect(p.getByRole('heading', { level: 2, name: 'Hole 2' })).toBeVisible();
  expect(Math.abs((await p.evaluate(() => window.scrollY)) - before)).toBeLessThan(30);
});

test('large text and Spanish: nothing cut off or wider than the screen', async ({ browser }) => {
  await setUp();
  for (const [lang, big] of [['en', true], ['es', false], ['es', true]] as const) {
    const p = await open(browser, { lang, size: SIZES[1]! });
    if (big) await p.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    await expect(p.getByTestId('gps-yards')).toBeVisible();
    await p.getByRole('button', { name: lang === 'es' ? 'Menú de ronda' : 'Round menu' }).click();
    if (shots) await p.screenshot({ path: `${shots}/layout-${lang}${big ? '-large' : ''}.png`, fullPage: true });
    // The phone's own width: a phone browser zooms out to fit a page that is too wide, so innerWidth would hide it.
    const bad = await p.evaluate((width) => {
      const out: string[] = [];
      for (const el of document.querySelectorAll<HTMLElement>('[data-testid=card-top] *, [data-testid=hole-bar] *, section[aria-label="GPS"] *, [data-testid=player-rows] *, [data-testid=card-nav] *, [data-testid=hole-timer] *')) {
        const b = el.getBoundingClientRect();
        if (!b.width || el.classList.contains('sr-only')) continue;
        if (b.right > width + 1 || b.left < -1) out.push(`off the side: ${el.tagName} ${el.textContent!.slice(0, 40)}`);
        const row = el.closest('[data-testid=player-rows] > li');
        if (row && b.right > row.getBoundingClientRect().right) out.push(`outside its card: ${el.tagName} ${el.textContent!.slice(0, 40)}`);
        const s = getComputedStyle(el);
        if (el.childElementCount === 0 && s.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1 && el.tagName !== 'INPUT') out.push(`cut off: ${el.textContent!.slice(0, 40)}`);
        if (el.tagName === 'BUTTON' && el.scrollWidth > el.clientWidth + 1) out.push(`wider than its button: ${el.textContent!.slice(0, 40)}`);
      }
      return out;
    }, SIZES[1]!.width);
    expect(bad, `${lang} ${big ? 'large text' : ''}`).toEqual([]);
    // The export buttons at the bottom of the page wrap too (Builder's note on HQ #48).
    const ex = p.locator('details', { has: p.getByRole('radiogroup', { name: 'Format', includeHidden: true }) });
    await ex.locator('summary').click();
    for (const b of await ex.getByRole('radio').all()) { const x = (await b.boundingBox())!; expect(x.x + x.width, 'export button').toBeLessThanOrEqual(SIZES[1]!.width); }
    if (lang === 'es') await expect(p.getByText('Menú de ronda')).toBeVisible();
    await p.context().close();
  }
});

test('finished, 9 holes, a course with no GPS, and the store app: nothing is missing', async ({ browser }) => {
  await setUp({ players: 2, holes: 9, gps: false });
  // Store app: no web tabs, same card.
  const ctx = await browser.newContext({ ...PHONE, userAgent: `${PHONE.userAgent} GolfFormatClubApp/1 (ios)`, baseURL });
  await ctx.addCookies((await sessionCookies(me.email)).map((c) => ({ ...c, url: baseURL })));
  const p = await ctx.newPage();
  await p.goto(`/rounds/${round}`);
  await expect(p.getByLabel('Cam Card score')).toBeEnabled();
  await expect(p.getByRole('region', { name: 'GPS' })).toHaveCount(0);
  await expect(p.getByRole('navigation', { name: 'Holes' }).getByRole('button', { name: /^Hole \d/ })).toHaveCount(9);
  await expect(p.getByTestId('weather-now')).toBeVisible();
  for (const name of ['Totals', 'Games', 'Hole timer']) await expect(p.getByRole('region', { name, exact: true })).toBeVisible();
  await expect(p.getByRole('button', { name: /^Finish round/ })).toBeVisible();
  if (shots) await p.screenshot({ path: `${shots}/layout-store-app.png` });

  await admin.from('casual_scores').insert(rows.flatMap((r) => Array.from({ length: 9 }, (_, i) => ({ round_player_id: r.id, hole: i + 1, gross: 4, putts: 2 }))));
  await admin.from('casual_rounds').update({ finished_at: new Date().toISOString() }).eq('id', round);
  await p.reload();
  await expect(p.getByText('Blue tees · 9 holes · finished')).toBeVisible();
  await expect(p.getByText(/^Everyday round · /)).toBeVisible();
  await expect(p.getByRole('link', { name: '← My rounds' })).toBeVisible();
  await expect(p.getByRole('button', { name: 'Practice round' })).toBeVisible();
  await expect(p.getByRole('button', { name: 'Round menu' })).toHaveCount(0);
  await expect(p.getByRole('button', { name: 'Reopen to fix a score' })).toBeVisible();
  await expect(p.getByTestId('hole-stats')).toBeVisible();
  await expect(p.getByTestId('totals-row')).toHaveCount(2);
});
