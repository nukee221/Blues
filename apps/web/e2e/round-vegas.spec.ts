import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('round Vegas: teams of two, numbers, birdie flip, big scores, points and settle up', async ({ browser }) => {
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
  // Hole 1: all par. Hole 2: Evan birdies (flips Dana and Sam). Hole 3: Sam makes par + 7 (10 or more goes first).
  const over: Record<string, Record<number, number>> = { evan: { 2: -1 }, Sam: { 3: 7 } };
  await admin.from('casual_scores').insert((['evan', 'Pat', 'Dana', 'Sam'] as const).flatMap((who) =>
    holes.slice(0, 3).map((h) => ({ round_player_id: id(who === 'evan' ? null : who), hole: h.number, gross: h.par + (over[who]?.[h.number] ?? 0) }))));

  const p = await (await phoneAs(browser, baseURL, 'player05@example.test')).newPage();
  await p.goto(`/rounds/${r!.id}`);
  await p.getByRole('button', { name: 'Play Vegas' }).click();
  const setup = p.getByRole('region', { name: 'Vegas' });
  await expect(setup.getByRole('button', { name: 'Birdie flips' })).toHaveAttribute('aria-pressed', 'true');
  await expect(setup.getByRole('button', { name: 'Big one first' })).toHaveAttribute('aria-pressed', 'true');
  await setup.getByRole('button', { name: 'Gross' }).click();
  await setup.getByLabel('Dollars a point').fill('0.25');
  if (shots) {
    await p.addStyleTag({ content: flow });
    await setup.screenshot({ path: `${shots}/round-vegas-setup.png` });
  }
  await setup.getByRole('button', { name: 'Start Vegas' }).click();

  const board = p.getByTestId('vegas');
  const par = (n: number) => holes[n - 1]!.par;
  const num = (x: number, y: number) => Number(`${Math.min(x, y)}${Math.max(x, y)}`);
  const h2a = num(par(2) - 1, par(2));
  const h2b = Number(`${par(2)}${par(2)}`);
  const h3b = Number(`${par(3) + 7}${par(3)}`);
  const h3a = Number(`${par(3)}${par(3)}`);
  const total = (h2b - h2a) + (h3b - h3a);
  await expect(board.getByTestId('vegas-holes')).toContainText('1:');
  await expect(board.getByTestId('vegas-holes')).toContainText(`2: ${h2a} v ${h2b} (flipped)`);
  await expect(board.getByTestId('vegas-holes')).toContainText(`3: ${h3a} v ${h3b}`);
  await expect(board.getByRole('list', { name: 'Vegas points' })).toContainText(`+${total}`);
  const settle = board.getByLabel('Settle up');
  await expect(settle).toContainText(`pays ${evan!.name}`);
  if (shots) await board.screenshot({ path: `${shots}/round-vegas-board.png` });

  await expect.poll(async () => (await admin.from('casual_round_games').select('settings, stake_cents').eq('round_id', r!.id).eq('kind', 'vegas').single()).data)
    .toMatchObject({ stake_cents: 25, settings: { flip: 'birdie', big: 'high_first', switch: 'none', counts: 'gross' } });

  // Change: partners every 6 and a cap at 9.
  await board.getByRole('button', { name: 'Change' }).click();
  await setup.getByRole('button', { name: 'Change every 6' }).click();
  await setup.getByRole('button', { name: 'Cap at 9' }).click();
  await setup.getByRole('button', { name: 'Save' }).click();
  await expect(board.getByRole('list', { name: 'Vegas teams' })).toContainText(`Holes 7–12: ${evan!.name} & Dana v Pat & Sam`);
  await expect(board.getByTestId('vegas-holes')).toContainText(`3: ${h3a} v ${Number(`${par(3)}9`)}`);
  if (shots) await board.screenshot({ path: `${shots}/round-vegas-switch.png` });
});
