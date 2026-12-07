import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('round shamble: two teams, Stableford, drives, 4-club rule, settle up, then one team', async ({ browser }) => {
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const holes = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const { data: evan } = await admin.from('players').select('id, name').eq('email', 'player05@example.test').single();
  const { data: r } = await admin.from('casual_rounds').insert({ created_by: evan!.id, tee_id: tee!.id, play_date: '2026-12-06', holes: 18 }).select('id').single();
  const { data: rps } = await admin.from('casual_round_players').insert([
    { round_id: r!.id, player_id: evan!.id, position: 1, course_handicap: 4 },
    { round_id: r!.id, guest_name: 'Pat', position: 2 },
    { round_id: r!.id, guest_name: 'Dana', position: 3 },
    { round_id: r!.id, guest_name: 'Sam', position: 4 },
  ]).select('id, player_id, guest_name');
  const id = (n: string | null) => rps!.find((x) => (n ? x.guest_name === n : !!x.player_id))!.id;
  // Holes 1–2: Evan birdies both; everyone else par. Gross Stableford: team 1 4+4, team 2 2+2.
  await admin.from('casual_scores').insert((['evan', 'Pat', 'Dana', 'Sam'] as const).flatMap((who) =>
    holes.slice(0, 2).map((h) => ({ round_player_id: id(who === 'evan' ? null : who), hole: h.number, gross: h.par - (who === 'evan' ? 1 : 0) }))));

  const p = await (await phoneAs(browser, baseURL, 'player05@example.test')).newPage();
  await p.goto(`/rounds/${r!.id}`);
  await p.getByRole('button', { name: 'Play shamble' }).click();
  const setup = p.getByRole('region', { name: 'Shamble' });
  await expect(setup.getByRole('button', { name: 'Two teams' })).toHaveAttribute('aria-pressed', 'true');
  await expect(setup.getByLabel('Birdie')).toHaveValue('4');
  await expect(setup.getByLabel('Share of handicap (%)')).toHaveValue('75');
  await setup.getByRole('button', { name: 'Gross' }).click();
  await setup.getByRole('button', { name: 'Minimum each' }).click();
  await setup.getByLabel('Drives each player needs').fill('4');
  await setup.getByRole('button', { name: '4 clubs' }).click();
  await setup.getByRole('button', { name: 'A point' }).click();
  await setup.getByLabel('Dollars', { exact: true }).fill('1');
  if (shots) {
    await p.addStyleTag({ content: flow });
    await setup.screenshot({ path: `${shots}/round-shamble-setup.png` });
  }
  await setup.getByRole('button', { name: 'Start shamble' }).click();

  const board = p.getByTestId('shamble');
  await expect(board).toContainText('4-club rule');
  await p.getByRole('button', { name: /^Hole 1(,|$)/ }).click();
  await board.getByLabel('Team 1 drive used').selectOption({ label: evan!.name });
  await board.getByLabel('Team 2 drive used').selectOption({ label: 'Dana' });
  await expect(board.getByRole('list', { name: 'Shamble teams' })).toContainText('8 pts');
  await expect(board.getByTestId('shamble-state')).toHaveText('Team 1 leads by 4 points');
  await expect(board.getByLabel('Drives used')).toContainText(`${evan!.name} 1 · Pat 0`);
  await expect(board.getByLabel('Settle up')).toContainText(`pays ${evan!.name} $4`);
  if (shots) await board.screenshot({ path: `${shots}/round-shamble-board.png` });

  await expect.poll(async () => (await admin.from('casual_round_games').select('settings').eq('round_id', r!.id).eq('kind', 'shamble').single()).data?.settings)
    .toMatchObject({ driveUsed: { 'A:1': id(null), 'B:1': id('Dana') }, minDrives: 4, fourClub: true, money: 'point', counts: 'gross' });

  // One team against the course, total strokes: drives picked stay.
  await board.getByRole('button', { name: 'Change' }).click();
  await setup.getByRole('button', { name: 'One team' }).click();
  await setup.getByRole('button', { name: 'Total strokes' }).click();
  await setup.getByRole('button', { name: 'Save' }).click();
  await expect(board.getByRole('list', { name: 'Shamble teams' })).toContainText(`(-2)`);
  await expect(board.getByTestId('shamble-state')).toHaveCount(0);
  if (shots) await board.screenshot({ path: `${shots}/round-shamble-one-team.png` });
});
