import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('Ryder Cup setup: format, Red and Blue captains, first pick and season points saved on the event', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: players } = await admin.from('players').select('id, name').order('email').limit(4);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Ryder Cup', event_type: 'regular', format: 'stroke', status: 'draft', handicap_mode: 'net', registration_deadline: '2027-08-01T17:00:00Z' }).select('id').single();
  await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-08-14', kind: 'stroke' });

  const boss = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await boss.goto(`/admin/events/${ev!.id}`);
  await boss.getByText('Edit event details').click(); // folded since 2026-12-14
  await boss.getByLabel('Format').selectOption('ryder_cup');
  await expect(boss.getByLabel('Individual or teams')).toHaveCount(0);
  await expect(boss.getByLabel('Handicap mode')).toHaveValue('gross');
  await boss.getByLabel('Red captain').selectOption(players![1]!.id);
  await boss.getByLabel('Blue captain').selectOption(players![2]!.id);
  await boss.getByLabel('First pick in the draft').selectOption('blue');
  await boss.getByLabel('Season points per match point').fill('25');
  await boss.getByLabel('Bonus for each winner').fill('50');
  if (process.env.SHOT_DIR) {
    await boss.addStyleTag({ content: '.app-dock { position: static !important; }' });
    await boss.getByRole('region', { name: 'Ryder Cup: Red v Blue' }).screenshot({ path: `${process.env.SHOT_DIR}/ryder-setup.png` });
  }
  await boss.getByRole('button', { name: 'Save event' }).click();
  await expect.poll(async () => (await admin.from('events').select('format, event_type, handicap_mode, rc_red_captain, rc_blue_captain, rc_first_pick, rc_points_per_point, rc_winner_bonus').eq('id', ev!.id).single()).data).toEqual({
    format: 'ryder_cup', event_type: 'ryder_cup', handicap_mode: 'gross',
    rc_red_captain: players![1]!.id, rc_blue_captain: players![2]!.id, rc_first_pick: 'blue', rc_points_per_point: 25, rc_winner_bonus: 50,
  });
  await boss.reload();
  await expect(boss.getByLabel('Format')).toHaveValue('ryder_cup');
  await expect(boss.getByLabel('Red captain')).toHaveValue(players![1]!.id);
});

test('Ryder Cup draft room: the commissioner starts it, the captain on the clock picks, everyone sees the board', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: players } = await admin.from('players').select('id, name, email').order('email').limit(8);
  const byEmail = (e: string) => players!.find((p) => p.email === e)!;
  // Players 1–3 are commissioners (they may pick for any team): the captains are regular players.
  const red = byEmail('player04@example.test');
  const blue = byEmail('player05@example.test');
  const { data: ev } = await admin.from('events').insert({
    season_id: season!.id, name: 'Ryder Cup Draft', event_type: 'ryder_cup', format: 'ryder_cup', status: 'registration_closed', handicap_mode: 'gross',
    rc_red_captain: red.id, rc_blue_captain: blue.id, rc_first_pick: 'blue', rc_points_per_point: 25, rc_winner_bonus: 50,
  }).select('id').single();
  await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-08-14', kind: 'stroke' });
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id })));

  const boss = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await boss.goto(`/events/${ev!.id}`);
  await boss.getByRole('link', { name: 'Draft room' }).click();
  await boss.getByRole('button', { name: 'Start draft' }).click();
  await expect(boss.getByRole('status')).toContainText('Pick 1: Blue');

  const captain = await (await phoneAs(browser, baseURL, 'player05@example.test')).newPage();
  await captain.goto(`/events/${ev!.id}/draft`);
  await expect(captain.getByRole('status')).toContainText('your pick');
  await expect(captain.getByRole('region', { name: 'Red team' })).toContainText(red.name); // names readable by a regular player
  await expect(captain.getByRole('region', { name: 'Red team' })).toContainText('Index'); // handicaps in the team lists
  const first = captain.getByRole('region', { name: 'Available players' }).getByRole('listitem').first();
  const picked = (await first.locator('span.block').first().textContent())!.trim();
  await first.getByRole('button', { name: 'Pick' }).click();
  await expect(captain.getByRole('region', { name: 'Blue team' })).toContainText(picked);
  await expect(captain.getByRole('status')).toContainText('Pick 2: Red');
  await expect(captain.getByRole('button', { name: 'Pick' })).toHaveCount(0); // not Blue's turn now
  if (process.env.SHOT_DIR) {
    await captain.addStyleTag({ content: '.app-dock { position: static !important; }' });
    await captain.screenshot({ path: `${process.env.SHOT_DIR}/ryder-draft.png`, fullPage: true });
  }
});

test('Ryder Cup lineups: Blue sends a pair; the Red captain sees it and answers with the singles', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: players } = await admin.from('players').select('id, name, email').order('email').limit(8);
  const byEmail = (e: string) => players!.find((p) => p.email === e)!;
  const red = byEmail('player04@example.test');
  const blue = byEmail('player05@example.test');
  const { data: ev } = await admin.from('events').insert({
    season_id: season!.id, name: 'Ryder Cup Lineups', event_type: 'ryder_cup', format: 'ryder_cup', status: 'registration_closed', handicap_mode: 'gross',
    rc_red_captain: red.id, rc_blue_captain: blue.id, rc_first_pick: 'blue', rc_points_per_point: 25, rc_winner_bonus: 50,
  }).select('id').single();
  await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-08-14', kind: 'stroke' });
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  // A finished draft: 4 v 4.
  const others = players!.filter((p) => p.id !== red.id && p.id !== blue.id);
  await admin.from('ryder_picks').insert([
    { event_id: ev!.id, player_id: red.id, team: 'red', pick_no: 0 }, { event_id: ev!.id, player_id: blue.id, team: 'blue', pick_no: 0 },
    ...others.map((p, i) => ({ event_id: ev!.id, player_id: p.id, team: [1, 4, 5].includes(i + 1) ? 'blue' : 'red', pick_no: i + 1 })),
  ]);

  const bc = await (await phoneAs(browser, baseURL, 'player05@example.test')).newPage();
  await bc.goto(`/events/${ev!.id}`);
  await bc.getByRole('link', { name: 'Lineups' }).click();
  await expect(bc.getByRole('status')).toContainText('Tee time 1: Blue sends a pair · your turn');
  await bc.getByLabel('Player 1').selectOption({ index: 1 });
  await bc.getByLabel('Player 2').selectOption({ index: 1 });
  await bc.getByRole('button', { name: 'Send this pair' }).click();
  await expect(bc.getByRole('status')).toContainText('Tee time 1: Red answers');

  const rc = await (await phoneAs(browser, baseURL, 'player04@example.test')).newPage();
  await rc.goto(`/events/${ev!.id}/lineups`);
  await expect(rc.getByRole('region', { name: 'Tee time 1' })).toContainText('To answer');
  await expect(rc.getByRole('region', { name: 'Tee time 1' })).toContainText(/\(\+?\d+(\.\d)?\)/); // handicaps next to names
  await expect(rc.getByLabel('Singles v first player')).toBeVisible();
  if (process.env.SHOT_DIR) {
    await rc.addStyleTag({ content: '.app-dock { position: static !important; }' });
    await rc.screenshot({ path: `${process.env.SHOT_DIR}/ryder-lineups.png`, fullPage: true });
  }
  await rc.getByLabel('Singles v first player').selectOption({ index: 1 });
  await rc.getByLabel('Singles v second player').selectOption({ index: 1 });
  await rc.getByRole('button', { name: 'Send the answer' }).click();
  await expect(rc.getByRole('region', { name: 'Tee time 1' })).toContainText('Singles 13–18');
  await expect(rc.getByRole('status')).toContainText('Tee time 2: Blue sends a pair');
});

test('6-6-6 card: Red and Blue on the card, the four matches live, and the tee time points', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').limit(1).single();
  const pars = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const { data: players } = await admin.from('players').select('id, name, email').order('email').limit(4);
  const [r1, r2, b1, b2] = players!; // player01 (a commissioner) is r1
  const { data: ev } = await admin.from('events').insert({
    season_id: season!.id, name: 'Ryder Cup Card', event_type: 'ryder_cup', format: 'ryder_cup', status: 'in_progress', handicap_mode: 'gross',
    rc_red_captain: r1!.id, rc_blue_captain: b1!.id, rc_first_pick: 'red', rc_points_per_point: 25, rc_winner_bonus: 50,
  }).select('id').single();
  const { data: round } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-08-14', kind: 'stroke' }).select('id').single();
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  await admin.from('ryder_picks').insert([
    { event_id: ev!.id, player_id: r1!.id, team: 'red', pick_no: 0 }, { event_id: ev!.id, player_id: b1!.id, team: 'blue', pick_no: 0 },
    { event_id: ev!.id, player_id: r2!.id, team: 'red', pick_no: 1 }, { event_id: ev!.id, player_id: b2!.id, team: 'blue', pick_no: 2 },
  ]);
  const { data: g } = await admin.from('groups').insert({ round_id: round!.id, code: 'RYDRA2', tee_time: '08:00' }).select('id').single();
  await admin.from('group_players').insert(players!.map((p) => ({ group_id: g!.id, player_id: p.id })));
  await admin.from('ryder_lineups').insert({ event_id: ev!.id, slot: 1, first_a: r1!.id, first_b: r2!.id, second_a: b1!.id, second_b: b2!.id, group_id: g!.id });
  // Holes 1–6 played: r1 birdies 1 and 2, everyone else pars -> Red is 2 up after 5: wins the best ball 2&1.
  await admin.from('scores').insert(pars.slice(0, 6).flatMap((h) => players!.map((p) => ({ group_id: g!.id, player_id: p.id, hole: h.number, gross: h.par - (p.id === r1!.id && h.number <= 2 ? 1 : 0) }))));

  const page = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await page.goto('/c/RYDRA2');
  const panel = page.getByRole('region', { name: 'Ryder Cup matches' });
  await expect(panel).toContainText('Red 1');
  await expect(panel).toContainText('Red wins 2&1'); // 2 up with 1 to play
  await expect(panel).toContainText('Not started');
  await expect(page.getByText('Ryder Cup 6-6-6', { exact: false })).toBeVisible();
  if (process.env.SHOT_DIR) {
    await page.addStyleTag({ content: '.app-dock { position: static !important; }' });
    await page.screenshot({ path: `${process.env.SHOT_DIR}/ryder-card.png`, fullPage: true });
  }
});

test('Ryder Cup board: live total; a tie goes to the chipping playoff and the commissioner records the winner', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').limit(1).single();
  const pars = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const { data: players } = await admin.from('players').select('id, name').order('email').limit(8);
  const p = players!;
  const { data: ev } = await admin.from('events').insert({
    season_id: season!.id, name: 'Ryder Cup Board', event_type: 'ryder_cup', format: 'ryder_cup', status: 'in_progress', handicap_mode: 'gross',
    rc_red_captain: p[3]!.id, rc_blue_captain: p[4]!.id, rc_first_pick: 'red', rc_points_per_point: 25, rc_winner_bonus: 50,
  }).select('id').single();
  const { data: round } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-08-14', kind: 'stroke' }).select('id').single();
  await admin.from('registrations').insert(p.map((x) => ({ event_id: ev!.id, player_id: x.id })));
  // Red: p0, p1, p2, p3 · Blue: p4, p5, p6, p7. Tee time 1: p0 p1 v p4 p5; tee time 2: p2 p3 v p6 p7.
  await admin.from('ryder_picks').insert(p.map((x, i) => ({ event_id: ev!.id, player_id: x.id, team: i < 4 ? 'red' : 'blue', pick_no: i === 3 || i === 4 ? 0 : i + 1 })));
  const codes = ['RBRDA2', 'RBRDB3'];
  for (let k = 0; k < 2; k++) {
    const four = [p[k * 2]!, p[k * 2 + 1]!, p[4 + k * 2]!, p[5 + k * 2]!];
    const { data: g } = await admin.from('groups').insert({ round_id: round!.id, code: codes[k], tee_time: k ? '08:10' : '08:00' }).select('id').single();
    await admin.from('group_players').insert(four.map((x) => ({ group_id: g!.id, player_id: x.id })));
    await admin.from('ryder_lineups').insert({ event_id: ev!.id, slot: k + 1, first_a: four[0]!.id, first_b: four[1]!.id, second_a: four[2]!.id, second_b: four[3]!.id, group_id: g!.id });
    // Tee time 1: p0 birdies 1 and 2 (Red best ball 2&1 after 5? no: 2 up thru 5 -> 2&1); then all par.
    // Tee time 2: Blue's p6 birdies 1 and 2 -> Blue best ball. Everything else halved -> 4 – 4.
    const hot = k === 0 ? p[0]!.id : p[6]!.id;
    await admin.from('scores').insert(pars.flatMap((h) => four.map((x) => ({ group_id: g!.id, player_id: x.id, hole: h.number, gross: h.par - (x.id === hot && h.number <= 2 ? 1 : 0) }))));
  }

  const boss = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await boss.goto(`/events/${ev!.id}`);
  await boss.getByRole('link', { name: 'Ryder Cup board' }).click();
  await expect(boss.getByRole('region', { name: 'Total' })).toContainText('4 – 4');
  await expect(boss.getByRole('status')).toHaveText('Tied: chipping playoff');
  await expect(boss.getByRole('region', { name: 'Tee time 1' })).toContainText('Red wins 2&1');
  await boss.getByRole('button', { name: 'Red won the playoff' }).click();
  await expect(boss.getByRole('status')).toHaveText('Red wins the cup (chipping playoff)');
  if (process.env.SHOT_DIR) {
    await boss.addStyleTag({ content: '.app-dock { position: static !important; }' });
    await boss.screenshot({ path: `${process.env.SHOT_DIR}/ryder-board.png`, fullPage: true });
  }
  const { data: saved } = await admin.from('events').select('rc_playoff_winner').eq('id', ev!.id).single();
  expect(saved!.rc_playoff_winner).toBe('red');
});
