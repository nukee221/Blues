import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('round nassau: match or stroke play, presses asked at setup, every pair, settle up', async ({ browser }) => {
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const holes = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const { data: evan } = await admin.from('players').select('id, name').eq('email', 'player05@example.test').single();

  // Pat birdies 1 and 2; Evan birdies 10; everything else is par.
  const { data: r } = await admin.from('casual_rounds').insert({ created_by: evan!.id, tee_id: tee!.id, play_date: '2026-12-06', holes: 18 }).select('id').single();
  const { data: rps } = await admin.from('casual_round_players').insert([
    { round_id: r!.id, player_id: evan!.id, position: 1, course_handicap: 4 },
    { round_id: r!.id, guest_name: 'Pat', position: 2 },
  ]).select('id, player_id');
  const ev = rps!.find((x) => x.player_id)!.id;
  const pat = rps!.find((x) => !x.player_id)!.id;
  await admin.from('casual_scores').insert([
    ...holes.map((h) => ({ round_player_id: ev, hole: h.number, gross: h.par - (h.number === 10 ? 1 : 0) })),
    ...holes.map((h) => ({ round_player_id: pat, hole: h.number, gross: h.par - (h.number <= 2 ? 1 : 0) })),
  ]);

  const p = await (await phoneAs(browser, baseURL, 'player05@example.test')).newPage();
  await p.goto(`/rounds/${r!.id}`);
  await p.getByRole('button', { name: 'Play Nassau' }).click();
  const setup = p.getByRole('region', { name: 'Nassau' });
  await expect(setup.getByRole('button', { name: 'No presses' })).toHaveAttribute('aria-pressed', 'true');
  await setup.getByRole('button', { name: 'Allow presses' }).click();
  await setup.getByRole('button', { name: 'Gross' }).click();
  await setup.getByLabel('Dollars a bet').fill('5');
  if (shots) {
    await p.addStyleTag({ content: flow });
    await setup.screenshot({ path: `${shots}/round-nassau-setup.png` });
  }
  await setup.getByRole('button', { name: 'Start Nassau' }).click();

  // Front: Pat 2 up, which starts a press on 3 (all square); back: Evan 1 up; total: Pat 1 up. Pat wins 2 bets to 1.
  const board = p.getByTestId('nassau');
  await expect(board).toContainText('Match play · gross · presses at 2 down · $5 a bet');
  const match = board.getByLabel(`${evan!.name} v Pat`);
  await expect(match).toContainText('FrontPat 2 up');
  await expect(match).toContainText('Press (3–9)All square');
  await expect(match).toContainText(`Back${evan!.name} 1 up`);
  await expect(match).toContainText('TotalPat 1 up');
  await expect(board.getByLabel('Settle up')).toContainText(`${evan!.name} pays Pat $5`);
  if (shots) await board.screenshot({ path: `${shots}/round-nassau-board.png` });

  // Stroke play, no presses, points only.
  await board.getByRole('button', { name: 'Change' }).click();
  await setup.getByRole('button', { name: 'Stroke play' }).click();
  await setup.getByRole('button', { name: 'No presses' }).click();
  await setup.getByLabel('Dollars a bet').fill('0');
  await setup.getByRole('button', { name: 'Save' }).click();
  await expect(board).toContainText('Stroke play · gross · no presses · points only');
  await expect(match).toContainText('FrontPat 2 strokes');
  await expect(match).not.toContainText('Press');
  await expect(board.getByLabel('Settle up')).toContainText('Pat has won the most bets (2)');
  const { data: g } = await admin.from('casual_round_games').select('stake_cents, settings').eq('round_id', r!.id).eq('kind', 'nassau').single();
  expect(g).toMatchObject({ stake_cents: 0, settings: { format: 'stroke', counts: 'gross', presses: false } });
});
