import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('pods: draw the pods, enter results; players see standings and matches', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: players } = await admin.from('players').select('id, name').order('email').limit(12);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'World Cup', event_type: 'match_play', format: 'match_play', status: 'registration_closed', handicap_mode: 'net', bracket_type: 'pods', pod_advance: 7 }).select('id').single();
  await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-07-01', kind: 'stroke' });
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id })));

  const boss = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await boss.goto(`/admin/events/${ev!.id}`);
  await boss.getByRole('link', { name: 'Pods and round-robin results' }).click();
  await boss.getByLabel('Number of pods').fill('3');
  await boss.getByRole('button', { name: 'Draw pods' }).click();
  await expect(boss.getByRole('status')).toHaveText('Pods drawn');
  await expect(boss.getByRole('region', { name: /^Pod [ABC]$/ })).toHaveCount(3);

  // Pod A: enter two results through the page.
  const podA = boss.getByRole('region', { name: 'Pod A' });
  const results = podA.getByLabel(/ result$/);
  await results.nth(0).selectOption({ index: 1 });
  await podA.getByLabel(/ score$/).nth(0).fill('3&2');
  await podA.getByRole('button', { name: 'Save' }).nth(0).click();
  await expect(boss.getByRole('status')).toHaveText('Result saved');
  await podA.getByLabel(/ result$/).nth(1).selectOption('halved');
  await podA.getByRole('button', { name: 'Save' }).nth(1).click();
  await expect(boss.getByRole('status')).toHaveText('Result saved');
  if (process.env.SHOT_DIR) {
    await boss.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
    await boss.screenshot({ path: `${process.env.SHOT_DIR}/pods-admin.png`, fullPage: true });
  }

  const page = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await page.goto(`/events/${ev!.id}`);
  await page.getByRole('link', { name: 'Pods' }).click();
  await expect(page.getByRole('heading', { name: 'Pod A' })).toBeVisible();
  await expect(page.getByText('3&2')).toBeVisible();
  await expect(page.getByText(/top 7 go to the knockout/)).toBeVisible();
  if (process.env.SHOT_DIR) {
    await page.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
    await page.screenshot({ path: `${process.env.SHOT_DIR}/pods-player.png`, fullPage: true });
  }
});

test('pods knockout: suggested seeds, draw; the bracket shows seeds and the 1st seed’s bye', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: players } = await admin.from('players').select('id, name').order('email').limit(12);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'World Cup Knockout', event_type: 'match_play', format: 'match_play', status: 'in_progress', handicap_mode: 'net', bracket_type: 'pods', pod_advance: 7 }).select('id').single();
  await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-07-01', kind: 'stroke' });
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  // 3 pods of 4; in each pod the lower email beats the higher (so 1st 3 pts, 2nd 2, 3rd 1, 4th 0).
  for (let k = 0; k < 3; k++) {
    const members = players!.slice(k * 4, k * 4 + 4);
    const { data: pod } = await admin.from('pods').insert({ event_id: ev!.id, name: `Pod ${'ABC'[k]}`, sort_order: k }).select('id').single();
    await admin.from('pod_members').insert(members.map((p) => ({ pod_id: pod!.id, event_id: ev!.id, player_id: p.id })));
    const rows = [];
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) rows.push({ pod_id: pod!.id, event_id: ev!.id, player_a: members[i]!.id, player_b: members[j]!.id, winner: members[i]!.id, score: '2&1' });
    await admin.from('pod_matches').insert(rows);
  }
  const boss = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  boss.on('dialog', (d) => void d.accept());
  await boss.goto(`/admin/events/${ev!.id}/pods`);
  // Pod winners first (players 0, 4, 8), then runners-up (1, 5, 9), then a 3rd-place finisher.
  await expect(boss.getByLabel('Seed 1')).toHaveValue(players![0]!.id);
  await expect(boss.getByLabel('Seed 2')).toHaveValue(players![4]!.id);
  await expect(boss.getByLabel('Seed 4')).toHaveValue(players![1]!.id);
  await expect(boss.getByLabel('Seed 7')).toHaveValue(players![2]!.id);
  if (process.env.SHOT_DIR) {
    await boss.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
    await boss.screenshot({ path: `${process.env.SHOT_DIR}/pods-seeds.png` });
  }
  await boss.getByRole('button', { name: 'Draw knockout' }).click();
  await expect(boss.getByRole('status')).toHaveText('Knockout drawn');

  const page = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await page.goto(`/events/${ev!.id}/pods`);
  await page.getByRole('link', { name: 'Knockout bracket' }).click();
  const first = page.getByRole('article', { name: 'Match R1M1' });
  await expect(first).toContainText(players![0]!.name);
  await expect(page.getByTestId('match-status').first()).toHaveText('Bye');
  if (process.env.SHOT_DIR) {
    await page.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
    await page.screenshot({ path: `${process.env.SHOT_DIR}/pods-knockout.png`, fullPage: true });
  }
});

test('pod match card: a player starts it from the Pods page; the live status shows there and on the card', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: players } = await admin.from('players').select('id, name, email').order('email').limit(4);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Pod Cards Cup', event_type: 'match_play', format: 'match_play', status: 'in_progress', handicap_mode: 'net', bracket_type: 'pods', pod_advance: 2 }).select('id').single();
  await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-07-01', kind: 'stroke' });
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  const { data: pod } = await admin.from('pods').insert({ event_id: ev!.id, name: 'Pod A', sort_order: 0 }).select('id').single();
  await admin.from('pod_members').insert(players!.map((p) => ({ pod_id: pod!.id, event_id: ev!.id, player_id: p.id })));
  // player03 (players[2]) v players[3], plus one other match not involving them.
  const { data: mine } = await admin.from('pod_matches').insert({ pod_id: pod!.id, event_id: ev!.id, player_a: players![2]!.id, player_b: players![3]!.id }).select('id').single();
  await admin.from('pod_matches').insert({ pod_id: pod!.id, event_id: ev!.id, player_a: players![0]!.id, player_b: players![1]!.id });

  const page = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await page.goto(`/events/${ev!.id}/pods`);
  const row = page.getByRole('listitem', { name: `${players![2]!.name} v ${players![3]!.name}` });
  await row.getByRole('button', { name: 'Start match card' }).click();
  await row.getByRole('button', { name: 'Create card and email both players' }).click();
  await expect(row.getByText('Card code')).toBeVisible();
  const { data: pm } = await admin.from('pod_matches').select('group_id').eq('id', mine!.id).single();
  const { data: g } = await admin.from('groups').select('code').eq('id', pm!.group_id).single();
  // Three holes in, scratch: player03 wins hole 1 -> 1 UP thru 3.
  await admin.from('group_players').update({ playing_handicap: 0 }).eq('group_id', pm!.group_id);
  const { data: holes } = await admin.from('holes').select('number, par').eq('tee_id', tee!.id).lte('number', 3);
  await admin.from('scores').insert(holes!.flatMap((h) => [
    { group_id: pm!.group_id, player_id: players![2]!.id, hole: h.number, gross: h.par - (h.number === 1 ? 1 : 0) },
    { group_id: pm!.group_id, player_id: players![3]!.id, hole: h.number, gross: h.par },
  ]));
  await page.reload();
  const first = players![2]!.name.split(' ')[0];
  await expect(row.getByTestId('pod-match-status')).toContainText('1 UP thru 3');
  if (process.env.SHOT_DIR) {
    await page.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
    await page.screenshot({ path: `${process.env.SHOT_DIR}/pod-card-live.png`, fullPage: true });
  }
  await page.goto(`/c/${g!.code}`);
  await expect(page.getByText(/1 UP thru 3/)).toBeVisible();
  expect(first).toBeTruthy();
});
