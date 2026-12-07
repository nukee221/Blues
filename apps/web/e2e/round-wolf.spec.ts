import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { chooseCourse } from './support/course';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('round wolf: order, partner, lone and blind wolf, points and settle up', async ({ browser }) => {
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
  // Holes 1–3: Evan birdies 1, Dana birdies 3, everything else par.
  const birdie: Record<string, number> = { evan: 1, Dana: 3 };
  await admin.from('casual_scores').insert((['evan', 'Pat', 'Dana', 'Sam'] as const).flatMap((who) =>
    holes.slice(0, 3).map((h) => ({ round_player_id: id(who === 'evan' ? null : who), hole: h.number, gross: h.par - (birdie[who] === h.number ? 1 : 0) }))));

  const p = await (await phoneAs(browser, baseURL, 'player05@example.test')).newPage();
  await p.goto(`/rounds/${r!.id}`);
  await p.getByRole('button', { name: 'Play wolf' }).click();
  const setup = p.getByRole('region', { name: 'Wolf' });
  await expect(setup.getByRole('list', { name: 'Wolf order' })).toHaveText(new RegExp(`1\\. ${evan!.name}\\s*2\\. Pat`));
  await expect(setup.getByRole('button', { name: 'Allow blind wolf' })).toHaveAttribute('aria-pressed', 'true');
  await setup.getByRole('button', { name: 'Gross' }).click();
  await setup.getByLabel('Dollars a point').fill('1');
  if (shots) {
    await p.addStyleTag({ content: flow });
    await setup.screenshot({ path: `${shots}/round-wolf-setup.png` });
  }
  await setup.getByRole('button', { name: 'Start wolf' }).click();

  const board = p.getByTestId('wolf');
  const pick = board.getByRole('group', { name: 'The wolf’s pick' });
  // Hole 1: Evan is the wolf and takes Pat; Evan's birdie wins it (+2 each, Dana and Sam −2).
  await p.getByRole('button', { name: /^Hole 1(,|$)/ }).click();
  await expect(board.getByTestId('wolf-now')).toHaveText(`Hole 1: ${evan!.name} is the wolf`);
  await pick.getByRole('button', { name: 'Partner: Pat' }).click();
  // Hole 2: Pat goes lone wolf; all pars, halved.
  await p.getByRole('button', { name: /^Hole 2(,|$)/ }).click();
  await expect(board.getByTestId('wolf-now')).toHaveText('Hole 2: Pat is the wolf');
  await pick.getByRole('button', { name: 'Lone wolf ×2' }).click();
  // Hole 3: Dana goes blind and birdies: ×3 from each of the other three.
  await p.getByRole('button', { name: /^Hole 3(,|$)/ }).click();
  await pick.getByRole('button', { name: 'Blind wolf ×3' }).click();
  await expect(board.getByRole('list', { name: 'Wolf points' })).toHaveText(new RegExp(`Dana\\s*\\+7.*Sam\\s*-5`));
  await expect(board.getByTestId('wolf-holes')).toContainText('2: Pat lone wolf (×2), halved');
  const settle = board.getByLabel('Settle up');
  await expect(settle).toContainText('Sam pays Dana $5');
  await expect(settle).toContainText(`${evan!.name} pays Dana $1`);
  await expect(settle).toContainText('Pat pays Dana $1');
  if (shots) await board.screenshot({ path: `${shots}/round-wolf-board.png` });

  // The picks are saved for the other phones.
  await expect.poll(async () => (await admin.from('casual_round_games').select('settings').eq('round_id', r!.id).eq('kind', 'wolf').single()).data?.settings)
    .toMatchObject({ picks: { '1': id('Pat'), '2': 'lone', '3': 'blind' }, counts: 'gross', blind: true, lastPlaceWolf: false });
});

test('a round can have 5 players, and wolf is offered', async ({ browser }) => {
  const p = await (await phoneAs(browser, baseURL, 'player05@example.test')).newPage();
  await p.goto('/rounds/new');
  await chooseCourse(p, 'Cherokee Ridge Country Club');
  for (const g of ['Ava', 'Ben', 'Cal', 'Dee']) {
    await p.getByLabel('Guest’s name').fill(g);
    await p.getByRole('button', { name: 'Add', exact: true }).last().click();
    await expect(p.getByText(`${g} (guest)`)).toBeVisible();
  }
  await expect(p.getByLabel('Guest’s name')).toHaveCount(0);
  await p.getByRole('button', { name: 'Tee off' }).click();
  await expect(p.getByRole('heading', { name: 'Hole 1' })).toBeVisible();
  await expect(p.getByRole('button', { name: 'Play wolf' })).toBeVisible();
});
