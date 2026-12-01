import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('36-hole event: the leaderboard opens on Total, ranking R1 + R2 to par', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').limit(1).single();
  const pars = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number).map((h) => h.par);
  const { data: players } = await admin.from('players').select('id, name').order('email').limit(6);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Masters', event_type: 'major', format: 'stroke', status: 'in_progress', handicap_mode: 'net' }).select('id').single();
  const { data: rounds } = await admin.from('rounds').insert([1, 2].map((n) => ({ event_id: ev!.id, round_number: n, tee_id: tee!.id, play_date: `2027-04-1${n}`, kind: 'stroke' }))).select('id, round_number');
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  // strokes over par on hole 1 (net = gross here: playing handicap 0); round 2 still in play for the second group
  const plan = [
    { round: 1, holes: 18, over: [2, -1, 0, 3, 1, 4] },
    { round: 2, holes: [18, 18, 18, 9, 9, 9], over: [-1, 2, 0, -2, 0, 1] },
  ];
  for (const p of plan) {
    const rid = rounds!.find((r) => r.round_number === p.round)!.id;
    for (let gi = 0; gi < 2; gi++) {
      const { data: g } = await admin.from('groups').insert({ round_id: rid, code: `E${p.round}${gi}${Date.now() % 10000}`, tee_time: `08:${gi}0` }).select('id').single();
      const trio = players!.slice(gi * 3, gi * 3 + 3);
      await admin.from('group_players').insert(trio.map((x) => ({ group_id: g!.id, player_id: x.id, playing_handicap: 0 })));
      const rows = trio.flatMap((x, k) => {
        const idx = gi * 3 + k;
        const holes = Array.isArray(p.holes) ? p.holes[idx]! : p.holes;
        return pars.slice(0, holes).map((par, h) => ({ group_id: g!.id, player_id: x.id, hole: h + 1, gross: par + (h === 0 ? p.over[idx]! : 0) }));
      });
      const { error } = await admin.from('scores').insert(rows);
      if (error) throw error;
    }
  }
  const page = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await page.goto(`/events/${ev!.id}/leaderboard`);
  await expect(page.getByText('Event leaderboard')).toBeVisible();
  const rowsText = await page.locator('tbody tr').allInnerTexts();
  // totals: p0 +1, p1 +1, p2 E, p3 +1 thru 9, p4 +1 thru 9, p5 +5 thru 9 -> p2 leads alone
  const [first, ...rest] = players![2]!.name.split(' ');
  expect(rowsText[0]).toContain(`${first![0]}. ${rest.join(' ')}`);
  expect(rowsText[0]).toMatch(/E/);
  await page.getByRole('link', { name: 'Round 2' }).click();
  await expect(page.getByText('Round 2 leaderboard')).toBeVisible();
});
