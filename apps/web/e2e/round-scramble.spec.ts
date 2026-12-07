import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('round scramble: teams of any size with people added by name, drives tracked, team scores, against par for one team', async ({ browser }) => {
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const holes = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const { data: evan } = await admin.from('players').select('id, name').eq('email', 'player05@example.test').single();
  const { data: r } = await admin.from('casual_rounds').insert({ created_by: evan!.id, tee_id: tee!.id, play_date: '2026-12-06', holes: 18 }).select('id').single();
  await admin.from('casual_round_players').insert([
    { round_id: r!.id, player_id: evan!.id, position: 1, course_handicap: 4 },
    { round_id: r!.id, guest_name: 'Pat', position: 2 },
  ]);

  const p = await (await phoneAs(browser, baseURL, 'player05@example.test')).newPage();
  await p.goto(`/rounds/${r!.id}`);
  await p.getByRole('button', { name: 'Play a scramble' }).click();
  const setup = p.getByRole('region', { name: 'Scramble' });
  // Team 1 is the round's players; Team 2 is three people from another group, typed in.
  await setup.getByRole('button', { name: 'Add a team' }).click();
  for (const [name, hcp] of [['Dana', '10'], ['Sam', '18'], ['Lee', '6']] as const) {
    await setup.getByLabel('Add a player to Team 2').fill(name);
    await setup.getByLabel('New player’s handicap for Team 2').fill(hcp);
    await setup.getByRole('button', { name: 'Add', exact: true }).nth(1).click();
  }
  await expect(setup.getByRole('group', { name: 'Team 2' }).getByRole('listitem')).toHaveCount(3);
  await setup.getByRole('button', { name: 'Minimum drives each' }).click();
  await setup.getByLabel('Drives each player needs').fill('2');
  await setup.getByLabel('Dollars a player').fill('6');
  if (shots) {
    await p.addStyleTag({ content: flow });
    await setup.screenshot({ path: `${shots}/round-scramble-setup.png` });
  }
  await setup.getByRole('button', { name: 'Start scramble' }).click();

  // Hole 1: Team 1 makes par off Evan's drive; Team 2 birdies off Dana's.
  const board = p.getByTestId('scramble');
  await expect(board).toContainText('Gross · total score · 2 drives each · $6 a player');
  const par1 = holes[0]!.par;
  await board.getByRole('button', { name: 'Team 1 plus one' }).click();
  await expect(board.getByLabel('Team 1 score')).toHaveText(String(par1));
  await board.getByLabel('Team 1 drive used').selectOption({ label: evan!.name });
  await board.getByRole('button', { name: 'Team 2 plus one' }).click();
  await board.getByRole('button', { name: 'Team 2 minus one' }).click();
  await expect(board.getByLabel('Team 2 score')).toHaveText(String(par1 - 1));
  await board.getByLabel('Team 2 drive used').selectOption({ label: 'Dana' });
  const standings = board.getByRole('table', { name: 'Scramble standings' });
  await expect(standings.locator('tbody tr').first()).toContainText('Team 2');
  await expect(standings.locator('tbody tr').first()).toContainText('-1');
  await expect(board.getByLabel('Drives used')).toContainText('Dana 1 · Sam 0 · Lee 0');
  // Losers pay $6 each, split among the three winners: $12 in all.
  await expect(board.getByLabel('Settle up')).toContainText(`${evan!.name} pays`);
  await expect(board.getByLabel('Settle up')).toContainText('Pat pays');
  if (shots) await board.screenshot({ path: `${shots}/round-scramble-board.png` });

  // The rest of the round goes in (par everywhere); a scramble-only round can finish.
  const { data: g } = await admin.from('casual_round_games').select('id').eq('round_id', r!.id).eq('kind', 'scramble').single();
  await expect.poll(async () => (await admin.from('casual_game_scores').select('hole').eq('game_id', g!.id)).data?.length).toBe(2);
  await admin.from('casual_game_scores').insert([0, 1].flatMap((team) => holes.slice(1).map((h) => ({ game_id: g!.id, team, hole: h.number, score: h.par }))));
  await p.reload();
  await expect(p.getByRole('button', { name: 'Finish round', exact: true })).toBeEnabled();
  await expect(board.getByLabel('Settle up')).toContainText('pays');

  // One team plays against par: no money, no settle up.
  await board.getByRole('button', { name: 'Change' }).click();
  await setup.getByRole('button', { name: 'Remove team' }).nth(1).click();
  await expect(setup.getByRole('group', { name: 'Team 1' }).getByRole('listitem')).toHaveCount(5);
  await setup.getByRole('button', { name: 'Save' }).click();
  await expect(board).toContainText('Gross · against par · 2 drives each');
  await expect(board.getByLabel('Settle up')).toHaveCount(0);
  await expect(standings.locator('tbody tr')).toHaveCount(1);
  await expect(standings).toContainText('E');
});
