import { expect, test, type Browser, type BrowserContext } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { freshPlayer, removePlayer } from './support/players';
import { centralToday } from '../src/lib/home';
import { generateGroupCode } from '../src/lib/codes';
import { DEFAULT_BAG, clubYards, suggestClub, suggestionText, teeSuggestion } from '../src/lib/bag';

// Club advice on the everyday card follows the live distance, and waits for a sure GPS fix (HQ #48, G1 to G9).
const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const PARS = [4, 5, 3, 4, 4, 4, 5, 3, 4, 5, 4, 4, 3, 4, 5, 3, 4, 4];
type At = { lat: number; lon: number };
// Goose Pond Lake (seeded in 0060): one mapped tee a hole.
const H16 = { mapped: 194, tee: { lat: 34.5854481, lon: -86.0753693 }, green: { lat: 34.5838904, lon: -86.0757725 } }; // par 3, level
const H14 = { mapped: 315, tee: { lat: 0, lon: 0 }, green: { lat: 0, lon: 0 } }; // par 4, filled in below
const cy = clubYards(DEFAULT_BAG, { D: 290 }, null);
const guess = ' · a guess: set my yards';

let me: Awaited<ReturnType<typeof freshPlayer>>;
let tee: string;
let course: string;

test.beforeAll(async () => {
  course = (await admin.from('courses').select('id').ilike('name', '%goose pond%lake%').single()).data!.id;
  const { data: pts } = await admin.from('course_points').select('kind, lat, lon').eq('course_id', course).eq('hole', 14);
  for (const p of pts!) if (p.kind === 'tee' || p.kind === 'green') H14[p.kind as 'tee' | 'green'] = { lat: Number(p.lat), lon: Number(p.lon) };
  tee = (await admin.from('tees').insert({ course_id: course, name: 'Live clubs', rating: 70.1, slope: 125, par: 72 }).select('id').single()).data!.id;
  await admin.from('holes').insert(PARS.map((par, i) => ({ tee_id: tee, number: i + 1, par, stroke_index: i + 1 })));
  me = await freshPlayer('clublive', 'Lee Live');
  await admin.from('players').update({ club_yards: { D: 290 } }).eq('id', me.id);
});
test.afterAll(async () => {
  await removePlayer(me);
  await admin.from('tees').delete().eq('id', tee);
});

/** A spot `yards` in front of the mapped tee, on the line to the green. */
const inFront = (h: { mapped: number; tee: At; green: At }, yards: number) => {
  const k = yards / h.mapped;
  return { latitude: h.tee.lat + (h.green.lat - h.tee.lat) * k, longitude: h.tee.lon + (h.green.lon - h.tee.lon) * k };
};
async function round() {
  const { data: r } = await admin.from('casual_rounds').insert({ created_by: me.id, tee_id: tee, play_date: centralToday(), holes: 18, start_hole: 1 }).select('id').single();
  await admin.from('casual_round_players').insert({ round_id: r!.id, player_id: me.id, position: 0 });
  return r!.id as string;
}
async function card(browser: Browser, hole: number, at: Parameters<BrowserContext['setGeolocation']>[0], { allow = true, lang }: { allow?: boolean; lang?: string } = {}) {
  const ctx = await phoneAs(browser, baseURL, me.email);
  if (allow) await ctx.grantPermissions(['geolocation'], { origin: baseURL });
  if (lang) await ctx.addCookies([{ name: 'gfc-lang', value: lang, url: baseURL }]);
  await ctx.setGeolocation(at);
  await ctx.addInitScript(() => window.localStorage.setItem('hgt_gps', 'on'));
  const p = await ctx.newPage();
  await p.goto(`/rounds/${await round()}`);
  await expect(p.getByLabel('Lee Live score')).toBeEnabled();
  if (hole !== 1) await p.getByRole('navigation', { name: lang === 'es' ? 'Hoyos' : 'Holes' }).getByRole('button', { name: new RegExp(`^(Hole|Hoyo) ${hole}\\b`) }).click();
  const gps = p.getByRole('region', { name: 'GPS', exact: true });
  return { ctx, p, gps, club: gps.getByTestId('gps-club'), none: gps.getByTestId('gps-no-club') };
}
/** The distance the advice should use: "plays like" when shown, else the number on screen. */
async function shown(gps: Awaited<ReturnType<typeof card>>['gps']) {
  const plays = (await gps.textContent())!.match(/Plays like (\d+)/);
  return plays ? Number(plays[1]) : Number(await gps.getByTestId('gps-yards').textContent());
}

test('G1, G2: a forward tee on a par 3 gets the club for the live distance; the mapped tee gets the mapped one', async ({ browser }) => {
  const { ctx, gps, club } = await card(browser, 16, { ...inFront(H16, 34), accuracy: 5 });
  await expect(gps.getByTestId('gps-yards')).toHaveText('160');
  const live = suggestionText(teeSuggestion(await shown(gps), 3, cy));
  expect(live).not.toBe(suggestionText(teeSuggestion(H16.mapped, 3, cy)));
  await expect(club).toHaveText(`Off the tee: ${live}${guess}`);
  if (shots) await gps.screenshot({ path: `${shots}/club-live-g1.png` });
  await ctx.setGeolocation({ ...inFront(H16, 0), accuracy: 5 });
  await expect(gps.getByTestId('gps-yards')).toHaveText('194');
  await expect(club).toHaveText(`Off the tee: ${suggestionText(teeSuggestion(await shown(gps), 3, cy))}${guess}`);
});

test('G3: 16 m is too rough for a club, in words with the same number as the ± line; 15 m and 5 m bring it back', async ({ browser }) => {
  const { ctx, p, gps, club, none } = await card(browser, 16, { ...inFront(H16, 34), accuracy: 16 });
  await expect(none).toHaveText('GPS is within 17 yds: too rough for a club yet');
  await expect(gps).toContainText('±17 yds');
  await expect(gps.getByTestId('gps-yards')).toHaveText('160'); // the distance stays
  await expect(club).toHaveCount(0);
  if (shots) await p.screenshot({ path: `${shots}/club-live-g3.png` });

  // The hole map measures from the same spot: no club from there either, but still one for what's left.
  await gps.getByRole('button', { name: /Hole map/ }).click();
  const map = p.getByTestId('hole-map');
  const svg = map.getByTestId('hole-map-svg');
  const box = (await svg.boundingBox())!;
  await svg.click({ position: { x: box.width / 2, y: box.height * 0.4 } });
  await expect(map.getByTestId('map-club-then')).toBeVisible();
  await expect(map.getByTestId('map-club-to')).toHaveCount(0);
  await ctx.setGeolocation({ ...inFront(H16, 34), accuracy: 15 });
  await expect(map.getByTestId('map-club-to')).toContainText(/\(\d+\)/);
  await map.getByRole('button', { name: /Close|Back|Done/ }).first().click();

  await expect(club).toContainText('Off the tee: ');
  await expect(gps).toContainText('±16 yds');
  await expect(none).toHaveCount(0);
  await ctx.setGeolocation({ ...inFront(H16, 60), accuracy: 5 });
  await expect(gps).toContainText('±5 yds');
  await expect(club).toHaveText(`Club: ${suggestionText(suggestClub(await shown(gps), cy))}${guess}`);
});

test('G4: no new fix for 30 seconds: the weak-signal line, and no club', async ({ browser }) => {
  test.setTimeout(90_000);
  const { ctx, gps, club, none } = await card(browser, 16, { ...inFront(H16, 34), accuracy: 5 });
  await expect(club).toBeVisible();
  await expect(gps.getByTestId('gps-weak')).toBeVisible({ timeout: 45_000 });
  await expect(club).toHaveCount(0);
  await expect(none).toHaveCount(0); // one message, not two
  await ctx.setGeolocation({ ...inFront(H16, 36), accuracy: 5 });
  await expect(club).toBeVisible();
  await expect(gps.getByTestId('gps-weak')).toHaveCount(0);
});

test('G5: a mile away, or before the first fix, the advice says it is from the mapped tee; in Spanish too', async ({ browser }) => {
  const away = { latitude: H16.green.lat - 0.0145, longitude: H16.green.lon, accuracy: 5 };
  const want = suggestionText(teeSuggestion(H16.mapped, 3, cy));
  const en = await card(browser, 16, away);
  await expect(en.club).toHaveText(`From the mapped tee (194 yds): ${want}${guess}`);
  await expect(en.gps).toContainText('Not on hole 16 yet.');
  if (shots) await en.gps.screenshot({ path: `${shots}/club-live-g5.png` });
  // Before the phone has found its place: the same words, so it never looks live.
  const none = await card(browser, 16, null);
  await expect(none.gps).toContainText('Finding you…');
  await expect(none.club).toHaveText(`From the mapped tee (194 yds): ${want}${guess}`);
  const es = await card(browser, 16, { ...inFront(H16, 34), accuracy: 25 }, { lang: 'es' });
  await expect(es.none).toHaveText('El GPS tiene un margen de 27 yds: aún no alcanza para sugerir un palo');
  if (shots) await es.p.screenshot({ path: `${shots}/club-live-es.png` });
  await es.ctx.setGeolocation(away);
  await expect(es.club).toContainText('Desde el tee del mapa (194 yds): ');
});

test('G6: a short par 4: lay-up from the live distance near the tee, fairway advice past 40 yards', async ({ browser }) => {
  const { ctx, gps, club } = await card(browser, 14, { ...inFront(H14, 30), accuracy: 5 });
  await expect(gps.getByTestId('gps-yards')).toHaveText('285');
  const live = suggestionText(teeSuggestion(await shown(gps), 4, cy));
  expect(live).not.toBe(suggestionText(teeSuggestion(H14.mapped, 4, cy)));
  await expect(club).toHaveText(`Off the tee: ${live}${guess}`);
  await ctx.setGeolocation({ ...inFront(H14, 50), accuracy: 5 });
  await expect(gps.getByTestId('gps-yards')).toHaveText('265');
  await expect(club).toHaveText(`Club: ${suggestionText(suggestClub(await shown(gps), cy))}${guess}`); // known limit: no driver here
});

test('G7: location blocked: the same message as before and no advice; a phone that gives no accuracy gets no club', async ({ browser }) => {
  const b = await card(browser, 16, { ...inFront(H16, 34), accuracy: 5 }, { allow: false });
  await expect(b.gps).toContainText('Location is blocked for this site.');
  await expect(b.club).toHaveCount(0);
  await expect(b.none).toHaveCount(0);
  await expect(b.p.getByLabel('Lee Live score')).toBeEnabled(); // scores never wait on GPS
  const z = await card(browser, 16, { ...inFront(H16, 34), accuracy: 0 });
  await expect(z.none).toHaveText('Your phone didn’t say how exact GPS is: no club yet');
  await expect(z.gps).not.toContainText('±');
  await expect(z.club).toHaveCount(0);
});

test('G9: the league card gives the advice it always has, whatever the accuracy', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Live Club League', event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'gross' }).select('id').single();
  try {
    const { data: rd } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee, play_date: '2027-06-06', kind: 'stroke' }).select('id').single();
    const code = generateGroupCode();
    const { data: g } = await admin.from('groups').insert({ round_id: rd!.id, code }).select('id').single();
    await admin.from('group_players').insert({ group_id: g!.id, player_id: me.id, playing_handicap: 0 });
    const ctx = await phoneAs(browser, baseURL, me.email);
    await ctx.grantPermissions(['geolocation'], { origin: baseURL });
    await ctx.setGeolocation({ ...inFront(H16, 34), accuracy: 25 });
    await ctx.addInitScript(() => window.localStorage.setItem('hgt_gps', 'on'));
    const p = await ctx.newPage();
    await p.goto(`/c/${code}`);
    await p.getByText('Go to hole').click();
    await p.getByRole('button', { name: /^Hole 16\b/ }).click();
    const gps = p.getByRole('region', { name: 'GPS', exact: true });
    await expect(gps.getByTestId('gps-yards')).toHaveText('160');
    await expect(gps).toContainText('±27 yds');
    await expect(gps.getByTestId('gps-club')).toHaveText(`Off the tee: ${suggestionText(teeSuggestion(H16.mapped, 3, cy))}${guess}`);
    await expect(gps.getByTestId('gps-no-club')).toHaveCount(0);
  } finally {
    await admin.from('events').delete().eq('id', ev!.id);
  }
});
