import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('round skins: carry-over asked at setup, gross, a set amount a skin or a pot, settle up', async ({ browser }) => {
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const holes = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const { data: evan } = await admin.from('players').select('id, name').eq('email', 'player05@example.test').single();

  // Evan pars every hole; Pat pars too but birdies 3; Dana bogeys everything but birdies 18.
  const { data: r } = await admin.from('casual_rounds').insert({ created_by: evan!.id, tee_id: tee!.id, play_date: '2026-12-06', holes: 18 }).select('id').single();
  const { data: rps } = await admin.from('casual_round_players').insert([
    { round_id: r!.id, player_id: evan!.id, position: 1, course_handicap: 4 },
    { round_id: r!.id, guest_name: 'Pat', position: 2 },
    { round_id: r!.id, guest_name: 'Dana', position: 3 },
  ]).select('id, player_id, guest_name');
  const id = (n: string | null) => rps!.find((x) => (n ? x.guest_name === n : !!x.player_id))!.id;
  await admin.from('casual_scores').insert([
    ...holes.map((h) => ({ round_player_id: id(null), hole: h.number, gross: h.par })),
    ...holes.map((h) => ({ round_player_id: id('Pat'), hole: h.number, gross: h.par - (h.number === 3 ? 1 : 0) })),
    ...holes.map((h) => ({ round_player_id: id('Dana'), hole: h.number, gross: h.par + (h.number === 18 ? -1 : 1) })),
  ]);

  const p = await (await phoneAs(browser, baseURL, 'player05@example.test')).newPage();
  await p.goto(`/rounds/${r!.id}`);
  await p.getByRole('button', { name: 'Play skins' }).click();
  const setup = p.getByRole('region', { name: 'Skins' });
  await expect(setup.getByRole('button', { name: 'Carry over' })).toHaveAttribute('aria-pressed', 'true');
  await setup.getByRole('button', { name: 'Gross' }).click();
  await expect(setup.getByText('Strokes for net')).toHaveCount(0);
  await setup.getByLabel('Dollars a skin').fill('1');
  if (shots) {
    await p.addStyleTag({ content: flow });
    await setup.screenshot({ path: `${shots}/round-skins-setup.png` });
  }
  await setup.getByRole('button', { name: 'Start skins' }).click();

  // Carry over: 1–2 tie and carry; Pat's birdie on 3 wins 3; 4–17 carry; Dana's birdie on 18 wins 15.
  const board = p.getByTestId('skins');
  await expect(board).toContainText('Gross · ties carry over · $1 a skin');
  await expect(board.getByRole('list', { name: 'Skins won' })).toHaveText(/Dana\s*15\s*Pat\s*3\s*Evan Brooks\s*0/);
  await expect(board.getByTestId('skins-holes')).toContainText('3: Pat (3)');
  await expect(board.getByTestId('skins-holes')).toContainText('18: Dana (15)');
  const settle = board.getByLabel('Settle up');
  await expect(settle).toContainText(`${evan!.name} pays Dana $18`);
  await expect(settle).toContainText('Pat pays Dana $9');
  if (shots) await board.screenshot({ path: `${shots}/round-skins-board.png` });

  // Ties lost, $10 each in a pot: Pat and Dana win one skin each and split the $30.
  await board.getByRole('button', { name: 'Change' }).click();
  await setup.getByRole('button', { name: 'Skin is lost' }).click();
  await setup.getByRole('button', { name: 'Pot split by skins' }).click();
  await setup.getByLabel('Each player puts in').fill('10');
  await setup.getByRole('button', { name: 'Save' }).click();
  await expect(board).toContainText('Gross · ties are lost · $10 each in the pot');
  await expect(board.getByRole('list', { name: 'Skins won' })).toHaveText(/(Dana\s*1\s*Pat|Pat\s*1\s*Dana)\s*1\s*Evan Brooks\s*0/);
  await expect(settle).toContainText(`${evan!.name} pays Dana $5`);
  await expect(settle).toContainText(`${evan!.name} pays Pat $5`);
  const { data: g } = await admin.from('casual_round_games').select('stake_cents, settings').eq('round_id', r!.id).eq('kind', 'skins').single();
  expect(g).toMatchObject({ stake_cents: 1000, settings: { counts: 'gross', carryover: false, money: 'pot' } });
});
