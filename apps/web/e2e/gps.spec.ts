import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { anonymousPhone } from './support/auth';
import { generateGroupCode } from '../src/lib/codes';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;

const PARS = [4, 5, 3, 4, 4, 4, 5, 3, 4, 5, 4, 4, 3, 4, 5, 3, 4, 4];

test('scorecard GPS: yards to the middle of the green and plays-like on Goose Pond Lake', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: lake } = await admin.from('courses').select('id').ilike('name', '%goose pond%lake%').single();
  const { data: tee } = await admin.from('tees').insert({ course_id: lake!.id, name: 'Blue', rating: 70.1, slope: 125, par: 72 }).select('id').single();
  await admin.from('holes').insert(PARS.map((par, i) => ({ tee_id: tee!.id, number: i + 1, par, stroke_index: i + 1 })));
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Goose Pond GPS', event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'gross', registration_deadline: '2027-06-01T12:00:00Z' }).select('id').single();
  const { data: round } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-06-05', kind: 'stroke' }).select('id').single();
  const { data: ps } = await admin.from('players').select('id').in('email', ['player05@example.test', 'player06@example.test']);
  const code = generateGroupCode();
  const { data: g } = await admin.from('groups').insert({ round_id: round!.id, code }).select('id').single();
  await admin.from('group_players').insert(ps!.map((p) => ({ group_id: g!.id, player_id: p.id, playing_handicap: 0 })));

  const ctx = await anonymousPhone(browser, baseURL);
  await ctx.grantPermissions(['geolocation'], { origin: baseURL });
  await ctx.setGeolocation({ latitude: 34.588628, longitude: -86.0807196, accuracy: 5 }); // hole 1 tee (T16)
  const page = await ctx.newPage();
  await page.goto(`/c/${code}`);
  const gps = page.getByRole('region', { name: 'GPS' });
  await gps.getByRole('button', { name: /GPS distance to the green/ }).click();
  await expect(gps.getByTestId('gps-yards')).toHaveText('358');
  await expect(gps).toContainText('Plays like 354 · ±5 yds');
  await expect(gps).toContainText('© OpenStreetMap contributors (ODbL 1.0) via OpenGolfAPI');

  // Walk halfway down the fairway: half the distance, half the drop left.
  await ctx.setGeolocation({ latitude: (34.588628 + 34.5897823) / 2, longitude: (-86.0807196 + -86.0774341) / 2, accuracy: 5 });
  await expect(gps.getByTestId('gps-yards')).toHaveText('179');
  await expect(gps).toContainText('Plays like 177');
  if (shots) await page.screenshot({ path: `${shots}/gps-card.png` });

  // Still on after a reload; far away it says so.
  await ctx.setGeolocation({ latitude: 34.7304, longitude: -86.5861, accuracy: 5 });
  await page.reload();
  await expect(gps).toContainText('Not on hole 1 yet. Tee to green 358 yds.');
  await gps.getByRole('button', { name: 'GPS off' }).click();
  await expect(gps.getByRole('button', { name: /GPS distance to the green/ })).toBeVisible();

  // A course with no map: no GPS box.
  const { data: other } = await admin.from('tees').select('id').neq('course_id', lake!.id).limit(1).single();
  await admin.from('rounds').update({ tee_id: other!.id }).eq('id', round!.id);
  await page.reload();
  await expect(page.getByRole('heading', { name: /Hole/ }).first()).toBeVisible();
  await expect(page.getByRole('region', { name: 'GPS' })).toHaveCount(0);
});
