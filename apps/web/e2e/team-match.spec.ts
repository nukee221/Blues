import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('team match play: draw the bracket from the teams, enter a result; players see team names', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: players } = await admin.from('players').select('id, name, email').order('email').limit(8);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Team Match Play', event_type: 'match_play', format: 'match_play', status: 'in_progress', handicap_mode: 'net', team_match: 'best_ball' }).select('id').single();
  await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-06-01', kind: 'stroke' });
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  const last = (n: string) => n.split(' ').pop();
  for (let t = 0; t < 4; t++) {
    const pair = [players![t]!, players![7 - t]!];
    const { data: team } = await admin.from('teams').insert({ event_id: ev!.id, name: pair.map((p) => last(p.name)).join('/'), sort_order: t }).select('id').single();
    await admin.from('team_members').insert(pair.map((p) => ({ team_id: team!.id, event_id: ev!.id, player_id: p.id })));
  }

  const boss = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  boss.on('dialog', (d) => void d.accept());
  await boss.goto(`/admin/events/${ev!.id}/bracket`);
  await boss.getByRole('button', { name: 'Draw bracket from teams' }).click();
  await expect(boss.getByRole('status')).toHaveText('Bracket drawn');
  await boss.getByLabel('R1M1 result winner').selectOption({ index: 1 });
  await boss.getByLabel('R1M1 result score').fill('3&2');
  await boss.getByRole('button', { name: 'Save result' }).first().click();
  await expect(boss.getByRole('status')).toHaveText('Result saved');

  const page = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await page.goto(`/events/${ev!.id}/bracket`);
  await expect(page.getByTestId('match-status').first()).toHaveText('3&2');
  await expect(page.getByText(`${players![2]!.name} & ${players![5]!.name}`).first()).toBeVisible(); // twice when the random draw lets this team win R1M1
  if (process.env.SHOT_DIR) {
    for (const [p, name] of [[boss, 'team-match-admin'], [page, 'team-match-bracket']] as const) {
      await p.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
      await p.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true });
    }
  }
});

test('team best-ball match card: a team member starts it; the card shows the live team match', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: players } = await admin.from('players').select('id, name').order('email').limit(4);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Four-Ball Cup', event_type: 'match_play', format: 'match_play', status: 'in_progress', handicap_mode: 'net', team_match: 'best_ball' }).select('id').single();
  await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-06-01', kind: 'stroke' });
  const last = (n: string) => n.split(' ').pop();
  const pairs = [[players![0]!, players![3]!], [players![1]!, players![2]!]];
  for (const [t, pair] of pairs.entries()) {
    const { data: team } = await admin.from('teams').insert({ event_id: ev!.id, name: pair.map((p) => last(p.name)).join('/'), sort_order: t }).select('id').single();
    await admin.from('team_members').insert(pair.map((p) => ({ team_id: team!.id, event_id: ev!.id, player_id: p.id })));
  }
  const boss = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  boss.on('dialog', (d) => void d.accept());
  await boss.goto(`/admin/events/${ev!.id}/bracket`);
  await boss.getByRole('button', { name: 'Draw bracket from teams' }).click();
  await expect(boss.getByRole('status')).toHaveText('Bracket drawn');

  // player03 (players[2]) is on the second team.
  const page = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await page.goto(`/events/${ev!.id}/bracket`);
  await page.getByRole('button', { name: 'Start match card' }).click();
  await page.getByRole('button', { name: 'Create card and email all players' }).click();
  await expect(page.getByText('Card created.')).toBeVisible();
  const { data: bm } = await admin.from('bracket_matches').select('group_id').not('group_id', 'is', null).order('id').limit(50);
  const { data: groups } = await admin.from('groups').select('id, code, round_id').in('id', bm!.map((x) => x.group_id));
  const { data: rounds } = await admin.from('rounds').select('id').eq('event_id', ev!.id);
  const g = groups!.find((x) => rounds!.some((r) => r.id === x.round_id))!;
  const { data: gps } = await admin.from('group_players').select('player_id').eq('group_id', g.id);
  expect(gps).toHaveLength(4);
  // Two holes in: team 1's players[0] birdies hole 1 (scratch card) -> team 1 is 1 UP thru 2.
  await admin.from('group_players').update({ playing_handicap: 0 }).eq('group_id', g.id);
  const { data: holes } = await admin.from('holes').select('number, par').eq('tee_id', tee!.id).lte('number', 2);
  await admin.from('scores').insert(holes!.flatMap((h) => players!.map((p, i) => ({ group_id: g.id, player_id: p.id, hole: h.number, gross: h.par - (i === 0 && h.number === 1 ? 1 : 0) }))));
  await page.goto(`/c/${g.code}`);
  const team1 = pairs[0]!.map((p) => last(p.name)).join('/');
  await expect(page.getByText(`${team1} 1 UP thru 2`)).toBeVisible();
  if (process.env.SHOT_DIR) {
    await page.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
    await page.screenshot({ path: `${process.env.SHOT_DIR}/team-match-card.png`, fullPage: true });
  }
  await page.goto(`/events/${ev!.id}/bracket`);
  await expect(page.getByTestId('match-status').first()).toHaveText(`${team1} 1 UP thru 2`);
});

test('scramble: team handicap setting; the match card has one row per team', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: players } = await admin.from('players').select('id, name').order('email').limit(4);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Scramble Match Play', event_type: 'match_play', format: 'match_play', status: 'in_progress', handicap_mode: 'net', match_strokes: 'offLow', team_match: 'scramble', registration_deadline: '2027-05-01T17:00:00Z' }).select('id').single();
  await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-06-01', kind: 'stroke' });
  const last = (n: string) => n.split(' ').pop();
  const pairs = [[players![0]!, players![3]!], [players![1]!, players![2]!]];
  for (const [t, pair] of pairs.entries()) {
    const { data: team } = await admin.from('teams').insert({ event_id: ev!.id, name: pair.map((p) => last(p.name)).join('/'), sort_order: t }).select('id').single();
    await admin.from('team_members').insert(pair.map((p) => ({ team_id: team!.id, event_id: ev!.id, player_id: p.id })));
  }
  const boss = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  boss.on('dialog', (d) => void d.accept());
  await boss.goto(`/admin/events/${ev!.id}`);
  await expect(boss.getByLabel('Team handicap')).toHaveValue('low_high');
  await expect(boss.getByLabel('Lower handicap %')).toHaveValue('35');
  await expect(boss.getByLabel('Higher handicap %')).toHaveValue('15');
  if (process.env.SHOT_DIR) {
    await boss.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
    await boss.getByLabel('Team format').scrollIntoViewIfNeeded();
    await boss.screenshot({ path: `${process.env.SHOT_DIR}/scramble-setting.png` });
  }
  await boss.goto(`/admin/events/${ev!.id}/bracket`);
  await boss.getByRole('button', { name: 'Draw bracket from teams' }).click();
  await expect(boss.getByRole('status')).toHaveText('Bracket drawn');

  const page = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await page.goto(`/events/${ev!.id}/bracket`);
  await page.getByRole('button', { name: 'Start match card' }).click();
  await page.getByRole('button', { name: 'Create card and email all players' }).click();
  await expect(page.getByText('Card created.')).toBeVisible();
  const { data: rounds } = await admin.from('rounds').select('id').eq('event_id', ev!.id).eq('kind', 'match');
  const { data: g } = await admin.from('groups').select('id, code').eq('round_id', rounds![0]!.id).single();
  await page.goto(`/c/${g!.code}`);
  const team1 = pairs[0]!.map((p) => last(p.name)).join('/');
  const team2 = pairs[1]!.map((p) => last(p.name)).join('/');
  await expect(page.getByText(team1, { exact: true })).toBeVisible();
  await expect(page.getByText(team2, { exact: true })).toBeVisible();
  await expect(page.getByText(`${pairs[0]![0]!.name} & ${pairs[0]![1]!.name} · team score`)).toBeVisible();
  if (process.env.SHOT_DIR) {
    await page.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
    await page.screenshot({ path: `${process.env.SHOT_DIR}/scramble-card.png`, fullPage: true });
  }
});
