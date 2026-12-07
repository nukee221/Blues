import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { chooseCourse } from './support/course';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());

test('full stats on the card: putt lengths, misses, penalty types, bunkers; Simple hides them and is remembered', async ({ browser }) => {
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const holes = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const h1 = holes[0]!;
  const { data: me } = await admin.from('players').select('id, name').eq('email', 'player10@example.test').single();
  const { data: r } = await admin.from('casual_rounds').insert({ created_by: me!.id, tee_id: tee!.id, play_date: today(), holes: 18 }).select('id').single();
  const { data: rp } = await admin.from('casual_round_players').insert({ round_id: r!.id, player_id: me!.id, position: 1, course_handicap: 12 }).select('id').single();

  const p = await (await phoneAs(browser, baseURL, 'player10@example.test')).newPage();
  await p.goto(`/rounds/${r!.id}`);
  await p.getByRole('button', { name: `${me!.name} plus one` }).click();
  await p.getByRole('button', { name: `${me!.name} plus one` }).click(); // bogey
  const panel = p.getByTestId('hole-stats');
  await expect(panel.getByRole('button', { name: 'Full stats' })).toHaveAttribute('aria-pressed', 'true');
  await panel.getByRole('button', { name: '2 putts' }).click();
  await panel.getByRole('button', { name: 'First putt 20–30 feet' }).click();
  await panel.getByLabel('Putt made in feet').fill('4');
  if (h1.par >= 4) await panel.getByRole('button', { name: 'Fairway missed short' }).click();
  await panel.getByRole('button', { name: 'Green missed left' }).click();
  await panel.getByRole('button', { name: 'Add a penalty: Out of bounds' }).click();
  await panel.getByRole('button', { name: 'Add a penalty: Water' }).click();
  await expect(panel.getByTestId('penalty-list')).toHaveText('OB, Water');
  await panel.getByRole('button', { name: 'In a fairway bunker' }).click();
  await panel.getByRole('button', { name: 'In a greenside bunker' }).click();
  await expect(panel.getByRole('group', { name: 'Sand save' })).toBeVisible();
  await panel.getByRole('button', { name: 'Up and down: no' }).click();
  if (shots) {
    await p.addStyleTag({ content: flow });
    await p.getByRole('region', { name: 'Hole 1' }).locator('li').first().screenshot({ path: `${shots}/score-entry-full.png` });
  }
  await expect.poll(async () => (await admin.from('casual_scores').select('putts, first_putt, made_putt, fairway, green, penalty_types, penalties, fairway_bunker, sand, up_down').eq('round_player_id', rp!.id).eq('hole', h1.number).maybeSingle()).data)
    .toMatchObject({ putts: 2, first_putt: 25, made_putt: 4, green: 'left', penalty_types: ['ob', 'water'], penalties: 2, fairway_bunker: true, sand: true, up_down: false, ...(h1.par >= 4 ? { fairway: 'short' } : {}) });

  // Simple: putts only, and it's remembered.
  await panel.getByRole('button', { name: 'Simple' }).click();
  await expect(panel.getByRole('group', { name: 'Green' })).toHaveCount(0);
  await expect(panel.getByRole('group', { name: 'Putts' })).toBeVisible();
  if (shots) await p.getByRole('region', { name: 'Hole 1' }).locator('li').first().screenshot({ path: `${shots}/score-entry-simple.png` });
  await expect.poll(async () => (await admin.from('players').select('score_entry').eq('id', me!.id).single()).data?.score_entry).toBe('simple');
  await p.reload();
  await p.getByRole('button', { name: /^Hole 1, scored/ }).click();
  await expect(p.getByTestId('hole-stats').getByRole('button', { name: 'Simple' })).toHaveAttribute('aria-pressed', 'true');

  // My stats shows the new numbers once the round is finished.
  await admin.from('casual_scores').insert(holes.slice(1).map((h) => ({ round_player_id: rp!.id, hole: h.number, gross: h.par })));
  await admin.from('casual_rounds').update({ finished_at: new Date().toISOString() }).eq('id', r!.id);
  await p.goto('/stats');
  await expect(p.getByTestId('penalty-types')).toHaveText('Penalties: Out of bounds 1 · Water 1');
  await expect(p.getByRole('region', { name: 'Putting' })).toContainText('25 ft');
});

test('a past round: practice, the whole card at once, counts for stats only', async ({ browser }) => {
  const { data: me } = await admin.from('players').select('id, name').eq('email', 'player11@example.test').single();
  const p = await (await phoneAs(browser, baseURL, 'player11@example.test')).newPage();
  await p.goto('/rounds/new');
  await chooseCourse(p, 'Cherokee Ridge Country Club');
  await p.locator('input[type="date"]').fill('2026-11-15');
  await expect(p.getByRole('button', { name: 'Whole card' })).toHaveAttribute('aria-pressed', 'true');
  await p.getByRole('button', { name: 'Practice' }).click();
  await p.getByLabel('Guest’s name').fill('Lou');
  await p.getByRole('button', { name: 'Add', exact: true }).last().click();
  if (shots) {
    await p.addStyleTag({ content: flow });
    await p.screenshot({ path: `${shots}/score-entry-start.png`, fullPage: true });
  }
  await p.getByRole('button', { name: 'Enter scores' }).click();
  await expect(p.getByRole('table', { name: 'Whole card' })).toBeVisible();
  await p.getByRole('button', { name: 'Add my putts' }).click();
  for (let h = 1; h <= 18; h++) {
    await p.getByLabel(`${me!.name} hole ${h}`, { exact: true }).fill('5');
    await p.getByLabel(`Lou hole ${h}`, { exact: true }).fill('6');
    await p.getByLabel(`My putts hole ${h}`, { exact: true }).fill('2');
  }
  await expect(p.getByTestId(`whole-total-${me!.name.split(' ')[0]}`)).toContainText('90');
  if (shots) await p.screenshot({ path: `${shots}/score-entry-whole-card.png`, fullPage: true });
  await p.getByRole('button', { name: 'Save and finish' }).click();
  await expect(p.getByTestId('practice-note')).toBeVisible();
  await expect(p.getByText('finished', { exact: false }).first()).toBeVisible();

  const { data: r } = await admin.from('casual_rounds').select('id, practice, finished_at, weather').eq('created_by', me!.id).eq('play_date', '2026-11-15').single();
  expect(r).toMatchObject({ practice: true, weather: null });
  expect(r!.finished_at).not.toBeNull();

  // Stats yes (marked practice); the feed and trophy room no.
  await p.goto('/stats');
  await expect(p.getByRole('region', { name: 'Recent rounds' })).toContainText('(practice)');
  const mine = () => p.getByTestId('feed-item').filter({ hasText: me!.name }).filter({ hasText: 'Nov 15' });
  await p.goto('/feed');
  await expect(p.getByRole('heading', { name: 'Feed' })).toBeVisible();
  await expect(mine()).toHaveCount(0);
  // Not practice any more: now it counts.
  await p.goto(`/rounds/${r!.id}`);
  await p.getByRole('button', { name: 'Practice round ✓' }).click();
  await expect(p.getByTestId('practice-note')).toHaveCount(0);
  await expect.poll(async () => (await admin.from('casual_rounds').select('practice').eq('id', r!.id).single()).data?.practice).toBe(false);
  await p.goto('/feed');
  await expect(mine()).toHaveCount(1);
});
