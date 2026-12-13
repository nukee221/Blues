import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { freshPlayer, removePlayer } from './support/players';
import { centralToday } from '../src/lib/home';
import { DEFAULT_BAG, clubYards, suggestClub, suggestionText } from '../src/lib/bag';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = '.app-dock { position: static !important; }';
const PARS = [4, 5, 3, 4, 4, 4, 5, 3, 4, 5, 4, 4, 3, 4, 5, 3, 4, 4];
// Goose Pond Lake hole 1 (seeded in 0060): tee T16, green G1, 358 yards.
const TEE = { lat: 34.588628, lon: -86.0807196 };
const GREEN = { lat: 34.5897823, lon: -86.0774341 };

/** Stephen (Dec 2026): type how far you hit each club in My bag; the GPS box, the tee and the hole map suggest a club. */
test('club suggestions: my yards in My bag, then a club on the tee, in the fairway and on the hole map', async ({ browser }) => {
  const { data: lake } = await admin.from('courses').select('id').ilike('name', '%goose pond%lake%').single();
  const { data: tee } = await admin.from('tees').insert({ course_id: lake!.id, name: 'Clubs', rating: 70.1, slope: 125, par: 72 }).select('id').single();
  await admin.from('holes').insert(PARS.map((par, i) => ({ tee_id: tee!.id, number: i + 1, par, stroke_index: i + 1 })));
  const me = await freshPlayer('clubs', 'Casey Clubs');
  try {
    const ctx = await phoneAs(browser, baseURL, me.email);
    await ctx.grantPermissions(['geolocation'], { origin: baseURL });
    await ctx.setGeolocation({ latitude: TEE.lat, longitude: TEE.lon, accuracy: 5 });
    const p = await ctx.newPage();

    // My bag: type my driver and 7 iron; the rest show a guess.
    await p.goto('/me/bag');
    await expect(p.getByLabel('7 iron')).toHaveAttribute('placeholder', '145');
    await p.getByLabel('Driver').fill('250');
    await p.getByLabel('7 iron').fill('150');
    // Wedges: a full swing, a 10:30 and a 9:00; the swing hints follow the full yards.
    const sw = p.getByTestId('wedge-SW');
    await expect(sw.getByLabel('Sand wedge 9:00 swing')).toHaveAttribute('placeholder', '43');
    await sw.getByLabel('Sand wedge full swing').fill('90');
    await expect(sw.getByLabel('Sand wedge 9:00 swing')).toHaveAttribute('placeholder', '45');
    await sw.getByLabel('Sand wedge 10:30 swing').fill('70');
    await p.getByRole('button', { name: 'Save my bag' }).click();
    await expect(p.getByRole('status')).toHaveText('Bag saved');
    if (shots) { await p.addStyleTag({ content: flow }); await p.screenshot({ path: `${shots}/club-yards.png`, fullPage: true }); }
    await expect.poll(async () => (await admin.from('players').select('club_yards').eq('id', me.id).single()).data?.club_yards).toEqual({ D: 250, '7i': 150, SW: 90, 'SW:1030': 70 });

    // On hole 1's tee (a 358-yard par 4): the driver.
    const { data: r } = await admin.from('casual_rounds').insert({ created_by: me.id, tee_id: tee!.id, play_date: centralToday(), holes: 18, start_hole: 1 }).select('id').single();
    await admin.from('casual_round_players').insert({ round_id: r!.id, player_id: me.id, position: 0 });
    await p.goto(`/rounds/${r!.id}`);
    const gps = p.getByRole('region', { name: 'GPS' });
    await gps.getByRole('button', { name: /GPS distance to the green/ }).click();
    await expect(gps.getByTestId('gps-yards')).toHaveText('358');
    await expect(gps.getByTestId('gps-club')).toHaveText('Off the tee: Driver (250) · a guess: set my yards');

    // About 150 out: the club for the plays-like (or straight) yards, worked out the same way here.
    const k = 150 / 358;
    await ctx.setGeolocation({ latitude: GREEN.lat + (TEE.lat - GREEN.lat) * k, longitude: GREEN.lon + (TEE.lon - GREEN.lon) * k, accuracy: 5 });
    await expect(gps.getByTestId('gps-yards')).not.toHaveText('358', { timeout: 10_000 });
    const yards = Number(await gps.getByTestId('gps-yards').textContent());
    const plays = (await gps.textContent())!.match(/Plays like (\d+)/);
    const cy = clubYards(DEFAULT_BAG, { D: 250, '7i': 150, SW: 90, 'SW:1030': 70 }, null);
    const want = suggestionText(suggestClub(plays ? Number(plays[1]) : yards, cy));
    await expect(gps.getByTestId('gps-club')).toHaveText(`Club: ${want} · a guess: set my yards`);
    if (shots) { await p.addStyleTag({ content: flow }); await gps.screenshot({ path: `${shots}/club-gps.png` }); }

    // The hole map: tap a spot, the club to it and for what's left.
    await gps.getByRole('button', { name: /Hole map/ }).click();
    const map = p.getByTestId('hole-map');
    const svg = map.getByTestId('hole-map-svg');
    const box = (await svg.boundingBox())!;
    await svg.click({ position: { x: box.width / 2, y: box.height * 0.4 } });
    await expect(map.getByTestId('map-club-to')).toContainText(/\(\d+\)/);
    await expect(map.getByTestId('map-club-then')).toContainText(/\(\d+\)/);
    if (shots) await p.screenshot({ path: `${shots}/club-map.png` });
  } finally {
    await removePlayer(me);
    await admin.from('tees').delete().eq('id', tee!.id);
  }
});
