import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('round best ball: teams picked or random, best 1 or 2 balls, match play or total, settle up', async ({ browser }) => {
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const holes = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const { data: evan } = await admin.from('players').select('id, name').eq('email', 'player05@example.test').single();

  // Evan and Dana par every hole; Pat and Sam bogey every hole, but Pat birdies 5.
  const { data: r } = await admin.from('casual_rounds').insert({ created_by: evan!.id, tee_id: tee!.id, play_date: '2026-12-06', holes: 18 }).select('id').single();
  const { data: rps } = await admin.from('casual_round_players').insert([
    { round_id: r!.id, player_id: evan!.id, position: 1, course_handicap: 4 },
    { round_id: r!.id, guest_name: 'Pat', position: 2 },
    { round_id: r!.id, guest_name: 'Dana', position: 3 },
    { round_id: r!.id, guest_name: 'Sam', position: 4 },
  ]).select('id, player_id, guest_name');
  const id = (n: string | null) => rps!.find((x) => (n ? x.guest_name === n : !!x.player_id))!.id;
  const off: Record<string, (h: number) => number> = { evan: () => 0, Pat: (h) => (h === 5 ? -1 : 1), Dana: () => 0, Sam: () => 1 };
  await admin.from('casual_scores').insert(
    (['evan', 'Pat', 'Dana', 'Sam'] as const).flatMap((who) => holes.map((h) => ({ round_player_id: id(who === 'evan' ? null : who), hole: h.number, gross: h.par + off[who]!(h.number) }))),
  );

  const p = await (await phoneAs(browser, baseURL, 'player05@example.test')).newPage();
  await p.goto(`/rounds/${r!.id}`);
  await p.getByRole('button', { name: 'Play best ball' }).click();
  const setup = p.getByRole('region', { name: 'Best ball' });
  // Random teams make two even teams; then the group picks: Evan & Pat v Dana & Sam.
  await setup.getByRole('button', { name: 'Pick random teams' }).click();
  await expect(setup.getByRole('button', { name: 'Team 1', pressed: true })).toHaveCount(2);
  for (const [who, team] of [[evan!.name, 'Team 1'], ['Pat', 'Team 1'], ['Dana', 'Team 2'], ['Sam', 'Team 2']] as const) {
    await setup.getByRole('group', { name: `${who}’s team` }).getByRole('button', { name: team }).click();
  }
  await setup.getByRole('button', { name: 'Gross' }).click();
  await setup.getByLabel('Dollars a player').fill('5');
  if (shots) {
    await p.addStyleTag({ content: flow });
    await setup.screenshot({ path: `${shots}/round-best-ball-setup.png` });
  }
  await setup.getByRole('button', { name: 'Start best ball' }).click();

  // Best ball, match play: Pat's birdie on 5 is the only hole won.
  const board = p.getByTestId('best-ball');
  await expect(board).toContainText('Best ball · match play · gross · $5 a player');
  await expect(board.getByTestId('best-ball-state')).toHaveText('Team 1 is 1 up');
  const settle = board.getByLabel('Settle up');
  await expect(settle.getByRole('listitem')).toHaveCount(2);
  await expect(settle).toContainText('Dana pays');
  await expect(settle).toContainText('Sam pays');
  if (shots) await board.screenshot({ path: `${shots}/round-best-ball-board.png` });

  // Best 2 balls, total score, points only: Team 1 160, Team 2 162.
  await board.getByRole('button', { name: 'Change' }).click();
  await setup.getByRole('button', { name: 'Best 2 balls' }).click();
  await setup.getByRole('button', { name: 'Total score' }).click();
  await setup.getByLabel('Dollars a player').fill('0');
  await setup.getByRole('button', { name: 'Save' }).click();
  await expect(board.getByTestId('best-ball-state')).toHaveText('Team 1 leads by 2');
  await expect(board).toContainText('160');
  await expect(board).toContainText('162');
  await expect(board.getByLabel('Settle up')).toContainText('Team 1 wins');
  const { data: g } = await admin.from('casual_round_games').select('settings').eq('round_id', r!.id).eq('kind', 'best_ball').single();
  expect(g!.settings).toMatchObject({ balls: 2, format: 'total', teams: { [id(null)]: 'A', [id('Pat')]: 'A', [id('Dana')]: 'B', [id('Sam')]: 'B' } });
});
