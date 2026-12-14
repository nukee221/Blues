import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('score sheet: the commissioner types a whole card for a group, saves it, and fixes one score', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').limit(1).single();
  const pars = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const { data: players } = await admin.from('players').select('id, name').order('email').limit(4);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Paper Card Classic', event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'gross' }).select('id').single();
  const { data: round } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-06-20', kind: 'stroke' }).select('id').single();
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  const { data: groups } = await admin.from('groups').insert([
    { round_id: round!.id, code: 'PCSAA2', tee_time: '08:00' },
    { round_id: round!.id, code: 'PCSBB3', tee_time: '08:10' },
  ]).select('id, code');
  const g1 = groups!.find((g) => g.code === 'PCSAA2')!.id;
  const g2 = groups!.find((g) => g.code === 'PCSBB3')!.id;
  await admin.from('group_players').insert([
    { group_id: g1, player_id: players![0]!.id, playing_handicap: 0 }, { group_id: g1, player_id: players![1]!.id, playing_handicap: 0 },
    { group_id: g2, player_id: players![2]!.id, playing_handicap: 0 }, { group_id: g2, player_id: players![3]!.id, playing_handicap: 0 },
  ]);

  const boss = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await boss.goto(`/admin/events/${ev!.id}/rounds/${round!.id}`);
  await boss.getByRole('link', { name: 'Enter scores for every group' }).click();
  const first = boss.getByRole('region', { name: /^Group 1/ });
  await expect(boss.getByRole('region', { name: /^Group 2/ })).toBeVisible();
  // Phone: only the first holes show, so each grid says it scrolls (2026-12-14).
  await expect(first.getByText('Swipe sideways for all 18 holes →')).toBeVisible();
  // Group 1: both players par every hole (typed in like a paper card).
  for (const p of [players![0]!, players![1]!]) {
    for (const h of pars) await first.getByLabel(`${p.name} hole ${h.number}`, { exact: true }).fill(String(h.par));
  }
  await first.getByRole('button', { name: /^Save 36 changes$/ }).click();
  await expect(first.getByRole('status')).toHaveText('Saved 36 scores');
  // Fix one: hole 1 for the first player becomes a birdie.
  await first.getByLabel(`${players![0]!.name} hole 1`, { exact: true }).fill(String(pars[0]!.par - 1));
  await first.getByRole('button', { name: 'Save 1 change' }).click();
  await expect(first.getByRole('status')).toHaveText('Saved 1 score');
  if (process.env.SHOT_DIR) {
    await boss.addStyleTag({ content: '.app-dock { position: static !important; }' });
    await boss.screenshot({ path: `${process.env.SHOT_DIR}/score-sheet.png` });
  }

  const { data: saved } = await admin.from('scores').select('player_id, hole, gross').eq('group_id', g1);
  expect(saved).toHaveLength(36);
  expect(saved!.find((s) => s.player_id === players![0]!.id && s.hole === 1)!.gross).toBe(pars[0]!.par - 1);
  const { data: log } = await admin.from('audit_log').select('id').eq('entity', 'score').filter('after->>group_id', 'eq', g1);
  expect((log ?? []).length).toBeGreaterThanOrEqual(37);

  const page = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await page.goto(`/events/${ev!.id}/leaderboard`);
  await expect(page.locator('tbody tr').first()).toContainText(players![0]!.name);
});
