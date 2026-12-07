import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('stableford: set up with strokes and a stake, net and gross points, own points table, settle up', async ({ browser }) => {
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const holes = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const { data: evan } = await admin.from('players').select('id, name').eq('email', 'player05@example.test').single();

  // Evan (course handicap 4) pars every hole; his guest Pat bogeys every hole.
  const { data: r } = await admin.from('casual_rounds').insert({ created_by: evan!.id, tee_id: tee!.id, play_date: '2026-12-06', holes: 18 }).select('id').single();
  const { data: rps } = await admin.from('casual_round_players').insert([
    { round_id: r!.id, player_id: evan!.id, position: 1, course_handicap: 4 },
    { round_id: r!.id, guest_name: 'Pat', position: 2 },
  ]).select('id, player_id');
  const ev = rps!.find((x) => x.player_id)!.id;
  const pat = rps!.find((x) => !x.player_id)!.id;
  await admin.from('casual_scores').insert([
    ...holes.map((h) => ({ round_player_id: ev, hole: h.number, gross: h.par })),
    ...holes.map((h) => ({ round_player_id: pat, hole: h.number, gross: h.par + 1 })),
  ]);

  const p = await (await phoneAs(browser, baseURL, 'player05@example.test')).newPage();
  await p.goto(`/rounds/${r!.id}`);
  await p.getByRole('button', { name: 'Play Stableford' }).click();
  await expect(p.getByRole('spinbutton', { name: 'Birdie', exact: true })).toHaveValue('3');
  await expect(p.getByRole('spinbutton', { name: evan!.name, exact: true })).toHaveValue('4');
  await p.getByRole('spinbutton', { name: 'Pat', exact: true }).fill('10');
  await p.getByLabel('Dollars a point').fill('1');
  if (shots) {
    await p.addStyleTag({ content: flow });
    await p.getByRole('region', { name: 'Stableford' }).screenshot({ path: `${shots}/stableford-setup.png` });
  }
  await p.getByRole('button', { name: 'Start Stableford' }).click();

  // Net: Evan 36 + 4 net birdies = 40; Pat 10 net pars and 8 bogeys = 28. Gross: 36 and 18.
  const board = p.getByTestId('stableford');
  await expect(board).toContainText('Standard points · net settles up · $1 a point');
  const rows = board.locator('tbody tr');
  await expect(rows.nth(0)).toHaveText(new RegExp(`${evan!.name}\\s*40\\s*36\\s*18`));
  await expect(rows.nth(1)).toHaveText(/Pat\s*28\s*18\s*18/);
  await expect(board.getByLabel('Settle up')).toContainText(`Pat pays ${evan!.name} $12`);
  if (shots) await board.screenshot({ path: `${shots}/stableford-board.png` });

  // The group's own points: birdie worth 4. Evan's net goes to 44; Pat pays $16.
  await board.getByRole('button', { name: 'Change' }).click();
  await p.getByRole('spinbutton', { name: 'Birdie', exact: true }).fill('4');
  await expect(p.getByRole('button', { name: 'Use standard points' })).toBeVisible();
  await p.getByRole('button', { name: 'Save' }).click();
  await expect(board).toContainText('Your own points');
  await expect(rows.nth(0)).toHaveText(new RegExp(`${evan!.name}\\s*44`));
  await expect(board.getByLabel('Settle up')).toContainText(`Pat pays ${evan!.name} $16`);

  // Points only, settling on gross.
  await board.getByRole('button', { name: 'Change' }).click();
  await p.getByRole('button', { name: 'Gross' }).click();
  await p.getByLabel('Dollars a point').fill('0');
  await p.getByRole('button', { name: 'Save' }).click();
  await expect(board).toContainText('gross settles up · points only');
  await expect(board.getByLabel('Settle up')).toContainText(`${evan!.name} wins by points`);
  const { data: g } = await admin.from('casual_round_games').select('kind, stake_cents, settings').eq('round_id', r!.id).single();
  expect(g).toMatchObject({ kind: 'stableford', stake_cents: 0, settings: { counts: 'gross', points: { birdie: 4 }, strokes: { [pat]: 10, [ev]: 4 } } });
});
